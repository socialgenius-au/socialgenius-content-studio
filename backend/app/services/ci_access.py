"""CI-02: public-to-registered library, paid original deliveries, consent and approval.

Workspace grants remain authoritative for private reports. Quotas are per subscription
and immutable report version, shared across its seats. All allowance mutations serialize
with existing SaaS plan/subscription locks. No new billing or provider integration.
"""
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.models.commercial_intelligence import (
    IntelligenceDownload, IntelligenceDownloadRequest, IntelligenceInterest, IntelligenceReport
)
from app.services import commercial_intelligence as ci, saas
from app.services.client_workspace import global_admin

BASE_DOWNLOADS = 3


async def library_owner(db, actor, workspace, explicit=None):
    """None means registered reader with no entitled client workspace (shared reports only)."""
    if explicit is not None:
        return await ci.permitted_owner(db, actor, workspace, explicit)
    if workspace:
        if workspace.startswith("account:") or global_admin(actor):
            return await ci.permitted_owner(db, actor, workspace)
        sc = await saas.scope_for(db, actor.id, workspace)
        return sc.workspace.storage_owner_id if sc.config.features.get("intelligence", False) else None
    if actor.role == "saas_member" or await saas.has_managed_seat(db, actor.id):
        return None
    return actor.id


async def library_scope(db, actor, workspace, explicit=None):
    oid = await library_owner(db, actor, workspace, explicit)
    shared = IntelligenceReport.private_owner_id.is_(None) & IntelligenceReport.category.in_(ci.SHARED_CATEGORIES)
    visibility = or_(shared, IntelligenceReport.private_owner_id == oid) if oid is not None else shared
    return (IntelligenceReport.status == "approved") & visibility


async def subscription_for_download(db, actor, workspace, *, lock=False):
    if not workspace or workspace.startswith("account:") or global_admin(actor):
        return None
    sc = await saas.scope_for(db, actor.id, workspace, lock=lock)
    cfg = sc.config
    if (sc.plan.code == "free" or cfg.price_minor == 0 or sc.subscription.status != "active"
            or sc.subscription.payment_status != "paid" or not saas.is_live(sc.subscription, sc.plan)
            or not cfg.features.get("intelligence", False) or not cfg.features.get("download", False)):
        return None
    return sc.subscription.id


async def allowance(db, report, actor, workspace, *, lock=False):
    if global_admin(actor):
        return {"mode": "administrator", "remaining": None, "used": 0, "limit": None,
                "request_status": None, "can_download": bool(report.files), "subscription_id": None}
    sid = await subscription_for_download(db, actor, workspace, lock=lock)
    if not sid:
        return {"mode": "subscribe", "remaining": 0, "used": 0, "limit": 0,
                "request_status": None, "can_download": False, "subscription_id": None}
    used = await db.scalar(select(func.count()).select_from(IntelligenceDownload).where(
        IntelligenceDownload.subscription_id == sid, IntelligenceDownload.report_id == report.id))
    extra = await db.scalar(select(func.count()).select_from(IntelligenceDownloadRequest).where(
        IntelligenceDownloadRequest.subscription_id == sid, IntelligenceDownloadRequest.report_id == report.id,
        IntelligenceDownloadRequest.status == "approved"))
    latest = await db.scalar(select(IntelligenceDownloadRequest).where(
        IntelligenceDownloadRequest.subscription_id == sid, IntelligenceDownloadRequest.report_id == report.id
    ).order_by((IntelligenceDownloadRequest.status == "requested").desc(), IntelligenceDownloadRequest.created_at.desc(), IntelligenceDownloadRequest.id.desc()).limit(1))
    limit = BASE_DOWNLOADS + extra
    remaining = max(0, limit - used)
    return {"mode": "paid", "remaining": remaining, "used": used, "limit": limit,
            "request_status": latest.status if latest else None, "can_download": bool(report.files) and remaining > 0,
            "subscription_id": sid}


def require_allowance(policy):
    if policy["mode"] == "subscribe":
        saas.fail("research_subscription_required", "Subscribe to download research. Reading remains available.", 403)
    if not policy["can_download"]:
        saas.fail("research_download_limit", "Request administrator approval for an additional download.", 403)


async def record_delivery(db, report, actor, policy, file_index=None):
    db.add(IntelligenceDownload(id=str(uuid4()), report_id=report.id, actor_id=actor.id,
                                subscription_id=policy["subscription_id"], file_index=file_index))
    await db.commit()


async def record_interest(db, report, actor, *, view=False, opt_in=None):
    if global_admin(actor):
        return
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    values = {"actor_id": actor.id, "series_key": report.series_key, "last_report_id": report.id,
              "views": int(view), "updates_opt_in": bool(opt_in)}
    changes = {"last_report_id": report.id, "last_seen_at": datetime.now(timezone.utc)}
    if view:
        changes["views"] = IntelligenceInterest.views + 1
    if opt_in is not None:
        changes["updates_opt_in"] = opt_in
    await db.execute(insert(IntelligenceInterest).values(**values).on_conflict_do_update(
        index_elements=["actor_id", "series_key"], set_=changes))
    await db.commit()


async def opted_in(db, report, actor):
    record = await db.get(IntelligenceInterest, (actor.id, report.series_key))
    return bool(record and record.updates_opt_in)


def request_view(row):
    return {k: getattr(row, k) for k in ("id", "report_id", "subscription_id", "requested_by", "status",
                                         "created_at", "decided_by", "decided_at", "review_notes")}


async def request_extra(db, report, actor, workspace):
    p = await allowance(db, report, actor, workspace, lock=True)
    if p["mode"] != "paid":
        saas.fail("research_subscription_required", "An active paid subscription is required.", 403)
    if not report.files:
        raise HTTPException(422, "This report has no original files")
    if p["remaining"] > 0:
        saas.fail("research_allowance_available", "Use your remaining authorised downloads before requesting another.")
    existing = await db.scalar(select(IntelligenceDownloadRequest).where(
        IntelligenceDownloadRequest.subscription_id == p["subscription_id"],
        IntelligenceDownloadRequest.report_id == report.id, IntelligenceDownloadRequest.status == "requested"))
    if existing:
        return request_view(existing)
    row = IntelligenceDownloadRequest(id=str(uuid4()), report_id=report.id,
                                      subscription_id=p["subscription_id"], requested_by=actor.id, status="requested")
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return request_view(row)


async def decide_request(db, actor, request_id, approve, notes):
    row = await db.get(IntelligenceDownloadRequest, request_id)
    if not row:
        raise HTTPException(404, "Download request not found")
    await saas.lock_subscription(db, row.subscription_id)
    row = await db.get(IntelligenceDownloadRequest, request_id, populate_existing=True)
    if row.status != "requested":
        saas.fail("research_request_decided", "This request has already been decided.")
    row.status = "approved" if approve else "rejected"
    row.decided_by = actor.id
    row.decided_at = datetime.now(timezone.utc)
    row.review_notes = notes
    await db.commit()
    await db.refresh(row)
    return request_view(row)
