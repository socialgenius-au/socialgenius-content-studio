"""Reusable carousel templates and branded layouts.

  GET    /carousel-templates/            your templates (summaries)
  POST   /carousel-templates/            save a carousel (or some slides) as a template
  GET    /carousel-templates/{id}        open
  PUT    /carousel-templates/{id}        rename / edit
  DELETE /carousel-templates/{id}
  POST   /carousel-templates/{id}/duplicate

A template is a complete PostDocument validated exactly like a carousel (so it can hold anything a carousel can: images from the user's own library, groups, masks, brand tokens, animation
settings). Applying one is done by the editor, which COPIES it with fresh ids; nothing here changes when a template is used. Every query is scoped to the signed-in user.
"""
from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException, Response, Query, status
from sqlalchemy import select, case, or_, and_, func, text, cast, String
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import current_user
from app.models.brand_kit import BrandKit
from app.models.asset import Asset
from app.models.carousel_template import CarouselTemplate
from app.models.creative_collection import CreativeCollection
from app.models.user import User
from app.routers.carousels import BodyLimitedRoute
from app.schemas.carousel_assets import TemplateCreate, TemplateFull, TemplateSummary, TemplateUpdate
from app.services.carousel_validation import CarouselValidationError, check_asset_ownership, extract_metadata, validate_document
from app.services.media_access import create_media_token, rewrite_media_urls, DRAFT_MEDIA

router = APIRouter(route_class=BodyLimitedRoute)


def _invalid(exc: CarouselValidationError) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail={"code": "invalid_document", "errors": exc.errors[:20]})


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")


def _staff_emails() -> set[str]:
    return {v.strip().lower() for v in os.getenv("SG_SHARED_TEMPLATE_STAFF_EMAILS", "").split(",") if v.strip()}


def _visible(user: User):
    # Ordinary shared templates retain their existing staff-only scope.
    # Only explicitly published professional collection versions are visible
    # to customers; draft/archived masters use the admin management endpoint.
    ordinary = CarouselTemplate.user_id == user.id
    if user.email.lower() in _staff_emails():
        ordinary = or_(ordinary, CarouselTemplate.workspace_id == "social-genius")
    published = CarouselTemplate.creative_collection_id.in_(select(CreativeCollection.id).where(CreativeCollection.status == "published"))
    return or_(and_(CarouselTemplate.creative_collection_id.is_(None), ordinary), published)


async def _owned(db: AsyncSession, user: User, template_id: int) -> CarouselTemplate:
    row = (await db.execute(select(CarouselTemplate).where(CarouselTemplate.id == template_id, CarouselTemplate.user_id == user.id))).scalar_one_or_none()
    if row is None:
        raise _not_found()
    return row


async def _kit_must_be_mine(db: AsyncSession, user: User, kit_id: int | None) -> None:
    if kit_id is None:
        return
    if (await db.execute(select(BrandKit.id).where(BrandKit.id == kit_id, BrandKit.user_id == user.id))).scalar_one_or_none() is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail={"code": "invalid_kit", "errors": ["brand_kit_id: not one of your Brand Kits"]})


def _present(row: CarouselTemplate, user: User) -> TemplateFull:
    token, _ttl = create_media_token(user.id)
    return TemplateFull(**TemplateSummary.model_validate(row).model_dump(), document=rewrite_media_urls(row.template_json, user.id, token))


def _apply(row: CarouselTemplate, doc: dict) -> None:
    meta = extract_metadata(doc)
    row.slide_count, row.platform_key, row.format_key = meta["slide_count"], meta["platform_key"], meta["format_key"]
    row.template_json = doc


@router.get("/", response_model=list[TemplateSummary])
async def list_templates(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
    offset: int = Query(0, ge=0),
    limit: int | None = Query(None, ge=1, le=500),
    q: str | None = Query(None, max_length=120),
    related: str | None = Query(None, max_length=240),
    library: str | None = Query(None, pattern="^(all|personal|professional)$"),
    profession: str | None = Query(None, max_length=120),
    industry: str | None = Query(None, max_length=120),
    purpose: str | None = Query(None, max_length=80),
    style: str | None = Query(None, max_length=120),
    collection: str | None = Query(None, max_length=120),
    prefer: str | None = Query(None, max_length=120),
    single_page: bool = False,
):
    stmt = select(CarouselTemplate).where(_visible(user))
    if library == "professional":
        stmt = stmt.where(CarouselTemplate.creative_collection_id.is_not(None))
    elif library == "personal":
        stmt = stmt.where(CarouselTemplate.creative_collection_id.is_(None))
    def meta(key):
        return CarouselTemplate.professional[key].as_string()
    if single_page:
        stmt=stmt.where(CarouselTemplate.slide_count==1)
    if q and q.strip():
        term = q.strip()
        stmt = stmt.where(CarouselTemplate.name.icontains(term, autoescape=True) | CarouselTemplate.description.icontains(term, autoescape=True) | meta("search_text").icontains(term, autoescape=True))
    for val,key in ((profession,"professions"),(industry,"industry"),(style,"creative_style"),(collection,"collection_name")):
        if val and val.strip():
            field=cast(CarouselTemplate.professional[key],String) if key=="professions" else meta(key)
            stmt=stmt.where(field.icontains(val.strip(),autoescape=True))
    if purpose:
        stmt=stmt.where(or_(meta("primary_purpose")==purpose,cast(CarouselTemplate.professional["supporting_purposes"],String).icontains(purpose,autoescape=True)))
    if prefer and prefer.strip():
        term=prefer.strip()
        stmt=stmt.order_by(case((or_(meta("industry").icontains(term,autoescape=True),cast(CarouselTemplate.professional["professions"],String).icontains(term,autoescape=True)),1),else_=0).desc())
    if related and related.strip():
        terms = list(dict.fromkeys(t.strip().lower() for t in related.split(",") if t.strip()))[:12]
        if terms:
            matches = [CarouselTemplate.description.icontains(t, autoescape=True) | CarouselTemplate.name.icontains(t, autoescape=True) for t in terms]
            score = sum((case((match, 1), else_=0) for match in matches))
            stmt = stmt.where(or_(*matches)).order_by(score.desc())
    stmt = stmt.order_by(CarouselTemplate.updated_at.desc(), CarouselTemplate.id.desc()).offset(offset)
    if limit is not None:
        stmt = stmt.limit(limit)
    return (await db.execute(stmt)).scalars().all()


async def _name_matches(db: AsyncSession, user: User, name: str, exclude: int | None = None):
    # Serialize name-changing operations in PostgreSQL, including shared-library writes.
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(73409261)"))
    normalized = " ".join(name.split()).casefold()
    rows = (await db.execute(select(CarouselTemplate).where(_visible(user)))).scalars().all()
    return [r for r in rows if r.id != exclude and " ".join(r.name.split()).casefold() == normalized]


def _name_conflict(rows, user):
    raise HTTPException(status_code=409, detail={"code": "template_name_exists", "matches": [
        {"id": r.id, "name": r.name, "replaceable": r.user_id == user.id and r.creative_collection_id is None and not r.workspace_id and not r.description.startswith("[SG_SHARED_MASTER] ")}
        for r in rows
    ]})


@router.post("/", response_model=TemplateFull, status_code=status.HTTP_201_CREATED)
async def create_template(body: TemplateCreate, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    matches = await _name_matches(db, user, body.name)
    if matches:
        _name_conflict(matches, user)
    await _kit_must_be_mine(db, user, body.brand_kit_id)
    try:
        doc, assets = validate_document(body.document)
        await check_asset_ownership(db, user.id, assets)
    except CarouselValidationError as exc:
        raise _invalid(exc)
    if body.shared or body.description.startswith("[SG_SHARED_MASTER] "):
        if user.email.lower() not in _staff_emails() or body.brand_kit_id is not None:
            raise HTTPException(status_code=422, detail="Shared masters require authorised staff and no private brand kit references")
        # Reject embedded URLs and brand references until shared media permissions exist.
        import json
        raw = json.dumps(doc).lower()
        if any(v in raw for v in ('brandlogo', 'brandmark', 'data:')):
            raise HTTPException(status_code=422, detail="Shared masters cannot contain private brand references")
        if assets:
            if (await db.execute(select(Asset.id).where(Asset.id.in_(assets), Asset.shared_workspace == DRAFT_MEDIA).limit(1))).scalar_one_or_none() is not None:
                raise HTTPException(status_code=422, detail="Publish the professional collection before sharing its draft media")
            from sqlalchemy import update
            await db.execute(update(Asset).where(Asset.id.in_(assets), Asset.user_id == user.id, Asset.professional_meta.is_(None)).values(shared_workspace="social-genius"))
    row = CarouselTemplate(user_id=user.id, workspace_id="social-genius" if body.shared or body.description.startswith("[SG_SHARED_MASTER] ") else None, created_by=user.username, modified_by=user.username, name=body.name.strip(), description=body.description.strip(), kind=body.kind, brand_kit_id=body.brand_kit_id, template_json=doc)
    _apply(row, doc)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.get("/{template_id}", response_model=TemplateFull)
async def get_template(template_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = (await db.execute(select(CarouselTemplate).where(CarouselTemplate.id == template_id, _visible(user)))).scalar_one_or_none()
    if row is None:
        raise _not_found()
    return _present(row, user)


@router.put("/{template_id}", response_model=TemplateFull)
async def update_template(template_id: int, body: TemplateUpdate, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = await _owned(db, user, template_id)
    if row.creative_collection_id is not None or row.workspace_id or row.description.startswith("[SG_SHARED_MASTER] ") or (body.description or "").startswith("[SG_SHARED_MASTER] "):
        raise HTTPException(status_code=422, detail="Save a new shared master instead of editing a published master")
    await _kit_must_be_mine(db, user, body.brand_kit_id)
    if body.name is not None and " ".join(body.name.split()).casefold() != " ".join(row.name.split()).casefold():
        matches = await _name_matches(db, user, body.name, row.id)
        if matches:
            _name_conflict(matches, user)
    if body.document is not None:
        try:
            doc, assets = validate_document(body.document)
            await check_asset_ownership(db, user.id, assets)
        except CarouselValidationError as exc:
            raise _invalid(exc)
        _apply(row, doc)
    if body.name is not None:
        row.name = body.name.strip()
    if body.description is not None:
        row.description = body.description.strip()
    if body.brand_kit_id is not None:
        row.brand_kit_id = body.brand_kit_id
    row.modified_by = user.username
    row.version += 1
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.post("/{template_id}/duplicate", response_model=TemplateFull, status_code=status.HTTP_201_CREATED)
async def duplicate_template(template_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    src = (await db.execute(select(CarouselTemplate).where(CarouselTemplate.id == template_id, _visible(user)))).scalar_one_or_none()
    if src is None:
        raise _not_found()
    copy_name = f"{src.name[:113]} (copy)"
    counter = 2
    while await _name_matches(db, user, copy_name):
        suffix = f" (copy {counter})"
        copy_name = src.name[:120-len(suffix)] + suffix
        counter += 1
    row = CarouselTemplate(user_id=user.id, created_by=user.username, modified_by=user.username, name=copy_name, description=src.description, kind=src.kind, brand_kit_id=src.brand_kit_id, template_json=src.template_json)
    _apply(row, src.template_json)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _present(row, user)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(template_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = await _owned(db, user, template_id)
    if row.creative_collection_id is not None:
        raise HTTPException(status_code=409, detail="Archive a professional collection through its administration interface; masters cannot be deleted")
    await db.delete(row)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
