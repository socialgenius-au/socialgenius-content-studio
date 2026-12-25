"""Global asset management — list, download individual files, and bulk ZIP export."""
import io
import asyncio
import json
import zipfile
from pathlib import Path

from app.services.ffmpeg_svc import _has_audio_stream

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel

from app.database import get_db
from app.deps import current_user
from app.models.asset import Asset
from app.models.user import User
from app.schemas.asset import AssetResponse
from app.services.media_storage import asset_file_present
from app.services.image_enhancement import enhance_image, remove_flat_background, remove_complex_background, ImageProcessingError

router = APIRouter()


@router.get("/", response_model=list[AssetResponse])
async def list_assets(
    file_type: str | None = Query(None, description="Filter by file_type (video, audio, image, document, thumbnail)"),
    job_id: int | None = Query(None, description="Filter to a specific job"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    q = select(Asset).where(Asset.user_id == user.id)
    if file_type:
        q = q.where(Asset.file_type == file_type)
    if job_id is not None:
        q = q.where(Asset.job_id == job_id)
    result = await db.execute(q.order_by(Asset.created_at.desc()))
    return result.scalars().all()


@router.get("/integrity")
async def media_integrity(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    """Read-only: which of YOUR assets have a database record but no file on disk. Nothing is deleted, replaced or recreated; the person re-uploads."""
    rows = (await db.execute(select(Asset).where(Asset.user_id == user.id).order_by(Asset.created_at.desc()))).scalars().all()
    missing = [
        {"id": a.id, "original_filename": a.original_filename, "file_type": a.file_type, "created_at": a.created_at}
        for a in rows if not asset_file_present(a.file_path)
    ]
    return {"total": len(rows), "available": len(rows) - len(missing), "missing_count": len(missing), "missing": missing}


@router.post("/analyse-static-creative")
async def analyse_static_creative_upload(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
):
    """Owner-authenticated, temporary local analysis. No persistent asset or provider call."""
    from app.services.static_creative import MAX_BYTES, StaticCreativeError, analyse_static_creative
    try:
        content = await file.read(MAX_BYTES + 1)
        return await analyse_static_creative(content)
    except StaticCreativeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        await file.close()


@router.post("/prepare-static-layers")
async def prepare_static_layers_upload(
    file: UploadFile = File(...),
    options: str = Form(...),
    user: User = Depends(current_user),
):
    """Reviewed text removal and alpha separation, never persisted by this endpoint."""
    from app.services.static_creative import MAX_BYTES, StaticCreativeError, analysis_slot
    from app.services.static_layers import prepare_static_layers
    try:
        if len(options) > 24_000:
            raise StaticCreativeError("Too many reconstruction options.")
        try:
            parsed = json.loads(options)
        except ValueError as exc:
            raise StaticCreativeError("Invalid reviewed reconstruction options.") from exc
        content = await file.read(MAX_BYTES + 1)
        if analysis_slot.locked():
            raise StaticCreativeError("Another static analysis is running. Retry shortly.")
        async with analysis_slot:
            # A cancelled HTTP request does not permit a second heavy worker
            # to run concurrently while its thread is still processing.
            work = asyncio.create_task(asyncio.to_thread(prepare_static_layers, content, parsed))
            try:
                output = await asyncio.shield(work)
            except asyncio.CancelledError:
                await asyncio.gather(work, return_exceptions=True)
                raise
        return StreamingResponse(io.BytesIO(output), media_type="image/png", headers={"Cache-Control":"no-store"})
    except StaticCreativeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        await file.close()


@router.post("/separate-static-artwork")
async def separate_static_artwork_upload(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
):
    """Temporary, local foreground extraction. Uses existing image enhancement."""
    from app.services.static_creative import MAX_BYTES, StaticCreativeError, separate_static_artwork
    try:
        content = await file.read(MAX_BYTES + 1)
        output = await separate_static_artwork(content)
        return StreamingResponse(io.BytesIO(output), media_type="image/png", headers={"Cache-Control": "no-store"})
    except StaticCreativeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        await file.close()


@router.get("/{asset_id}/audio-stream")
async def asset_audio_stream(
    asset_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    """Probe the stored source server-side; browser captureStream cannot reliably detect audio."""
    result = await db.execute(select(Asset).where(Asset.id == asset_id, Asset.user_id == user.id))
    asset = result.scalar_one_or_none()
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    if asset.file_type != "video":
        raise HTTPException(status_code=422, detail="Audio stream probe requires a video asset")
    if not Path(asset.file_path).is_file():
        raise HTTPException(status_code=410, detail="Video file is missing")
    try:
        return {"has_audio": await _has_audio_stream(asset.file_path)}
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Audio stream probe unavailable") from exc


@router.get("/{asset_id}/download")
async def download_asset(
    asset_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    result = await db.execute(select(Asset).where(Asset.id == asset_id, Asset.user_id == user.id))
    asset = result.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    if not Path(asset.file_path).exists():
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="File no longer exists on disk")
    return FileResponse(
        path=asset.file_path,
        filename=asset.original_filename,
        media_type=asset.mime_type,
    )


@router.post("/{asset_id}/auto-enhance")
async def auto_enhance_asset(
    asset_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    """Return a new enhanced PNG download; do not overwrite the original asset.

    Only the authenticated asset owner can access this endpoint. This is a
    deterministic image operation with no AI provider or paid API calls.
    """
    result = await db.execute(select(Asset).where(
        Asset.id == asset_id, Asset.user_id == user.id
    ))
    asset = result.scalar_one_or_none()
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    if asset.file_type != "image":
        raise HTTPException(status_code=422, detail="Auto Enhance requires an image asset")
    path = Path(asset.file_path)
    if not path.is_file():
        raise HTTPException(status_code=410, detail="Original image file is missing")
    if path.stat().st_size > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB")
    try:
        enhanced = enhance_image(path.read_bytes())
    except ImageProcessingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return StreamingResponse(
        io.BytesIO(enhanced), media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="enhanced-{asset_id}.png"',
                 "Cache-Control": "no-store"},
    )


@router.post("/{asset_id}/remove-flat-background")
async def remove_flat_background_asset(
    asset_id: int,
    tolerance: int = Query(24, ge=0, le=80),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    """Free flat-colour removal only; not AI subject segmentation. Original is unchanged."""
    row = await db.execute(select(Asset).where(
        Asset.id == asset_id, Asset.user_id == user.id
    ))
    asset = row.scalar_one_or_none()
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    if asset.file_type != "image":
        raise HTTPException(status_code=422, detail="Background removal requires an image")
    path = Path(asset.file_path)
    if not path.is_file():
        raise HTTPException(status_code=410, detail="Original image is missing")
    if path.stat().st_size > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB")
    try:
        output = remove_flat_background(path.read_bytes(), tolerance=tolerance)
    except ImageProcessingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return StreamingResponse(
        io.BytesIO(output), media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="no-background-{asset_id}.png"',
                 "Cache-Control": "no-store"},
    )


@router.post("/{asset_id}/remove-complex-background")
async def remove_complex_background_asset(
    asset_id: int,
    margin_percent: int = Query(8, ge=3, le=25),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    """Offline approximate GrabCut foreground extraction. Original stays unchanged."""
    row = await db.execute(select(Asset).where(
        Asset.id == asset_id, Asset.user_id == user.id
    ))
    asset = row.scalar_one_or_none()
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    if asset.file_type != "image":
        raise HTTPException(status_code=422, detail="Background removal requires an image")
    path = Path(asset.file_path)
    if not path.is_file():
        raise HTTPException(status_code=410, detail="Original image is missing")
    if path.stat().st_size > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB")
    try:
        output = remove_complex_background(path.read_bytes(), margin_percent=margin_percent)
    except ImageProcessingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return StreamingResponse(
        io.BytesIO(output), media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="foreground-{asset_id}.png"',
                 "Cache-Control": "no-store"},
    )


@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_asset(
    asset_id: int,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    result = await db.execute(select(Asset).where(Asset.id == asset_id, Asset.user_id == user.id))
    asset = result.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    if asset.shared_workspace:
        raise HTTPException(status_code=409, detail="Shared creative assets are protected from deletion.")

    try:
        Path(asset.file_path).unlink(missing_ok=True)
    except OSError:
        pass

    await db.delete(asset)
    await db.commit()


class ZipRequest(BaseModel):
    asset_ids: list[int]


@router.post("/zip")
async def zip_assets(
    body: ZipRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    if not body.asset_ids:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="No asset IDs provided")
    if len(body.asset_ids) > 100:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Maximum 100 assets per ZIP")

    result = await db.execute(
        select(Asset).where(Asset.id.in_(body.asset_ids), Asset.user_id == user.id)
    )
    assets = result.scalars().all()

    if not assets:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No matching assets found")

    buf = io.BytesIO()
    seen_names: dict[str, int] = {}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for asset in assets:
            p = Path(asset.file_path)
            if not p.exists():
                continue
            # Deduplicate filenames inside the archive
            name = asset.original_filename
            if name in seen_names:
                seen_names[name] += 1
                stem, ext = Path(name).stem, Path(name).suffix
                name = f"{stem}_{seen_names[name]}{ext}"
            else:
                seen_names[name] = 0
            zf.write(str(p), name)

    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=socialgenius-assets.zip"},
    )
