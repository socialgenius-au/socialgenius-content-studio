"""Explicit adapter for the existing owner-scoped design APIs. Never maps authentication/admin
or provider routes to a storage owner. Unknown routes fail closed for enrolled accounts."""
from contextvars import ContextVar
import re
from app.services.saas import fail, scope_for, has_managed_seat
from app.models.user import User

# Only set during a request resolved against a live grant. Media tokens still name the HUMAN.
media_actor = ContextVar("saas_media_actor", default=None)
workspace_scope = ContextVar("saas_workspace_scope", default=None)

def native_scope(user_id):
    scope=workspace_scope.get()
    return scope if scope and scope.workspace.storage_owner_id==user_id else None

# Every permitted path below has either an existing owner filter, local-only processing,
# or published-collection permissions. New routes are not automatically enabled.
_LOCAL = (
    r"/carousels(?:/[A-Za-z0-9_.-]{1,64}(?:/duplicate)?)?",
    r"/brand-kits(?:/(?:fonts|[0-9]+(?:/duplicate)?))?",
    r"/library-items(?:/[0-9]+)?",
    r"/carousel-templates(?:/[0-9]+(?:/duplicate)?)?",
    r"/assets(?:/(?:integrity|analyse-static-creative|prepare-static-layers|separate-static-artwork|zip|[0-9]+(?:/(?:audio-stream|download|auto-enhance|remove-flat-background|remove-complex-background))?))?",
    r"/upload", r"/video-studio-drafts(?:/(?:reels|reel-calendar-options|reel|[0-9]+(?:/reel-review)?))?",
    r"/carousel-video/jobs(?:/[A-Za-z0-9_.-]+(?:/(?:frames|render|download))?)?",
    r"/video-export/export",
)
# Exports and temporary analysis are non-generation actions; a viewer can download via GET,
# but cannot generate temporary render jobs or mutate editable documents.
_PERSONAL = (
    r"/auth/me", r"/auth/change-password", r"/auth/email/verification/request", r"/media/token",
    r"/saas(?:/.*)?",
    # CI resolves the human and the existing workspace grant itself, never the native storage principal.
    r"/commercial-intelligence(?:/.*)?",
)
_PUBLISHED = (r"/creative-collections/capabilities", r"/creative-collections", r"/creative-collections/[0-9]+/templates/[0-9]+")

def local_allowed(path): return any(re.fullmatch(p,path) for p in _LOCAL)
def personal_allowed(path): return any(re.fullmatch(p,path) for p in _PERSONAL)
def published_allowed(path,method): return method=="GET" and any(re.fullmatch(p,path) for p in _PUBLISHED)

async def resolve_request_user(request, db, actor):
    media_actor.set(None)
    workspace_scope.set(None)
    path=request.url.path.rstrip("/")
    if personal_allowed(path) or published_allowed(path,request.method): return actor
    wid=request.headers.get("X-SG-Workspace")
    managed=actor.role=="saas_member" or await has_managed_seat(db,actor.id)
    if not wid:
        if managed and actor.role!="admin": fail("workspace_required","Choose an authorised workspace from Subscriptions.",403)
        return actor
    if not local_allowed(path):
        # Prevent bypass through legacy paid or unscoped integration endpoints. They remain
        # available in the untouched legacy workflow until the trusted adapter is connected.
        fail("integration_unavailable","This tool is not yet connected to the managed workspace entitlement engine.",403)
    if path=="/upload" and request.query_params.get("job_id") is not None:
        fail("invalid_workspace","Legacy job associations are not supported in managed workspaces.",403)
    write=request.method not in ("GET","HEAD","OPTIONS")
    sc=await scope_for(db,actor.id,wid,write=write,lock=write)
    cfg=sc.config
    if write:
        if not cfg.features.get("manual_edit",False):
            fail("feature_disabled","Manual editing is not enabled.",403)
        if request.method in ("PUT","PATCH") and path.startswith(("/carousels","/video-studio-drafts")) and not cfg.features.get("save",False):
            fail("feature_disabled","Saving is not enabled.",403)
        if path.startswith("/brand-kits") and not cfg.features.get("brand_kit",False):
            fail("feature_disabled","Brand Kit is not enabled.",403)
        if path.startswith(("/carousel-video","/video-export")) and not cfg.features.get("export",False):
            fail("feature_disabled","Export is not enabled.",403)
    if request.method=="GET" and path.endswith("/download") and not cfg.features.get("download",False):
        fail("feature_disabled","Download is not enabled.",403)
    owner=await db.get(User,sc.workspace.storage_owner_id)
    if owner is None or owner.is_active or owner.role!="workspace_storage":
        fail("invalid_workspace","Workspace storage is unavailable.",503)
    request.state.saas_scope=sc
    workspace_scope.set(sc)
    media_actor.set((actor.id,owner.id))
    return owner
