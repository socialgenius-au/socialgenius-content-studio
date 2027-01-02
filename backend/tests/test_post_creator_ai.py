import asyncio
import base64
import json
import io
from PIL import Image
from datetime import datetime, timezone

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.services import post_creator_ai as ai

VALID = dict(layout="editorial", palette="olive", header="WELLNESS", headline="Confidence is timeless",
             supporting="Make space for the things that matter.", cta="Learn more",
             caption="Celebrate this chapter.", hashtags=["#Wellness"], image_prompt="Portrait in warm daylight")


@pytest.mark.asyncio
async def test_atomic_quota(tmp_path, monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite:///" + str(tmp_path / "quota.db"))
    async with engine.begin() as conn:
        await conn.run_sync(ai.PostCreatorQuota.__table__.create)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_MONTHLY_LIMIT", 3)
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_DAILY_LIMIT", 2)
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_IMAGE_MONTHLY_LIMIT", 1)
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_IMAGE_DAILY_LIMIT", 1)

    async def reserve(user, image):
        async with sessions() as db:
            try:
                await ai.reserve(db,user,image)
                return True
            except ai.QuotaExceeded:
                return False

    results = await asyncio.gather(reserve(1, True), reserve(2, True))
    assert sum(results) == 1
    assert await reserve(3,False)
    assert await reserve(3,False)
    assert not await reserve(3,False)
    async with sessions() as db:
        status = await ai.quota_status(db,3)
        assert status["text_month"]["used"] == 3
        assert status["image_month"]["used"] == 1
        assert status["text_day"]["used"] == 2
    await engine.dispose()


@pytest.mark.asyncio
async def test_provider_payloads_and_refusal(monkeypatch):
    monkeypatch.setattr(ai.settings,"POST_CREATOR_OPENAI_API_KEY","test-dedicated-key")
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_ENABLED",True)
    monkeypatch.setattr(ai.settings,"AI_SPEND_ENABLED",True)
    requests = []
    buf = io.BytesIO()
    Image.new("RGB",(1024,1536)).save(buf,format="PNG")
    png = buf.getvalue()
    actual = httpx.AsyncClient
    def handler(req):
        requests.append(req)
        payload = json.loads(req.content)
        assert req.headers["Authorization"] == "Bearer test-dedicated-key"
        if req.url.path.endswith("/responses"):
            assert payload["store"] is False
            assert payload["max_output_tokens"] == 1600
            assert payload["text"]["format"]["strict"] is True
            return httpx.Response(200,json={"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":json.dumps(VALID)}]}],"usage":{"input_tokens":50}})
        assert payload["n"] == 1 and payload["quality"] == "medium"
        assert "no words" in payload["prompt"].lower()
        return httpx.Response(200,json={"data":[{"b64_json":base64.b64encode(png).decode()}],"usage":{"output_tokens":100}})
    monkeypatch.setattr(ai.httpx,"AsyncClient",lambda **kw:actual(transport=httpx.MockTransport(handler),**kw))
    plan, usage = await ai.create_plan(ai.PostBrief(idea="Ageing well",layout="gallery"))
    assert plan.layout == "gallery" and usage["input_tokens"] == 50
    image, usage = await ai.create_image(plan,"portrait")
    assert image == png and usage["output_tokens"] == 100 and len(requests)==2
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_ENABLED",False)
    with pytest.raises(ai.ProviderFailure):
        await ai.create_plan(ai.PostBrief(idea="Wellness"))
    assert len(requests)==2


@pytest.mark.asyncio
async def test_invalid_or_limited_output_does_not_retry(monkeypatch):
    monkeypatch.setattr(ai.settings,"POST_CREATOR_OPENAI_API_KEY","test-dedicated-key")
    monkeypatch.setattr(ai.settings,"POST_CREATOR_AI_ENABLED",True)
    monkeypatch.setattr(ai.settings,"AI_SPEND_ENABLED",True)
    calls=[]
    actual=httpx.AsyncClient
    def handler(req):
        calls.append(req)
        return httpx.Response(429,json={"error":{"message":"secret provider detail"}})
    monkeypatch.setattr(ai.httpx,"AsyncClient",lambda **kw:actual(transport=httpx.MockTransport(handler),**kw))
    with pytest.raises(ai.ProviderFailure,match="quota"):
        await ai.create_plan(ai.PostBrief(idea="Wellness"))
    assert len(calls)==1
