"""SG-SAAS-01: actual authenticated FastAPI routes and isolated file-backed SQL DB.
No external API calls. PostgreSQL can run the same tests through an explicitly isolated
test DSN only; default is SQLite with separate connections and concurrent transactions.
"""
import asyncio
from datetime import datetime, timezone
import os
import secrets
from pathlib import Path
import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI, Depends
from sqlalchemy import select, event
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from app.database import Base,get_db
from app.deps import current_user
from app.models.user import User
from app.models.saas import SaaSUsage,SaaSWorkspace,SaaSSeat
from app.routers import saas, auth, carousels, brand_kits, video_studio_drafts, media
from app.services import saas as svc
from app.services.saas_gateway import execute_generation, Receipt
from app.services.auth import create_token
from app.services.media_access import verify_media_token
from app.limiter import limiter
from app.services.saas_policy import PlanConfig
from test_carousel_documents import new_doc

@pytest_asyncio.fixture
async def lab(tmp_path):
    engine=create_async_engine("sqlite+aiosqlite:///"+str(tmp_path/"saas.db"),connect_args={"timeout":30})
    @event.listens_for(engine.sync_engine,"connect")
    def database_setup(conn,_):conn.execute("PRAGMA foreign_keys=ON")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sessions=async_sessionmaker(engine,expire_on_commit=False)
    people={}
    async with sessions() as db:
        for name,role in [("admin","admin"),("freeuser","editor"),("prouser","editor"),("plususer","editor"),("teamuser","editor"),("staff","editor"),("outsider","editor"),("singleuser","editor")]:
            user=User(username=name,email=name+"@example.test",role=role,hashed_password="unused",is_active=True,email_verified_at=datetime.now(timezone.utc))
            db.add(user);await db.flush();people[name]=user
        await db.commit();await svc.seed_plans(db);await svc.seed_plans(db)
    app=FastAPI()
    app.state.limiter=limiter
    for router,prefix in [(saas.router,"/saas"),(auth.router,"/auth"),(carousels.router,"/carousels"),(brand_kits.router,"/brand-kits"),(video_studio_drafts.router,"/video-studio-drafts"),(media.router,"/media")]:
        app.include_router(router,prefix=prefix)
    @app.post("/generate/paid-test")
    async def paid_test(user=Depends(current_user)):
        return {"legacy":True}
    async def get_test_db():
        async with sessions() as db:yield db
    app.dependency_overrides[get_db]=get_test_db
    def headers(name,wid=None):
        u=people[name];h={"Authorization":"Bearer "+create_token(u.id,u.username,u.role,u.token_version)}
        if wid:h["X-SG-Workspace"]=wid
        return h
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://testserver") as c:
        yield c,sessions,people,headers
    await engine.dispose()

async def subscribe(lab,name,code):
    c,_,people,h=lab
    r=await c.post("/saas/admin/subscriptions",headers=h("admin"),json={"name":name+" test","plan_code":code,"owner_user_id":people[name].id,"workspace_name":name+" workspace"})
    assert r.status_code==200,r.text
    return r.json()

async def plan_update(lab,code,**cfg):
    c,_,_,h=lab
    plans=(await c.get("/saas/admin/plans",headers=h("admin"))).json()
    p=next(x for x in plans if x["code"]==code)
    p["config"].update(cfg)
    r=await c.put("/saas/admin/plans/"+code,headers=h("admin"),json={**{k:p[k] for k in ("code","name","active","config")},"expected_revision":p["revision"]})
    assert r.status_code==200,r.text
    return r.json()

def post_doc(key):
    d=new_doc(doc_id=key,slides=1)
    d["format"]["formatKey"]="feed_portrait"
    d["provenance"]["note"]="guided-post-wizard"
    return d

async def new_post(c,h,key):
    return await c.post("/carousels/",headers=h,json={"document":post_doc(key)})

@pytest.mark.asyncio
async def test_initial_plans_and_post_limits(lab):
    c,_,_,h=lab
    assert (await c.get("/saas/admin/plans",headers=h("outsider"))).status_code==403
    plans={p["code"]:p["config"] for p in (await c.get("/saas/admin/plans",headers=h("admin"))).json()}
    assert plans["free"]["allowances"]["posts"]==5 and plans["pro"]["allowances"]["posts"]==10
    assert plans["plus"]["allowances"]["posts"] is None and plans["plus"]["alternatives"]==4
    assert plans["plus"]["price_minor"] is None and plans["business_team"]["seat_limit"]==5
    for name,code,n in [("freeuser","free",5),("prouser","pro",10)]:
        sub=await subscribe(lab,name,code);w=sub["workspace"]["id"];headers=h(name,w)
        assert (await c.get("/carousels/",headers=h(name))).status_code==403
        for i in range(n): assert (await new_post(c,headers,f"p{i}")).status_code==201
        assert (await new_post(c,headers,"overflow")).status_code==429
        assert (await new_post(c,headers,"p0")).status_code==409
        saved=await c.get("/carousels/p0",headers=headers);assert saved.status_code==200
        doc=saved.json()["document"];doc["title"]="Edited, not charged"
        assert (await c.put("/carousels/p0",headers=headers,json={"document":doc,"expected_version":saved.json()["version"]})).status_code==200
        ent=(await c.get("/saas/workspaces/"+w,headers=h(name))).json()
        assert ent["usage"]["units"]["posts"]==n and ent["remaining"]["posts"]==0 and ent["plan"]["config"]["alternatives"]==1
    p=await subscribe(lab,"plususer","plus")
    assert (await new_post(c,h("plususer",p["workspace"]["id"]),"p1")).status_code==403

@pytest.mark.asyncio
async def test_four_alternatives_one_post_and_real_receipt(lab):
    c,sessions,people,h=lab
    p=await subscribe(lab,"plususer","plus");w=p["workspace"]["id"]
    await plan_update(lab,"plus",allowances={"posts":2,"ai_images":8,"api_requests":8},monthly_api_budget_micros=100000)
    calls=0
    async def dispatch():
        nonlocal calls
        calls+=1
        return Receipt("asset:fixture",{"posts":1,"ai_images":4,"api_requests":4},4321)
    params=dict(actor_id=people["plususer"].id,workspace_id=w,request_key="generation-1",tool="post_creator",units={"posts":1,"ai_images":4,"api_requests":4},alternatives=4,payload={"brief":"fixture"},provider="mock",ceiling_micros=10000,dispatch=dispatch)
    result=await execute_generation(sessions,**params);assert result["state"]=="succeeded"
    duplicate=await execute_generation(sessions,**params);assert duplicate["duplicate"] and calls==1
    ent=(await c.get("/saas/workspaces/"+w,headers=h("plususer"))).json()
    assert {k:ent["usage"]["units"][k] for k in ("posts","ai_images","api_requests")}=={"posts":1,"ai_images":4,"api_requests":4}
    assert ent["usage"]["actual_micros"]==4321 and ent["remaining"]["posts"]==1
    assert (await c.post("/generate/paid-test",headers=h("plususer",w))).status_code==403
    with pytest.raises(Exception) as ex:await execute_generation(sessions,**{**params,"payload":{"brief":"different"}})
    assert ex.value.status_code==409

@pytest.mark.asyncio
async def test_concurrency_failed_retry_unknown_and_reset(lab):
    c,sessions,people,h=lab
    p=await subscribe(lab,"freeuser","free");w=p["workspace"]["id"]
    async def reserve(i):
        async with sessions() as db:
            try:
                row,fresh=await svc.reserve_generation(db,actor_id=people["freeuser"].id,workspace_id=w,
                    request_key=f"concurrent-{i}",tool="post_creator",units={"posts":1},fingerprint=svc.digest(i))
                await db.commit();return row.id
            except Exception as e:
                assert e.status_code==429,repr(e)
                return None
    ids=[x for x in await asyncio.gather(*(reserve(i) for i in range(12))) if x]
    assert len(ids)==5
    async with sessions() as db:
        await svc.settle_generation(db,ids[0],state="failed",actual={},actual_micros=0,error_code="mock");await db.commit()
    assert await reserve(12)
    async with sessions() as db:
        before=(await svc.usage_values(db,p["id"],svc.month(),["posts"]))["units"]["posts"]
        assert before==5
        future=datetime(2028,1,1,tzinfo=timezone.utc)
        row,_=await svc.reserve_generation(db,actor_id=people["freeuser"].id,workspace_id=w,request_key="next-month",
            tool="post_creator",units={"posts":1},fingerprint=svc.digest("next"),at=future)
        assert row.period=="2028-01";await db.commit()
    await plan_update(lab,"free",allowances={"posts":10,"api_requests":3},monthly_api_budget_micros=100)
    called=0
    async def known_fail():
        nonlocal called
        called+=1;return Receipt(None,{"api_requests":1},20,False,"mock_failure")
    params=dict(actor_id=people["freeuser"].id,workspace_id=w,request_key="fail",tool="post_creator",
       units={"posts":1,"api_requests":1},alternatives=1,payload={"k":1},provider="mock",ceiling_micros=50,dispatch=known_fail)
    failed=await execute_generation(sessions,**params);assert failed["state"]=="failed"
    assert (await execute_generation(sessions,**params))["duplicate"] and called==1
    async def uncertain():raise TimeoutError
    rt=await execute_generation(sessions,**{**params,"request_key":"retry","retry_of":failed["id"],"dispatch":uncertain})
    assert rt["state"]=="uncertain"
    # Unknown provider outcome held; repeat cannot invoke a second provider request.
    assert (await execute_generation(sessions,**{**params,"request_key":"retry","retry_of":failed["id"],"dispatch":known_fail}))["duplicate"] and called==1
    with pytest.raises(Exception) as ex:await execute_generation(sessions,**{**params,"request_key":"over-budget"})
    assert ex.value.status_code==429

@pytest.mark.asyncio
async def test_seats_invites_isolation_and_live_revocation(lab):
    c,sessions,people,h=lab
    single=await subscribe(lab,"singleuser","business_single")
    sw=single["workspace"]["id"]
    invite=lambda sid,w,email:c.post("/saas/subscriptions/"+sid+"/seats",headers=h("admin"),json={"email":email,"workspace_ids":[w],"role":"editor"})
    assert (await invite(single["id"],sw,"staff@example.test")).status_code==409
    team=await subscribe(lab,"teamuser","business_team");w=team["workspace"]["id"]
    plan=(await c.get("/saas/admin/plans",headers=h("admin"))).json()
    config=next(p["config"] for p in plan if p["code"]=="business_team")
    await plan_update(lab,"business_team",client_limit=2,allowances={**config["allowances"],"posts":2})
    second=await c.post("/saas/subscriptions/"+team["id"]+"/workspaces",headers=h("teamuser"),json={"name":"Client B"})
    assert second.status_code==200,second.text
    b=second.json()["id"]
    r=await invite(team["id"],w,"staff@example.test");assert r.status_code==200,r.text
    token=r.json()["invitation_token"];seat=r.json()["seat"]["id"]
    assert (await c.post("/saas/invitations/accept",headers=h("outsider"),json={"token":token})).status_code==403
    assert (await c.post("/saas/invitations/accept",headers=h("staff"),json={"token":token})).status_code==200
    assert (await c.post("/saas/invitations/accept",headers=h("staff"),json={"token":token})).status_code==400
    for i in range(3):assert (await invite(team["id"],w,f"pending{i}@example.test")).status_code==200
    assert (await invite(team["id"],w,"extra@example.test")).status_code==409
    assert (await new_post(c,h("staff",w),"shared")).status_code==201
    assert (await c.get("/carousels/shared",headers=h("teamuser",w))).status_code==200
    assert (await c.get("/carousels/shared",headers=h("staff",b))).status_code==404
    assert (await c.get("/carousels/shared",headers=h("teamuser",b))).status_code==404
    assert (await c.get("/saas/workspaces/"+w,headers=h("outsider"))).status_code==404
    assert (await c.get("/saas/subscriptions/"+team["id"],headers=h("staff"))).status_code==404
    # A media link never impersonates the storage owner.
    async with sessions() as db:
        owner=(await db.get(SaaSWorkspace,w)).storage_owner_id
        assert await svc.workspace_media_allowed(db,people["staff"].id,owner)
    assert (await c.patch("/saas/subscriptions/"+team["id"]+"/seats/"+seat,headers=h("teamuser"),json={"state":"inactive"})).status_code==200
    assert (await c.get("/carousels/shared",headers=h("staff",w))).status_code==404
    assert (await c.get("/carousels/",headers=h("staff"))).status_code==403
    async with sessions() as db:assert not await svc.workspace_media_allowed(db,people["staff"].id,owner)
    assert (await c.patch("/saas/admin/subscriptions/"+team["id"],headers=h("admin"),json={"status":"cancelled"})).status_code==200
    assert (await new_post(c,h("teamuser",w),"blocked")).status_code==403
    assert (await c.get("/carousels/shared",headers=h("teamuser",w))).status_code==200
    assert (await c.post("/generate/paid-test",headers=h("outsider"))).status_code==200

@pytest.mark.asyncio
async def test_brand_limits_plan_changes_and_advisory(lab):
    c,sessions,people,h=lab
    p=await subscribe(lab,"freeuser","free");w=p["workspace"]["id"]
    await plan_update(lab,"free",brand_kit_limit=0)
    assert (await c.post("/brand-kits/",headers=h("freeuser",w),json={"name":"Blocked","kit":{}})).status_code==409
    assert (await c.post("/saas/workspaces/"+w+"/check",headers=h("freeuser"),json={"tool":"post_creator","units":{"posts":1},"alternatives":1})).status_code==200
    ent=(await c.get("/saas/workspaces/"+w,headers=h("freeuser"))).json();assert ent["usage"]["units"]["posts"]==0
    assert (await c.patch("/saas/admin/subscriptions/"+p["id"],headers=h("admin"),json={"plan_code":"pro"})).status_code==200
    ent=(await c.get("/saas/workspaces/"+w,headers=h("freeuser"))).json();assert ent["remaining"]["posts"]==10

@pytest.mark.asyncio
async def test_native_carousel_reel_brand_and_revision_policy(lab):
    c,sessions,people,h=lab
    p=await subscribe(lab,"freeuser","free"); w=p["workspace"]["id"]; headers=h("freeuser",w)
    plans=(await c.get("/saas/admin/plans",headers=h("admin"))).json()
    cfg=next(x["config"] for x in plans if x["code"]=="free")
    await plan_update(lab,"free",features={**cfg["features"],"carousel_creator":True,"reel_creator":True},
        allowances={**cfg["allowances"],"carousels":1,"slides":3,"reels":1,"api_requests":3},
        monthly_api_budget_micros=1000,revision_policy="post")
    r=await c.post("/carousels/",headers=headers,json={"document":new_doc("carousel-test",3)})
    assert r.status_code==201,r.text
    assert (await c.post("/carousels/",headers=headers,json={"document":new_doc("other-carousel",1)})).status_code==429
    kit=await c.post("/brand-kits/",headers=headers,json={"name":"Fixture Brand","kit":{"brand_names":[],"colors":{"background":"#112233"},"logos":[],"fonts":[],"font_roles":{},"assets":[]}})
    assert kit.status_code==201,kit.text
    body={"pathway":"independent","request_key":"reel-test-01","brand_kit_id":kit.json()["id"],"brief":{"topic":"Fixture reel"}}
    r=await c.post("/video-studio-drafts/reel",headers=headers,json=body)
    assert r.status_code==200,r.text
    assert (await c.post("/video-studio-drafts/reel",headers=headers,json=body)).json()["id"]==r.json()["id"]
    assert (await c.post("/video-studio-drafts/reel",headers=headers,json={**body,"request_key":"reel-test-02"})).status_code==429
    async def receipt(): return Receipt("revision:fixture",{"revisions":1,"api_requests":1},20)
    rr=await execute_generation(sessions,actor_id=people["freeuser"].id,workspace_id=w,request_key="revision-test",
      tool="post_creator",units={"revisions":1,"api_requests":1},alternatives=1,payload={"revision":1},
      provider="mock",ceiling_micros=100,dispatch=receipt)
    assert rr["state"]=="succeeded"
    ent=(await c.get("/saas/workspaces/"+w,headers=headers)).json()
    assert {k:ent["usage"]["units"][k] for k in ("posts","carousels","slides","reels","revision_events")}=={"posts":1,"carousels":1,"slides":3,"reels":1,"revision_events":1}
    report=(await c.get("/saas/subscriptions/"+p["id"],headers=headers)).json()
    assert report["individual_usage"][0]["usage"]["actual_micros"]==20
    assert report["individual_usage"][0]["usage"]["units"]["reels"]==1
    assert (await c.get("/brand-kits/"+str(kit.json()["id"]),headers=h("outsider"))).status_code==404
