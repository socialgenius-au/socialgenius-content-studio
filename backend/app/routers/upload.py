import mimetypes
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db, AsyncSessionLocal
from app.deps import current_user
from app.models.asset import Asset
from app.models.user import User
from app.schemas.asset import AssetResponse
from app.services.media_storage import stage_uploaded_asset

router = APIRouter()

_MIME_TO_TYPE: dict[str, str] = {}
for _t, _prefixes in {"video": ["video/"], "audio": ["audio/"], "image": ["image/"], "document": ["application/pdf"]}.items():
    for _p in _prefixes:
        _MIME_TO_TYPE[_p] = _t


def _classify(mime: str) -> str:
    for prefix, ftype in _MIME_TO_TYPE.items():
        if mime.startswith(prefix) or mime == prefix:
            return ftype
    return "other"


async def _generate_thumbnail_bg(file_path: str, job_id: int | None, user_id: int) -> None:
    """Background task: generate a thumbnail for a video and store it as an Asset."""
    try:
        from app.services import ffmpeg_svc
        thumb_path = await ffmpeg_svc.extract_thumbnail(file_path, user_id)

        async with AsyncSessionLocal() as db:
            thumb = Asset(
                job_id=job_id,
                user_id=user_id,
                original_filename=f"thumbnail_{Path(file_path).stem}.jpg",
                stored_filename=thumb_path.name,
                file_path=str(thumb_path),
                file_type="thumbnail",
                mime_type="image/jpeg",
                file_size=thumb_path.stat().st_size,
            )
            db.add(thumb)
            await db.commit()
    except Exception:
        pass  # thumbnail generation is best-effort


@router.post("/", response_model=AssetResponse)
async def upload_file(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    job_id: int | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    ext = Path(file.filename or "").suffix.lstrip(".").lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"File type .{ext} is not allowed",
        )

    content = await file.read()
    size = len(content)

    if size > settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="File exceeds size limit")

    mime = file.content_type or mimetypes.guess_type(file.filename or "")[0] or "application/octet-stream"
    file_type = _classify(mime)
    # Collection imports use the same storage/Asset Library primitive but
    # commit all their templates and assets together.
    asset = await stage_uploaded_asset(db, user.id, file.filename or f"upload.{ext}", content, mime, file_type, job_id=job_id)
    await db.commit()
    await db.refresh(asset)
    file_path = asset.file_path

    # Auto-generate thumbnail for video uploads
    if file_type == "video":
        background_tasks.add_task(_generate_thumbnail_bg, str(file_path), job_id, user.id)

    return asset
