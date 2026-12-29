"""SG-SAAS-01 authenticated universal plan, subscription, seat and entitlement API.
No client-facing endpoint can settle a paid generation or claim provider expenditure.
"""
from datetime import datetime, timedelta
from typing import Literal
import secrets
import re
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.deps import current_user
from app.limiter import limiter
from app.models.saas import SaaSPlan,SaaSSubscription,SaaSWorkspace,SaaSSeat,SaaSGrant,SaaSUsage,SaaSAudit,SaaSBillingEvent
from app.models.user import User
from app.services import saas as s
from app.services.client_workspace import global_admin
from app.services.saas_policy import PlanConfig, month

router=APIRouter()

async def admin(actor: User=Depends(current_user)):
    if not global_admin(actor): s.fail("admin_required","Administrator access required.",403)
    return actor

class Body(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True)

class PlanBody(Body):
    code:str=Field(pattern=r"^[a-z][a-z0-9_]{1,49}$")
    name:str=Field(min_length=1,max_length=100)
    active:bool=True
    config:PlanConfig
    expected_revision:int|None=None

class SubscriptionBody(Body):
    name:str=Field(min_length=1,max_length=120)
    plan_code:str=Field(min_length=1,max_length=50)
    owner_user_id:int
    workspace_name:str=Field(min_length=1,max_length=120)
    status:Literal["active","trial"]="active"
    renews_at:datetime|None=None

class SubscriptionChange(Body):
    plan_code:str|None=None
    status:Literal["active","trial","cancelled","expired","suspended"]|None=None
    payment_status:Literal["not_configured","pending","paid","unpaid","refunded"]|None=None
    ends_at:datetime|None=None
    renews_at:datetime|None=None

class WorkspaceBody(Body):
    name:str=Field(min_length=1,max_length=120)
    ops_client_id:str|None=Field(default=None,max_length=64)

class InviteBody(Body):
    email:str=Field(min_length=3,max_length=255)
    workspace_ids:list[str]=Field(min_length=1,max_length=100)
    role:Literal["manager","editor","viewer"]="editor"
    manager:bool=False

class SeatChange(Body):
    state:Literal["active","inactive"]|None=None
    workspace_ids:list[str]|None=Field(default=None,max_length=100)
    role:Literal["manager","editor","viewer"]="editor"
    manager:bool|None=None

class InviteAccept(Body):
    token:str=Field(min_length=32,max_length=128)

class InviteRegister(InviteAccept):
    model_config=ConfigDict(extra="forbid")
    username:str=Field(min_length=3,max_length=64,pattern=r"^[A-Za-z0-9_.-]+$")
    password:str=Field(min_length=12,max_length=72)

async def commit(db):
    try: await db.commit()
    except IntegrityError:
        await db.rollback()
        s.fail("conflict","A conflicting record already exists. Refresh and retry.")

@router.get("/me")
async def me(actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    seats=(await db.execute(select(SaaSSeat).where(SaaSSeat.user_id==actor.id))).scalars().all()
    items=[]
    for seat in seats:
        if seat.state!="active": continue
        pairs=(await db.execute(select(SaaSWorkspace,SaaSGrant).join(SaaSGrant,SaaSGrant.workspace_id==SaaSWorkspace.id)
                    .where(SaaSGrant.seat_id==seat.id,SaaSWorkspace.subscription_id==seat.subscription_id,SaaSWorkspace.active.is_(True)))).all()
        items.extend({**s.workspace_view(w),"role":g.role,"manager":seat.manager} for w,g in pairs)
    return {"managed":await s.has_managed_seat(db,actor.id) or actor.role=="saas_member","administrator":global_admin(actor),"workspaces":items}

@router.get("/workspaces/{wid}")
async def workspace(wid:str,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    return await s.entitlement(db,await s.scope_for(db,actor.id,wid))

@router.get("/admin/plans")
async def plans(_:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    return [s.plan_view(p) for p in (await db.execute(select(SaaSPlan).order_by(SaaSPlan.code))).scalars()]

@router.post("/admin/plans")
async def create_plan(body:PlanBody,actor:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    if await db.get(SaaSPlan,body.code): s.fail("exists","Plan already exists.")
    plan=SaaSPlan(code=body.code,name=body.name,active=body.active,config=body.config.model_dump(),revision=1)
    db.add(plan); s.audit(db,actor.id,None,"plan.created",body.code,config=plan.config)
    await commit(db)
    return s.plan_view(plan)

@router.put("/admin/plans/{code}")
async def update_plan(code:str,body:PlanBody,actor:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    plan=await s.lock_plan(db,code)
    if body.code!=code or body.expected_revision!=plan.revision: s.fail("plan_changed","Plan has changed; reload before saving.")
    subs=(await db.execute(select(SaaSSubscription.id).where(SaaSSubscription.plan_code==code))).scalars().all()
    for sid in subs:
        if await s.count_seats(db,sid)>body.config.seat_limit: s.fail("seat_limit","Deactivate excess seats before lowering this limit.")
        if body.config.client_limit is not None and await s.count_clients(db,sid)>body.config.client_limit: s.fail("client_limit","Workspace limit is below existing workspaces.")
    old=plan.config
    plan.name=body.name;plan.active=body.active;plan.config=body.config.model_dump();plan.revision+=1
    s.audit(db,actor.id,None,"plan.updated",code,previous=old,config=plan.config,revision=plan.revision)
    await commit(db)
    return s.plan_view(plan)

@router.get("/admin/users")
async def users(_:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    rows=(await db.execute(select(User).where(User.is_active.is_(True),User.role!="workspace_storage").order_by(User.username).limit(500))).scalars()
    return [{"id":u.id,"username":u.username,"email":u.email} for u in rows]

@router.get("/admin/subscriptions")
async def subscriptions(_:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    rows=(await db.execute(select(SaaSSubscription).order_by(SaaSSubscription.created_at.desc()).limit(500))).scalars().all()
    return [{**s.sub_view(row),"seats":await s.count_seats(db,row.id),"clients":await s.count_clients(db,row.id),"usage":await s.usage_values(db,row.id,month(),["posts","carousels","reels","ai_images","api_requests"])} for row in rows]

@router.post("/admin/subscriptions")
async def create_subscription(body:SubscriptionBody,actor:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    plan=await s.lock_plan(db,body.plan_code)
    if not plan.active: s.fail("plan_disabled","This plan is inactive.")
    owner=await db.get(User,body.owner_user_id)
    if not owner or not owner.is_active or owner.role=="workspace_storage": s.fail("user_not_found","Choose an active existing account.",404)
    cfg=PlanConfig.model_validate(plan.config)
    if body.status=="trial" and not cfg.trial_days: s.fail("trial_unconfigured","Trial duration must be configured.")
    start=s.now()
    sub=SaaSSubscription(id=s.uid(),name=body.name,plan_code=plan.code,status=body.status,
        starts_at=start,ends_at=start+timedelta(days=cfg.trial_days) if body.status=="trial" else None,
        renews_at=body.renews_at,payment_status="not_configured")
    db.add(sub);await db.flush()
    w=await s.create_workspace(db,sub,plan,body.workspace_name)
    seat=SaaSSeat(id=s.uid(),subscription_id=sub.id,user_id=owner.id,email=owner.email.lower(),state="active",manager=True)
    db.add(seat);await db.flush();await s.enroll(db,owner.id)
    db.add(SaaSGrant(seat_id=seat.id,workspace_id=w.id,role="manager"))
    s.audit(db,actor.id,sub.id,"subscription.created",sub.id,workspace_id=w.id,owner_user_id=owner.id)
    s.billing(db,sub,"created",plan);await commit(db)
    return {**s.sub_view(sub),"workspace":s.workspace_view(w)}

@router.patch("/admin/subscriptions/{sid}")
async def change_subscription(sid:str,body:SubscriptionChange,actor:User=Depends(admin),db:AsyncSession=Depends(get_db)):
    # Lock both plan codes in lexical order before touching the subscription (prevents cross-upgrade deadlocks).
    oldcode=await db.scalar(select(SaaSSubscription.plan_code).where(SaaSSubscription.id==sid))
    if oldcode is None:s.fail("not_found","Subscription not found.",404)
    for code in sorted({oldcode,body.plan_code or oldcode}): await s.lock_plan(db,code)
    if await db.scalar(select(SaaSSubscription.plan_code).where(SaaSSubscription.id==sid))!=oldcode:s.fail("subscription_changed","Subscription changed; retry.")
    sub,oldplan=await s.lock_subscription(db,sid)
    if sub.plan_code!=oldcode:s.fail("subscription_changed","Subscription changed; retry.")
    plan=await db.get(SaaSPlan,body.plan_code or oldcode,populate_existing=True)
    cfg=PlanConfig.model_validate(plan.config)
    if body.plan_code and (not plan.active or await s.count_seats(db,sid)>cfg.seat_limit or
         (cfg.client_limit is not None and await s.count_clients(db,sid)>cfg.client_limit)):
        s.fail("plan_incompatible","Target plan is inactive or existing seats/client workspaces exceed its limits.")
    before=s.sub_view(sub)
    sub.plan_code=plan.code
    for k in ("status","payment_status","ends_at","renews_at"):
        if k in body.model_fields_set:
            v=getattr(body,k)
            if k in ("status","payment_status") and v is None:s.fail("invalid_status","Status cannot be empty.",422)
            setattr(sub,k,v)
    if sub.status=="trial" and (not cfg.trial_days or sub.ends_at is None):s.fail("trial_unconfigured","Trial requires an approved duration and expiration.")
    s.audit(db,actor.id,sid,"subscription.updated",sid,previous_plan=before["plan_code"],plan=sub.plan_code,status=sub.status)
    s.billing(db,sub,"updated",plan);await commit(db)
    return s.sub_view(sub)

@router.get("/subscriptions/{sid}")
async def business(sid:str,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    await s.manager(db,actor,sid)
    sub=await db.get(SaaSSubscription,sid)
    if not sub:s.fail("not_found","Subscription not found.",404)
    plan=await db.get(SaaSPlan,sub.plan_code)
    cfg=PlanConfig.model_validate(plan.config);per=month()
    seats=(await db.execute(select(SaaSSeat).where(SaaSSeat.subscription_id==sid).order_by(SaaSSeat.id))).scalars().all()
    ws=(await db.execute(select(SaaSWorkspace).where(SaaSWorkspace.subscription_id==sid).order_by(SaaSWorkspace.name))).scalars().all()
    grants=(await db.execute(select(SaaSGrant).join(SaaSSeat,SaaSSeat.id==SaaSGrant.seat_id).where(SaaSSeat.subscription_id==sid))).scalars().all()
    history=(await db.execute(select(SaaSAudit).where(SaaSAudit.subscription_id==sid).order_by(SaaSAudit.id.desc()).limit(50))).scalars()
    events=(await db.execute(select(SaaSBillingEvent).where(SaaSBillingEvent.subscription_id==sid).order_by(SaaSBillingEvent.id.desc()).limit(50))).scalars()
    actors=(await db.execute(select(User.id,User.username).join(SaaSUsage,SaaSUsage.actor_id==User.id).where(SaaSUsage.subscription_id==sid,SaaSUsage.period==per).distinct().order_by(User.id))).all()
    return {"subscription":s.sub_view(sub),"plan":s.plan_view(plan),"period":per,
        "individual_usage":[{"user_id":u.id,"username":u.username,"usage":await s.usage_values(db,sid,per,s.reporting_metrics(cfg),actor=u.id)} for u in actors],
        "usage":await s.usage_values(db,sid,per,s.reporting_metrics(cfg)),
        "seats":[{**s.seat_view(seat),"grants":[{"workspace_id":g.workspace_id,"role":g.role} for g in grants if g.seat_id==seat.id],
                    "usage":await s.usage_values(db,sid,per,s.reporting_metrics(cfg),seat=seat.id)} for seat in seats],
        "workspaces":[{**s.workspace_view(w),"usage":await s.usage_values(db,sid,per,s.reporting_metrics(cfg),workspace=w.id)} for w in ws],
        "audit":[{"action":a.action,"actor_id":a.actor_id,"subject":a.subject,"created_at":a.created_at,"details":a.details} for a in history],
        "billing":[{"action":e.action,"created_at":e.created_at,"snapshot":e.snapshot} for e in events]}

@router.post("/subscriptions/{sid}/workspaces")
async def new_workspace(sid:str,body:WorkspaceBody,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    await s.manager(db,actor,sid);sub,plan=await s.lock_subscription(db,sid);await s.manager(db,actor,sid)
    # Only global admins may bind the external Ops client identifier; no client data is copied.
    if body.ops_client_id and not global_admin(actor):s.fail("admin_required","External client mapping requires administrator access.",403)
    w=await s.create_workspace(db,sub,plan,body.name,body.ops_client_id)
    seats=(await db.execute(select(SaaSSeat).where(SaaSSeat.subscription_id==sid,SaaSSeat.manager.is_(True),SaaSSeat.state=="active"))).scalars()
    for seat in seats:db.add(SaaSGrant(seat_id=seat.id,workspace_id=w.id,role="manager"))
    s.audit(db,actor.id,sid,"workspace.created",w.id,name=w.name);await commit(db)
    return s.workspace_view(w)

async def set_grants(db,seat,workspace_ids,role):
    ids=set(workspace_ids)
    rows=(await db.execute(select(SaaSWorkspace.id).where(SaaSWorkspace.subscription_id==seat.subscription_id,SaaSWorkspace.id.in_(ids),SaaSWorkspace.active.is_(True)))).scalars().all()
    if set(rows)!=ids:s.fail("invalid_workspace","Every assignment must belong to this subscription.",422)
    await db.execute(delete(SaaSGrant).where(SaaSGrant.seat_id==seat.id))
    for wid in ids:db.add(SaaSGrant(seat_id=seat.id,workspace_id=wid,role=role))

def check_email(value):
    email=value.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",email):s.fail("invalid_email","Enter a valid email address.",422)
    return email

async def make_invite(db,actor,sid,body,seat_id=None):
    await s.manager(db,actor,sid);sub,plan=await s.lock_subscription(db,sid);await s.manager(db,actor,sid)
    email=check_email(body.email)
    existing=await db.scalar(select(SaaSSeat).where(SaaSSeat.subscription_id==sid,SaaSSeat.email==email,SaaSSeat.state.in_(("active","invited"))))
    if existing and existing.id!=seat_id:s.fail("seat_exists","That email already has an allocated seat.")
    seat=await db.get(SaaSSeat,seat_id) if seat_id else None
    if seat_id and (not seat or seat.subscription_id!=sid):s.fail("not_found","Seat not found.",404)
    if seat and seat.manager:s.fail("manager_seat","Manager seats must be demoted by an administrator before reassignment.")
    await s.ensure_seat_capacity(db,sub,plan,extra=0 if seat and seat.state in ("active","invited") else 1)
    if body.manager and not global_admin(actor):s.fail("admin_required","Only an administrator may grant subscription management.",403)
    if not seat and not seat_id:
        seat=await db.scalar(select(SaaSSeat).where(SaaSSeat.subscription_id==sid,SaaSSeat.state=="inactive",SaaSSeat.manager.is_(False)).order_by(SaaSSeat.id).limit(1))
    if not seat:
        seat=SaaSSeat(id=s.uid(),subscription_id=sid,email=email,state="invited",manager=body.manager)
        db.add(seat)
    raw=secrets.token_urlsafe(32)
    previous=seat.user_id
    seat.user_id=None;seat.email=email;seat.state="invited";seat.manager=body.manager
    seat.invite_hash=s.token_hash(raw);seat.invite_expires=s.now()+timedelta(days=7)
    await db.flush();await set_grants(db,seat,body.workspace_ids,body.role)
    s.audit(db,actor.id,sid,"seat.reassigned" if seat_id else "seat.invited",seat.id,previous_user_id=previous,workspace_ids=body.workspace_ids)
    await commit(db)
    # Returned ONCE to the manager, to deliver securely to the named invitee. No new mail provider.
    return {"seat":s.seat_view(seat),"invitation_token":raw}

@router.post("/subscriptions/{sid}/seats")
async def invite(sid:str,body:InviteBody,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    return await make_invite(db,actor,sid,body)

@router.post("/subscriptions/{sid}/seats/{seat_id}/reassign")
async def reassign(sid:str,seat_id:str,body:InviteBody,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    return await make_invite(db,actor,sid,body,seat_id)

@router.patch("/subscriptions/{sid}/seats/{seat_id}")
async def change_seat(sid:str,seat_id:str,body:SeatChange,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    await s.manager(db,actor,sid);sub,plan=await s.lock_subscription(db,sid);await s.manager(db,actor,sid)
    seat=await db.get(SaaSSeat,seat_id,populate_existing=True)
    if not seat or seat.subscription_id!=sid:s.fail("not_found","Seat not found.",404)
    if seat.manager and not global_admin(actor):s.fail("admin_required","Only an administrator may modify a manager seat.",403)
    if body.manager is not None:
        if not global_admin(actor):s.fail("admin_required","Only an administrator may change manager permissions.",403)
        seat.manager=body.manager
    if body.state=="active":
        person=await db.get(User,seat.user_id) if seat.user_id else None
        if not person or not person.is_active:s.fail("accept_invitation","Seat must be accepted by an active user.")
        await s.ensure_seat_capacity(db,sub,plan,extra=0 if seat.state in ("active","invited") else 1)
        seat.state="active"
    elif body.state=="inactive":
        seat.state="inactive";seat.invite_hash=None;seat.invite_expires=None
    if body.workspace_ids is not None:await set_grants(db,seat,body.workspace_ids,body.role)
    s.audit(db,actor.id,sid,"seat.updated",seat.id,state=seat.state,manager=seat.manager,workspace_ids=body.workspace_ids)
    await commit(db);return s.seat_view(seat)

async def resolve_invite(db,raw):
    seat=await db.scalar(select(SaaSSeat).where(SaaSSeat.invite_hash==s.token_hash(raw)))
    if not seat:s.fail("invalid_invite","Invitation is invalid or expired.",400)
    sub,plan=await s.lock_subscription(db,seat.subscription_id)
    seat=await db.get(SaaSSeat,seat.id,populate_existing=True)
    if seat.state!="invited" or seat.invite_hash!=s.token_hash(raw) or seat.invite_expires is None or s.aware(seat.invite_expires)<=s.now():s.fail("invalid_invite","Invitation is invalid or expired.",400)
    await s.ensure_seat_capacity(db,sub,plan,extra=0)
    return seat

async def accept(db,seat,person):
    if person.email.lower()!=seat.email:s.fail("invalid_invite","Sign in using the invited email address.",403)
    if await db.scalar(select(SaaSSeat.id).where(SaaSSeat.subscription_id==seat.subscription_id,SaaSSeat.user_id==person.id,SaaSSeat.id!=seat.id)):
        s.fail("seat_exists","This account already has a seat in the subscription.")
    seat.user_id=person.id;seat.state="active";seat.invite_hash=None;seat.invite_expires=None
    await s.enroll(db,person.id)
    s.audit(db,person.id,seat.subscription_id,"seat.accepted",seat.id)
    await commit(db)
    return {"message":"Invitation accepted. Open Subscriptions to choose your workspace."}

@router.post("/invitations/accept")
@limiter.limit("5/minute")
async def accept_invitation(request:Request,body:InviteAccept,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    seat=await resolve_invite(db,body.token)
    if actor.email_verified_at is None:s.fail("email_unverified","Verify your account email using the existing authentication flow first.",403)
    return await accept(db,seat,actor)

@router.post("/invitations/register")
@limiter.limit("5/minute")
async def register_invitation(request:Request,body:InviteRegister,db:AsyncSession=Depends(get_db)):
    seat=await resolve_invite(db,body.token)
    if await db.scalar(select(User.id).where(func.lower(User.email)==seat.email)):s.fail("sign_in","An account already exists for that email. Sign in and accept the invitation.",409)
    from app.services.auth import hash_password
    from app.services.password_policy import validate_new_password
    # Existing password policy/hash and User identity; not a second authentication system.
    errors=validate_new_password(body.password,body.username,seat.email)
    if errors:s.fail("invalid_password"," ".join(errors),422)
    person=User(username=body.username,email=seat.email,hashed_password=hash_password(body.password),role="saas_member",is_active=True)
    db.add(person)
    try:await db.flush()
    except IntegrityError:
        await db.rollback();s.fail("conflict","Username or email already exists.")
    return await accept(db,seat,person)

class CheckBody(Body):
    tool:str=Field(pattern=r"^[a-z][a-z0-9_]{0,49}$")
    units:dict[str,int]
    alternatives:int=Field(ge=1,le=100)
    provider:str|None=Field(default=None,max_length=50)
    ceiling_micros:int=Field(default=0,ge=0,le=10**12)

@router.post("/workspaces/{wid}/check")
@limiter.limit("20/minute")
async def check_generation(request:Request,wid:str,body:CheckBody,actor:User=Depends(current_user),db:AsyncSession=Depends(get_db)):
    """Advisory only. The trusted adapter must reserve again immediately before dispatch."""
    try:
        await s.reserve_generation(db,actor_id=actor.id,workspace_id=wid,request_key="advisory:"+s.uid(),
            tool=body.tool,units=body.units,alternatives=body.alternatives,fingerprint=s.digest(body.model_dump()),
            provider=body.provider,ceiling_micros=body.ceiling_micros)
        return {"authorised":True,"advisory":True}
    finally:
        await db.rollback()
