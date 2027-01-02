"""One transport for the existing OpenAI Responses and Images API integrations.
No retries, tools, provider storage, key fallback, or unsanitised provider errors.
Callers must reserve and commit their authorised operation before dispatch.
"""
import base64
import io
import json

import httpx
from PIL import Image
from pydantic import BaseModel, ValidationError

from app.config import settings


class OpenAIFailure(Exception):
    def __init__(self, message, *, usage=None, receipt=None):
        super().__init__(message)
        self.usage = usage
        self.receipt = receipt


def strict_schema(model: type[BaseModel]) -> dict:
    """Use only basic supported schema vocabulary; domain bounds remain enforced locally."""
    schema = model.model_json_schema()

    def visit(node):
        if isinstance(node, dict):
            for key in ("minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "default", "title", "description"):
                node.pop(key, None)
            if node.get("type") == "object":
                node["additionalProperties"] = False
                node["required"] = list(node.get("properties", {}))
            for key, value in node.items():
                if key in ("properties", "$defs") and isinstance(value, dict):
                    for prop in value.values():
                        visit(prop)
                else:
                    visit(value)
        elif isinstance(node, list):
            for value in node:
                visit(value)

    visit(schema)
    return schema


async def request(path: str, *, key: str, payload: dict, timeout: float) -> dict:
    if not settings.AI_SPEND_ENABLED or not key.strip():
        raise OpenAIFailure("OpenAI spending is disabled or the authorised key is missing. Nothing was sent.")
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post("https://api.openai.com/v1/" + path,
                                         headers={"Authorization": "Bearer " + key}, json=payload)
        if response.status_code == 429:
            raise OpenAIFailure("OpenAI rejected the request due to quota or rate limit. Check usage before retrying.")
        if response.status_code >= 400:
            raise OpenAIFailure("OpenAI rejected the request. Check project configuration and usage.")
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Invalid provider response")
        return data
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        raise OpenAIFailure("OpenAI outcome is unknown. Check usage before any retry.") from exc


async def responses(*, key: str, model: str, instructions: str, prompt: str,
                    max_tokens: int, output_model: type[BaseModel] | None = None,
                    reasoning: str | None = None) -> tuple[str, dict, str | None]:
    payload = {"model": model, "instructions": instructions, "input": prompt,
               "max_output_tokens": max_tokens, "store": False}
    if reasoning:
        payload["reasoning"] = {"effort": reasoning}
    if output_model:
        payload["text"] = {"format": {"type": "json_schema", "name": output_model.__name__,
                                      "strict": True, "schema": strict_schema(output_model)}}
    data = await request("responses", key=key, payload=payload, timeout=90)
    usage, receipt = data.get("usage"), data.get("id")
    try:
        if data.get("status") != "completed":
            raise ValueError("Incomplete response")
        blocks = [block for item in data.get("output", []) if item.get("type") == "message"
                  for block in item.get("content", [])]
        if any(b.get("type") == "refusal" for b in blocks):
            raise ValueError("Refusal")
        text = "".join(b["text"] for b in blocks if b.get("type") == "output_text")
        if not text.strip():
            raise ValueError("Empty output")
        if output_model:
            output_model.model_validate_json(text)
        return text, usage or {}, receipt
    except (ValidationError, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise OpenAIFailure("OpenAI returned an incomplete, refused or invalid proposal. Existing work is unchanged.",
                           usage=usage, receipt=receipt) from exc


SIZES = {"portrait": "1024x1536", "square": "1024x1024", "landscape": "1536x1024"}


async def images(*, key: str, model: str, prompt: str, size: str,
                 quality: str | None = None) -> tuple[bytes, dict, str | None]:
    if size not in SIZES.values() or not 1 <= len(prompt.strip()) <= 4000:
        raise OpenAIFailure("Invalid image prompt or size.")
    payload = {"model": model, "prompt": prompt, "size": size,
               "n": 1, "output_format": "png"}
    if quality:
        payload["quality"] = quality
    data = await request("images/generations", key=key, payload=payload, timeout=150)
    usage, receipt = data.get("usage"), data.get("id")
    try:
        if len(data["data"]) != 1:
            raise ValueError("Expected one image")
        encoded = data["data"][0]["b64_json"]
        if not isinstance(encoded, str) or len(encoded) > 28_000_000:
            raise ValueError("Oversized image")
        png = base64.b64decode(encoded, validate=True)
        if len(png) > 20 * 1024 * 1024:
            raise ValueError("Oversized image")
        with Image.open(io.BytesIO(png)) as im:
            if im.format != "PNG" or im.size != tuple(map(int, size.split("x"))):
                raise ValueError("Invalid image format or dimensions")
            im.verify()
        with Image.open(io.BytesIO(png)) as im:
            im.load()
        return png, usage or {}, receipt
    except (ValueError, KeyError, IndexError, TypeError, OSError, Image.DecompressionBombError) as exc:
        raise OpenAIFailure("OpenAI returned invalid or oversized artwork. Check usage before retrying.",
                           usage=usage, receipt=receipt) from exc
