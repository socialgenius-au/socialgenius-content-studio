"""SG-AI-01: isolated, synthetic workspaces and mocked transport; no provider credits."""
import io
import json
import asyncio
from datetime import datetime, timezone
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from app.config import settings
from app.database import Base, get_db
from app.models import User, BrandKit, CarouselDocument, VideoStudioDraft, Asset
from app.models.saas import SaaSPlan, SaaSSubscription, SaaSWorkspace, SaaSSeat, SaaSGrant, SaaSUsage
from app.routers.creative_generation import router
from app.services.auth import create_token
from app.services.saas_policy import PlanConfig
from app.services.ai.providers import openai_transport
from app.services import creative_generation as generation
from app.limiter import limiter

POST = {"layout":"editorial","palette":"olive","header":"WELLNESS","headline":"Create with confidence",
        "supporting":"Explore the possibilities","cta":"Learn more","caption":"A thoughtful approach.",
        "hashtags":["#Creative"],"image_prompt":"Original editorial photograph"}
SLIDE = {"purpose":"Introduction","headline":"A useful introduction","supporting":"See what is possible",
         "visual":"Photo of workspace","source":"Text Only","keywords":"","layout":"cover","verification":"","cta":""}
SCENE = {"sceneId":"one","heading":"Create with confidence","script":"Make time for thoughtful design.",
         "visual":"A warm workspace","camera":"Medium shot","lighting":"Soft daylight","composition":"Centred"}
PRICE = {"version":"synthetic-test-only", "models":{
    "mock-text":{"input_per_million_micros":1000000,"output_per_million_micros":2000000,"operation_cap_micros":200000},
    "mock-image":{"text_input_per_million_micros":1000000,"image_input_per_million_micros":1000000,
                  "output_per_million_micros":2000000,"ceiling_micros":10000,"operation_cap_micros":10000}}}


@pytest_asyncio.fixture
async def lab(tmp_path, monkeypatch):
    monkeypatch.setattr(limiter,"enabled",False)
    for k,v in {"SG_CREATIVE_ENABLED":True,"AI_SPEND_ENABLED":True,"POST_CREATOR_AI_ENABLED":True,
                "POST_CREATOR_AI_IMAGE_ENABLED":True,"POST_CREATOR_OPENAI_API_KEY":"mock",
                "POST_CREATOR_AI_TEXT_MODEL":"mock-text","POST_CREATOR_AI_IMAGE_MODEL":"mock-image",
                "SG_CREATIVE_PRICES_JSON":json.dumps(PRICE),"SG_CREATIVE_MONTHLY_CAP_MICROS":1000000,
                "POST_CREATOR_AI_DAILY_LIMIT":100,"POST_CREATOR_AI_MONTHLY_LIMIT":100,
                "POST_CREATOR_AI_IMAGE_DAILY_LIMIT":100,"POST_CREATOR_AI_IMAGE_MONTHLY_LIMIT":100}.items():
        monkeypatch.setattr(settings,k,v)
    engine=create_async_engine("sqlite+aiosqlite:///"+str(tmp_path/"creative.db"))
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sessions=async_sessionmaker(engine,expire_on_commit=False)
    async with sessions() as db:
        users=[User(username=n,email=n+"@example.test",role=r,is_active=r!="workspace_storage",hashed_password="unused")
               for n,r in (("editor","editor"),("viewer","editor"),("outsider","editor"),("storage","workspace_storage"),("other","workspace_storage"))]
        db.add_all(users);await db.flush()
        a,v,o,owner,other=users
        cfg=PlanConfig(features={"post_creator":True,"carousel_creator":True,"reel_creator":True,"manual_edit":True},
              allowances={"api_requests":20,"ai_images":10,"revisions":10,"posts":10,"reels":10,"carousels":10},
              monthly_api_budget_micros=1000000,seat_limit=5,client_limit=5)
        db.add(SaaSPlan(code="test",name="Synthetic",config=cfg.model_dump()))
        db.add(SaaSSubscription(id="sub",name="Synthetic",plan_code="test",starts_at=datetime.now(timezone.utc)))
        db.add_all([SaaSWorkspace(id="work",subscription_id="sub",name="Test",storage_owner_id=owner.id),
                    SaaSWorkspace(id="foreign",subscription_id="sub",name="Test2",storage_owner_id=other.id)])
        db.add_all([SaaSSeat(id="edit",subscription_id="sub",user_id=a.id,email=a.email,state="active"),
                    SaaSSeat(id="view",subscription_id="sub",user_id=v.id,email=v.email,state="active")])
        db.add_all([SaaSGrant(seat_id="edit",workspace_id="work",role="editor"),SaaSGrant(seat_id="view",workspace_id="work",role="viewer")])
        brand=BrandKit(user_id=owner.id,name="Synthetic Brand",kit_json={"colors":{"primary":"#123456"}})
        foreign=BrandKit(user_id=other.id,name="Other Private Brand",kit_json={})
        db.add_all([brand,foreign]);await db.flush()
        data={"context":{"workflow":{"strategyRoom":{"calendarVersions":[1],"versions":[{"version":1,"brandKitId":brand.id,"decisions":{"objective":"Educate"}}],"entries":[{"id":"topic","title":"Creative design","format":"Carousel","approved":True,"version":1,"platform":"Instagram"}]}}}}
        db.add(CarouselDocument(user_id=owner.id,doc_id="sg_strategy_room_v1",document_json=data))
        db.add(CarouselDocument(user_id=owner.id,doc_id="carousel",document_json={"context":{"workflow":{"strategyLink":{"entryId":"topic"},"storyboard":{"slides":[{**SLIDE,"id":"slide1"},{**SLIDE,"id":"slide2","headline":"Another idea"}]}}}}))
        reel=VideoStudioDraft(user_id=owner.id,name="Reel",project_json={"reel":{"revision":1,"pathway":"independent","brand":{"id":brand.id},"brief":{"topic":"Creative process"}},"draft":{}})
        db.add(reel);await db.commit()
        ids=(brand.id,foreign.id,reel.id,owner.id)
    app=FastAPI()
    app.state.limiter=limiter
    app.include_router(router,prefix="/generate/creative")
    async def dep():
        async with sessions() as db:yield db
    app.dependency_overrides[get_db]=dep
    def headers(user=a,w="work"):
        return {"Authorization":"Bearer "+create_token(user.id,user.username,user.role,user.token_version),"X-SG-Workspace":w}
    calls=[]
    usage={"input_tokens":100,"output_tokens":50}
    async def mocked(path,*,key,payload,timeout):
        calls.append((path,payload))
        assert key=="mock"
        if path=="images/generations":
            import base64
            b=io.BytesIO();Image.new("RGB",tuple(map(int,payload["size"].split("x")))).save(b,format="PNG")
            return {"data":[{"b64_json":base64.b64encode(b.getvalue()).decode()}],
                    "usage":{"input_tokens":5,"input_tokens_details":{"text_tokens":5,"image_tokens":0},"output_tokens":20}}
        assert payload["store"] is False and "tools" not in payload
        name=payload["text"]["format"]["name"]
        result={"PostPlan":POST,"Storyboard":{"narrative":"Overview","knowledgeReward":"Useful learning","creativeDirection":"Editorial","slides":[SLIDE,{**SLIDE,"headline":"Close the loop","layout":"cta"}]},"Slide":SLIDE,"ReelStoryboard":{"scenes":[SCENE]}}[name]
        return {"id":"mock-receipt","status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":json.dumps(result)}]}],"usage":usage}
    monkeypatch.setattr(openai_transport,"request",mocked)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as c:
        yield c,sessions,headers,ids,calls,v,o
    await engine.dispose()


async def quote(c,h,body):
    r=await c.post("/generate/creative/quote",json=body,headers=h)
    assert r.status_code==200,r.text
    q=r.json()
    return {"request":body,"quote":q["quote"],"request_key":q["request_key"]}


@pytest.mark.asyncio
async def test_four_native_contracts_and_idempotency(lab):
    c,sessions,h,ids,calls,_,_=lab
    brand,_,draft,owner=ids
    requests=[{"task":"post","idea":"Creative idea","brand_kit_id":brand},
              {"task":"carousel","topic_id":"topic","max_slides":3},
              {"task":"carousel_image","prompt":"Original workspace photograph","aspect":"square","topic_id":"topic"},
              {"task":"reel","draft_id":draft,"revision":1,"scenes":[{"sceneId":"one","role":"hook","seconds":5,"approved":False,"heading":"","script":"","visual":""}]},
              {"task":"carousel_slide","project_id":"carousel","slide_id":"slide1"}]
    for n,body in enumerate(requests):
        confirm=await quote(c,h(),body)
        assert len(calls)==n
        res=await c.post("/generate/creative/confirm",json=confirm,headers=h())
        assert res.status_code==200,res.text
        assert res.json()["state"]=="succeeded" and res.json()["result"]
        assert len(calls)==n+1
        duplicate=await c.post("/generate/creative/confirm",json=confirm,headers=h())
        assert duplicate.status_code==200,duplicate.text
        assert duplicate.json()["duplicate"] and len(calls)==n+1
        recovered=await c.get("/generate/creative/result/"+confirm["request_key"],headers=h())
        assert recovered.json()["result"]==res.json()["result"]
    async with sessions() as db:
        rows=(await db.scalars(select(SaaSUsage))).all()
        assert len(rows)==5 and all(r.actual_micros is not None for r in rows)
        assert sum(r.actual.get("api_requests",0) for r in rows)==5
        assert sum(r.actual.get("ai_images",0) for r in rows)==1
        assert not any(r.actual.get("posts") or r.actual.get("carousels") or r.actual.get("reels") for r in rows)
        asset=await db.scalar(select(Asset));assert asset.user_id==owner


@pytest.mark.asyncio
async def test_kill_switch_and_cross_workspace_and_quote_tampering(lab,monkeypatch):
    c,_,h,ids,calls,viewer,outsider=lab
    body={"task":"post","idea":"Creative idea","brand_kit_id":ids[0]}
    for headers in [h(viewer),h(outsider),h(w="foreign"),h(w="account:123")]:
        res=await c.post("/generate/creative/quote",json=body,headers=headers)
        assert res.status_code in (403,404),res.text
    assert (await c.post("/generate/creative/quote",json={**body,"brand_kit_id":ids[1]},headers=h())).status_code==404
    confirm=await quote(c,h(),body)
    assert (await c.post("/generate/creative/confirm",json={**confirm,"request_key":str(uuid4())},headers=h())).status_code==409
    monkeypatch.setattr(settings,"AI_SPEND_ENABLED",False)
    assert (await c.post("/generate/creative/confirm",json=confirm,headers=h())).status_code==503
    assert calls==[]


@pytest.mark.asyncio
async def test_uncertain_result_never_redispatches(lab,monkeypatch):
    c,sessions,h,_,calls,_,_=lab
    async def fail(*args,**kwargs):
        calls.append("request")
        raise openai_transport.OpenAIFailure("unknown")
    monkeypatch.setattr(openai_transport,"request",fail)
    confirm=await quote(c,h(),{"task":"post","idea":"Creative idea"})
    r=(await c.post("/generate/creative/confirm",json=confirm,headers=h())).json()
    assert r["state"]=="uncertain" and r["result"] is None
    r=(await c.post("/generate/creative/confirm",json=confirm,headers=h())).json()
    assert r["duplicate"] and calls==["request"]
    async with sessions() as db:
        row=await db.scalar(select(SaaSUsage));assert row.actual_micros is None and row.ceiling_micros>0


@pytest.mark.asyncio
async def test_last_allowance_race(lab,monkeypatch):
    c,_,h,_,calls,_,_=lab
    monkeypatch.setattr(settings,"POST_CREATOR_AI_DAILY_LIMIT",1)
    a,b=await asyncio.gather(quote(c,h(),{"task":"post","idea":"First concept"}),
                             quote(c,h(),{"task":"post","idea":"Second concept"}))
    res=await asyncio.gather(*[c.post("/generate/creative/confirm",json=q,headers=h()) for q in (a,b)])
    assert sorted(r.status_code for r in res)==[200,429]
    assert len(calls)==1
