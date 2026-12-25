"""Animated carousel export: frames in, MP4 / GIF out, encoded by the existing FFmpeg.

The browser renders every frame of the carousel's timeline itself (the same drawing code as the editor and the static exports, so transitions and element animations look exactly as
previewed) and sends them here as JPEGs. This router only stores them briefly, runs FFmpeg with FIXED arguments, and hands back the finished file. Nothing is kept in the database or in the
media library, and nothing is run that the client can choose.

  POST   /carousel-video/jobs                       {fps, width, height, frames, format} -> {job_id}
  PUT    /carousel-video/jobs/{id}/frames?start=N    body: repeated [4-byte big-endian length][JPEG]; frames must arrive in order
  POST   /carousel-video/jobs/{id}/render            runs FFmpeg
  GET    /carousel-video/jobs/{id}/download          the finished MP4 / GIF
  DELETE /carousel-video/jobs/{id}                   removes everything

Safety: a job id is an unguessable hex string living under a folder named for the signed-in user (another user's job looks like it does not exist); every limit below is enforced before
disk is used; frame files must really be JPEGs; at most MAX_ACTIVE_JOBS per user and one encode at a time on the server; abandoned jobs are removed after JOB_TTL_SECONDS.
"""
from __future__ import annotations

import asyncio
import json
import re
import shutil
import struct
import tempfile
import time
import uuid
import weakref
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.database import get_db
from app.deps import current_user
from app.models.asset import Asset
from app.models.user import User
from app.models.video_studio_draft import VideoStudioDraft
from app.schemas.video_export import ExportProjectRequest
from app.services import reel_frames
from app.routers.video_export import _resolve_asset_path, resolve_project
from app.routers.video_studio_drafts import mark_rendered_reel
from app.services import ffmpeg_svc

router = APIRouter()

MAX_FRAMES = 20_000
MAX_DIMENSION = 4096
MAX_FPS = 60
MAX_FRAME_BYTES = 4 * 1024 * 1024
MAX_REQUEST_BYTES = 64 * 1024 * 1024
MAX_JOB_BYTES = 1_500_000_000
MAX_ACTIVE_JOBS = 2
JOB_TTL_SECONDS = 2 * 60 * 60
ENCODE_TIMEOUT_SECONDS = 900
JOB_ID_RE = re.compile(r"^[0-9a-f]{32}$")
_encode_lock = asyncio.Semaphore(1)
_alpha_locks = weakref.WeakValueDictionary()
_alpha_tasks: dict[str, asyncio.Task] = {}


def _alpha_lock(directory: Path):
    return _alpha_locks.setdefault(str(directory), asyncio.Lock())


class ReelFrameProject(BaseModel):
    draft_id: int = Field(gt=0)
    revision: int = Field(gt=0)
    project: ExportProjectRequest
    adaptation: Literal["instagram", "facebook", "youtube", "tiktok", "linkedin"] | None = None


async def _require_reel_revision(db, user, draft_id, revision):
    draft = (await db.execute(select(VideoStudioDraft).where(
        VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == user.id
    ))).scalar_one_or_none()
    if not draft:
        raise HTTPException(404, "Reel master not found.")
    meta = draft.project_json.get("reel") or {}
    if meta.get("revision") != revision or meta.get("approvedRevision") != revision or meta.get("status") != "approved":
        raise HTTPException(409, "Review and approve the current saved Reel revision before rendering.")
    return draft


class AudioSpec(BaseModel):
    """Background music for an MP4. Times are milliseconds. The file must be one of the signed-in user's own AUDIO assets."""
    asset_id: int = Field(gt=0)
    trim_start_ms: int = Field(default=0, ge=0, le=86_400_000)
    trim_end_ms: int = Field(default=0, ge=0, le=86_400_000)        # 0 = to the end of the file
    offset_ms: int = Field(default=0, ge=0, le=3_600_000)           # where on the video's timeline the music starts
    volume: float = Field(default=1.0, ge=0.0, le=2.0)
    fade_in_ms: int = Field(default=0, ge=0, le=600_000)
    fade_out_ms: int = Field(default=0, ge=0, le=600_000)


class JobCreate(BaseModel):
    fps: int = Field(ge=1, le=MAX_FPS)
    width: int = Field(ge=2, le=MAX_DIMENSION)
    height: int = Field(ge=2, le=MAX_DIMENSION)
    frames: int = Field(ge=1, le=MAX_FRAMES)
    format: Literal["mp4", "gif"] = "mp4"
    reel: ReelFrameProject | None = None  # only managed, saved native Reel revisions use PNG
    audio: AudioSpec | None = None                                   # ignored for GIF (a GIF has no sound)


class JobCreated(BaseModel):
    job_id: str


class FramesAccepted(BaseModel):
    received: int
    next_frame: int


class Rendered(BaseModel):
    status: str
    size: int
    format: str


def _root(user: User) -> Path:
    return Path(tempfile.gettempdir()) / "carousel_video" / str(user.id)


def _job_dir(user: User, job_id: str) -> Path:
    if not JOB_ID_RE.match(job_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found")
    d = _root(user) / job_id
    if not (d / "meta.json").is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video job not found")
    return d


def _read(d: Path) -> dict:
    return json.loads((d / "meta.json").read_text(encoding="utf8"))


def _write(d: Path, meta: dict) -> None:
    (d / "meta.json").write_text(json.dumps(meta), encoding="utf8")


def _prune(root: Path) -> list[Path]:
    """Removes abandoned jobs; returns the live ones."""
    live: list[Path] = []
    if not root.is_dir():
        return live
    now = time.time()
    for d in root.iterdir():
        if not d.is_dir():
            continue
        try:
            age = now - d.stat().st_mtime
        except OSError:
            continue
        if age > JOB_TTL_SECONDS:
            shutil.rmtree(d, ignore_errors=True)
        else:
            live.append(d)
    return live


@router.post("/jobs", response_model=JobCreated, status_code=status.HTTP_201_CREATED)
async def create_job(body: JobCreate, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if body.width % 2 or body.height % 2:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Video width and height must be even numbers.")
    reel_meta = None
    if body.reel is not None:
        if body.format != "mp4" or body.audio is not None or body.fps != reel_frames.ALPHA_FPS:
            raise HTTPException(422, "Managed Reel jobs use 30 fps MP4 and the existing timeline audio tracks.")
        project = body.reel.project
        if (project.canvas_width, project.canvas_height) != (body.width, body.height) or (body.width, body.height) not in {(1080, 1920), (1920, 1080), (1080, 1080)}:
            raise HTTPException(422, "Reel frame dimensions must match the supported master canvas.")
        draft = await _require_reel_revision(db, user, body.reel.draft_id, body.reel.revision)
        native = draft.project_json["draft"]
        expected_size = {"9:16 (Social Reel)": (1080,1920), "16:9": (1920,1080), "1:1": (1080,1080)}.get(native.get("aspect"))
        if expected_size is None or (expected_size != (body.width, body.height) and body.reel.adaptation is None):
            raise HTTPException(409, "Save the current master canvas before rendering.")
        raw = project.model_dump()
        try:
            reel_frames.validate_project_timing(raw, body.frames)
        except reel_frames.ReelFrameError as exc:
            raise HTTPException(exc.status, str(exc)) from exc
        saved_ids = {int(c["asset"][7:]) for c in native["clips"] if c.get("asset")}
        requested_ids = {a["asset_id"] for key in ("video_clips", "additional_video_clips", "media_overlays", "audio_tracks") for a in raw[key]}
        if not requested_ids.issubset(saved_ids):
            raise HTTPException(409, "Cloud-save all assigned timeline media before rendering.")
        # Resolve ownership and file presence ahead of expensive frame uploads, then again at render.
        await resolve_project(project, db, user)
        raw["timeline_duration"] = body.frames / body.fps
        reel_meta = {"draft_id": body.reel.draft_id, "revision": body.reel.revision, "project": raw, "adaptation": body.reel.adaptation}
    audio_meta = None
    if body.audio is not None and body.format == "mp4":
        if body.audio.trim_end_ms and body.audio.trim_end_ms <= body.audio.trim_start_ms:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The end of the music trim must be after its start.")
        kind = (await db.execute(select(Asset.file_type).where(Asset.id == body.audio.asset_id, Asset.user_id == user.id))).scalar_one_or_none()
        if kind != "audio":                                           # somebody else's file, a missing one and a non-audio file all look the same
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose an audio file (MP3, WAV, M4A or AAC) from your media library.")
        path = await _resolve_asset_path(db, body.audio.asset_id, user.id)
        if not await _has_audio_stream(path):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="That file has no audio the server can read. Try an MP3, WAV, M4A or AAC file.")
        audio_meta = {**body.audio.model_dump(), "path": path}
    root = _root(user)
    root.mkdir(parents=True, exist_ok=True)
    if len(_prune(root)) >= MAX_ACTIVE_JOBS:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail={"code": "busy", "message": "You already have video exports in progress. Wait for them to finish or cancel them, then try again."})
    job_id = uuid.uuid4().hex
    d = root / job_id
    d.mkdir()
    _write(d, {"fps": body.fps, "width": body.width, "height": body.height, "frames": body.frames, "format": body.format, "next": 0, "bytes": 0, "state": "receiving", "audio": audio_meta, **({"reel": reel_meta} if reel_meta else {})})
    return JobCreated(job_id=job_id)


@router.put("/jobs/{job_id}/frames", response_model=FramesAccepted)
async def put_frames(job_id: str, request: Request, start: int, user: User = Depends(current_user)):
    d = _job_dir(user, job_id)
    meta = _read(d)
    if meta.get("reel"):
        async with _alpha_lock(d):
            if not d.exists():
                raise HTTPException(404, "Reel render cancelled.")
            meta = _read(d)
            data = bytearray()
            async for chunk in request.stream():
                if len(data) + len(chunk) > reel_frames.MAX_ALPHA_BATCH:
                    raise HTTPException(413, "Send fewer Reel frames per request.")
                data.extend(chunk)
            try:
                received = reel_frames.accept_alpha_batch(d, meta, bytes(data), start)
            except reel_frames.ReelFrameError as exc:
                raise HTTPException(exc.status, str(exc)) from exc
            _write(d, meta)
            return FramesAccepted(received=received, next_frame=meta["next"])
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > MAX_REQUEST_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Send fewer frames per request.")
    if meta["state"] != "receiving":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This video job is no longer accepting frames.")
    if start != meta["next"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail={"code": "out_of_order", "message": f"Expected frame {meta['next']}, got {start}.", "next_frame": meta["next"]})
    data = await request.body()
    if len(data) > MAX_REQUEST_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Send fewer frames per request.")
    pos, n, total = 0, meta["next"], meta["bytes"]
    pending: list[tuple[int, bytes]] = []
    while pos < len(data):
        if pos + 4 > len(data):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Truncated frame data.")
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        pos += 4
        if length < 4 or length > MAX_FRAME_BYTES or pos + length > len(data):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A frame has an invalid size.")
        frame = data[pos:pos + length]
        pos += length
        if not frame.startswith(b"\xff\xd8\xff"):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Every frame must be a JPEG image.")
        if n >= meta["frames"]:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="More frames than the job declared.")
        total += length
        if total > MAX_JOB_BYTES:
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="This video is too large to export. Use a smaller size or a lower frame rate.")
        pending.append((n, frame))
        n += 1
    for idx, frame in pending:                       # nothing is written unless the whole batch was valid
        (d / f"frame_{idx:06d}.jpg").write_bytes(frame)
    meta["next"], meta["bytes"] = n, total
    _write(d, meta)
    return FramesAccepted(received=len(pending), next_frame=n)


async def _has_audio_stream(path: str) -> bool:
    """True when FFmpeg can read at least one audio stream from the file (also proves the file is decodable)."""
    try:
        proc = await asyncio.create_subprocess_exec(ffmpeg_svc.FFMPEG_BIN, "-hide_banner", "-i", path, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        _, err = await asyncio.wait_for(proc.communicate(), timeout=30)
    except (OSError, asyncio.TimeoutError):
        return False
    return b"Audio:" in err


def _audio_filter(a: dict, total_s: float) -> str:
    """Trim, level, fade and place the music on the video's timeline, padded or cut to the video's length. Fades are measured on the part that is actually heard."""
    start = a["trim_start_ms"] / 1000
    end = a["trim_end_ms"] / 1000
    offset = a["offset_ms"] / 1000
    heard = max(0.0, total_s - offset)
    if end:
        heard = min(heard, end - start)
    parts = [f"atrim=start={start:.3f}" + (f":end={end:.3f}" if end else ""), "asetpts=PTS-STARTPTS", f"volume={a['volume']:.3f}"]
    fi = min(a["fade_in_ms"] / 1000, heard)
    fo = min(a["fade_out_ms"] / 1000, heard)
    if fi > 0:
        parts.append(f"afade=t=in:st=0:d={fi:.3f}")
    if fo > 0:
        parts.append(f"afade=t=out:st={max(0.0, heard - fo):.3f}:d={fo:.3f}")
    if a["offset_ms"] > 0:
        parts.append(f"adelay={a['offset_ms']}:all=1")
    parts.append(f"apad=whole_dur={total_s:.3f}")
    return ",".join(parts)


def _encode_args(meta: dict, d: Path, out: Path) -> list[str]:
    src = str(d / "frame_%06d.jpg")
    if meta["format"] == "gif":
        fps = min(meta["fps"], 15)
        return [ffmpeg_svc.FFMPEG_BIN, "-y", "-framerate", str(meta["fps"]), "-i", src, "-vf", f"fps={fps},split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4", "-loop", "0", str(out)]
    audio = meta.get("audio")
    if audio:
        total_s = meta["frames"] / meta["fps"]
        graph = f"[0:v]scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p[v];[1:a]{_audio_filter(audio, total_s)}[a]"
        return [ffmpeg_svc.FFMPEG_BIN, "-y", "-framerate", str(meta["fps"]), "-i", src, "-i", audio["path"], "-filter_complex", graph, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "160k", "-t", f"{total_s:.3f}", "-movflags", "+faststart", str(out)]
    return [ffmpeg_svc.FFMPEG_BIN, "-y", "-framerate", str(meta["fps"]), "-i", src, "-vf", "scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", str(out)]   # JPEG frames are full-range: convert to the standard limited-range yuv420p every player expects


@router.post("/jobs/{job_id}/render", response_model=Rendered)
async def render(job_id: str, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    d = _job_dir(user, job_id)
    meta = _read(d)
    if meta.get("reel"):
        async with _alpha_lock(d):
            if not d.exists():
                raise HTTPException(404, "Reel render cancelled.")
            meta = _read(d)
            reel = meta["reel"]
            try:
                await _require_reel_revision(db, user, reel["draft_id"], reel["revision"])
                if meta["state"] == "done":
                    return Rendered(status="done", size=(d / "out.mp4").stat().st_size, format="mp4")
                if meta["next"] != meta["frames"]:
                    raise HTTPException(409, "The Reel frame sequence is incomplete.")
                project = await resolve_project(ExportProjectRequest.model_validate(reel["project"]), db, user)
                project["alpha_frames"] = {"directory": str(d), "frames": meta["frames"]}
                owner_id = user.id
                # Do not retain a database transaction/connection during FFmpeg work.
                await db.rollback()
                meta["state"] = "encoding"
                _write(d, meta)
                task = asyncio.current_task()
                _alpha_tasks[str(d)] = task
                try:
                    async with _encode_lock:
                        with ffmpeg_svc.temporary_render_scope(d, MAX_JOB_BYTES):
                            out = await asyncio.wait_for(ffmpeg_svc.render_project(project, owner_id), ENCODE_TIMEOUT_SECONDS)
                        out.rename(d / "out.mp4")
                    await mark_rendered_reel(db, owner_id, reel["draft_id"], reel["revision"], {
                        "width": meta["width"], "height": meta["height"], "duration": meta["frames"] / meta["fps"],
                        "bytes": (d / "out.mp4").stat().st_size, "adaptation": reel.get("adaptation"),
                    })
                    for f in d.glob("frame_*.png"):
                        f.unlink(missing_ok=True)
                    meta["state"] = "done"
                    _write(d, meta)
                    return Rendered(status="done", size=(d / "out.mp4").stat().st_size, format="mp4")
                finally:
                    _alpha_tasks.pop(str(d), None)
            except asyncio.CancelledError:
                shutil.rmtree(d, ignore_errors=True)
                raise
            except HTTPException:
                shutil.rmtree(d, ignore_errors=True)
                raise
            except Exception as exc:
                shutil.rmtree(d, ignore_errors=True)
                raise HTTPException(500, "Reel rendering failed or exceeded the existing job limits.") from exc
    if meta["state"] == "done":
        out = d / f"out.{meta['format']}"
        return Rendered(status="done", size=out.stat().st_size, format=meta["format"])
    if meta["next"] != meta["frames"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail={"code": "incomplete", "message": f"Only {meta['next']} of {meta['frames']} frames arrived."})
    meta["state"] = "encoding"
    _write(d, meta)
    out = d / f"out.{meta['format']}"
    async with _encode_lock:                         # one encode at a time: FFmpeg is the heavy part of the server
        try:
            proc = await asyncio.create_subprocess_exec(*_encode_args(meta, d, out), stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        except OSError:
            meta["state"] = "receiving"
            _write(d, meta)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Video encoding is not available on this server.")
        try:
            _, err = await asyncio.wait_for(proc.communicate(), timeout=ENCODE_TIMEOUT_SECONDS)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            meta["state"] = "receiving"
            _write(d, meta)
            raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail="Encoding took too long. Try a shorter video, a smaller size or a lower frame rate.")
    if proc.returncode != 0 or not out.is_file() or out.stat().st_size == 0:
        meta["state"] = "receiving"
        _write(d, meta)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="The server could not encode the video.")
    for f in d.glob("frame_*.jpg"):                  # the frames are no longer needed once the file exists
        f.unlink(missing_ok=True)
    meta["state"] = "done"
    _write(d, meta)
    return Rendered(status="done", size=out.stat().st_size, format=meta["format"])


@router.get("/jobs/{job_id}/download")
async def download(job_id: str, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    d = _job_dir(user, job_id)
    meta = _read(d)
    if meta.get("reel"):
        reel = meta["reel"]
        await _require_reel_revision(db, user, reel["draft_id"], reel["revision"])
    out = d / f"out.{meta['format']}"
    if meta["state"] != "done" or not out.is_file():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The video is not ready yet.")
    return FileResponse(out, media_type="video/mp4" if meta["format"] == "mp4" else "image/gif", filename=f"carousel.{meta['format']}")


@router.delete("/jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_job(job_id: str, user: User = Depends(current_user)):
    d = _job_dir(user, job_id)
    if _read(d).get("reel"):
        task = _alpha_tasks.get(str(d))
        if task and not task.done():
            task.cancel()
        async with _alpha_lock(d):
            shutil.rmtree(d, ignore_errors=True)
        return
    shutil.rmtree(d, ignore_errors=True)
