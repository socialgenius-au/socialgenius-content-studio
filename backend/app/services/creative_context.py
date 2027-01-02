"""Server-side, read-only creative context; no external research, no raw reports/assets."""
import json
import re

from fastapi import HTTPException
from sqlalchemy import select

from app.config import settings
from app.models.brand_kit import BrandKit
from app.models.carousel_document import CarouselDocument
from app.services.commercial_intelligence import approved_context
from app.services.reel_master import STRATEGY_ID


def strings(obj, keys, length=500):
    return {k: obj[k][:length] for k in keys if isinstance(obj.get(k), str) and obj[k].strip()}


async def brand_context(db, owner, kit_id):
    if not kit_id:
        return None
    kit = await db.scalar(select(BrandKit).where(BrandKit.id == kit_id, BrandKit.user_id == owner))
    if kit is None:
        raise HTTPException(404, "Brand Kit not found in this workspace.")
    data = kit.kit_json
    return {"id": kit.id, "revision": kit.updated_at.isoformat(), "name": kit.name,
            "identity": strings(data.get("identity") or {}, ("tagline", "purpose", "mission", "vision", "values", "tone", "voice", "positioning", "services", "audience")),
            "colors": strings(data.get("colors") or {}, ("primary", "secondary", "accent", "text", "background"), 20),
            "fonts": strings(data.get("font_roles") or {}, ("heading", "body", "accent"), 80)}


async def strategy_context(db, owner, topic_id, expected_format=None):
    if not topic_id:
        return None, None, None
    row = await db.scalar(select(CarouselDocument).where(CarouselDocument.user_id == owner,
                                                        CarouselDocument.doc_id == STRATEGY_ID))
    if row is None:
        raise HTTPException(404, "Approved strategy not found.")
    data = row.document_json.get("context", {}).get("workflow", {}).get("strategyRoom", {})
    entry = next((e for e in data.get("entries", []) if e.get("id") == topic_id), None)
    if not entry or entry.get("approved") is not True or (expected_format and entry.get("format") != expected_format):
        raise HTTPException(409, "Select an approved strategy topic.")
    version = entry.get("version")
    strategy = next((v for v in data.get("versions", []) if v.get("version") == version), None)
    if not strategy or version not in data.get("calendarVersions", []):
        raise HTTPException(409, "Strategy version is not active.")
    snapshot = {"topic_id": topic_id, "version": version, "document_version": row.version,
                "topic": strings(entry, ("title", "objective", "audience", "message", "visual", "cta", "platform", "format")),
                "strategy": strings(strategy.get("decisions") or {}, ("objective", "audience", "positioning", "differentiation", "message", "pillars", "visual", "voice", "creative_dna"))}
    return snapshot, strategy.get("brandKitId"), entry


async def research_context(db, owner, topic):
    if not settings.COMMERCIAL_INTELLIGENCE_ENABLED:
        return [], ["Approved intelligence is not enabled; use the manual brief."]
    reports = (await approved_context(db, owner))["reports"]
    terms = set(re.findall(r"[a-z0-9]{3,}", topic.lower()))
    evidence = []
    for report in reports:
        for field in ("findings", "audiences", "opportunities", "recommendations"):
            for item in (report.get("structured") or {}).get(field, []):
                title, value = str(item.get("title", ""))[:180], str(item.get("value", ""))[:450]
                if not value:
                    continue
                score = len(terms & set(re.findall(r"[a-z0-9]{3,}", (title+" "+value).lower())))
                evidence.append((score, {"report_id": report["id"], "version": report["version"], "title": title,
                    "value": value, "kind": item.get("kind"), "observation_date": str(item.get("observation_date") or ""),
                    "confidence": item.get("confidence"), "source": str((item.get("sources") or [""])[0])[:350]}))
    evidence.sort(key=lambda e: -e[0])
    chosen = [item for _, item in evidence[:8]]
    return chosen, ([] if chosen else ["No approved structured findings found; do not invent factual claims."])
