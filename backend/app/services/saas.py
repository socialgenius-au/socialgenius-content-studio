"""Single subscription authority. All mutations serialize on plan then subscription.
No provider call is made here. A trusted adapter reserves, commits BEFORE calling a provider,
then settles from its receipt. Native document creation uses the same transaction instead.
"""
from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
import secrets
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.saas import SaaSPlan, SaaSSubscription, SaaSWorkspace, SaaSSeat, SaaSGrant, SaaSUsage, SaaSAudit, SaaSBillingEvent, SaaSEnrollment
from app.services.saas_policy import PlanConfig, initial_plans, allowance, month, FEATURE_FOR_METRIC

def uid(): return str(uuid4())
def now(): return datetime.now(timezone.utc)
def aware(d): return d.replace(tzinfo=timezone.utc) if d is not None and d.tzinfo is None else d
def fail(code, message, status=409):
    raise HTTPException(status, {"code": code, "message": message})
def digest(value): return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
def token_hash(raw): return hashlib.sha256(raw.encode()).hexdigest()

async def seed_plans(db):
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    for code, name, config in initial_plans():
        await db.execute(insert(SaaSPlan).values(code=code,name=name,config=config,active=True,revision=1).on_conflict_do_nothing(index_elements=["code"]))
    await db.commit()

def audit(db, actor, subscription, action, subject, **details):
    db.add(SaaSAudit(actor_id=actor, subscription_id=subscription, action=action, subject=subject, details=details))

def billing(db, sub, action, plan=None):
    db.add(SaaSBillingEvent(subscription_id=sub.id,action=action,snapshot={
        "plan_code":sub.plan_code,"status":sub.status,"payment_status":sub.payment_status,
        "commercial_terms":{k:plan.config.get(k) for k in ("price_minor","seat_price_minor","currency","billing_period")} if plan else None,
        "starts_at":sub.starts_at.isoformat(),"ends_at":sub.ends_at.isoformat() if sub.ends_at else None,
        "renews_at":sub.renews_at.isoformat() if sub.renews_at else None}))

async def lock_plan(db, code):
    # UPDATE (not only FOR UPDATE) also obtains SQLite's write lock in isolated test runs.
    # PostgreSQL locks the single plan row until transaction end. No revision bump for reads.
    hit = await db.execute(update(SaaSPlan).where(SaaSPlan.code==code).values(revision=SaaSPlan.revision).returning(SaaSPlan.code))
    if hit.scalar_one_or_none() is None: fail("plan_not_found","Plan not found.",404)
    return await db.get(SaaSPlan,code,populate_existing=True)

async def lock_subscription(db, sid):
    code = await db.scalar(select(SaaSSubscription.plan_code).where(SaaSSubscription.id==sid))
    if code is None: fail("subscription_not_found","Subscription not found.",404)
    plan = await lock_plan(db,code)
    hit = await db.execute(update(SaaSSubscription).where(SaaSSubscription.id==sid, SaaSSubscription.plan_code==code)
                           .values(status=SaaSSubscription.status).returning(SaaSSubscription.id))
    if hit.scalar_one_or_none() is None: fail("subscription_changed","Subscription changed; retry.")
    return await db.get(SaaSSubscription,sid,populate_existing=True),plan

def is_live(sub, plan, at=None):
    at=at or now()
    return plan.active and sub.status in ("active","trial") and aware(sub.starts_at)<=at and (sub.ends_at is None or aware(sub.ends_at)>at)

@dataclass(frozen=True)
class Scope:
    actor_id:int
    subscription:SaaSSubscription
    workspace:SaaSWorkspace
    seat:SaaSSeat
    plan:SaaSPlan
    role:str

    @property
    def config(self): return PlanConfig.model_validate(self.plan.config)

async def manager(db, actor, sid):
    from app.services.client_workspace import global_admin
    if global_admin(actor): return
    seat=await db.scalar(select(SaaSSeat).where(SaaSSeat.subscription_id==sid,SaaSSeat.user_id==actor.id,
                                                SaaSSeat.state=="active",SaaSSeat.manager.is_(True)))
    if not seat: fail("not_found","Subscription not found.",404)

async def scope_for(db, actor_id, wid, *, write=False, lock=False):
    # The submitted workspace id is only a selector, not an authorisation.
    actor=await db.get(User,actor_id,populate_existing=True)
    if not actor or not actor.is_active: fail("not_found","Workspace not found.",404)
    w=await db.get(SaaSWorkspace,wid,populate_existing=True)
    if w is None or not w.active: fail("not_found","Workspace not found.",404)
    if lock:
        sub,plan=await lock_subscription(db,w.subscription_id)
        w=await db.get(SaaSWorkspace,wid,populate_existing=True)
        if not w or not w.active: fail("not_found","Workspace not found.",404)
    else:
        sub=await db.get(SaaSSubscription,w.subscription_id,populate_existing=True)
        if sub is None: fail("not_found","Workspace not found.",404)
        plan=await db.get(SaaSPlan,sub.plan_code,populate_existing=True)
    if not plan: fail("not_found","Workspace not found.",404)
    seat=await db.scalar(select(SaaSSeat).where(SaaSSeat.subscription_id==sub.id,SaaSSeat.user_id==actor_id,
                                               SaaSSeat.state=="active").execution_options(populate_existing=True))
    grant=await db.get(SaaSGrant,(seat.id,w.id),populate_existing=True) if seat else None
    if not grant: fail("not_found","Workspace not found.",404)
    if write and grant.role not in ("manager","editor"): fail("read_only","This workspace role is read-only.",403)
    return Scope(actor_id,sub,w,seat,plan,grant.role)

async def has_managed_seat(db, actor_id):
    return (await db.get(SaaSEnrollment,actor_id)) is not None

async def enroll(db, actor_id):
    insert=pg_insert if db.get_bind().dialect.name=="postgresql" else sqlite_insert
    await db.execute(insert(SaaSEnrollment).values(user_id=actor_id).on_conflict_do_nothing(index_elements=["user_id"]))

async def workspace_media_allowed(db, actor_id, owner_id):
    return bool(await db.scalar(select(SaaSWorkspace.id).join(SaaSGrant,SaaSGrant.workspace_id==SaaSWorkspace.id)
        .join(SaaSSeat,SaaSSeat.id==SaaSGrant.seat_id).join(User,User.id==SaaSSeat.user_id)
        .where(SaaSWorkspace.storage_owner_id==owner_id,SaaSWorkspace.active.is_(True),SaaSSeat.user_id==actor_id,
               SaaSSeat.subscription_id==SaaSWorkspace.subscription_id,SaaSSeat.state=="active",User.is_active.is_(True)).limit(1)))

async def count_seats(db,sid):
    return await db.scalar(select(func.count()).select_from(SaaSSeat).where(SaaSSeat.subscription_id==sid,SaaSSeat.state.in_(("active","invited"))))

async def count_clients(db,sid):
    return await db.scalar(select(func.count()).select_from(SaaSWorkspace).where(SaaSWorkspace.subscription_id==sid,SaaSWorkspace.active.is_(True)))

async def ensure_seat_capacity(db, sub, plan, extra=1):
    if not is_live(sub,plan): fail("inactive","Subscription is not active.",403)
    if await count_seats(db,sub.id)+extra>PlanConfig.model_validate(plan.config).seat_limit:
        fail("seat_limit","No seats are available.")

async def create_workspace(db, sub, plan, name, ops_client_id=None):
    cfg=PlanConfig.model_validate(plan.config)
    if not is_live(sub,plan): fail("inactive","Subscription is not active.",403)
    if cfg.client_limit is None or await count_clients(db,sub.id)>=cfg.client_limit:
        fail("client_limit","Client workspace limit is reached or unconfigured.")
    wid=uid()
    # An intentionally disabled principal keeps all existing owner-scoped native models,
    # media paths and file validations intact. It has no usable password or login.
    from app.services.auth import hash_password
    owner=User(username="workspace_"+wid.replace("-",""),email=f"{wid}@workspace.invalid",
               hashed_password=hash_password(secrets.token_urlsafe(32)),role="workspace_storage",is_active=False)
    db.add(owner); await db.flush()
    w=SaaSWorkspace(id=wid,subscription_id=sub.id,name=name,storage_owner_id=owner.id,ops_client_id=ops_client_id,active=True)
    db.add(w); await db.flush()
    return w

def plan_view(plan):
    return {"code":plan.code,"name":plan.name,"active":plan.active,"revision":plan.revision,"config":plan.config}

def sub_view(sub):
    return {"id":sub.id,"name":sub.name,"plan_code":sub.plan_code,"status":sub.status,"payment_status":sub.payment_status,
            "starts_at":sub.starts_at,"ends_at":sub.ends_at,"renews_at":sub.renews_at}

def workspace_view(w):
    return {"id":w.id,"name":w.name,"subscription_id":w.subscription_id,"ops_client_id":w.ops_client_id,"active":w.active}

def seat_view(s):
    return {"id":s.id,"user_id":s.user_id,"email":s.email,"state":s.state,"manager":s.manager,"invite_expires":s.invite_expires}

def filters(sid, period, seat=None, workspace=None, actor=None):
    where=[SaaSUsage.subscription_id==sid,SaaSUsage.period==period]
    if seat is not None: where.append(SaaSUsage.seat_id==seat)
    if workspace is not None: where.append(SaaSUsage.workspace_id==workspace)
    if actor is not None: where.append(SaaSUsage.actor_id==actor)
    return where

def metric_expr(metric):
    # JSON integer extraction works on PostgreSQL and SQLite. Failed operations only retain
    # actual internal provider units; successful logical posts count once, not per alternative.
    actual = func.coalesce(SaaSUsage.actual[metric].as_integer(),0)
    planned = func.coalesce(SaaSUsage.planned[metric].as_integer(),0)
    if metric in ("ai_images","video_seconds","api_requests","revision_events"):
        return case((SaaSUsage.state.in_(("reserved","uncertain")),planned),else_=actual)
    return case((SaaSUsage.state.in_(("reserved","uncertain")),planned),(SaaSUsage.state=="succeeded",actual),else_=0)

def cost_expr():
    return case((or_(SaaSUsage.state.in_(("reserved","uncertain")), SaaSUsage.actual_micros.is_(None)),case((func.coalesce(SaaSUsage.actual_micros,0)>SaaSUsage.ceiling_micros,SaaSUsage.actual_micros),else_=SaaSUsage.ceiling_micros)),
                else_=SaaSUsage.actual_micros)

async def usage_values(db, sid, period, metrics, *, seat=None, workspace=None, actor=None):
    metrics=list(metrics)
    where=filters(sid,period,seat,workspace,actor)
    fields=[func.coalesce(func.sum(metric_expr(m)),0) for m in metrics]
    row=(await db.execute(select(*fields,func.coalesce(func.sum(cost_expr()),0),
        func.coalesce(func.sum(SaaSUsage.actual_micros),0),
        func.count(SaaSUsage.id),func.coalesce(func.sum(case((SaaSUsage.state=="failed",1),else_=0)),0),
        func.coalesce(func.sum(case((SaaSUsage.state.in_(("reserved","uncertain")),1),else_=0)),0),
        func.coalesce(func.sum(case((SaaSUsage.actual_micros.is_(None),1),else_=0)),0)).where(*where))).one()
    return {"units":dict(zip(metrics,map(int,row[:len(metrics)]))),"budget_held_micros":int(row[-6]),
            "actual_micros":int(row[-5]),"requests":int(row[-4]),"failed":int(row[-3]),"unsettled":int(row[-2]),"unknown_cost_requests":int(row[-1])}

def reporting_metrics(config):
    return list(dict.fromkeys([*config.allowances,"posts","carousels","slides","reels","ai_images","video_seconds","revisions","api_requests","revision_events"]))

async def entitlement(db, scope):
    cfg=scope.config
    period=month()
    seat=None if cfg.allowance_mode=="pooled" else scope.seat.id
    usage=await usage_values(db,scope.subscription.id,period,reporting_metrics(cfg),seat=seat)
    limits={k:allowance(cfg,k) for k in cfg.allowances}
    remaining={k:None if v is None else max(0,v-usage["units"].get(k,0)) for k,v in limits.items()}
    return {"workspace":workspace_view(scope.workspace),"subscription":sub_view(scope.subscription),"plan":plan_view(scope.plan),
            "role":scope.role,"seat_id":scope.seat.id,"manager":scope.seat.manager,"period":period,
            "generation_active":is_live(scope.subscription,scope.plan),"limits":limits,"remaining":remaining,
            "usage":usage,"workspace_usage":await usage_values(db,scope.subscription.id,period,reporting_metrics(cfg),workspace=scope.workspace.id,actor=None if scope.role=="manager" else scope.actor_id),
            "available_seats":max(0,cfg.seat_limit-await count_seats(db,scope.subscription.id))}

def valid_units(units):
    if not units or len(units)>100 or any(not re.fullmatch(r"[a-z][a-z0-9_]{0,49}",k) or type(v) is not int or v<0 or v>10**12 for k,v in units.items()):
        fail("invalid_usage","Invalid usage units.",422)

async def reserve_generation(db, *, actor_id, workspace_id, request_key, tool, units, alternatives=1, fingerprint,
                             provider=None, ceiling_micros=0, retry_of=None, at=None):
    """Trusted backend only: returns (row, fresh). Never call provider if fresh=False.
    Caller MUST commit the reservation before network I/O; settle with an independent fresh transaction.
    For purely local native creation use the same transaction as the document and settlement.
    """
    valid_units(units)
    if not 1<=len(request_key)<=160 or not re.fullmatch(r"[a-f0-9]{64}",fingerprint) or type(alternatives) is not int or alternatives<1:
        fail("invalid_request","Invalid idempotency key or request details.",422)
    if type(ceiling_micros) is not int or not 0<=ceiling_micros<=10**12 or (provider is None and ceiling_micros!=0):
        fail("invalid_cost","Invalid cost ceiling.",422)
    at=at or now()
    sc=await scope_for(db,actor_id,workspace_id,write=True,lock=True); cfg=sc.config; sid=sc.subscription.id
    old=await db.scalar(select(SaaSUsage).where(SaaSUsage.subscription_id==sid,SaaSUsage.request_key==request_key))
    if old:
        if (old.actor_id,old.workspace_id,old.fingerprint,old.tool,old.alternatives,old.provider,old.ceiling_micros,old.requested,old.retry_of)!=(actor_id,workspace_id,fingerprint,tool,alternatives,provider,ceiling_micros,units,retry_of):
            fail("idempotency_conflict","Request key is already in use.")
        return old,False
    if not is_live(sc.subscription,sc.plan,at): fail("inactive","Subscription is not active.",403)
    if not cfg.features.get(tool,False): fail("tool_disabled","This tool is not enabled on the plan.",403)
    if alternatives>cfg.alternatives: fail("alternatives_limit","Too many creative alternatives.",403)
    if retry_of:
        prior=await db.get(SaaSUsage,retry_of)
        if (not prior or prior.subscription_id!=sid or prior.workspace_id!=workspace_id or prior.actor_id!=actor_id
                or prior.state!="failed" or prior.fingerprint!=fingerprint):
            fail("retry_not_allowed","Only an explicitly failed matching request can be retried.")
        if await db.scalar(select(SaaSUsage.id).where(SaaSUsage.retry_of==retry_of,SaaSUsage.state.in_(("reserved","succeeded","uncertain"))).limit(1)):
            fail("retry_exists","That failed request already has a retry.")
    if units.get("posts",0)>1: fail("invalid_usage","One post per generation request.",422)
    # Four alternatives are still one logical post. Image units are independently reserved.
    if provider and units.get("api_requests",0)<1: fail("unknown_cost","Provider calls require request units.",422)
    if provider is None and any(units.get(m,0)>0 for m in ("api_requests","ai_images","video_seconds")):
        fail("provider_required","Provider units require a trusted provider adapter.",422)
    per=month(at)
    seat=None if cfg.allowance_mode=="pooled" else sc.seat.id
    effective=dict(units)
    if "revisions" in effective and cfg.revision_policy=="post":
        effective["posts"]=effective.get("posts",0)+effective["revisions"]
    if cfg.revision_policy in ("post","included"):
        effective.pop("revisions",None)
    used=await usage_values(db,sid,per,effective,seat=seat)
    for k,n in effective.items():
        if not n: continue
        feature=FEATURE_FOR_METRIC.get(k)
        if feature and not cfg.features.get(feature,False): fail("tool_disabled",f"{feature} is not enabled.",403)
        limit=allowance(cfg,k)
        if limit is None: fail("allowance_unconfigured",f"{k} allowance is not configured.",403)
        # post-charged revisions are represented as posts in the persisted quota dimensions.
        if used["units"].get(k,0)+n>limit: fail("quota_exceeded",f"Monthly {k} allowance reached.",429)
    if cfg.allowance_mode=="per_seat":
        aggregate=await usage_values(db,sid,per,effective)
        for k,n in effective.items():
            limit=allowance(cfg,k)
            if n and limit is not None and aggregate["units"].get(k,0)+n>limit*cfg.seat_limit:
                fail("quota_exceeded",f"Subscription monthly {k} allowance reached.",429)
    if provider:
        spend=await usage_values(db,sid,per,[])
        if cfg.monthly_api_budget_micros is None or spend["budget_held_micros"]+ceiling_micros>cfg.monthly_api_budget_micros:
            fail("budget_exceeded","API spending limit is reached or unconfigured.",429)
    row=SaaSUsage(id=uid(),subscription_id=sid,workspace_id=workspace_id,seat_id=sc.seat.id,actor_id=actor_id,
          period=per,request_key=request_key,fingerprint=fingerprint,retry_of=retry_of,tool=tool,state="reserved",
          requested=dict(units),planned=effective,actual={},alternatives=alternatives,provider=provider,ceiling_micros=ceiling_micros,actual_micros=None)
    # Preserve operational revision count even if the commercial policy is included/post.
    if "revisions" in units and "revisions" not in effective:
        row.planned={**effective,"revision_events":units["revisions"]}
    db.add(row); await db.flush()
    return row,True

async def settle_generation(db, usage_id, *, state, actual, actual_micros, result_ref=None, error_code=None):
    """Trusted adapter only. Unknown outcomes keep the full reservation; never reissue them."""
    if actual: valid_units(actual)
    row=await db.get(SaaSUsage,usage_id)
    if not row: fail("not_found","Usage reservation not found.",404)
    await lock_subscription(db,row.subscription_id)
    row=await db.get(SaaSUsage,usage_id,populate_existing=True)
    if state not in ("succeeded","failed","uncertain"): fail("invalid_state","Invalid settlement.",422)
    if actual_micros is not None and (type(actual_micros) is not int or actual_micros<0 or actual_micros>10**12):
        fail("invalid_cost","Invalid provider receipt cost.",422)
    if row.provider is None and actual_micros!=0: fail("invalid_cost","Local creation has zero provider cost.",422)
    if row.provider and actual_micros is None: state="uncertain"
    # Translate raw provider revision receipts using the reservation's frozen policy.
    # Operational revision count is retained even when no separate commercial revision
    # allowance was reserved or when the revision consumes a post allowance.
    if "revision_events" in row.planned and "revisions" in actual:
        actual=dict(actual)
        revisions=actual.pop("revisions")
        actual["revision_events"]=revisions
        if state=="succeeded" and row.planned.get("posts",0)>row.requested.get("posts",0):
            actual["posts"]=actual.get("posts",0)+revisions
    if row.state in ("succeeded","failed"):
        if (row.state,row.actual,row.actual_micros,row.result_ref)==(state,actual,actual_micros,result_ref): return row
        fail("already_settled","Reservation has already been settled.")
    if state=="succeeded" and any(actual.get(k,0)!=v for k,v in row.planned.items() if k not in ("api_requests","ai_images","video_seconds","slides")):
        fail("invalid_receipt","Content output exceeds authorised units.")
    if state=="succeeded" and (any(k not in row.planned for k in actual) or actual.get("slides",0)>row.planned.get("slides",0)): fail("invalid_receipt","Unreserved content unit.",422)
    row.state=state; row.actual=dict(actual); row.actual_micros=actual_micros
    row.result_ref=result_ref; row.error_code=error_code; row.settled_at=now()
    # Over-ceiling provider receipts are recorded, not discarded. They block future spending.
    await db.flush()
    return row

async def record_native_creation(db, sc, *, tool, metric, key, fingerprint, extra=None, alternatives=1):
    row,fresh=await reserve_generation(db,actor_id=sc.actor_id,workspace_id=sc.workspace.id,tool=tool,
            request_key=key,units={metric:1,**(extra or {})},fingerprint=fingerprint,alternatives=alternatives)
    if not fresh: fail("already_created","This generation was already recorded.")
    await settle_generation(db,row.id,state="succeeded",actual=row.planned,actual_micros=0,result_ref=key)
    return row

async def enforce_brand_limit(db, sc):
    from app.models.brand_kit import BrandKit
    sc=await scope_for(db,sc.actor_id,sc.workspace.id,write=True,lock=True)
    cfg=sc.config
    if not cfg.features.get("brand_kit",False) or not is_live(sc.subscription,sc.plan): fail("brand_kit_disabled","Brand Kit creation is unavailable.",403)
    # A null commercial limit must not grant unlimited creation. Use the existing native bounded
    # cap where no additional limit is specified: this is a storage safety cap, not a price/allowance.
    from app.services.brand_kit_validation import MAX_KITS_PER_USER
    limit=min(MAX_KITS_PER_USER,cfg.brand_kit_limit) if cfg.brand_kit_limit is not None else MAX_KITS_PER_USER
    count=await db.scalar(select(func.count()).select_from(BrandKit).where(BrandKit.user_id==sc.workspace.storage_owner_id))
    if count>=limit: fail("brand_kit_limit","Brand Kit limit reached.")
