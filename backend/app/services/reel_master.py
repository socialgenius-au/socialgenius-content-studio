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


def available_calendar_reel_topics(document):
    """List only active, approved, unassigned topics; the caller scopes document ownership."""
    data = document.get("context", {}).get("workflow", {}).get("strategyRoom", {})
    options = []
    for entry in data.get("entries", []):
        topic_id = entry.get("id")
        if not isinstance(topic_id, str) or not topic_id or entry.get("reelProjectId") is not None:
            continue
        try:
            _, brief = approved_calendar_context(document, topic_id)
        except ReelError:
            continue
        options.append({"id": topic_id, "title": brief["topic"], "brand_kit_id": brief["brandKitId"],
                        "date": brief["publishDate"]})
    return options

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


def validate_reel_design(native):
    """Keep the scene document natively editable; return referenced owned media identities.
    Paths are canonicalised, never accepted as arbitrary server paths or remote URLs.
    """
    from urllib.parse import urlsplit
    doc = native.get("reelDesign")
    if doc is None:
        return set(), set()
    if not isinstance(doc, dict) or doc.get("kind") != "post" or doc.get("schemaVersion") != 1:
        raise ReelError("Invalid native Reel design.")
    size = {"9:16 (Social Reel)": (1080,1920), "16:9": (1920,1080), "1:1": (1080,1080)}[native["aspect"]]
    fmt = doc.get("format") or {}
    if (fmt.get("width"), fmt.get("height")) != size:
        raise ReelError("Native graphics dimensions do not match the master.")
    pages = doc.get("pages")
    if not isinstance(pages, list) or not 1 <= len(pages) <= 60:
        raise ReelError("Use between 1 and 60 native graphics scenes.")
    ids, paths = set(), set()
    elements = 0
    def walk(node, depth=0):
        nonlocal elements
        if depth > 20:
            raise ReelError("Native scene nesting is too deep.")
        if isinstance(node, list):
            for v in node: walk(v, depth+1)
        elif isinstance(node, dict):
            if node.get("type") in {"text","image","shape","group"}:
                elements += 1
                if elements > 600:
                    raise ReelError("Too many native graphics elements.")
            for key, v in list(node.items()):
                if key == "assetId" and v is not None:
                    if type(v) is not int or v <= 0: raise ReelError("Invalid native media reference.")
                    ids.add(v)
                elif key == "keyframes":
                    if not isinstance(v, list) or len(v)>60:
                        raise ReelError("At most 60 motion keyframes per element.")
                    last = -1
                    for point in v:
                        if not isinstance(point, dict) or point.get("easing") not in ("linear","ease-in","ease-out","ease-in-out","back","bounce"):
                            raise ReelError("Invalid motion keyframe.")
                        for field, lo, hi in (("timeMs",0,60000),("dx",-2,2),("dy",-2,2),("scale",.05,5),("rotation",-3600,3600),("opacity",0,1)):
                            n=point.get(field)
                            if type(n) not in (int,float) or not math.isfinite(n) or not lo<=n<=hi:
                                raise ReelError("Invalid motion keyframe value.")
                        if point["timeMs"]<=last:
                            raise ReelError("Motion keyframes must be strictly ordered.")
                        last=point["timeMs"]
                elif key in {"url","sourceUrl"} and isinstance(v,str) and v:
                    path = urlsplit(v).path
                    if not re.fullmatch(r"/uploads/[1-9]\d*/[A-Za-z0-9._-]+", path):
                        raise ReelError("Choose a saved image from the owned media library.")
                    paths.add(path)
                    node[key] = path
                elif isinstance(v,(dict,list)): walk(v,depth+1)
    for page in pages:
        if not isinstance(page,dict) or not isinstance(page.get("elements"),list):
            raise ReelError("Invalid native scene elements.")
        d=page.get("durationMs",3000)
        if type(d) not in (int,float) or not math.isfinite(d) or not 1000 <= d <= 60000:
            raise ReelError("Invalid native scene duration.")
    walk(doc)
    return ids, paths


def validate_saved_takes(native):
    takes = native.get("reelTakes", [])
    if not isinstance(takes, list) or len(takes) > 30:
        raise ReelError("Use at most 30 saved recording takes in a master.")
    ids = set()
    seen = set()
    for take in takes:
        if not isinstance(take, dict) or not isinstance(take.get("id"), str) or not re.fullmatch(r"[a-f0-9-]{36}",take["id"]) or take["id"] in seen:
            raise ReelError("Invalid recording take identity.")
        seen.add(take["id"])
        if not isinstance(take.get("name"),str) or len(take["name"])>100 or not isinstance(take.get("script",""),str) or len(take.get("script",""))>20000:
            raise ReelError("Invalid saved recording take.")
        sources=take.get("sources")
        if not isinstance(sources,list) or not 1<=len(sources)<=4:
            raise ReelError("Invalid recording take sources.")
        roles=set()
        for source in sources:
            if not isinstance(source,dict) or source.get("role") not in {"camera","screen","mic","system"} or source["role"] in roles:
                raise ReelError("Invalid recording source role.")
            roles.add(source["role"])
            asset=source.get("id")
            if not isinstance(asset,str) or not re.fullmatch(r"server-[1-9]\d*",asset):raise ReelError("Save all recorded sources first.")
            ids.add(int(asset[7:]))
            for field in ("offset","duration"):
                n=source.get(field)
                if type(n) not in (int,float) or not math.isfinite(n) or n<0 or n>300 or (field=="duration" and n<=0):
                    raise ReelError("Invalid recorded source timing.")
        marks=take.get("marks",[])
        if not isinstance(marks,list) or len(marks)>300 or any(type(n) not in (int,float) or not math.isfinite(n) or not 0<=n<=300 for n in marks):
            raise ReelError("Invalid recorded markers.")
    return ids
