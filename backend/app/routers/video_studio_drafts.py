import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db
from app.deps import current_user
from app.models.user import User
from app.models.video_studio_draft import VideoStudioDraft
from app.models.asset import Asset
from app.models.brand_kit import BrandKit
from app.models.carousel_document import CarouselDocument
from app.models.reference_video import ReferenceVideo, ReferenceReconstructionHandoff
from app.services.master_positioning import resolve_positioning, POSITIONING_RULE
from app.services.reel_master import (
    STRATEGY_ID, ReelError, approved_calendar_context, available_calendar_reel_topics, brand_snapshot, initial_draft,
    link_calendar_master, validate_native_draft, validate_reel_design, validate_saved_takes,
)
from app.services.media_access import create_media_token, rewrite_media_urls, strip_media_tokens
from app.services.client_workspace import check_brand_references, check_workspace_media
from app.services.saas_access import native_scope
from app.services.saas import record_native_creation, digest, fail
from app.schemas.video_studio_draft import (
    VideoStudioDraftCreate, VideoStudioDraftUpdate, VideoStudioDraftSummary, VideoStudioDraftResponse, ReelMasterCreate, ReelReviewAction,
)

router = APIRouter()


def _present(draft: VideoStudioDraft, user: User) -> VideoStudioDraftResponse:
    """The draft as its OWNER sees it: media URLs carry a fresh short-lived token. Nothing is written back."""
    token, _ttl = create_media_token(user.id)
    resp = VideoStudioDraftResponse.model_validate(draft)
    return resp.model_copy(update={"project_json": rewrite_media_urls(draft.project_json, user.id, token)})


# Step 7.9: "My Drafts" list — summary only (see schema comment for why project_json is
# omitted here), newest-saved first so the draft someone just saved is the one they see first.
@router.get("/", response_model=list[VideoStudioDraftSummary])
async def list_drafts(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    result = await db.execute(
        select(VideoStudioDraft).where(VideoStudioDraft.user_id == user.id).order_by(VideoStudioDraft.updated_at.desc())
    )
    return result.scalars().all()


# Step 7.9: "Save Draft" (first save of a project that has no draft id yet) — creates a new row.
@router.post("/", response_model=VideoStudioDraftResponse, status_code=status.HTTP_201_CREATED)
async def create_draft(
    body: VideoStudioDraftCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    if native_scope(user.id):
        fail("managed_reel","Use the managed Reel creation endpoint in a subscription workspace.",403)
    if "reel" in body.project_json:
        raise HTTPException(422, "Use the managed Reel master endpoint.")
    await check_brand_references(db,user.id,body.project_json)
    await check_workspace_media(db,user.id,body.project_json)
    draft = VideoStudioDraft(user_id=user.id, name=body.name, project_json=strip_media_tokens(body.project_json))
    db.add(draft)
    await db.commit()
    await db.refresh(draft)
    return _present(draft, user)


# Managed Reel masters use the existing owner-scoped draft table, not a new editor or database.
# All master creators lock the same owner row in PostgreSQL before checking identity.
# Calendar link and draft creation commit together. Repeated clicks and network retries reopen.
def _reel_error(exc: ReelError):
    return HTTPException(409, str(exc))


async def _strategy_record(db: AsyncSession, user_id: int):
    return (await db.execute(select(CarouselDocument).where(
        CarouselDocument.user_id == user_id, CarouselDocument.doc_id == STRATEGY_ID,
    ).with_for_update())).scalar_one_or_none()


def _set_calendar_link(row, topic_id, draft_id, reel_status):
    updated = link_calendar_master(row.document_json, topic_id, draft_id, reel_status)
    if updated != row.document_json:
        if type(updated.get("revision")) is int:
            updated["revision"] += 1
        if "updatedAt" in updated:
            updated["updatedAt"] = datetime.now(timezone.utc).isoformat()
        row.document_json = updated
        row.version += 1


@router.get("/reels")
async def list_reels(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    rows = (await db.execute(select(VideoStudioDraft).where(
        VideoStudioDraft.user_id == user.id,
        VideoStudioDraft.project_json["reel"]["master_key"].as_string().is_not(None),
    ).order_by(VideoStudioDraft.updated_at.desc()))).scalars().all()
    return [{**VideoStudioDraftSummary.model_validate(row).model_dump(),
             "pathway": row.project_json["reel"]["pathway"],
             "status": row.project_json["reel"]["status"],
             "brand": (row.project_json["reel"].get("brand") or {}).get("name")}
            for row in rows]


@router.get("/reel-calendar-options")
async def reel_calendar_options(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    row = (await db.execute(select(CarouselDocument).where(
        CarouselDocument.user_id == user.id, CarouselDocument.doc_id == STRATEGY_ID,
    ))).scalar_one_or_none()
    return available_calendar_reel_topics(row.document_json) if row is not None else []


@router.post("/reel", response_model=VideoStudioDraftResponse)
async def open_or_create_reel(
    body: ReelMasterCreate, db: AsyncSession = Depends(get_db), user: User = Depends(current_user),
):
    if len(json.dumps(body.brief, ensure_ascii=False).encode()) > 60_000:
        raise HTTPException(413, "Reel brief is too large.")
    await db.execute(select(User.id).where(User.id == user.id).with_for_update())
    strategy_row = None
    linked_id = None
    reference = None
    if body.pathway == "calendar":
        if not body.topic_id:
            raise HTTPException(422, "Choose an approved Reel topic.")
        key = "calendar:" + body.topic_id
        strategy_row = await _strategy_record(db, user.id)
        if strategy_row is None:
            raise HTTPException(404, "Strategy calendar not found.")
        try:
            entry, brief = approved_calendar_context(strategy_row.document_json, body.topic_id)
        except ReelError as exc:
            raise _reel_error(exc) from exc
        linked_id = entry.get("reelProjectId")
        kit_id = brief.pop("brandKitId")
        aspect = "9:16"
    else:
        key = "request:" + body.request_key
        brief = {k: v.strip()[:5000] for k, v in body.brief.items()
                 if k in {"topic", "objective", "audience", "message", "visual", "cta", "platform", "voice", "creativeDNA", "emotion", "awareness", "style", "duration", "purpose"} and isinstance(v, str)}
        kit_id = body.brand_kit_id
        aspect = body.aspect
        if body.topic_id:
            if body.pathway != "independent":
                raise HTTPException(422, "Only independent Reel creation supports an optional calendar association.")
            strategy_row = await _strategy_record(db, user.id)
            if strategy_row is None:
                raise HTTPException(404, "Strategy calendar not found.")
            try:
                entry, calendar_brief = approved_calendar_context(strategy_row.document_json, body.topic_id)
            except ReelError as exc:
                raise _reel_error(exc) from exc
            if calendar_brief["brandKitId"] != kit_id:
                raise HTTPException(422, "Choose a calendar Reel topic for the selected Brand Kit.")
            linked_id = entry.get("reelProjectId")
        if body.pathway == "reference":
            owned = (await db.execute(select(ReferenceVideo).where(
                ReferenceVideo.id == body.reference_id, ReferenceVideo.user_id == user.id,
            ))).scalar_one_or_none()
            handoff = await db.get(ReferenceReconstructionHandoff, body.handoff_id) if body.handoff_id else None
            if owned is None or handoff is None or handoff.reference_video_id != owned.id:
                raise HTTPException(404, "Saved reconstruction handoff not found.")
            reference = {"referenceId": owned.id, "handoffId": handoff.id,
                         "allowOriginal": owned.rights_status in {"owned", "licensed"}}
        if not brief.get("topic"):
            raise HTTPException(422, "Enter a Reel topic.")
    if body.pathway == "calendar" and linked_id is not None:
        linked = (await db.execute(select(VideoStudioDraft).where(
            VideoStudioDraft.id == linked_id, VideoStudioDraft.user_id == user.id,
        ))).scalar_one_or_none()
        lm = linked.project_json.get("reel") if linked is not None else None
        if not lm or lm.get("topicId") != body.topic_id:
            raise HTTPException(409, "The linked Reel master is unavailable; recover it rather than creating a duplicate.")
        return _present(linked, user)
    existing = (await db.execute(select(VideoStudioDraft).where(
        VideoStudioDraft.user_id == user.id,
        VideoStudioDraft.project_json["reel"]["master_key"].as_string() == key,
    ))).scalar_one_or_none()
    if existing is not None:
        meta = existing.project_json["reel"]
        if meta.get("pathway") != body.pathway or meta.get("topicId") != body.topic_id or (body.pathway == "reference" and (meta.get("reference") or {}).get("handoffId") != body.handoff_id):
            raise HTTPException(409, "This creation request already identifies another project.")
        if linked_id is not None and linked_id != existing.id:
            raise HTTPException(409, "Calendar master link needs recovery; nothing was replaced.")
        if strategy_row is not None:
            try:
                _set_calendar_link(strategy_row, body.topic_id, existing.id, meta["status"])
            except ReelError as exc:
                raise _reel_error(exc) from exc
        await db.commit()
        await db.refresh(existing)
        return _present(existing, user)
    if linked_id is not None:
        raise HTTPException(409, "The linked Reel master is unavailable; recover it rather than creating a duplicate.")
    brand = None
    if kit_id is not None:
        kit = (await db.execute(select(BrandKit).where(BrandKit.id == kit_id, BrandKit.user_id == user.id))).scalar_one_or_none()
        if kit is None:
            raise HTTPException(404, "Brand Kit not found.")
        brand = brand_snapshot(kit.id, kit.name, strip_media_tokens(kit.kit_json), kit.updated_at.isoformat())
    elif body.pathway != "calendar":
        raise HTTPException(422, "Select a Brand Kit.")
    positioning = await resolve_positioning(db, user.id, kit_id)
    if positioning:
        brief = {**brief, 'masterPositioning': json.dumps(positioning, ensure_ascii=False), 'positioningRule': POSITIONING_RULE}
    brand_mode = body.brand_mode
    title = brief.get("topic") or "Untitled reel"
    metadata = {"version": 1, "master_key": key, "pathway": body.pathway,
                "topicId": body.topic_id if strategy_row is not None else None,
                "reference": reference, "brief": brief, "brand": brand, "brandMode": brand_mode,
                "status": "draft", "revision": 1, "createdAt": datetime.now(timezone.utc).isoformat()}
    if sc:=native_scope(user.id):
        await record_native_creation(db,sc,tool="reel_creator",metric="reels",key="reel:"+sc.workspace.id+":"+key,fingerprint=digest(body.model_dump()))
    draft = VideoStudioDraft(user_id=user.id, name="V3 · " + title[:100],
                             project_json=strip_media_tokens({
                                 "editor_version": 3, "draft": initial_draft(title, aspect, brand, brand_mode),
                                 "reel": metadata,
                             }))
    db.add(draft)
    await db.flush()
    if strategy_row is not None:
        try:
            _set_calendar_link(strategy_row, body.topic_id, draft.id, "draft")
        except ReelError as exc:
            raise _reel_error(exc) from exc
    await db.commit()
    await db.refresh(draft)
    return _present(draft, user)


# Step 7.9: "Open / Continue Editing" — full project_json for reconstructing the editor.
@router.get("/{draft_id}", response_model=VideoStudioDraftResponse)
async def get_draft(
    draft_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user),
):
    result = await db.execute(select(VideoStudioDraft).where(VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == user.id))
    draft = result.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found")
    return _present(draft, user)


# Step 7.9: "Save Draft" on a project that already has a draft id — updates the existing row in
# place rather than creating a duplicate (Requirement 8).
@router.put("/{draft_id}", response_model=VideoStudioDraftResponse)
async def update_draft(
    draft_id: int,
    body: VideoStudioDraftUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(current_user),
):
    result = await db.execute(select(VideoStudioDraft).where(VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == user.id).with_for_update())
    draft = result.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found")

    await check_brand_references(db,user.id,body.project_json,prior=draft.project_json)
    await check_workspace_media(db,user.id,body.project_json,prior=draft.project_json)
    if (draft.project_json.get("editor_version") == 3) != (body.project_json.get("editor_version") == 3):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Draft belongs to a different editor version")

    meta = draft.project_json.get("reel")
    if meta:
        if body.expected_reel_revision != meta.get("revision"):
            raise HTTPException(409, "The Reel master has changed. Reopen it before saving.")
        native = body.project_json.get("draft")
        try:
            validate_native_draft(native)
            design_ids, design_paths = validate_reel_design(native)
            take_ids = validate_saved_takes(native)
        except ReelError as exc:
            raise _reel_error(exc) from exc
        if len(json.dumps(native, ensure_ascii=False).encode()) > 2_000_000:
            raise HTTPException(413, "The native timeline is too large.")
        ids = {int(clip["asset"][7:]) for clip in native["clips"] if clip.get("asset")} | design_ids | take_ids
        if ids:
            found = (await db.execute(select(Asset.id).where(Asset.user_id == user.id, Asset.id.in_(ids)))).scalars().all()
            if set(found) != ids:
                raise HTTPException(422, "A timeline asset is missing or inaccessible.")
        if design_paths:
            filenames = {p.rsplit("/",1)[1] for p in design_paths}
            found = (await db.execute(select(Asset.stored_filename).where(Asset.user_id == user.id, Asset.stored_filename.in_(filenames), Asset.file_type == "image"))).scalars().all()
            if any(not p.startswith(f"/uploads/{user.id}/") for p in design_paths) or set(found) != filenames:
                raise HTTPException(422, "A native scene image is missing or not owned by this account.")
        # Source context and brand snapshot are server-controlled. Generic V2/V3 updates cannot change them.
        meta = {**meta, "revision": meta["revision"] + 1, "status": "in-progress", "approvedRevision": None, "reviewRevision": None}
        draft.name = "V3 · " + str(native.get("title", "Untitled reel"))[:100]
        draft.project_json = strip_media_tokens({**draft.project_json, "draft": native, "reel": meta})
        if meta.get("topicId"):
            row = await _strategy_record(db, user.id)
            if row is None:
                raise HTTPException(409, "Calendar link unavailable; the master was not overwritten.")
            try:
                _set_calendar_link(row, meta["topicId"], draft.id, meta["status"])
            except ReelError as exc:
                raise _reel_error(exc) from exc
    else:
        if "reel" in body.project_json:
            raise HTTPException(422, "Use the managed Reel master endpoint.")
        draft.name = body.name
        draft.project_json = strip_media_tokens(body.project_json)
    await db.commit()
    await db.refresh(draft)
    return _present(draft, user)


@router.post("/{draft_id}/reel-review", response_model=VideoStudioDraftResponse)
async def review_reel(draft_id: int, body: ReelReviewAction, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    draft = (await db.execute(select(VideoStudioDraft).where(
        VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == user.id
    ).with_for_update())).scalar_one_or_none()
    if draft is None:
        raise HTTPException(404, "Reel master not found.")
    meta = draft.project_json.get("reel")
    if not meta or meta.get("revision") != body.revision:
        raise HTTPException(409, "The Reel revision has changed. Reopen and review it.")
    if body.action == "review":
        meta = {**meta, "status": "ready-for-review", "reviewRevision": body.revision, "approvedRevision": None}
    else:
        if meta.get("reviewRevision") != body.revision or meta.get("status") not in {"ready-for-review", "approved"}:
            raise HTTPException(409, "Review the saved revision before approving it.")
        meta = {**meta, "status": "approved", "approvedRevision": body.revision, "approvedAt": datetime.now(timezone.utc).isoformat()}
    draft.project_json = {**draft.project_json, "reel": meta}
    if meta.get("topicId"):
        row = await _strategy_record(db, user.id)
        if row is None:
            raise HTTPException(409, "Calendar link unavailable.")
        try:
            _set_calendar_link(row, meta["topicId"], draft.id, meta["status"])
        except ReelError as exc:
            raise _reel_error(exc) from exc
    await db.commit()
    await db.refresh(draft)
    return _present(draft, user)


async def mark_rendered_reel(db: AsyncSession, owner_id: int, draft_id: int, revision: int, output: dict | None = None):
    """Record output evidence only after a successful render of a still-approved revision."""
    draft = (await db.execute(select(VideoStudioDraft).where(
        VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == owner_id
    ).with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()
    meta = draft.project_json.get("reel") if draft else None
    if not meta or meta.get("revision") != revision or meta.get("approvedRevision") != revision or meta.get("status") != "approved":
        raise HTTPException(409, "The master changed during rendering. Review and render the current revision.")
    stamp = datetime.now(timezone.utc).isoformat()
    history = list(meta.get("renderHistory") or [])[-29:]
    history.append({"revision": revision, "at": stamp, **(output or {})})
    draft.project_json = {**draft.project_json, "reel": {**meta,
        "lastRenderedRevision": revision, "lastRenderedAt": stamp, "renderHistory": history}}
    await db.commit()


@router.delete("/{draft_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_draft(
    draft_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user),
):
    result = await db.execute(select(VideoStudioDraft).where(VideoStudioDraft.id == draft_id, VideoStudioDraft.user_id == user.id))
    draft = result.scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found")
    if draft.project_json.get("reel"):
        raise HTTPException(409, "Managed Reel masters cannot be deleted with the legacy draft action.")
    await db.delete(draft)
    await db.commit()
