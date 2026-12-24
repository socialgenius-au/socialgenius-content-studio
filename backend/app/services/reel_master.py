"""Managed Reel metadata; the native V3 timeline remains the editable draft."""
from copy import deepcopy
import hashlib
import math
import json
import re

STRATEGY_ID = "sg_strategy_room_v1"
BRAND_MODES = ("respect", "inspired", "freedom")
ASPECTS = {"9:16": "9:16 (Social Reel)", "16:9": "16:9", "1:1": "1:1"}


class ReelError(ValueError):
    pass


def approved_calendar_context(document, topic_id):
    """Read only the already approved strategy and entry, never regenerate it."""
    data = document.get("context", {}).get("workflow", {}).get("strategyRoom", {})
    entry = next((e for e in data.get("entries", []) if e.get("id") == topic_id), None)
    if not entry or entry.get("format") != "Reel" or entry.get("approved") is not True:
        raise ReelError("An approved Reel topic is required.")
    version = entry.get("version")
    strategy = next((v for v in data.get("versions", []) if v.get("version") == version), None)
    if not strategy or version not in data.get("calendarVersions", []):
        raise ReelError("Activate the approved strategy calendar first.")
    decisions = strategy.get("decisions") or {}
    month = next((m for m in strategy.get("months", []) if m.get("month") == entry.get("month")), {})
    return entry, {
        "topic": entry.get("title", ""), "objective": entry.get("objective") or decisions.get("objective", ""),
        "businessObjective": decisions.get("objective", ""), "audience": entry.get("audience") or decisions.get("audience", ""),
        "positioning": decisions.get("positioning", ""), "differentiation": decisions.get("differentiation", ""),
        "message": entry.get("message") or decisions.get("message", ""), "coreMessage": decisions.get("message", ""),
        "pillars": decisions.get("pillars", ""), "theme": month.get("theme", ""), "monthObjective": month.get("objective", ""),
        "visual": entry.get("visual") or decisions.get("visual", ""), "voice": decisions.get("voice", ""),
        "creativeDNA": decisions.get("creative_dna", ""), "cta": entry.get("cta", ""),
        "indicators": decisions.get("indicators", ""), "platform": entry.get("platform", ""),
        "publishDate": entry.get("publishDate", ""), "publicationTime": entry.get("publicationTime", ""),
        "publicationTimezone": entry.get("publicationTimezone", ""), "enrichment": deepcopy(entry.get("enrichment") or {}),
        "strategyVersion": version, "brandName": strategy.get("brand", ""), "direction": strategy.get("direction", ""),
        "brandKitId": strategy.get("brandKitId"),
    }


def brand_snapshot(kit_id, name, kit, updated_at):
    # Fingerprint the immutable, token-free source payload; changed central kits do not restyle old drafts.
    payload = deepcopy(kit)
    return {"id": kit_id, "name": name, "updatedAt": updated_at, "version": hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest(), "kit": payload}


def initial_draft(title, aspect="9:16", brand=None, mode="respect"):
    """The existing V3 snapshot uses text lanes 0/1, video 2/3 and audio 4–6.
    Blank slots are placeholders, not exportable media or flattened design."""
    if aspect not in ASPECTS:
        raise ReelError("Unsupported master aspect.")
    if mode not in BRAND_MODES:
        raise ReelError("Unsupported brand mode.")
    kit = (brand or {}).get("kit", {}) if mode != "freedom" else {}
    colors = kit.get("colors") or {}
    def color(key, fallback):
        value = colors.get(key)
        return value if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value) else fallback
    bg = color("background", "#111111") if mode != "inspired" else color("primary", color("background", "#111111"))
    fg = color("text", "#FFFFFF")
    roles = kit.get("font_roles") or {}
    def font(role):
        candidate = roles.get(role, "Inter")
        # Prevent untrusted declarations; custom font file loading/export is a later adapter gate.
        return candidate if isinstance(candidate, str) and re.fullmatch(r"[\w -]{1,80}", candidate) else "Inter"
    heading = f"left:8%;width:84%;top:24%;text-align:center;color:{fg};font-family:'{font('heading')}',sans-serif;font-size:26px;"
    supporting = f"left:8%;width:84%;top:68%;text-align:center;color:{fg};font-family:'{font('body')}',sans-serif;font-size:16px;"
    return {"version": 1, "title": str(title)[:100], "text": "", "style": heading,
            "canvasStyle": f"background-color:{bg};", "aspect": ASPECTS[aspect], "position": 0,
            "scenes": [], "clips": [{"start": 0, "duration": 1, "trim": 0, "volume": 1, "opacity": 1,
                "properties": {}, "label": "Empty", "asset": None, "track": n} for n in range(7)],
            "muted": [False] * 7, "textLayers": [{"text": "", "style": heading}, {"text": "", "style": supporting}]}


def link_calendar_master(document, topic_id, draft_id, reel_status="draft"):
    """Update only the linked topic; preserve other approved data and all unrelated entries."""
    result = deepcopy(document)
    data = result["context"]["workflow"]["strategyRoom"]
    entry = next((e for e in data.get("entries", []) if e.get("id") == topic_id), None)
    if entry is None:
        raise ReelError("Calendar topic not found.")
    linked = entry.get("reelProjectId")
    if linked is not None and linked != draft_id:
        raise ReelError("This topic already links to a different master.")
    entry["reelProjectId"] = draft_id
    entry["reelStatus"] = reel_status
    if entry.get("status") == "planned":
        entry["status"] = "created"
    return result


def validate_native_draft(draft):
    if not isinstance(draft, dict) or draft.get("version") != 1:
        raise ReelError("Invalid V3 snapshot.")
    clips = draft.get("clips")
    if not isinstance(clips, list) or not 7 <= len(clips) <= 100:
        raise ReelError("Invalid native timeline.")
    for clip in clips:
        if not isinstance(clip, dict) or type(clip.get("track")) is not int or not 0 <= clip["track"] < 7:
            raise ReelError("Invalid timeline track.")
        for key in ("start", "duration", "trim"):
            number = clip.get(key, 0)
            if type(number) not in (int, float) or not math.isfinite(number) or number < 0 or (key == "duration" and number <= 0):
                raise ReelError("Invalid clip timing.")
        asset = clip.get("asset")
        if asset and (not isinstance(asset, str) or not re.fullmatch(r"server-[1-9]\d*", asset)):
            raise ReelError("Upload locally attached media before cloud save.")
    if not isinstance(draft.get("scenes"), list) or not isinstance(draft.get("muted"), list) or len(draft["muted"]) != 7:
        raise ReelError("Invalid timeline structure.")
    if draft.get("aspect") not in ASPECTS.values():
        raise ReelError("Unsupported master aspect.")
