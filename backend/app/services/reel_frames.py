"""Bounded alpha sequence for the existing temporary carousel frame job.

PNG is browser-native, lossless and supports per-pixel alpha. A zero-length
record repeats the preceding frame in a Reel job only; stored as a hardlink,
not a second image. Never accepts a client filesystem path.
"""
from io import BytesIO
from pathlib import Path
import math
import os
import struct
from PIL import Image

MAX_ALPHA_BATCH = 8 * 1024 * 1024
MAX_ALPHA_BATCH_FRAMES = 180
MAX_ALPHA_FRAME = 4 * 1024 * 1024
MAX_ALPHA_JOB = 1_500_000_000
ALPHA_FPS = 30


class ReelFrameError(ValueError):
    def __init__(self, message, status=422):
        super().__init__(message)
        self.status = status


def verify_png(data: bytes, width: int, height: int):
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ReelFrameError("A Reel frame must be a PNG image.")
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format != "PNG" or image.size != (width, height) or image.mode not in ("RGB", "RGBA") or getattr(image, "is_animated", False):
                raise ReelFrameError("A Reel frame must be a single RGB/RGBA PNG at the exact job canvas size.")
            image.verify()
    except ReelFrameError:
        raise
    except Exception as exc:
        raise ReelFrameError("A Reel frame is corrupt.") from exc


def accept_alpha_batch(directory: Path, meta: dict, data: bytes, start: int) -> int:
    if meta["state"] != "receiving" or start != meta["next"]:
        raise ReelFrameError("The Reel frame batch is out of order or the job is no longer receiving.", 409)
    if not data or len(data) > MAX_ALPHA_BATCH:
        raise ReelFrameError("Send a smaller, non-empty Reel frame batch.", 413)
    pos, n, total = 0, start, meta["bytes"]
    pending = []
    while pos < len(data):
        if pos + 4 > len(data):
            raise ReelFrameError("Truncated Reel frame length.")
        length, = struct.unpack_from(">I", data, pos)
        pos += 4
        if length > MAX_ALPHA_FRAME or pos + length > len(data):
            raise ReelFrameError("A Reel frame exceeds the existing frame size limit.", 413)
        if n >= meta["frames"] or len(pending) >= MAX_ALPHA_BATCH_FRAMES:
            raise ReelFrameError("Too many Reel frames in the batch.")
        if not length:
            if n == 0:
                raise ReelFrameError("The first frame cannot repeat a previous frame.")
            frame = None
        else:
            frame = data[pos:pos + length]
            verify_png(frame, meta["width"], meta["height"])
        pos += length
        total += length
        if total > MAX_ALPHA_JOB:
            raise ReelFrameError("The Reel exceeds the existing temporary job limit.", 413)
        pending.append((n, frame))
        n += 1
    written = []
    try:
        for idx, frame in pending:
            p = directory / f"frame_{idx:06d}.png"
            if p.exists():
                raise ReelFrameError("A Reel frame already exists.", 409)
            if frame is None:
                os.link(directory / f"frame_{idx-1:06d}.png", p)
            else:
                # exclusive write; rollback even if out of temporary disk
                written.append(p)
                with p.open("xb") as f:
                    f.write(frame)
                continue
            written.append(p)
    except BaseException:
        for p in written:
            p.unlink(missing_ok=True)
        raise
    meta["bytes"], meta["next"] = total, n
    return len(pending)


def validate_project_timing(project: dict, frames: int):
    duration = frames / ALPHA_FPS
    sequences = ("video_clips", "additional_video_clips", "text_overlays", "shapes",
                 "lower_thirds", "media_overlays", "subtitles", "audio_tracks")
    if sum(len(project.get(key, [])) for key in sequences) > 100:
        raise ReelFrameError("Use no more than 100 timeline layers per Reel export.")
    if any(project.get(key) for key in ("shapes", "lower_thirds", "subtitles")):
        raise ReelFrameError("Use the editable native scene or V3 text lane for these Reel overlays.")
    for key in sequences:
        for item in project.get(key, []):
            start, end = item["start_time"], item["end_time"]
            if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end <= duration + 1e-6):
                raise ReelFrameError("Timeline layer timing exceeds the saved Reel render duration.")
            for k, v in item.items():
                if isinstance(v, float) and (not math.isfinite(v) or abs(v) > 1_000_000):
                    raise ReelFrameError("Invalid numeric timeline property.")
            for field in ("width", "height", "insert_width", "insert_height", "width_pct"):
                v = item.get(field)
                if v is not None and not 0 < v <= 100:
                    raise ReelFrameError("Invalid overlay dimensions.")
            if key == "text_overlays":
                if len(item.get("text", "")) > 4000 or not 1 <= item.get("font_size", 42) <= 512:
                    raise ReelFrameError("Invalid text overlay size.")
                for field in ("stroke_width", "shadow_blur", "bg_padding", "bg_padding_x", "bg_border_width", "bg_border_radius"):
                    v = item.get(field)
                    if v is not None and not 0 <= v <= 256:
                        raise ReelFrameError("Invalid text decoration dimensions.")
            if item.get("trim_in", 0) < 0 or not 0 <= item.get("volume", 1) <= 2 or not 0.1 <= item.get("speed", 1) <= 4:
                raise ReelFrameError("Invalid trim, volume or speed.")
