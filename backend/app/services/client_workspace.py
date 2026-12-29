"""Authorise an existing workspace, without moving or duplicating its native records.

The JWT principal stays human. The native storage principal is used only on a
closed allowlist of owner-filtered APIs. Legacy grants are separate from SaaS
seats, which continue to use the existing subscription authority.
"""
from dataclasses import dataclass
import re
from sqlalchemy import select
from fastapi import HTTPException
from app.config import settings
from app.models.user import User
from app.models.client_workspace import ClientWorkspaceGrant
from app.models.brand_kit import BrandKit
from app.models.saas import SaaSEnrollment, SaaSWorkspace, SaaSSubscription, SaaSPlan, SaaSSeat, SaaSGrant
from app.services import saas

STAFF_ROLES = {"admin", "editor", "staff", "manager"}
LEGACY_PREFIX = "account:"


def platform_owner(actor):
    return bool(actor and actor.is_active and actor.role == "admin" and
                settings.SG_PLATFORM_OWNER_USER_ID > 0 and actor.id == settings.SG_PLATFORM_OWNER_USER_ID)


def global_admin(actor):
    # Existing deployments not opting into the new owner configuration keep
    # their original admin-only CI/billing administration. No cross-account
    # Brand Kit delegation is enabled without a configured owner.
    return actor.role == "admin" and (settings.SG_PLATFORM_OWNER_USER_ID == 0 or platform_owner(actor))


def not_found():
    return HTTPException(404, "Workspace not found")


@dataclass
class LegacyScope:
    actor_id: int
    owner: User
    manage_brand: bool
    edit_projects: bool
    managed_workspace: SaaSWorkspace | None = None


async def legacy_target(db, oid):
    u = await db.get(User, oid, populate_existing=True)
    if not u or not u.is_active or u.role in ("workspace_storage", "saas_member") or await saas.has_managed_seat(db, oid):
        raise not_found()
    return u


async def account_scope(db, actor, selector, *, lock=False):
    if not re.fullmatch(r"account:[1-9][0-9]{0,9}", selector or ""):
        raise not_found()
    oid = int(selector.split(":")[1])
    owner = await legacy_target(db, oid)
    if actor.id == oid or platform_owner(actor):
        return LegacyScope(actor.id, owner, True, True)
    if actor.role not in STAFF_ROLES or await saas.has_managed_seat(db, actor.id):
        raise not_found()
    q = select(ClientWorkspaceGrant).where(ClientWorkspaceGrant.actor_id == actor.id,
        ClientWorkspaceGrant.owner_id == oid, ClientWorkspaceGrant.active.is_(True))
    if lock:
        q = q.with_for_update()
    grant = await db.scalar(q.execution_options(populate_existing=True))
    if not grant:
        raise not_found()
    return LegacyScope(actor.id, owner, grant.manage_brand, grant.edit_projects)


async def delegated_media_allowed(db, actor, oid):
    if not actor or not actor.is_active:
        return False
    if platform_owner(actor):
        target = await db.get(User, oid)
        if target and target.role == "workspace_storage":
            return bool(await db.scalar(select(SaaSWorkspace.id).where(
                SaaSWorkspace.storage_owner_id == oid, SaaSWorkspace.active.is_(True))))
    try:
        await account_scope(db, actor, f"account:{oid}")
        return True
    except HTTPException:
        return False


async def catalogue(db, actor):
    """Never emit another user's names or kit metadata before grant validation."""
    own = platform_owner(actor)
    rows = []
    if actor.role != "saas_member" and not await saas.has_managed_seat(db, actor.id):
        rows.append((actor, True, True))
    if own:
        accounts = (await db.scalars(select(User).where(User.is_active.is_(True),
            User.role.not_in(("workspace_storage", "saas_member")),
            User.id != actor.id, ~User.id.in_(select(SaaSEnrollment.user_id))).order_by(User.username))).all()
        rows.extend((u, True, True) for u in accounts)
    elif actor.role in STAFF_ROLES and not await saas.has_managed_seat(db, actor.id):
        pairs = (await db.execute(select(User, ClientWorkspaceGrant).join(
            ClientWorkspaceGrant, ClientWorkspaceGrant.owner_id == User.id).where(
            ClientWorkspaceGrant.actor_id == actor.id, ClientWorkspaceGrant.active.is_(True),
            User.is_active.is_(True), User.role.not_in(("workspace_storage", "saas_member")),
            ~User.id.in_(select(SaaSEnrollment.user_id))))).all()
        rows.extend((u, g.manage_brand, g.edit_projects) for u,g in pairs if u.id != actor.id)
    result = []
    for u,manage,edit in rows:
        # Show a meaningful label only for a workspace the user can read.
        names = (await db.scalars(select(BrandKit.name).where(BrandKit.user_id == u.id).order_by(BrandKit.updated_at.desc()).limit(3))).all()
        result.append({"id": f"account:{u.id}", "name": u.username + (" — " + ", ".join(names) if names else ""),
                       "personal": u.id == actor.id, "owner_id": u.id, "manage_brand": manage, "edit_projects": edit, "managed": False})
    q = select(SaaSWorkspace).where(SaaSWorkspace.active.is_(True))
    if not own:
        q = q.join(SaaSGrant, SaaSGrant.workspace_id == SaaSWorkspace.id).join(SaaSSeat, SaaSSeat.id == SaaSGrant.seat_id).where(
            SaaSSeat.user_id == actor.id, SaaSSeat.state == "active", SaaSSeat.subscription_id == SaaSWorkspace.subscription_id)
    for w in (await db.scalars(q.order_by(SaaSWorkspace.name))).all():
        try:
            sc = await saas.scope_for(db, actor.id, w.id)
            manage = sc.role in ("manager","editor") and sc.config.features.get("brand_kit", False) and sc.config.features.get("manual_edit",False)
            edit = sc.role in ("manager","editor") and sc.config.features.get("post_creator",False) and sc.config.features.get("manual_edit",False)
        except HTTPException:
            if not own:
                continue
            sub = await db.get(SaaSSubscription, w.subscription_id)
            plan = await db.get(SaaSPlan, sub.plan_code) if sub else None
            manage = bool(plan and plan.config.get("features",{}).get("brand_kit",False))
            # Owner may administer central branding but must hold an entitled
            # seat before consuming subscription generation allowances.
            edit = False
        result.append({"id":w.id,"name":w.name,"personal":False,"owner_id":w.storage_owner_id,
                       "manage_brand":manage,"edit_projects":edit,"managed":True})
    return {"platform_owner":own,"workspaces":result}


def brand_ids(value):
    """References in persisted document/strategy structures, not free text/asset names."""
    if isinstance(value, dict):
        for k,v in value.items():
            if k in ("brandKitId","brand_kit_id") and v is not None and v != "":
                if isinstance(v, bool) or not re.fullmatch(r"[1-9][0-9]{0,9}", str(v)):
                    raise HTTPException(422, "Invalid Brand Kit reference")
                yield int(v)
            elif isinstance(v,(dict,list)):
                yield from brand_ids(v)
    elif isinstance(value,list):
        for item in value:
            yield from brand_ids(item)


async def check_brand_references(db, owner_id, document, prior=None):
    ids = set(brand_ids(document))
    if prior is not None:
        # Historical designs may retain a deleted kit's snapshot. Permit
        # unchanged associations, never new cross-workspace references.
        old = set(brand_ids(prior))
    else:
        old = set()
    if not ids:
        return
    rows = (await db.execute(select(BrandKit.id, BrandKit.user_id).where(BrandKit.id.in_(ids)))).all()
    present = {i for i,u in rows if u == owner_id}
    wrong = {i for i,u in rows if u != owner_id}
    if wrong or ids - present - old:
        raise HTTPException(422, "Brand Kit does not belong to the selected workspace")

def referenced_media_urls(value):
    from urllib.parse import urlsplit
    from app.services.media_access import upload_owner, _TEXT_KEYS
    if isinstance(value, dict):
        for k,v in value.items():
            if k not in _TEXT_KEYS:
                yield from referenced_media_urls(v)
    elif isinstance(value, list):
        for v in value:
            yield from referenced_media_urls(v)
    elif isinstance(value, str):
        try:
            path = urlsplit(value).path
        except ValueError:
            return
        oid = upload_owner(path)
        if oid is not None:
            yield oid, path.rsplit("/",1)[-1]


async def check_workspace_media(db, owner_id, document, prior=None):
    from app.models.asset import Asset
    from app.services.media_access import PUBLISHED_MEDIA, allowed_shared_media
    from app.services.saas_access import native_scope, delegated_scope
    old = set(referenced_media_urls(prior)) if prior is not None else set()
    foreign = {(oid,name) for oid,name in referenced_media_urls(document) if oid != owner_id} - old
    if not foreign:
        return
    markers = {PUBLISHED_MEDIA} if native_scope(owner_id) or delegated_scope.get() else allowed_shared_media(await db.get(User,owner_id))
    for oid,name in foreign:
        if not await db.scalar(select(Asset.id).where(Asset.user_id==oid, Asset.stored_filename==name, Asset.shared_workspace.in_(markers)).limit(1)):
            raise HTTPException(422, "Media does not belong to the selected workspace")
