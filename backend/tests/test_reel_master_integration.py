"""Managed Reel API integration against the existing local PostgreSQL test database.

Run only against an isolated test DB, never the deployed acceptance or production DB.
No provider calls or media are created. User rows and their owned fixtures are removed.
"""
import asyncio
import secrets
import os
from urllib.parse import urlsplit
import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from app.config import settings
from app.models.user import User
from app.models.brand_kit import BrandKit
from app.models.carousel_document import CarouselDocument
from app.models.video_studio_draft import VideoStudioDraft
from app.routers import video_studio_drafts as api
from app.schemas.video_studio_draft import ReelMasterCreate, VideoStudioDraftUpdate, VideoStudioDraftCreate
from test_reel_master_contract import strategy

# Explicit opt-in to avoid connecting to a shared acceptance/production database.
if os.environ.get("SG_REEL_ISOLATED_TEST_DB") != "1" or urlsplit(settings.DATABASE_URL).hostname not in {"localhost", "127.0.0.1", "::1", "postgres"}:
    pytest.skip("Requires an explicitly authorised isolated local PostgreSQL database.", allow_module_level=True)

engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
Session = async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
async def owned_fixtures():
    tag = secrets.token_hex(5)
    async with Session() as db:
        owner=User(username="reel_"+tag,email=f"reel_{tag}@example.test",hashed_password="x",role="editor",is_active=True)
        other=User(username="reel_b_"+tag,email=f"reel_b_{tag}@example.test",hashed_password="x",role="editor",is_active=True)
        db.add_all([owner,other]);await db.flush()
        kit=BrandKit(user_id=owner.id, name="Fixture Brand", kit_json={"brand_names":[],"colors":{"background":"#112233"},"logos":[],"fonts":[],"font_roles":{},"assets":[]})
        db.add(kit);await db.flush()
        doc=strategy()
        doc["context"]["workflow"]["strategyRoom"]["versions"][0]["brandKitId"]=kit.id
        db.add(CarouselDocument(user_id=owner.id,doc_id="sg_strategy_room_v1",title="Fixture",document_json=doc))
        await db.commit()
    try:
        yield owner,other,kit
    finally:
        async with Session() as db:
            for who in (owner,other):
                row=await db.get(User,who.id)
                if row: await db.delete(row)
            await db.commit()


async def test_calendar_master_atomic_retry_brand_snapshot_and_isolation(owned_fixtures):
    owner,other,kit=owned_fixtures
    body=ReelMasterCreate(pathway="calendar",request_key="calendar:approved",topic_id="approved")
    async def create():
        async with Session() as db:
            return await api.open_or_create_reel(body,db=db,user=owner)
    a,b=await asyncio.gather(create(),create())
    assert a.id==b.id
    async with Session() as db:
        saved=(await db.execute(select(CarouselDocument).where(CarouselDocument.user_id==owner.id))).scalar_one()
        assert saved.document_json["context"]["workflow"]["strategyRoom"]["entries"][0]["reelProjectId"]==a.id
        assert len(await api.list_reels(db=db,user=owner))==1
        assert await api.list_reels(db=db,user=other)==[]
        with pytest.raises(HTTPException) as exc: await api.get_draft(a.id,db=db,user=other)
        assert exc.value.status_code==404
    async with Session() as db:
        stored=await db.get(BrandKit,kit.id)
        stored.kit_json={"colors":{"background":"#445566"}};await db.commit()
    native=a.project_json["draft"];native["title"]="Edited"
    update=VideoStudioDraftUpdate(name="Edited",project_json={"editor_version":3,"draft":native},expected_reel_revision=1)
    async with Session() as db:
        result=await api.update_draft(a.id,update,db=db,user=owner)
        assert result.project_json["reel"]["revision"]==2
        assert result.project_json["reel"]["brand"]["kit"]["colors"]["background"]=="#112233"
    async with Session() as db:
        with pytest.raises(HTTPException) as exc: await api.update_draft(a.id,update,db=db,user=owner)
        assert exc.value.status_code==409
    again=await create()
    assert again.id==a.id and again.project_json["draft"]["title"]=="Edited"


async def test_independent_retry_and_legacy_api_compatibility(owned_fixtures):
    owner,other,kit=owned_fixtures
    body=ReelMasterCreate(pathway="independent",request_key="independent-request",brand_kit_id=kit.id,brief={"topic":"New"})
    async with Session() as db:
        a=await api.open_or_create_reel(body,db=db,user=owner)
        b=await api.open_or_create_reel(body,db=db,user=owner)
        assert a.id==b.id
        legacy=await api.create_draft(VideoStudioDraftCreate(name="Old V2",project_json={"editor_version":2}),db=db,user=owner)
        updated=await api.update_draft(legacy.id,VideoStudioDraftUpdate(name="Old V2 edited",project_json={"editor_version":2,"text":"kept"}),db=db,user=owner)
        assert updated.project_json["text"]=="kept"
        with pytest.raises(HTTPException) as exc: await api.open_or_create_reel(body,db=db,user=other)
        assert exc.value.status_code==404
