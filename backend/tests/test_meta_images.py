import base64
import io
import json
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from app.routers import meta_images as m

def sample():
    out=io.BytesIO()
    Image.new("RGB",(64,64),"navy").save(out,format="PNG")
    return base64.b64encode(out.getvalue()).decode()

def test_reference_validation():
    url="data:image/png;base64,"+sample()
    assert m.checked_image(url)==(url,64,64)
    with pytest.raises(ValueError): m.checked_image("https://example.com/logo.png")
    with pytest.raises(ValueError): m.checked_image(url.replace("image/png","image/jpeg"))

@pytest.mark.asyncio
async def test_gate_provider_and_atomic_allowance(tmp_path,monkeypatch):
    engine=create_async_engine("sqlite+aiosqlite:///"+str(tmp_path/"meta.db"))
    async with engine.begin() as conn:
        await conn.run_sync(m.PostCreatorQuota.__table__.create)
    sessions=async_sessionmaker(engine,expire_on_commit=False)
    owner=SimpleNamespace(id=1,username="ayub",role="admin")
    other=SimpleNamespace(id=2,username="other",role="editor")
    for k,v in {"META_IMAGE_ENABLED":True,"META_MODEL_API_KEY":"mock-only","META_IMAGE_TEST_OWNERS":"ayub","META_IMAGE_PILOT_LIMIT":5}.items():
        monkeypatch.setattr(m.settings,k,v)
    requests=[]
    actual=httpx.AsyncClient
    def handler(req):
        requests.append(req)
        body=json.loads(req.content)
        assert body["model"]==m.MODEL
        assert body["size"]=="1080x1350"
        assert len(body["safety_identifier"])==64
        assert req.headers["Authorization"]=="Bearer mock-only"
        return httpx.Response(200,json={"data":[{"b64_json":sample()} for _ in range(body["n"])]})
    monkeypatch.setattr(m.httpx,"AsyncClient",lambda **kw: actual(transport=httpx.MockTransport(handler),**kw))
    body=m.Generation(request_id=uuid4(),target="post",prompt="An approved packaging campaign",size="1080x1350",count=4,approved=True)
    async with sessions() as db:
        with pytest.raises(HTTPException,match="disabled"):
            await m.generate(body,other,db)
        assert not requests
        result=await m.generate(body,owner,db)
        assert len(result["images"])==4 and requests[-1].url.path.endswith("generations")
        with pytest.raises(HTTPException) as exc:
            await m.generate(body,owner,db)
        assert exc.value.status_code==429 and len(requests)==1
        slide=m.Generation(request_id=uuid4(),target="carousel",prompt="Create the next slide using the cover",size="1080x1350",references=["data:image/png;base64,"+sample()],approved=True)
        await m.generate(slide,owner,db)
        assert requests[-1].url.path.endswith("edits")
        assert (await m.status(owner,db))["remaining"]==0
        with pytest.raises(HTTPException) as exc:
            await m.generate(slide.model_copy(update={"request_id":uuid4()}),owner,db)
        assert exc.value.status_code==429 and len(requests)==2
    await engine.dispose()

def test_provider_error_is_specific_and_does_not_leak_raw_data():
    from app.services.meta_image_diagnostics import provider_error, model_catalog_result
    raw = {"error": {"message": "private-api-secret", "code": "invalid_api_key", "param": "private-api-secret"}}
    assert "HTTP 401" in provider_error(401, raw)
    assert "private-api-secret" not in provider_error(401, raw)
    assert "Billing" in provider_error(402, {})
    assert "permission" in provider_error(403, {})
    assert "content policy" in provider_error(400, {"error":{"code":"content_policy_violation"}})
    assert "(size)" in provider_error(400, {"error":{"param":"size"}})
    assert "private-api-secret" not in provider_error(400, raw)
    assert not model_catalog_result({"data":[]}, m.MODEL)["ok"]
    assert model_catalog_result({"data":[{"id":m.MODEL}]}, m.MODEL)["ok"]

@pytest.mark.asyncio
async def test_catalog_check_is_explicit_and_never_reserves_images(tmp_path, monkeypatch):
    engine=create_async_engine("sqlite+aiosqlite:///"+str(tmp_path/"check.db"))
    async with engine.begin() as conn:
        await conn.run_sync(m.PostCreatorQuota.__table__.create)
    sessions=async_sessionmaker(engine,expire_on_commit=False)
    owner=SimpleNamespace(id=1,username="ayub",role="admin")
    other=SimpleNamespace(id=2,username="other",role="editor")
    for k,v in {"META_IMAGE_ENABLED":True,"META_MODEL_API_KEY":"mock-only","META_IMAGE_TEST_OWNERS":"ayub","META_IMAGE_PILOT_LIMIT":5}.items():
        monkeypatch.setattr(m.settings,k,v)
    requests=[]
    actual=httpx.AsyncClient
    def handler(req):
        requests.append(req)
        assert req.method=="GET" and req.url.path=="/v1/models"
        assert req.headers["Authorization"]=="Bearer mock-only"
        return httpx.Response(200,json={"data":[{"id":m.MODEL}]})
    monkeypatch.setattr(m.httpx,"AsyncClient",lambda **kw: actual(transport=httpx.MockTransport(handler),**kw))
    async with sessions() as db:
        assert (await m.status(other,db,verify=True))["enabled"] is False
        assert (await m.status(owner,db))["remaining"]==5
        assert requests==[]
        result=await m.status(owner,db,verify=True)
        assert result["provider"]["ok"] and result["remaining"]==5
        assert (await m.status(owner,db))["remaining"]==5
        assert len(requests)==1
    await engine.dispose()

@pytest.mark.asyncio
@pytest.mark.parametrize("detail_status,detail_body,expected_ok", [
    (200, {"id": m.MODEL}, True),
    (200, {"id": "another-model"}, False),
    (403, {"error": {"message": "private-data"}}, False),
    (404, {"error": {"code": "model_not_found"}}, False),
    (402, {}, False),
])
async def test_missing_catalog_model_checks_exact_id(monkeypatch,detail_status,detail_body,expected_ok):
    monkeypatch.setattr(m.settings, "META_MODEL_API_KEY", "mock-only")
    calls=[]
    actual=httpx.AsyncClient
    def handler(req):
        calls.append(req.url.path)
        assert req.method=="GET" and req.content==b""
        assert req.headers["Authorization"]=="Bearer mock-only"
        if req.url.path=="/v1/models":
            return httpx.Response(200,json={"data":[{"id":"muse-spark-1.3"}]})
        assert req.url.path==f"/v1/models/{m.MODEL}"
        return httpx.Response(detail_status,json=detail_body)
    monkeypatch.setattr(m.httpx,"AsyncClient",lambda **kw: actual(transport=httpx.MockTransport(handler),**kw))
    result=await m.check_provider()
    assert calls==["/v1/models",f"/v1/models/{m.MODEL}"]
    assert result["ok"] is expected_ok
    assert "private-data" not in result["message"]
    if expected_ok:
        assert "actual generation are not yet verified" in result["message"]
