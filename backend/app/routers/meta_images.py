"""Explicitly enabled, owner-allowlisted, budget-capped Meta Muse image pilot.

Uses the existing durable quota table; no separate subscription or asset system.
Every requested image counts before any provider call, including uncertain failures.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import io
import logging
import warnings
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.models.user import User
from app.post_creator_access import ROLE
from app.services.meta_image_diagnostics import provider_error, model_catalog_result, model_metadata_result
from app.services.post_creator_ai import PostCreatorQuota, QuotaExceeded, reserve_buckets

router = APIRouter()
logger = logging.getLogger(__name__)
MODEL = "muse-image-2.0"
BASE = "https://api.meta.ai/v1/images"
BUDGET = "meta-image:pilot:total"
MAX_REFERENCE = 8 * 1024 * 1024
MAX_OUTPUT = 20 * 1024 * 1024
MAX_PILOT_IMAGES = 100
CATALOG_URL = "https://api.meta.ai/v1/models"

class Generation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: UUID
    target: Literal["post", "carousel"]
    prompt: str = Field(min_length=10, max_length=30000)
    size: Literal["1080x1080", "1080x1350", "1080x1920", "1920x1080"]
    count: Literal[1, 4] = 1
    references: list[str] = Field(default_factory=list, max_length=3)
    approved: Literal[True]

def enabled(user: User) -> bool:
    owners = {s.strip().casefold() for s in settings.META_IMAGE_TEST_OWNERS.split(",") if s.strip()}
    return bool(settings.META_IMAGE_ENABLED and settings.META_MODEL_API_KEY.strip()
                and user.username.casefold() in owners
                and 0 < settings.META_IMAGE_PILOT_LIMIT <= MAX_PILOT_IMAGES)

def checked_image(value: str, *, output: bool = False) -> tuple[str, int, int]:
    max_bytes = MAX_OUTPUT if output else MAX_REFERENCE
    if len(value) > 4 * ((max_bytes + 2) // 3) + 64:
        raise ValueError("Image is too large.")
    if output:
        mime, encoded = "image/png", value
    else:
        header, sep, encoded = value.partition(",")
        mime = header.removeprefix("data:").removesuffix(";base64")
        if not sep or header != f"data:{mime};base64" or mime not in {"image/png", "image/jpeg", "image/webp"}:
            raise ValueError("References must be PNG, JPEG or WebP data.")
    try:
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > max_bytes:
            raise ValueError("Image is too large or empty.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as img:
                fmt = {"PNG":"image/png", "JPEG":"image/jpeg", "WEBP":"image/webp"}.get(img.format)
                w, h = img.size
                if fmt != mime or w*h > 8_000_000 or min(w,h) < 32 or getattr(img,"is_animated",False):
                    raise ValueError("Unsupported image data or dimensions.")
                img.verify()
        return f"data:{mime};base64,{encoded}", w, h
    except (binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise ValueError("Invalid image data.") from exc

async def check_provider() -> dict:
    """Metadata only: no inference, prompt, references or quota reservation."""
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
            headers = {"Authorization": "Bearer " + settings.META_MODEL_API_KEY.strip()}
            response = await client.get(CATALOG_URL, headers=headers)
            if response.status_code != 200:
                try:
                    body = response.json()
                except ValueError:
                    body = None
                diagnosis = provider_error(response.status_code, body)
                logger.warning("Meta model catalog check rejected: %s", diagnosis)
                return {"ok": False, "message": diagnosis}
            try:
                catalog = model_catalog_result(response.json(), MODEL)
            except ValueError:
                catalog = {"ok": False, "message": "Meta returned an unreadable model catalog."}
            if catalog["ok"]:
                return catalog
            # The general catalog may be incomplete. Verify the configured model
            # directly using the documented metadata endpoint; no inference or quota.
            details = await client.get(f"{CATALOG_URL}/{MODEL}", headers=headers)
            if details.status_code != 200:
                try:
                    body = details.json()
                except ValueError:
                    body = None
                diagnosis = provider_error(details.status_code, body)
                logger.warning("Meta direct model lookup rejected: %s", diagnosis)
                return {"ok": False, "message": f"Direct model lookup: {diagnosis}"}
            try:
                return model_metadata_result(details.json(), MODEL)
            except ValueError:
                return {"ok": False, "message": "Meta returned unreadable direct model metadata. Check service availability."}
    except httpx.HTTPError:
        return {"ok": False, "message": "Could not reach the Meta model catalog. Check the connection and service status."}

@router.get("/status")
async def status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db), verify: bool = False):
    available = enabled(user)
    used = await db.scalar(select(PostCreatorQuota.attempts).where(PostCreatorQuota.bucket == BUDGET)) if available else 0
    result = {"enabled": available, "remaining": max(0,settings.META_IMAGE_PILOT_LIMIT-(used or 0)) if available else 0,
              "model": MODEL, "pilot": True}
    if verify and available:
        result["provider"] = await check_provider()
    return result

@router.post("/generate")
async def generate(body: Generation, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not enabled(user):
        raise HTTPException(403, "Meta image generation is disabled for this account. Manual import remains available.")
    if body.target == "carousel" and user.role == ROLE:
        raise HTTPException(403, "This account is restricted to Post Creator.")
    if body.target == "carousel" and body.count != 1:
        raise HTTPException(422, "Generate one ordered carousel slide at a time.")
    try:
        refs = [checked_image(ref)[0] for ref in body.references]
        if sum(len(ref) for ref in refs) > 20 * 1024 * 1024:
            raise ValueError("Combined references exceed the pilot limit.")
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    limit = settings.META_IMAGE_PILOT_LIMIT
    # Repeated reservations share a transaction: all four succeed or none do.
    # UUID reuse is rejected atomically; no automatic paid retry or refund.
    request_bucket = f"meta-image:req:{user.id}:{body.request_id}"
    try:
        await reserve_buckets(db, [(BUDGET,limit)]*body.count+[(request_bucket,1)])
    except QuotaExceeded as exc:
        raise HTTPException(429, "Pilot allowance reached or request already attempted. Check usage before retrying.") from exc
    payload = {"model": MODEL, "prompt": body.prompt, "size":body.size, "n":body.count,
               "output_format":"png","response_format":"b64_json",
               "safety_identifier": hashlib.sha256(f"sg-meta:{user.id}".encode()).hexdigest()}
    url = BASE+"/generations"
    if refs:
        url = BASE+"/edits"
        payload["images"] = [{"image_url":r} for r in refs]
    try:
        async with httpx.AsyncClient(timeout=150, follow_redirects=False) as client:
            response = await client.post(url,json=payload,headers={"Authorization":"Bearer "+settings.META_MODEL_API_KEY.strip()})
        if response.status_code >= 300:
            try:
                body_error = response.json()
            except ValueError:
                body_error = None
            diagnosis = provider_error(response.status_code, body_error)
            logger.warning("Meta image %s rejected: %s", "edit" if refs else "generation", diagnosis)
            raise HTTPException(502, diagnosis + " Reserved image allowance retained; no automatic retry.")
        rows = response.json()["data"]
        if not isinstance(rows,list) or len(rows)!=body.count:
            raise ValueError("Unexpected number of images.")
        images = []
        for row in rows:
            data,w,h = checked_image(row["b64_json"],output=True)
            images.append({"data_url":data,"width":w,"height":h})
        return {"images":images,"model":MODEL,"reserved":body.count}
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502,"Meta result was unavailable or invalid. The reserved allowance is retained; no automatic retry.") from exc
