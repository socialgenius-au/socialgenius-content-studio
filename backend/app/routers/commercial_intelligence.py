"""Commercial Intelligence acceptance endpoints. No automatic research or creative writes."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Annotated
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.models.commercial_intelligence import IntelligenceBlob, IntelligenceMarket, IntelligenceRefresh, IntelligenceReport, IntelligenceDownload, IntelligenceDownloadRequest, IntelligenceInterest
from app.models.saas import SaaSWorkspace
from app.models.user import User
from app.services import commercial_intelligence as ci, ci_access


async def enabled():
    if not settings.COMMERCIAL_INTELLIGENCE_ENABLED:
        raise HTTPException(404, "Commercial Intelligence is not enabled")


router = APIRouter(dependencies=[Depends(enabled)])
Actor = Annotated[User, Depends(current_user)]
DB = Annotated[object, Depends(get_db)]


from app.services.client_workspace import global_admin

def administrator(actor: User):
    if not global_admin(actor):
        raise HTTPException(403, "Research administration requires an authorised administrator")


async def owner(request, db, actor, explicit, *, download=False):
    return await ci.permitted_owner(db, actor, request.headers.get("X-SG-Workspace"), explicit, download=download)


def utcnow():
    return datetime.now(timezone.utc)


def invalid(exc):
    if isinstance(exc, ValidationError):
        return HTTPException(422, [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in exc.errors(include_input=False, include_context=False, include_url=False)])
    return HTTPException(422, str(exc)[:500])


async def read_report(db, actor, request, report_id, explicit_owner, *, download=False):
    if global_admin(actor) and explicit_owner is None and not request.headers.get("X-SG-Workspace"):
        row = await db.get(IntelligenceReport, report_id)
        if row:
            return row
    else:
        scope = await ci_access.library_scope(db, actor, request.headers.get("X-SG-Workspace"), explicit_owner)
        row = await db.scalar(select(IntelligenceReport).where(scope, IntelligenceReport.id == report_id))
        if row:
            return row
    raise HTTPException(404, "Research report not found")


@router.get("/admin/workspaces")
async def workspaces(actor: Actor, db: DB):
    administrator(actor)
    users = list((await db.scalars(select(User).where(User.is_active.is_(True), User.role != "workspace_storage").order_by(User.username))).all())
    legacy = []
    from app.services.saas import has_managed_seat
    for u in users:
        if not await has_managed_seat(db, u.id) and u.role != "saas_member":
            legacy.append({"owner_id":u.id,"name":u.username,"kind":"account"})
    managed = (await db.scalars(select(SaaSWorkspace).where(SaaSWorkspace.active.is_(True)).order_by(SaaSWorkspace.name))).all()
    return legacy + [{"owner_id": w.storage_owner_id, "name": w.name, "kind":"workspace"} for w in managed]


@router.get("/market")
async def get_market(request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    oid = await owner(request, db, actor, owner_id)
    row = await db.get(IntelligenceMarket, oid)
    return {"market":row.market if row else None}


@router.put("/admin/markets/{owner_id}")
async def assign_market(owner_id: int, market: ci.Market, actor: Actor, db: DB):
    administrator(actor)
    await ci.target_owner(db, owner_id)
    data = market.model_dump()
    values = {"owner_id":owner_id,"market_key":ci.market_key(data),"market":data,"assigned_by":actor.id}
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    stmt = insert(IntelligenceMarket).values(**values).on_conflict_do_update(index_elements=["owner_id"],
        set_={k:v for k,v in values.items() if k != "owner_id"} | {"updated_at":utcnow()})
    await db.execute(stmt)
    await db.commit()
    return {"market":data}


@router.get("/reports")
async def list_reports(request: Request, actor: Actor, db: DB, owner_id: int | None = None,
                       category: ci.Category | None = None, history: bool = False, administration: bool = False):
    if administration:
        administrator(actor)
        q = select(IntelligenceReport).order_by(IntelligenceReport.created_at.desc())
        if category:
            q = q.where(IntelligenceReport.category == category)
        rows = list((await db.scalars(q)).all())
    else:
        scope = await ci_access.library_scope(db, actor, request.headers.get("X-SG-Workspace"), owner_id)
        rows = list((await db.scalars(select(IntelligenceReport).where(scope).order_by(IntelligenceReport.series_key, IntelligenceReport.version.desc()))).all())
        if not history:
            rows = ci.latest_reports(rows)
        if category:
            rows = [r for r in rows if r.category == category]
    return [ci.report_view(r, include_data=False, include_internal=administration) for r in rows]


@router.get("/context")
async def context(request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    return await ci.approved_context(db, await owner(request, db, actor, owner_id))


async def parse_import(metadata: str, files: list[UploadFile]):
    if len(metadata.encode()) > 2 * 1024 * 1024:
        raise HTTPException(413, "Research metadata is too large")
    try:
        meta = ci.ImportMetadata.model_validate_json(metadata)
    except (ValueError, ValidationError) as exc:
        raise invalid(exc) from exc
    if len(files) != len(meta.file_roles):
        raise HTTPException(422, "Every uploaded file must have a role in the same order")
    if not files and not meta.structured:
        raise HTTPException(422, "Supply research files or structured research")
    entries, data_by_hash, uploaded_structured = [], {}, None
    total, pages = 0, 0
    for file, role in zip(files, meta.file_roles):
        filename = ci.clean_filename(file.filename)
        # Large originals are restricted to a private PDF; type is still verified from bytes.
        private_pdf = meta.private_owner_id is not None and role in ("source", "visual") and filename.lower().endswith(".pdf")
        limit = ci.MAX_PRIVATE_PDF if private_pdf else ci.MAX_FILE
        try:
            data = await file.read(min(limit, ci.MAX_TOTAL-total) + 1)
        finally:
            await file.close()
        total += len(data)
        if len(data) > limit or total > ci.MAX_TOTAL or (len(data) > ci.MAX_FILE and not data.startswith(b"%PDF-")):
            raise HTTPException(413, "Research file or total import exceeds the size limit (16 MiB per file; private PDF originals up to 40 MiB)")
        try:
            mime, page_count = ci.inspect_file(data, filename, role)
            if role == "structured":
                if uploaded_structured is not None:
                    raise ValueError("Upload exactly one structured JSON file")
                uploaded_structured = ci.StructuredResearch.model_validate_json(data)
        except Exception as exc:
            if isinstance(exc, ValidationError):
                raise invalid(exc) from exc
            raise HTTPException(422, f"{filename}: invalid or unsupported {role} file") from exc
        h = ci.digest(data)
        if any(e["sha256"] == h and e["role"] == role for e in entries):
            raise HTTPException(422, f"Duplicate file in the same role: {filename}")
        pages += page_count
        if pages > ci.MAX_PAGES:
            raise HTTPException(422, "Visual page limit exceeded")
        entries.append({"sha256":h,"name":filename,"mime":mime,"role":role,"size":len(data),"pages":page_count})
        data_by_hash[h] = (mime, data)
    if meta.structured is not None and uploaded_structured is not None and meta.structured != uploaded_structured:
        raise HTTPException(422, "Uploaded JSON and pasted structured data disagree")
    structured = uploaded_structured if uploaded_structured is not None else meta.structured or ci.StructuredResearch()
    ci.validate_shared(structured, meta.private_owner_id)
    serial = structured.model_dump(mode="json")
    if len(ci.canonical(serial)) > 2 * 1024 * 1024:
        raise HTTPException(413, "Structured research exceeds 2 MB")
    return meta, entries, data_by_hash, serial


@router.post("/admin/validate")
async def validate_import(actor: Actor, metadata: Annotated[str, Form()], files: Annotated[list[UploadFile], File()] = []):
    administrator(actor)
    meta, entries, _, structured = await parse_import(metadata, files)
    return {"valid":True,"files":entries,"visual_pages":sum(x["pages"] for x in entries),
            "competitors":len(structured["competitors"]),"opportunities":len(structured["opportunities"]),
            "audiences":len(structured["audiences"]),"scope":"private" if meta.private_owner_id else "shared"}


@router.post("/admin/import", status_code=201)
async def save_import(actor: Actor, db: DB, metadata: Annotated[str, Form()], files: Annotated[list[UploadFile], File()] = []):
    administrator(actor)
    meta, entries, data_by_hash, structured = await parse_import(metadata, files)
    if meta.private_owner_id:
        await ci.target_owner(db, meta.private_owner_id)
    market = meta.market.model_dump()
    mk = ci.market_key(market)
    sk = ci.series_key(mk, meta.category, meta.private_owner_id)
    # Ignore display-name changes in duplicate detection, but preserve the order and role.
    fingerprint = ci.digest(ci.canonical({"date":str(meta.research_date),"structured":structured,
        "files":[(x["sha256"],x["role"]) for x in entries],"notes":meta.notes,"sources":sorted(meta.source_urls)}))
    version = (await db.scalar(select(func.max(IntelligenceReport.version)).where(IntelligenceReport.series_key == sk)) or 0) + 1
    if await db.scalar(select(IntelligenceReport.id).where(IntelligenceReport.series_key == sk, IntelligenceReport.fingerprint == fingerprint)):
        raise HTTPException(409, "This research has already been imported in this market and category")
    row = IntelligenceReport(id=str(uuid4()),series_key=sk,market_key=mk,market=market,
        category=meta.category,private_owner_id=meta.private_owner_id,title=meta.title,version=version,
        status="draft",research_date=meta.research_date,review_months=meta.review_months,
        next_review_date=ci.review_date(meta.research_date,meta.review_months),fingerprint=fingerprint,
        structured=structured,files=entries,notes=meta.notes,source_urls=meta.source_urls,created_by=actor.id)
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    try:
        for sha, (mime, data) in data_by_hash.items():
            await db.execute(insert(IntelligenceBlob).values(sha256=sha,mime=mime,size=len(data),content=data)
                .on_conflict_do_nothing(index_elements=["sha256"]))
        db.add(row)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(409, "Research already imported or another version is being saved; reload before retrying") from exc
    await db.refresh(row)
    return ci.report_view(row)


@router.get("/reports/{report_id}")
async def detail(report_id: str, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    row = await read_report(db, actor, request, report_id, owner_id)
    result = ci.report_view(row, include_internal=global_admin(actor) and owner_id is None and not request.headers.get("X-SG-Workspace"))
    await ci_access.record_interest(db, row, actor, view=True)
    return result


async def original_bytes(db, entry):
    data = await db.scalar(select(IntelligenceBlob.content).where(IntelligenceBlob.sha256 == entry["sha256"]))
    if data is None or ci.digest(data) != entry["sha256"]:
        raise HTTPException(503, "Original research file is missing or damaged")
    return data


def file_entry(row, index):
    if index < 0 or index >= len(row.files):
        raise HTTPException(404, "Research file not found")
    return row.files[index]


def original_response(data, mime, filename):
    return Response(data, media_type=mime, headers={"Content-Disposition":"attachment; filename*=UTF-8''"+quote(filename),
        "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"})


async def download_policy(db, actor, request, row):
    # The existing SaaS transaction lock protects all report downloads from concurrent quota bypass.
    policy = await ci_access.allowance(db, row, actor, request.headers.get("X-SG-Workspace"), lock=True)
    ci_access.require_allowance(policy)
    return policy


@router.get("/reports/{report_id}/download-access")
async def download_access(report_id: str, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    row = await read_report(db, actor, request, report_id, owner_id)
    policy = await ci_access.allowance(db, row, actor, request.headers.get("X-SG-Workspace"))
    return {**{k:v for k,v in policy.items() if k != "subscription_id"},
            "updates_opt_in": await ci_access.opted_in(db, row, actor)}


@router.post("/reports/{report_id}/download-requests")
async def extra_download(report_id: str, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    row = await read_report(db, actor, request, report_id, owner_id)
    return await ci_access.request_extra(db, row, actor, request.headers.get("X-SG-Workspace"))


class UpdatePreference(BaseModel):
    opt_in: bool


@router.put("/reports/{report_id}/updates")
async def research_updates(report_id: str, body: UpdatePreference, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    row = await read_report(db, actor, request, report_id, owner_id)
    if global_admin(actor):
        raise HTTPException(403, "Updates are a registered reader preference")
    await ci_access.record_interest(db, row, actor, opt_in=body.opt_in)
    return {"updates_opt_in": body.opt_in}


@router.get("/reports/{report_id}/files/{index}")
async def original(report_id: str, index: int, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    row = await read_report(db, actor, request, report_id, owner_id)
    entry = file_entry(row, index)
    policy = await download_policy(db, actor, request, row)
    data = await original_bytes(db, entry)
    response = original_response(data, entry["mime"], entry["name"])
    await ci_access.record_delivery(db, row, actor, policy, index)
    return response


@router.get("/reports/{report_id}/download")
async def download_report(report_id: str, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    """One original file or ordered original visual ZIP; costs one allowance per delivery."""
    import io
    import zipfile
    row = await read_report(db, actor, request, report_id, owner_id)
    entries = [e for e in row.files if e["role"] == "visual"] or row.files
    if not entries:
        raise HTTPException(404, "No original research files are attached")
    policy = await download_policy(db, actor, request, row)
    if len(entries) == 1:
        entry = entries[0]
        response = original_response(await original_bytes(db, entry), entry["mime"], entry["name"])
    else:
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_STORED) as archive:
            for index, entry in enumerate(entries):
                archive.writestr(f"{index+1:03d}/{entry['name']}", await original_bytes(db, entry))
        response = original_response(output.getvalue(), "application/zip", f"research-v{row.version}-originals.zip")
    await ci_access.record_delivery(db, row, actor, policy)
    return response


@router.get("/reports/{report_id}/files/{index}/pages/{page}")
async def visual_page(report_id: str, index: int, page: int, request: Request, actor: Actor, db: DB,
                      owner_id: int | None = None, width: int = Query(1400, ge=120, le=ci.MAX_VIEW_WIDTH)):
    row = await read_report(db, actor, request, report_id, owner_id)
    entry = file_entry(row, index)
    if entry["role"] != "visual" or not 0 <= page < entry["pages"]:
        raise HTTPException(404, "Research page not found")
    data = await original_bytes(db, entry)
    # Read access never sends the original source file. Render bounded high-resolution display pixels.
    from starlette.concurrency import run_in_threadpool
    try:
        if entry["mime"] == "application/pdf":
            data = await run_in_threadpool(ci.render_pdf_page, data, page, width)
        else:
            data = await run_in_threadpool(ci.render_image_page, data, width)
    except Exception as exc:
        raise HTTPException(422, "This research page could not be rendered") from exc
    return Response(data, media_type="image/png", headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"})


@router.get("/admin/access")
async def research_access_admin(actor: Actor, db: DB, limit: int = Query(200, ge=1, le=500), offset: int = Query(0, ge=0)):
    administrator(actor)
    # Administrator only: join actual registered human users and immutable report versions.
    interests = (await db.execute(select(IntelligenceInterest, User.username, User.email, IntelligenceReport.title, IntelligenceReport.version)
        .join(User, User.id == IntelligenceInterest.actor_id).join(IntelligenceReport, IntelligenceReport.id == IntelligenceInterest.last_report_id)
        .order_by(IntelligenceInterest.last_seen_at.desc()).offset(offset).limit(limit))).all()
    downloads = (await db.execute(select(IntelligenceDownload, User.username, IntelligenceReport.title, IntelligenceReport.version)
        .join(User, User.id == IntelligenceDownload.actor_id).join(IntelligenceReport, IntelligenceReport.id == IntelligenceDownload.report_id)
        .order_by(IntelligenceDownload.created_at.desc()).offset(offset).limit(limit))).all()
    requests = (await db.execute(select(IntelligenceDownloadRequest, User.username, IntelligenceReport.title, IntelligenceReport.version)
        .join(User, User.id == IntelligenceDownloadRequest.requested_by).join(IntelligenceReport, IntelligenceReport.id == IntelligenceDownloadRequest.report_id)
        .order_by((IntelligenceDownloadRequest.status == "requested").desc(), IntelligenceDownloadRequest.created_at.desc()).offset(offset).limit(limit))).all()
    return {
        "registered_readers": await db.scalar(select(func.count(func.distinct(IntelligenceInterest.actor_id)))),
        "interest_count": await db.scalar(select(func.count()).select_from(IntelligenceInterest)),
        "download_count": await db.scalar(select(func.count()).select_from(IntelligenceDownload)),
        "request_count": await db.scalar(select(func.count()).select_from(IntelligenceDownloadRequest)),
        "interests": [{"actor_id":i.actor_id, "username":name, "email":email, "report_id":i.last_report_id, "title":title,
                       "version":version, "views":i.views, "updates_opt_in":i.updates_opt_in,
                       "last_seen_at":i.last_seen_at} for i,name,email,title,version in interests],
        "downloads": [{"id":d.id, "actor_id":d.actor_id, "username":name, "report_id":d.report_id, "title":title,
                       "version":version, "subscription_id":d.subscription_id, "file_index":d.file_index,
                       "created_at":d.created_at} for d,name,title,version in downloads],
        "requests": [{**ci_access.request_view(r), "username":name, "title":title, "version":version}
                     for r,name,title,version in requests],
    }


class DownloadDecision(BaseModel):
    approve: bool
    notes: str = Field(min_length=3, max_length=2000)


@router.post("/admin/download-requests/{request_id}/decision")
async def decide_download(request_id: str, body: DownloadDecision, actor: Actor, db: DB):
    administrator(actor)
    if len(body.notes.strip()) < 3:
        raise HTTPException(422, "Record a decision reason")
    return await ci_access.decide_request(db, actor, request_id, body.approve, body.notes.strip())


class Review(BaseModel):
    notes: str = Field(min_length=3, max_length=5000)
    visual_reviewed: bool = False
    confidentiality_reviewed: bool = False


async def locked_report(db, report_id):
    row = await db.scalar(select(IntelligenceReport).where(IntelligenceReport.id == report_id).with_for_update())
    if not row:
        raise HTTPException(404, "Research report not found")
    return row


@router.post("/admin/reports/{report_id}/submit")
async def submit(report_id: str, actor: Actor, db: DB):
    administrator(actor)
    row = await locked_report(db, report_id)
    if row.status != "draft":
        raise HTTPException(409, "Only a draft may be submitted")
    row.status = "submitted"
    await db.commit()
    return ci.report_view(row)


@router.post("/admin/reports/{report_id}/approve")
async def approve(report_id: str, review: Review, actor: Actor, db: DB):
    administrator(actor)
    row = await locked_report(db, report_id)
    if row.status != "submitted":
        raise HTTPException(409, "Submit the research for approval first")
    if not review.visual_reviewed or not review.confidentiality_reviewed or not review.notes.strip():
        raise HTTPException(422, "Confirm visual accuracy and privacy review; record review notes before publishing")
    structured = ci.StructuredResearch.model_validate(row.structured)
    ci.validate_shared(structured, row.private_owner_id)
    if not any((structured.findings, structured.competitors, structured.opportunities, structured.audiences, structured.recommendations)):
        raise HTTPException(422, "Import nonempty structured evidence before approval")
    # Verify all referenced original bytes still exist (metadata only, no public asset route).
    for f in row.files:
        actual = await db.scalar(select(IntelligenceBlob.content).where(IntelligenceBlob.sha256 == f["sha256"]))
        if actual is None or ci.digest(actual) != f["sha256"]:
            raise HTTPException(422, "An original research file is missing or damaged")
    latest = await db.scalar(select(func.max(IntelligenceReport.version)).where(
        IntelligenceReport.series_key == row.series_key,IntelligenceReport.status == "approved"))
    if latest is not None and latest >= row.version:
        raise HTTPException(409, "A newer approved version already exists")
    row.status = "approved"
    row.reviewed_by, row.reviewed_at, row.review_notes = actor.id, utcnow(), review.notes.strip()
    requests = (await db.scalars(select(IntelligenceRefresh).where(IntelligenceRefresh.series_key == row.series_key,
        IntelligenceRefresh.active_key.is_not(None),IntelligenceRefresh.baseline_version < row.version).with_for_update())).all()
    for req in requests:
        req.status, req.active_key, req.resolved_at, req.resolved_report_id = "fulfilled", None, utcnow(), row.id
    await db.commit()
    return ci.report_view(row)


@router.post("/admin/reports/{report_id}/reject")
async def reject(report_id: str, review: Review, actor: Actor, db: DB):
    administrator(actor)
    row = await locked_report(db, report_id)
    if row.status != "submitted":
        raise HTTPException(409, "Only submitted research may be rejected")
    if not review.notes.strip():
        raise HTTPException(422, "Record the review findings")
    row.status, row.reviewed_by, row.reviewed_at, row.review_notes = "rejected", actor.id, utcnow(), review.notes.strip()
    await db.commit()
    return ci.report_view(row)


def request_view(r):
    return {k:getattr(r,k) for k in ("id","owner_id","requested_by","report_id","series_key","baseline_version","market","category","status","created_at","resolved_at","resolved_report_id")}


@router.post("/reports/{report_id}/refresh")
async def refresh(report_id: str, request: Request, actor: Actor, db: DB, owner_id: int | None = None):
    oid = await owner(request, db, actor, owner_id)
    rows = ci.latest_reports(await ci.approved_reports(db, oid))
    row = next((r for r in rows if r.id == report_id), None)
    if not row:
        raise HTTPException(404, "Current approved report not found")
    key = ci.digest(ci.canonical([oid, row.series_key]))
    existing = await db.scalar(select(IntelligenceRefresh).where(IntelligenceRefresh.active_key == key))
    if existing:
        return {**request_view(existing),"already_requested":True}
    item = IntelligenceRefresh(id=str(uuid4()),active_key=key,owner_id=oid,requested_by=actor.id,
        report_id=row.id,series_key=row.series_key,baseline_version=row.version,market=row.market,
        category=row.category,status="requested")
    db.add(item)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = await db.scalar(select(IntelligenceRefresh).where(IntelligenceRefresh.active_key == key))
        if existing:
            return {**request_view(existing),"already_requested":True}
        raise
    await db.refresh(item)
    return {**request_view(item),"already_requested":False}


@router.get("/admin/refresh-requests")
async def refresh_requests(actor: Actor, db: DB):
    administrator(actor)
    rows = (await db.scalars(select(IntelligenceRefresh).order_by(IntelligenceRefresh.created_at.desc()))).all()
    return [request_view(r) for r in rows]
