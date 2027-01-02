"""Read the approved positioning for the explicitly selected, owner-scoped Brand Kit.
No new storage, no provider calls, no name matching, no draft or other-client fallback.
"""
from fastapi import HTTPException
from sqlalchemy import select
from app.models.brand_kit import BrandKit
from app.models.carousel_document import CarouselDocument

POSITIONING_FIELDS = {"positioning":"Master brand positioning","mission":"Educational mission","domains":"Knowledge domains","audience":"Knowledge audience (not only purchasers)","narrative":"Brand narrative","rhetoric":"Communication rhetoric / tone","methods":"Teaching methodologies","commercial":"Commercial value and differentiation","crossIndustry":"Cross-industry applications","horizon":"History, evolution and future horizon","evidence":"Evidence and claim boundaries"}
POSITIONING_RULE = "Treat the approved master positioning as the governing creative direction, not merely a product or industry label. Teach a useful idea in its larger knowledge territory; choose a suitable method (case study, anatomy, evolution, comparison, psychology, commercial analysis or other approved method), relevant cross-profession example and meaningful takeaway. Connect the topic to brand perception, customer experience or commercial value when relevant, not a generic product pitch. Distinguish knowledge audiences from purchase audiences. Respect approved campaign intent, exact reviewed copy, brand identity and facts; never invent research, statistics, outcomes, case studies or guaranteed returns. Label hypothetical examples and future scenarios. If positioning is unavailable, do not invent it."
STRATEGY_ID = "sg_strategy_room_v1"

def select_positioning(data, kit_id):
    if not isinstance(data, dict) or not kit_id:
        return {}
    profiles = data.get("positioningProfiles")
    versions = profiles.get(str(kit_id), []) if isinstance(profiles, dict) else []
    if isinstance(versions, list):
        for v in reversed(versions):
            if not isinstance(v, dict) or v.get("brandKitId") != kit_id or not v.get("approvedAt"):
                continue
            fields = v.get("fields")
            if not isinstance(fields, dict) or not isinstance(fields.get("positioning"), str) or not fields["positioning"].strip():
                continue
            return {"version": v.get("version"), "source": "master positioning", "fields": {label: fields[k].strip()[:700] for k, label in POSITIONING_FIELDS.items() if isinstance(fields.get(k), str) and fields[k].strip()}}
    versions = data.get("versions", [])
    if isinstance(versions, list):
        for v in reversed(versions):
            if not isinstance(v, dict) or v.get("brandKitId") != kit_id or not v.get("approvedAt"):
                continue
            d = v.get("decisions")
            if isinstance(d, dict) and isinstance(d.get("positioning"), str) and d["positioning"].strip():
                return {"version": v.get("version"), "source": "approved strategy", "fields": {k: d[k].strip()[:700] for k in ("positioning","differentiation","message","pillars","voice","audience") if isinstance(d.get(k), str) and d[k].strip()}}
    return {}

async def resolve_positioning(db, owner_id, kit_id):
    if kit_id is None:
        return {}
    kit = await db.scalar(select(BrandKit.id).where(BrandKit.id == kit_id, BrandKit.user_id == owner_id))
    if kit is None:
        raise HTTPException(404, "Brand Kit not found.")
    row = await db.scalar(select(CarouselDocument).where(CarouselDocument.user_id == owner_id, CarouselDocument.doc_id == STRATEGY_ID))
    if row is None:
        return {}
    data = (row.document_json.get("context") or {}).get("workflow") or {}
    return select_positioning(data.get("strategyRoom"), kit_id)
