"""Dedicated creative operations. Actor identity is never replaced by the storage user."""
import time
from uuid import uuid4, UUID
from sqlalchemy import select
from app.models.saas import SaaSUsage
from fastapi import HTTPException
from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.models.user import User
from app.services import creative_generation as creative, saas
from app.services.post_creator_ai import quota_status
from app.limiter import limiter

router = APIRouter()


@router.get("/status")
async def status(request: Request, actor: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    workspace = request.headers.get("X-SG-Workspace")
    configured = bool(settings.SG_CREATIVE_ENABLED and settings.AI_SPEND_ENABLED and
                      settings.POST_CREATOR_AI_ENABLED and settings.POST_CREATOR_OPENAI_API_KEY and
                      settings.SG_CREATIVE_PRICES_JSON and settings.SG_CREATIVE_MONTHLY_CAP_MICROS > 0)
    quota = await quota_status(db, actor.id)
    if not workspace or workspace.startswith("account:"):
        return {"configured": False, "image_enabled": False,
                "reason": "Choose an entitled subscription workspace.", "quota":quota}
    sc = await saas.scope_for(db, actor.id, workspace)
    enabled = configured and sc.role in ("editor","manager") and saas.is_live(sc.subscription,sc.plan)
    return {"configured": enabled, "image_enabled": enabled and settings.POST_CREATOR_AI_IMAGE_ENABLED,
            "quota":quota, "tools": {tool: enabled and sc.config.features.get(tool, False) for tool in ("post_creator","carousel_creator","reel_creator")}}


@router.post("/quote")
@limiter.limit("20/minute")
async def quote(request: Request, body: creative.CreativeRequest,
                actor: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    p = await creative.prepare(db, actor, request.headers.get("X-SG-Workspace"), body)
    sc = await saas.scope_for(db, actor.id, p.workspace)
    ent = await saas.entitlement(db, sc)
    key=uuid4()
    return {"quote":creative.quote_token(p, int(time.time())+300,key), "request_key":str(key), "ceiling_micros":p.ceiling,
            "currency":"USD", "model":p.model, "price_version":p.version, "units":p.units,
            "remaining":ent["remaining"], "warnings":p.warnings, "expires_in":300}


@router.post("/confirm")
@limiter.limit("6/minute")
async def confirm(request: Request, body: creative.Confirm,
                  actor: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    p = await creative.prepare(db, actor, request.headers.get("X-SG-Workspace"), body.request)
    creative.verify_quote(p, body.quote,body.request_key)
    try:
        return await creative.execute(db, p, body.request_key)
    except BaseException:
        await db.rollback()
        raise


@router.get("/result/{key}")
async def result(key: UUID, request: Request, actor: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    workspace=request.headers.get("X-SG-Workspace")
    sc=await saas.scope_for(db,actor.id,workspace,write=True)
    row=await db.scalar(select(SaaSUsage).where(SaaSUsage.workspace_id==sc.workspace.id,
        SaaSUsage.actor_id==actor.id,SaaSUsage.request_key==str(key),SaaSUsage.provider=="openai"))
    if not row:
        raise HTTPException(404,"Creative request not found.")
    value=creative.recover_result(row) if row.result_ref==row.id and row.state in ("succeeded","uncertain") else None
    return {"usage_id":row.id,"state":row.state,"result":value,"ceiling_micros":row.ceiling_micros,"actual_micros":row.actual_micros}
