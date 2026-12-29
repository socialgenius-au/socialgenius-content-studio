"""Brand Kits for the Carousel Creator: reusable, account-owned sets of brand names, colours, logos, custom fonts and brand assets.

  GET    /brand-kits/                 your kits (summaries)
  POST   /brand-kits/                 create
  GET    /brand-kits/{id}             open (media URLs carry a fresh short-lived token)
  PUT    /brand-kits/{id}             replace
  DELETE /brand-kits/{id}
  POST   /brand-kits/{id}/duplicate
  POST   /brand-kits/fonts            upload a font file into the existing media storage (validated by extension and by the file's own bytes)

Pictures and fonts are never stored in the kit: it references the user's own assets, which are checked (ownership AND kind) on every save. Every query is scoped to the signed-in
user, so another user's kit is indistinguishable from one that does not exist (404).
"""
from __future__ import annotations

import uuid
from pathlib import Path

import aiofiles
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.models.asset import Asset
from app.models.brand_kit import BrandKit
from app.models.user import User
from app.schemas.carousel_assets import BrandKitBody, BrandKitFull, BrandKitSummary, FontUploaded
from app.services.brand_kit_validation import (
    MAX_FONT_BYTES, MAX_KITS_PER_USER, BrandKitValidationError, check_font_file, check_kit_assets, validate_kit,
)
from app.services.media_access import create_media_token, rewrite_media_urls
from app.services.saas_access import native_scope, delegated_scope, media_actor
from app.services.saas import enforce_brand_limit, audit, lock_subscription, is_live, fail, has_managed_seat
from app.services.client_workspace import catalogue, platform_owner, legacy_target, STAFF_ROLES
from app.models.client_workspace import ClientWorkspaceGrant
from app.models.saas import SaaSEnrollment
from pydantic import BaseModel, ConfigDict

router = APIRouter()


def _invalid(exc: BrandKitValidationError) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail={"code": "invalid_kit", "errors": exc.errors[:20]})


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Brand Kit not found")


def _summary(row: BrandKit) -> BrandKitSummary:
    kit = row.kit_json or {}
    return BrandKitSummary(id=row.id, name=row.name, primary=(kit.get("colors") or {}).get("primary"), logo_count=len(kit.get("logos") or []), font_count=len(kit.get("fonts") or []), updated_at=row.updated_at)


def _present(row: BrandKit, user: User) -> BrandKitFull:
    token, _ttl = create_media_token(user.id)
    return BrandKitFull(id=row.id, name=row.name, kit=rewrite_media_urls(row.kit_json, user.id, token), created_at=row.created_at, updated_at=row.updated_at)


async def _owned(db: AsyncSession, user: User, kit_id: int) -> BrandKit:
    row = (await db.execute(select(BrandKit).where(BrandKit.id == kit_id, BrandKit.user_id == user.id))).scalar_one_or_none()
    if row is None:
        raise _not_found()
    return row


async def _count(db: AsyncSession, user: User) -> int:
    return (await db.execute(select(func.count()).select_from(BrandKit).where(BrandKit.user_id == user.id))).scalar_one()



class GrantBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    manage_brand: bool = False
    edit_projects: bool = False
    active: bool = True


def _owner_only(user):
    if not platform_owner(user):
        raise HTTPException(403, "Platform owner access required")


@router.get("/workspaces")
async def workspaces(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return await catalogue(db,user)


@router.get("/workspace-grants")
async def workspace_grants(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    _owner_only(user)
    accounts = (await db.scalars(select(User).where(User.is_active.is_(True), User.role.in_(STAFF_ROLES), ~User.id.in_(select(SaaSEnrollment.user_id))).order_by(User.username))).all()
    grants = (await db.scalars(select(ClientWorkspaceGrant))).all()
    return {"staff":[{"id":u.id,"name":u.username} for u in accounts if u.id != user.id],
            "grants":[{"actor_id":g.actor_id,"owner_id":g.owner_id,"manage_brand":g.manage_brand,"edit_projects":g.edit_projects,"active":g.active} for g in grants]}


@router.put("/workspace-grants/{actor_id}/{owner_id}")
async def set_grant(actor_id: int, owner_id: int, body: GrantBody, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    _owner_only(user)
    staff = await db.get(User, actor_id)
    if not staff or not staff.is_active or staff.role not in STAFF_ROLES or actor_id in (user.id,owner_id) or await has_managed_seat(db,actor_id):
        raise HTTPException(404, "Eligible staff account not found")
    await legacy_target(db, owner_id)
    row = await db.get(ClientWorkspaceGrant,(actor_id,owner_id),with_for_update=True)
    if row is None:
        row = ClientWorkspaceGrant(actor_id=actor_id,owner_id=owner_id,changed_by=user.id)
        db.add(row)
    row.manage_brand=body.manage_brand
    row.edit_projects=body.edit_projects
    row.active=body.active
    row.changed_by=user.id
    audit(db,user.id,None,"workspace.grant",str(owner_id),staff_id=actor_id,**body.model_dump())
    await db.commit()
    return {"actor_id":actor_id,"owner_id":owner_id,**body.model_dump()}


async def _creation_limit(db, user):
    if sc:=native_scope(user.id):
        await enforce_brand_limit(db,sc)
    elif (sc:=delegated_scope.get()) and sc.managed_workspace:
        sub,plan=await lock_subscription(db,sc.managed_workspace.subscription_id)
        if not is_live(sub,plan) or not plan.config.get("features",{}).get("brand_kit",False):
            fail("brand_kit_disabled","Brand Kit creation is unavailable.",403)
        limit=plan.config.get("brand_kit_limit")
        if limit is not None and await _count(db,user)>=limit:
            fail("brand_kit_limit","Brand Kit limit reached.")
    if await _count(db,user)>=MAX_KITS_PER_USER:
        fail("limit",f"You can keep up to {MAX_KITS_PER_USER} Brand Kits.")


def _audit(db,user,action,kit_id):
    scope=media_actor.get()
    if scope and scope[1]==user.id:
        audit(db,scope[0],None,"brand_kit."+action,str(kit_id),owner_id=user.id)

@router.get("/", response_model=list[BrandKitSummary])
async def list_kits(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    rows = (await db.execute(select(BrandKit).where(BrandKit.user_id == user.id).order_by(BrandKit.updated_at.desc()).limit(MAX_KITS_PER_USER))).scalars().all()
    return [_summary(r) for r in rows]


@router.post("/fonts", response_model=FontUploaded, status_code=status.HTTP_201_CREATED)
async def upload_font(file: UploadFile = File(...), db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    content = await file.read(MAX_FONT_BYTES + 1)
    try:
        ext, mime = check_font_file(file.filename or "", content)
    except BrandKitValidationError as exc:
        raise _invalid(exc)
    user_dir = Path(settings.UPLOAD_DIR) / str(user.id)
    user_dir.mkdir(parents=True, exist_ok=True)
    stored = f"{uuid.uuid4().hex}.{ext}"
    path = user_dir / stored
    async with aiofiles.open(path, "wb") as f:
        await f.write(content)
    asset = Asset(user_id=user.id, original_filename=(file.filename or stored)[:512], stored_filename=stored, file_path=str(path), file_type="font", mime_type=mime, file_size=len(content))
    db.add(asset)
    await db.commit()
    await db.refresh(asset)
    token, _ttl = create_media_token(user.id)
    guess = Path(file.filename or "Custom font").stem.replace("_", " ").replace("-", " ").strip()[:60] or "Custom font"
    return FontUploaded(asset_id=asset.id, url=f"/uploads/{user.id}/{stored}?mt={token}", filename=asset.original_filename, family_guess=guess, mime_type=mime, size=len(content))


@router.post("/", response_model=BrandKitFull, status_code=status.HTTP_201_CREATED)
async def create_kit(body: BrandKitBody, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    await _creation_limit(db,user)
    try:
        kit, images, fonts = validate_kit(body.kit, user.id)
        await check_kit_assets(db, user.id, images, fonts)
    except BrandKitValidationError as exc:
        raise _invalid(exc)
    row = BrandKit(user_id=user.id, name=body.name.strip(), kit_json=kit)
    db.add(row)
    await db.flush()
    _audit(db,user,"created",row.id)
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.get("/{kit_id}", response_model=BrandKitFull)
async def get_kit(kit_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return _present(await _owned(db, user, kit_id), user)


@router.put("/{kit_id}", response_model=BrandKitFull)
async def update_kit(kit_id: int, body: BrandKitBody, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = await _owned(db, user, kit_id)
    try:
        kit, images, fonts = validate_kit(body.kit, user.id)
        await check_kit_assets(db, user.id, images, fonts)
    except BrandKitValidationError as exc:
        raise _invalid(exc)
    row.name = body.name.strip()
    row.kit_json = kit
    _audit(db,user,"updated",kit_id)
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.post("/{kit_id}/duplicate", response_model=BrandKitFull, status_code=status.HTTP_201_CREATED)
async def duplicate_kit(kit_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    src = await _owned(db, user, kit_id)
    await _creation_limit(db,user)
    row = BrandKit(user_id=user.id, name=f"{src.name} (copy)"[:200], kit_json=src.kit_json)
    db.add(row)
    await db.flush()
    _audit(db,user,"created",row.id)
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.delete("/{kit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_kit(kit_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = await _owned(db, user, kit_id)
    _audit(db,user,"deleted",kit_id)
    await db.delete(row)                       # the kit only REFERENCES uploaded files; they stay in the media library
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
