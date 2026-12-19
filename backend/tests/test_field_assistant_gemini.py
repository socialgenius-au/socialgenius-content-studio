import asyncio
import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock

import httpx
import pytest

from app.services import field_assistant as field
from app.services import post_creator_ai as ai


@pytest.fixture
def enabled(monkeypatch):
    monkeypatch.setenv("SG_GEMINI_FREE_ENABLED", "true")
    monkeypatch.setenv("SG_GEMINI_FREE_API_KEY", "test-free-key")
    monkeypatch.setattr(ai.settings, "POST_CREATOR_AI_ENABLED", True)
    monkeypatch.setattr(ai.settings, "POST_CREATOR_OPENAI_API_KEY", "")


def test_independent_quota(enabled, monkeypatch):
    monkeypatch.setattr(ai.settings, "POST_CREATOR_AI_DAILY_LIMIT", 0)
    assert field.configured()
    now = datetime(2026, 12, 19, tzinfo=timezone.utc)
    assert not {b for b, _ in field.quota_buckets(7, now)} & {b for b, _ in ai.quota_buckets(7, True, now)}
    reserve = AsyncMock()
    monkeypatch.setattr(ai, "reserve_buckets", reserve)
    db = object()
    asyncio.run(field.reserve(db, 7))
    reserve.assert_awaited_once_with(db, field.quota_buckets(7))


def test_gemini_text_only_and_validation(enabled, monkeypatch):
    actual = httpx.AsyncClient
    calls = []
    def handler(req):
        calls.append(req)
        assert req.url.host == "generativelanguage.googleapis.com"
        assert req.url.path.endswith("gemini-3.5-flash-lite:generateContent")
        assert req.headers["x-goog-api-key"] == "test-free-key"
        assert "authorization" not in req.headers
        payload = json.loads(req.content)
        assert payload["generationConfig"]["responseMimeType"] == "application/json"
        assert payload["generationConfig"]["maxOutputTokens"] == 4096
        assert json.loads(payload["contents"][0]["parts"][0]["text"])["field"] == "Tagline"
        options = [{"label": "Direct", "text": t, "reason": "Concise"} for t in
                   ("Grow with purpose", "Think bigger", "Grow with purpose", "X" * 40)]
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {
            "parts": [{"thought": True, "text": "not content"}, {"text": json.dumps({"options": options})}]}}]})
    monkeypatch.setattr(field.httpx, "AsyncClient", lambda **kw: actual(transport=httpx.MockTransport(handler), **kw))
    results = asyncio.run(field.suggest(field.FieldRequest(field="Tagline", max_chars=30)))
    assert [r["text"] for r in results] == ["Grow with purpose", "Think bigger"]
    assert len(calls) == 1


@pytest.mark.parametrize("status,match", [(429, "quota"), (403, "unavailable"), (503, "unavailable")])
def test_provider_errors_no_retry_or_paid_fallback(enabled, monkeypatch, status, match):
    calls = []
    actual = httpx.AsyncClient
    def handler(req):
        calls.append(req)
        return httpx.Response(status, json={"message": "private provider details"})
    monkeypatch.setattr(field.httpx, "AsyncClient", lambda **kw: actual(transport=httpx.MockTransport(handler), **kw))
    with pytest.raises(ai.ProviderFailure, match=match):
        asyncio.run(field.suggest(field.FieldRequest(field="Tagline", max_chars=40)))
    assert len(calls) == 1


def test_disabled_no_provider_request(enabled, monkeypatch):
    monkeypatch.setenv("SG_GEMINI_FREE_ENABLED", "false")
    monkeypatch.setattr(field.httpx, "AsyncClient", lambda **kw: pytest.fail("Unexpected provider request"))
    with pytest.raises(ai.ProviderFailure, match="disabled"):
        asyncio.run(field.suggest(field.FieldRequest(field="Tagline", max_chars=40)))
