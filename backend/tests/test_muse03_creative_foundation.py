"""Offline MUSE-03 acceptance: real isolated SaaS DB, synthetic providers only."""
import asyncio
from dataclasses import replace
from datetime import datetime, timezone
import socket
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import Base
from app.models.user import User
from app.models.saas import SaaSGrant, SaaSPlan, SaaSSeat, SaaSSubscription, SaaSUsage, SaaSWorkspace
from app.services import saas
from app.services.ai.creative_gateway import execute_mock, mock_capabilities, prepare_mock
from app.services.ai.providers.creative import CreativeError, CreativeRequest, ReferenceAsset
from app.services.ai.providers.mock_creative import MockCreativeProvider
from app.services.saas_policy import PlanConfig, month


@pytest.fixture(autouse=True)
def no_provider_network(monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("MUSE-03 must not open a network connection")
    monkeypatch.setattr(socket.socket, "connect", blocked)
    monkeypatch.setattr(socket.socket, "connect_ex", blocked)
    monkeypatch.setattr(socket, "getaddrinfo", blocked)


def new_request(**changes):
    return replace(CreativeRequest(
        actor_id=1, workspace_id="workspace-a", project_id="project-a", target_slot="cover",
        request_key=str(uuid4()), tool="post_creator", provider="meta", model="muse-image-2.0",
        modality="image", prompt="Approved brand brief, exact creative prompt",
        size=(1080, 1350),
    ), **changes)


def video_request(**changes):
    return replace(new_request(
        tool="reel_creator", model="muse-video-2.0", modality="video", target_slot="scene-2",
        size=None, ratio="9:16", duration_seconds=4
    ), **changes)


def test_capabilities_and_prices_are_offline_and_explicit():
    assert {c.modality for c in mock_capabilities("meta")} == {"image", "video"}
    assert {c.modality for c in mock_capabilities("openai")} == {"text", "image"}
    assert mock_capabilities("google")[0].modality == "text"
    assert mock_capabilities("anthropic")[0].simulation_only
    assert all(c.simulation_only for c in mock_capabilities("meta"))
    assert prepare_mock(new_request()).quote.ceiling_micros == 10000
    video_cap = next(c for c in mock_capabilities("meta") if c.modality == "video")
    assert "9:16" in video_cap.ratios and video_cap.duration_bounds == (4, 30)
    q = prepare_mock(video_request()).quote
    assert q.ceiling_micros == 320000 and q.currency == "USD" and q.simulation_only
    assert dict(q.units) == {"api_requests": 1, "video_seconds": 4}
    assert dict(prepare_mock(new_request(count=4)).quote.units) == {"api_requests": 1, "ai_images": 4}
    source = ReferenceAsset("source", "a"*64, "video/mp4", 6, 720, 1280, 24)
    assert prepare_mock(video_request(references=(source,))).quote.ceiling_micros == 800000


@pytest.mark.parametrize("kwargs,code", [
    ({"provider": "unknown"}, "unsupported_provider"),
    ({"model": "other"}, "unsupported_model"),
    ({"prompt": " "}, "invalid_prompt"),
    ({"prompt": "x"*30001}, "invalid_prompt"),
    ({"request_key": "bad"}, "invalid_request_key"),
    ({"actor_id": True}, "invalid_scope"),
    ({"target_slot": ""}, "invalid_scope"),
    ({"count": True}, "invalid_count"),
    ({"count": 5}, "invalid_count"),
    ({"size": (500, 500)}, "invalid_size"),
    ({"tool": "carousel_creator", "count": 4}, "invalid_count"),
    ({"duration_seconds": 4}, "invalid_parameters"),
    ({"references": (ReferenceAsset("http://example.com/a", "a"*64, "image/png"),)}, "invalid_reference"),
    ({"references": (ReferenceAsset("logo", "bad", "image/png"),)}, "invalid_reference"),
    ({"references": (ReferenceAsset("logo", "a"*64, "application/pdf"),)}, "unsupported_reference"),
    ({"references": tuple(ReferenceAsset(f"r{i}", "a"*64, "image/png") for i in range(4))}, "reference_limit"),
])
def test_invalid_requests_fail_before_reservation(kwargs, code):
    with pytest.raises(CreativeError) as exc:
        prepare_mock(new_request(**kwargs))
    assert exc.value.code == code


@pytest.mark.parametrize("kwargs,code", [
    ({"duration_seconds": 3}, "invalid_duration"),
    ({"duration_seconds": 31}, "invalid_duration"),
    ({"duration_seconds": 4.0}, "invalid_duration"),
    ({"ratio": "2:1"}, "invalid_ratio"),
    ({"tool": "post_creator"}, "unsupported_tool"),
    ({"references": (ReferenceAsset("clip", "a"*64, "video/mp4", 5, 720, 1280, 30),)}, "invalid_video_reference"),
    ({"references": (ReferenceAsset("clip", "a"*64, "video/mp4", 5, 1280, 720, 24),)}, "invalid_video_reference"),
    ({"references": tuple(ReferenceAsset(f"clip{i}", "a"*64, "video/mp4", 16, 720, 1280, 24) for i in range(2))}, "reference_limit"),
])
def test_video_validation(kwargs, code):
    with pytest.raises(CreativeError) as exc:
        prepare_mock(video_request(**kwargs))
    assert exc.value.code == code


@pytest.mark.asyncio
async def test_async_fixture_supports_status_retrieval_and_import_without_asset_write():
    req = video_request()
    adapter = MockCreativeProvider("meta")
    job = await adapter.generate(req)
    assert job.state == "queued"
    with pytest.raises(CreativeError, match="No completed"):
        await adapter.retrieve_result(job)
    job = await adapter.job_status(job)
    assert job.state == "running"
    job = await adapter.job_status(job)
    assert job.state == "succeeded"
    result = await adapter.retrieve_result(job)
    assert result.mime_type == "video/mp4" and result.simulation_only
    assert (await adapter.import_result(result)).startswith("mock:")
    assert adapter.usage(job, adapter.estimate(req)).actual_micros == 320000
    with pytest.raises(CreativeError):
        await adapter.generate(req)


@pytest_asyncio.fixture
async def ledger(tmp_path):
    engine = create_async_engine("sqlite+aiosqlite:///" + str(tmp_path / "muse03.db"),
                                 connect_args={"timeout": 30})
    sessions = async_sessionmaker(engine, expire_on_commit=False, info={"muse03_mock_only": True})
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    config = PlanConfig(
        features={"post_creator": True, "carousel_creator": True, "reel_creator": True},
        allowances={"api_requests": 20, "ai_images": 8, "video_seconds": 60, "posts": 5},
        alternatives=4, seat_limit=2, monthly_api_budget_micros=1000000,
    )
    async with sessions() as db:
        db.add_all([User(id=i, username=f"u{i}", email=f"u{i}@example.test", hashed_password="unused")
                    for i in range(1, 5)])
        db.add(SaaSPlan(code="mock-test", name="Mock test", config=config.model_dump()))
        await db.flush()
        db.add(SaaSSubscription(id="test-sub", name="Test only", plan_code="mock-test",
                                starts_at=datetime(2020, 1, 1, tzinfo=timezone.utc)))
        await db.flush()
        db.add_all([SaaSWorkspace(id="workspace-a", subscription_id="test-sub", name="A", storage_owner_id=3),
                    SaaSWorkspace(id="workspace-b", subscription_id="test-sub", name="B", storage_owner_id=4),
                    SaaSSeat(id="seat-a", subscription_id="test-sub", user_id=1, email="u1@example.test", state="active"),
                    SaaSSeat(id="seat-b", subscription_id="test-sub", user_id=2, email="u2@example.test", state="active")])
        await db.flush()
        db.add_all([SaaSGrant(seat_id="seat-a", workspace_id="workspace-a", role="editor"),
                    SaaSGrant(seat_id="seat-b", workspace_id="workspace-b", role="editor")])
        await db.commit()
    try:
        yield sessions
    finally:
        await engine.dispose()


async def run(ledger, req, **kwargs):
    return await execute_mock(ledger, request=req, approved_digest=prepare_mock(req).approval_digest, **kwargs)


async def rows(ledger):
    async with ledger() as db:
        return (await db.scalars(select(SaaSUsage))).all()


@pytest.mark.asyncio
async def test_unlabelled_database_is_rejected(ledger):
    unlabelled = async_sessionmaker(ledger.kw["bind"], expire_on_commit=False)
    req = new_request()
    with pytest.raises(CreativeError) as exc:
        await run(unlabelled, req)
    assert exc.value.code == "mock_database_required" and not await rows(ledger)


@pytest.mark.asyncio
async def test_approval_binds_every_request_and_pricing_field(ledger, monkeypatch):
    req = new_request()
    approval = prepare_mock(req).approval_digest
    ref = ReferenceAsset("logo", "a"*64, "image/png")
    changes = [
        {"prompt": req.prompt + " "}, {"size": (1080, 1080)}, {"count": 4},
        {"actor_id": 2}, {"workspace_id": "workspace-b"}, {"project_id": "different"},
        {"target_slot": "slide-2"}, {"request_key": str(uuid4())},
        {"references": (ref,)}, {"tool": "carousel_creator"},
        {"provider": "openai", "model": "mock-openai-image"},
    ]
    with pytest.raises(CreativeError, match="Review and approve"):
        await execute_mock(ledger, request=req, approved_digest="")
    for change in changes:
        with pytest.raises(CreativeError) as exc:
            await execute_mock(ledger, request=replace(req, **change), approved_digest=approval)
        assert exc.value.code == "approval_required"
    with_ref = replace(req, references=(ref,))
    with pytest.raises(CreativeError, match="Review and approve"):
        await execute_mock(ledger, request=replace(with_ref, references=(replace(ref, sha256="b"*64),)),
                           approved_digest=prepare_mock(with_ref).approval_digest)
    monkeypatch.setattr("app.services.ai.providers.mock_creative.MOCK_PRICING_REVISION", "revised")
    with pytest.raises(CreativeError, match="Review and approve"):
        await execute_mock(ledger, request=req, approved_digest=approval)
    assert not await rows(ledger)


@pytest.mark.asyncio
async def test_all_creators_reuse_one_gateway_and_native_counts_are_untouched(ledger):
    requests = [new_request(count=4),
                new_request(tool="carousel_creator", target_slot="slide-3"),
                video_request(),
                new_request(provider="openai", model="mock-openai-text", modality="text", size=None, max_output_tokens=100),
                new_request(provider="google", model="mock-gemini-text", modality="text", size=None, max_output_tokens=100)]
    for req in requests:
        result = await run(ledger, req)
        assert result["state"] == "succeeded" and not result["duplicate"]
        assert result["result_ref"].startswith("mock:")
    saved = await rows(ledger)
    assert len(saved) == 5
    assert all(row.provider.startswith("mock:") and row.actor_id == 1 and row.workspace_id == "workspace-a" for row in saved)
    async with ledger() as db:
        usage = await saas.usage_values(db, "test-sub", month(), ["posts", "ai_images", "video_seconds", "api_requests"])
    assert usage["units"] == {"posts": 0, "ai_images": 5, "video_seconds": 4, "api_requests": 5}
    assert usage["actual_micros"] == 372000


@pytest.mark.asyncio
async def test_commit_before_dispatch_and_concurrent_retry_do_not_resubmit(ledger, monkeypatch):
    original = MockCreativeProvider.generate
    calls = 0

    async def counted(self, req):
        nonlocal calls
        calls += 1
        async with ledger() as db:
            row = await db.scalar(select(SaaSUsage).where(SaaSUsage.request_key == req.request_key))
            assert row is not None and row.state == "reserved"  # independent transaction
        await asyncio.sleep(0.02)
        return await original(self, req)

    monkeypatch.setattr(MockCreativeProvider, "generate", counted)
    req = new_request()
    a, b = await asyncio.gather(run(ledger, req), run(ledger, req))
    assert calls == 1 and a["id"] == b["id"] and (a["duplicate"] != b["duplicate"])
    assert (await run(ledger, req))["state"] == "succeeded"
    assert calls == 1 and len(await rows(ledger)) == 1
    with pytest.raises(Exception) as exc:
        await run(ledger, replace(req, prompt="Different reapproved prompt, same intent ID"))
    assert exc.value.status_code == 409 and calls == 1


@pytest.mark.asyncio
async def test_budget_and_workspace_denials_precede_dispatch(ledger, monkeypatch):
    async def should_not_dispatch(*args):
        pytest.fail("Dispatch was reached despite denial")
    monkeypatch.setattr(MockCreativeProvider, "generate", should_not_dispatch)
    with pytest.raises(Exception) as exc:
        await run(ledger, new_request(actor_id=2))
    assert exc.value.status_code == 404
    async with ledger() as db:
        plan = await db.get(SaaSPlan, "mock-test")
        plan.config = {**plan.config, "monthly_api_budget_micros": 0}
        await db.commit()
    with pytest.raises(Exception) as exc:
        await run(ledger, new_request())
    assert exc.value.status_code == 429 and exc.value.detail["code"] == "budget_exceeded"
    assert not await rows(ledger)


@pytest.mark.asyncio
async def test_uncertain_holds_ceiling_failure_is_not_free_no_auto_retry(ledger):
    unknown = video_request()
    failed = new_request()
    assert (await run(ledger, unknown, scenario="unknown"))["state"] == "uncertain"
    assert (await run(ledger, unknown))["duplicate"]
    assert (await run(ledger, failed, scenario="failed"))["state"] == "failed"
    assert (await run(ledger, failed))["duplicate"]
    saved = {row.request_key: row for row in await rows(ledger)}
    assert saved[unknown.request_key].actual_micros is None
    assert saved[unknown.request_key].ceiling_micros == 320000
    assert saved[failed.request_key].actual_micros == 10000
    async with ledger() as db:
        usage = await saas.usage_values(db, "test-sub", month(), [])
        plan = await db.get(SaaSPlan, "mock-test")
        plan.config = {**plan.config, "monthly_api_budget_micros": 339999}
        await db.commit()
    assert usage["budget_held_micros"] == 330000 and usage["actual_micros"] == 10000
    with pytest.raises(Exception) as exc:
        await run(ledger, new_request())
    assert exc.value.status_code == 429

@pytest.mark.asyncio
async def test_concurrent_distinct_intents_cannot_overspend_shared_ceiling(ledger):
    async with ledger() as db:
        plan = await db.get(SaaSPlan, "mock-test")
        plan.config = {**plan.config, "monthly_api_budget_micros": 10000}
        await db.commit()
    result = await asyncio.gather(
        run(ledger, new_request()),
        run(ledger, new_request(actor_id=2, workspace_id="workspace-b")),
        return_exceptions=True,
    )
    assert sum(isinstance(r, dict) and r["state"] == "succeeded" for r in result) == 1
    blocked = next(r for r in result if isinstance(r, Exception))
    assert blocked.status_code == 429 and blocked.detail["code"] == "budget_exceeded"
    assert len(await rows(ledger)) == 1
