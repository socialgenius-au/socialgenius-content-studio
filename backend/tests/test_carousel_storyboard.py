import asyncio
import json
from unittest.mock import AsyncMock

import httpx
import pytest
from pydantic import ValidationError

from app.services import carousel_storyboard as story
from app.services import field_assistant as gemini
from app.services import post_creator_ai as ai


@pytest.fixture
def enabled(monkeypatch):
    monkeypatch.setenv("SG_GEMINI_FREE_ENABLED", "true")
    monkeypatch.setenv("SG_GEMINI_FREE_API_KEY", "fixture")
    monkeypatch.setattr(ai.settings, "POST_CREATOR_AI_ENABLED", True)


def slide(headline):
    return dict(purpose="Education", headline=headline, supporting="Research pending", visual="Paper bag photograph",
                source="Free resources first", keywords="paper bag", layout="title_body",
                verification="Manufacturing details need independent verification", cta="")


@pytest.mark.parametrize("selected", [None, 2])
def test_one_structured_gemini_request_and_slide_revision(enabled, monkeypatch, selected):
    actual = httpx.AsyncClient
    calls = []
    context = json.dumps({"topic": "How a Paper Bag Is Made", "full": "a"*30000})
    output = slide("Revised slide") if selected else dict(narrative="One story", knowledgeReward="Questions to ask", creativeDirection="Kit authority", slides=[slide("Start"),slide("Close")])
    def handler(req):
        calls.append(req)
        assert req.url.host == "generativelanguage.googleapis.com"
        assert req.headers["x-goog-api-key"] == "fixture"
        assert "authorization" not in req.headers
        payload = json.loads(req.content)
        assert payload["contents"][0]["parts"][0]["text"] == context
        assert payload["generationConfig"]["responseMimeType"] == "application/json"
        assert "responseJsonSchema" not in payload["generationConfig"]
        return httpx.Response(200,json={"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":json.dumps(output)}]}}]})
    monkeypatch.setattr(story.httpx,"AsyncClient",lambda **kw: actual(transport=httpx.MockTransport(handler),**kw))
    monkeypatch.setattr(ai,"create_plan",AsyncMock(side_effect=AssertionError("No paid text fallback")))
    result=asyncio.run(story.generate(story.StoryboardRequest(context=context,max_slides=20,selected_slide=selected)))
    assert result==output
    assert len(calls)==1


@pytest.mark.parametrize("status",[429,400,403,500,503,200])
def test_failed_or_invalid_provider_no_retry_or_fallback(enabled,monkeypatch,status):
    actual=httpx.AsyncClient
    calls=[]
    def handler(req):
        calls.append(req)
        return httpx.Response(status,json={"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"{}"}]}}]})
    monkeypatch.setattr(story.httpx,"AsyncClient",lambda **kw:actual(transport=httpx.MockTransport(handler),**kw))
    with pytest.raises(ai.ProviderFailure):
        asyncio.run(story.generate(story.StoryboardRequest(context="full brief",max_slides=20)))
    assert len(calls)==1


def test_disabled_never_requests(enabled,monkeypatch):
    monkeypatch.setenv("SG_GEMINI_FREE_ENABLED","false")
    monkeypatch.setattr(story.httpx,"AsyncClient",lambda **kw:pytest.fail("Provider must not be called"))
    with pytest.raises(ai.ProviderFailure):
        asyncio.run(story.generate(story.StoryboardRequest(context="full brief",max_slides=20)))


def test_image_confirmation_and_context_size_are_enforced():
    with pytest.raises(ValidationError):
        story.ArtworkRequest(prompt="Artwork",approved=False)
    with pytest.raises(ValidationError):
        story.ArtworkRequest(prompt="Artwork")
    assert story.ArtworkRequest(prompt="Artwork",approved=True).approved is True
    with pytest.raises(ValidationError):
        story.StoryboardRequest(context="x"*200001,max_slides=20)
