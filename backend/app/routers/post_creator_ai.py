"""Authenticated one-click editable post endpoint. No publication or scheduled API calls."""
from pathlib import Path
from uuid import uuid4

import aiofiles
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.limiter import limiter
from app.models.asset import Asset
from app.models.user import User
from app.services import post_creator_ai as ai
from app.services.master_positioning import resolve_positioning

router = APIRouter()


@router.get("/status")
async def status(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return {"configured": ai.configured(), "image_enabled": settings.POST_CREATOR_AI_IMAGE_ENABLED,
            "quota": await ai.quota_status(db, user.id)}


@router.post("/create")
@limiter.limit("3/minute")
async def create(request: Request, body: ai.PostBrief, db: AsyncSession = Depends(get_db),
                 user: User = Depends(current_user)):
    if not ai.configured():
        raise HTTPException(503, "Post Creator AI has not been enabled or configured.")
    if body.generate_image and not settings.POST_CREATOR_AI_IMAGE_ENABLED:
        raise HTTPException(503, "Paid image generation is disabled. Choose an existing image instead.")
    positioning = await resolve_positioning(db, user.id, body.brand_kit_id)
    user_id = user.id
    try:
        await ai.reserve(db, user_id, body.generate_image)
    except ai.QuotaExceeded as exc:
        raise HTTPException(429, str(exc)) from exc
    try:
        plan, text_usage = await (ai.create_plan(body, positioning) if positioning else ai.create_plan(body))
    except ai.ProviderFailure as exc:
        raise HTTPException(502, str(exc)) from exc
    asset = None
    image_error = None
    image_usage = {}
    if body.generate_image:
        try:
            png, image_usage = await (ai.create_image(plan, body.aspect, positioning) if positioning else ai.create_image(plan, body.aspect))
        except ai.ProviderFailure as exc:
            # Preserve the valid text result rather than charging again to recover it.
            image_error = str(exc)
        else:
            folder = Path(settings.UPLOAD_DIR) / str(user_id)
            folder.mkdir(parents=True, exist_ok=True)
            filename = uuid4().hex + ".png"
            path = folder / filename
            try:
                async with aiofiles.open(path, "wb") as f:
                    await f.write(png)
                row = Asset(user_id=user_id, original_filename="AI-post-artwork.png",
                            stored_filename=filename, file_path=str(path), file_type="image",
                            mime_type="image/png", file_size=len(png))
                db.add(row)
                await db.commit()
                await db.refresh(row)
                asset = {"id": row.id, "file_path": row.file_path}
            except Exception:
                await db.rollback()
                path.unlink(missing_ok=True)
                image_error = "Artwork was generated but could not be saved. Text is available; check usage before retrying."
    return {"plan": plan.model_dump(), "asset": asset, "image_error": image_error,
            "text_usage": text_usage, "image_usage": image_usage, "positioning": positioning,
            "quota": await ai.quota_status(db, user_id)}


from app.services import strategy_room as strategy


@router.post("/strategy")
@limiter.limit("3/minute")
async def strategy_proposal(request: Request, body: strategy.StrategyRequest, db: AsyncSession = Depends(get_db),
                            user: User = Depends(current_user)):
    if not ai.configured():
        raise HTTPException(503, "Post Creator AI has not been enabled or configured.")
    positioning = await resolve_positioning(db, user.id, body.brand_kit_id)
    user_id = user.id
    try:
        images = await strategy.reference_images(db, user_id, body.image_ids)
    except (ValueError, OSError) as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        await ai.reserve(db, user_id, False)
    except ai.QuotaExceeded as exc:
        raise HTTPException(429, str(exc)) from exc
    try:
        proposal = await (strategy.propose(body, images, positioning) if positioning else strategy.propose(body, images))
    except ai.ProviderFailure as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"proposal": proposal, "quota": await ai.quota_status(db, user_id)}


from app.services import brand_identity

@router.post("/brand-identity")
@limiter.limit("3/minute")
async def brand_identity_proposal(request: Request, body: brand_identity.BrandRequest, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not ai.configured():
        raise HTTPException(503, "Post Creator AI is not configured.")
    try:
        images = await strategy.reference_images(db, user.id, body.image_ids)
    except (ValueError, OSError) as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        await ai.reserve(db, user.id, False)
        proposal = await brand_identity.propose(body, images)
    except ai.QuotaExceeded as exc:
        raise HTTPException(429, str(exc)) from exc
    except ai.ProviderFailure as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"proposal": proposal, "quota": await ai.quota_status(db,user.id)}


from typing import Literal
from pydantic import BaseModel, Field

class MockupRequest(BaseModel):
    scene: Literal["business card","brochure","website","social post"]
    colours: list[str] = Field(min_length=3,max_length=3)

@router.post("/brand-mockup")
@limiter.limit("3/minute")
async def brand_mockup(request: Request, body: MockupRequest, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    import re
    if not ai.configured() or not settings.POST_CREATOR_AI_IMAGE_ENABLED:
        raise HTTPException(503,"Paid artwork generation is disabled.")
    if any(not re.fullmatch(r"#[0-9a-fA-F]{6}",c) for c in body.colours):
        raise HTTPException(422,"Use six-digit hex colours.")
    scenes={
        "business card":"Photorealistic premium product photograph, overhead flat lay of a single perfectly rectangular blank business card lying flat, parallel to image edges on a textured desk. The card is large and centered, ample blank area for graphic overlay.",
        "brochure":"Photorealistic studio photograph of a closed blank brochure seen directly from overhead, parallel to image edges and centered on a neutral surface. Large flat blank cover, subtle shadows.",
        "website":"Photorealistic frontal photograph of a desktop monitor showing a completely blank light screen, no interface, centered on a tasteful modern desk. Screen parallel to camera and fully visible.",
        "social post":"Photorealistic front-facing smartphone with blank screen, centrally positioned on an elegant desktop, neutral styling, screen parallel to camera."
    }
    try:
        await ai.reserve(db,user.id,True)
    except ai.QuotaExceeded as exc:
        raise HTTPException(429,str(exc)) from exc
    plan=ai.PostPlan(layout="editorial",palette="olive",header="Mockup",headline="Brand preview",supporting="Blank product surface",cta="Preview",caption="Brand mockup",hashtags=[],image_prompt=scenes[body.scene]+" Use this colour direction: "+", ".join(body.colours)+". Do not include branding or typography.")
    try:
        png,usage=await ai.create_image(plan,"landscape")
    except ai.ProviderFailure as exc:
        raise HTTPException(502,str(exc)) from exc
    folder=Path(settings.UPLOAD_DIR)/str(user.id)
    folder.mkdir(parents=True,exist_ok=True)
    filename=uuid4().hex+".png"
    path=folder/filename
    try:
        async with aiofiles.open(path,"wb") as out:
            await out.write(png)
        row=Asset(user_id=user.id,original_filename="Brand mockup scene.png",stored_filename=filename,file_path=str(path),file_type="image",mime_type="image/png",file_size=len(png))
        db.add(row)
        await db.commit()
        await db.refresh(row)
    except Exception as exc:
        await db.rollback()
        path.unlink(missing_ok=True)
        raise HTTPException(500,"Scene was generated but could not be saved. Check usage before retrying.") from exc
    return {"asset":{"id":row.id,"file_path":row.file_path},"quota":await ai.quota_status(db,user.id)}


from app.services import field_assistant

@router.post("/field-suggestions")
@limiter.limit("3/minute")
async def field_suggestions(request: Request, body: field_assistant.FieldRequest, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not field_assistant.configured():
        raise HTTPException(503,"Gemini AI Assist is not configured. Ask your administrator.")
    positioning = await resolve_positioning(db, user.id, body.brand_kit_id)
    try:
        await field_assistant.reserve(db,user.id)
        options=await (field_assistant.suggest(body, positioning) if positioning else field_assistant.suggest(body))
    except ai.QuotaExceeded as exc:
        raise HTTPException(429,str(exc)) from exc
    except field_assistant.GeminiQuotaExceeded as exc:
        raise HTTPException(429,str(exc)) from exc
    except ai.ProviderFailure as exc:
        raise HTTPException(502,str(exc)) from exc
    return {"options":options,"provider":"gemini","model":field_assistant.MODEL,"quota":await field_assistant.quota_status(db,user.id)}



from app.services import carousel_storyboard


@router.get("/carousel-production/status")
async def carousel_production_status(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return {"gemini_configured": field_assistant.configured(),
            "image_enabled": ai.configured() and settings.POST_CREATOR_AI_IMAGE_ENABLED,
            "gemini_quota": await field_assistant.quota_status(db,user.id),
            "image_quota": await ai.quota_status(db,user.id)}


@router.post("/carousel-storyboard")
@limiter.limit("3/minute")
async def generate_carousel_storyboard(request: Request, body: carousel_storyboard.StoryboardRequest,
                                      db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not field_assistant.configured():
        raise HTTPException(503, "Gemini free-tier storyboard generation is not configured. Create manually.")
    positioning = await resolve_positioning(db, user.id, body.brand_kit_id)
    try:
        await field_assistant.reserve(db, user.id)
        story = await (carousel_storyboard.generate(body, positioning) if positioning else carousel_storyboard.generate(body))
    except (ai.QuotaExceeded, field_assistant.GeminiQuotaExceeded) as exc:
        raise HTTPException(429, str(exc)) from exc
    except ai.ProviderFailure as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"storyboard": story, "quota": await field_assistant.quota_status(db,user.id)}


@router.post("/carousel-artwork")
@limiter.limit("3/minute")
async def generate_carousel_artwork(request: Request, body: carousel_storyboard.ArtworkRequest,
                                    db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not ai.configured() or not settings.POST_CREATOR_AI_IMAGE_ENABLED:
        raise HTTPException(503, "Paid artwork generation is disabled.")
    positioning = await resolve_positioning(db, user.id, body.brand_kit_id)
    try:
        # No paid text-generation call. Reuse exactly the existing image quota buckets.
        await ai.reserve_buckets(db, ai.quota_buckets(user.id, True)[2:])
    except ai.QuotaExceeded as exc:
        raise HTTPException(429, str(exc)) from exc
    plan=ai.PostPlan(layout="editorial",palette="olive",header="Carousel artwork",headline="Artwork",
                     supporting="Editable slide artwork",cta="Continue",caption="Carousel",hashtags=[],
                     image_prompt=body.prompt)
    try:
        png, usage=await (ai.create_image(plan,body.aspect,positioning) if positioning else ai.create_image(plan,body.aspect))
    except ai.ProviderFailure as exc:
        raise HTTPException(502,str(exc)) from exc
    folder=Path(settings.UPLOAD_DIR)/str(user.id)
    folder.mkdir(parents=True,exist_ok=True)
    filename=uuid4().hex+".png"
    path=folder/filename
    try:
        async with aiofiles.open(path,"wb") as out:
            await out.write(png)
        row=Asset(user_id=user.id, original_filename="Carousel artwork.png", stored_filename=filename,
                  file_path=str(path), file_type="image", mime_type="image/png", file_size=len(png))
        db.add(row)
        await db.commit()
        await db.refresh(row)
    except Exception as exc:
        await db.rollback()
        path.unlink(missing_ok=True)
        raise HTTPException(500,"Artwork generated but could not be saved. Check usage before retrying.") from exc
    return {"asset":{"id":row.id,"file_path":row.file_path},"usage":usage,"quota":await ai.quota_status(db,user.id)}
