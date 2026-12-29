"""Server-side checks for a Carousel Creator document before it is stored.

The editor validates its own documents; the server must not trust that. What is enforced here, and why:
  * shape: a multi-page PostDocument (kind "post", schemaVersion 1) with at least one slide and NO fixed slide-count limit (only the size bounds below), unique ids, known element types, bounded depth and counts, so a malformed or hostile body can
    never be stored and later crash a reader;
  * size: the whole document and every string are bounded, and inline image data (`data:` URLs) is refused - images live in the existing media storage and a document only REFERENCES
    them, so a document can never become a way to put large blobs in the database;
  * URLs: only relative paths or http(s) URLs, so a stored URL can never be a `javascript:` or other scheme that is later rendered into an <img> or CSS url();
  * tokens: short-lived media tokens are stripped from media URLs (the owner gets a fresh one when reading);
  * ownership: every image that names an asset id must be an asset of THIS user (checked against the `assets` table), so a document cannot point at somebody else's file.
"""
from __future__ import annotations

import json
import re

from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.services.media_access import strip_media_tokens

SCHEMA_VERSION = 1
# There is deliberately no maximum number of slides: a large carousel is bounded by its SIZE. These are safety bounds against hostile or runaway documents, not product limits.
MAX_ELEMENTS_PER_SLIDE = 1000
MAX_DEPTH = 6
MAX_DOC_BYTES = 25_000_000
MAX_TOTAL_ELEMENTS = 200_000
MAX_STRING = 20_000
MAX_URL = 2048
MAX_CAROUSELS_PER_USER = 1000
ID_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
ELEMENT_TYPES = frozenset({"text", "image", "shape", "group"})
BACKGROUND_KINDS = frozenset({"solid", "gradient", "image", "pattern"})
URL_OK = re.compile(r"^(?:/(?!/)|https?://)", re.IGNORECASE)

# Motion (animated video export): bounded so a hostile document cannot ask for an absurd render. Static exports ignore all of it.
MAX_MOTION_MS = 60_000
EASINGS = frozenset({"linear", "ease-in", "ease-out", "ease-in-out", "back", "bounce"})
DIRECTIONS = frozenset({"left", "right", "up", "down"})
ANIMATION_KINDS = {
    "entrance": frozenset({"fade", "slide", "pop", "zoom", "bounce", "rotate", "typewriter"}),
    "exit": frozenset({"fade", "slide", "pop", "zoom", "bounce", "rotate"}),
    "emphasis": frozenset({"pulse", "bounce", "rotate", "zoom", "fade"}),
}
TRANSITION_KINDS = frozenset({"none", "fade", "dissolve", "slide", "push", "wipe", "zoom", "flip"})
PATTERN_IDS = frozenset({"dots", "dots-fine", "stripes", "diagonal", "grid", "checker", "zigzag", "plus", "crosshatch", "grain"})
SHAPE_KINDS = frozenset({"rect", "ellipse", "line", "triangle", "right-triangle", "diamond", "parallelogram", "trapezoid", "cross", "heart", "pentagon", "hexagon", "octagon", "star-4", "star-5", "star-6",
                         "burst", "arrow-right", "arrow-left", "arrow-up", "arrow-down", "arrow-double", "chevron", "bubble", "bubble-round", "line-arrow", "line-arrow-double"})


def _num(v, lo, hi) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi


def _check_animations(anims, path: str, errors: list[str]) -> None:
    if not isinstance(anims, list) or len(anims) > 3:
        errors.append(f"{path}.animations: a list of at most three (entrance, exit, emphasis)")
        return
    seen: set[str] = set()
    for i, a in enumerate(anims):
        p = f"{path}.animations[{i}]"
        if not isinstance(a, dict):
            errors.append(f"{p}: not an object")
            continue
        phase = a.get("phase")
        if phase not in ANIMATION_KINDS:
            errors.append(f"{p}.phase: must be entrance, exit or emphasis")
            continue
        if phase in seen:
            errors.append(f"{p}.phase: only one {phase} per element")
        seen.add(phase)
        if a.get("kind") not in ANIMATION_KINDS[phase]:
            errors.append(f"{p}.kind: not available for {phase}")
        if not _num(a.get("durationMs"), 50, MAX_MOTION_MS):
            errors.append(f"{p}.durationMs: 50 to {MAX_MOTION_MS}")
        if not _num(a.get("delayMs"), 0, MAX_MOTION_MS):
            errors.append(f"{p}.delayMs: 0 to {MAX_MOTION_MS}")
        if a.get("easing") not in EASINGS:
            errors.append(f"{p}.easing: unknown")
        if a.get("direction") is not None and a.get("direction") not in DIRECTIONS:
            errors.append(f"{p}.direction: unknown")
        if a.get("repeat") is not None and not (isinstance(a["repeat"], int) and not isinstance(a["repeat"], bool) and 1 <= a["repeat"] <= 20):
            errors.append(f"{p}.repeat: 1 to 20")


def _check_page_motion(p: dict, path: str, errors: list[str]) -> None:
    if p.get("durationMs") is not None and not _num(p["durationMs"], 500, MAX_MOTION_MS):
        errors.append(f"{path}.durationMs: 500 to {MAX_MOTION_MS}")
    t = p.get("transition")
    if t is not None:
        if not isinstance(t, dict) or t.get("kind") not in TRANSITION_KINDS:
            errors.append(f"{path}.transition.kind: unknown")
        else:
            if not _num(t.get("durationMs"), 0, 10_000):
                errors.append(f"{path}.transition.durationMs: 0 to 10000")
            if t.get("easing") not in EASINGS:
                errors.append(f"{path}.transition.easing: unknown")
            if t.get("direction") is not None and t.get("direction") not in DIRECTIONS:
                errors.append(f"{path}.transition.direction: unknown")
    sq = p.get("sequence")
    if sq is not None and (not isinstance(sq, dict) or sq.get("mode") not in {"together", "stagger", "one-by-one"} or not _num(sq.get("staggerMs"), 0, 10_000)):
        errors.append(f"{path}.sequence: invalid")


class CarouselValidationError(ValueError):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors[:5]))
        self.errors = errors


# Links and QR destinations (mirrors frontend lib/postDocument/links.ts): web addresses, mailto:, tel:, sms: and app deep links; never scripts, embedded data, files or blobs.
MAX_LINK = 2048
BLOCKED_SCHEMES = frozenset({"javascript", "data", "vbscript", "file", "blob", "about", "chrome", "chrome-extension", "view-source", "ftp", "ws", "wss", "jar"})
_SCHEME = re.compile(r"^([a-z][a-z0-9+.-]{0,30}):", re.IGNORECASE)
_CONTROL = re.compile(r"[\s\x00-\x1f\x7f]")


def link_ok(url) -> bool:
    if not isinstance(url, str):
        return False
    url = url.strip()
    if not url or len(url) > MAX_LINK or _CONTROL.search(url):
        return False
    m = _SCHEME.match(url)
    if not m:
        return False
    scheme = m.group(1).lower()
    if scheme in BLOCKED_SCHEMES:
        return False
    rest = url[m.end():]
    if scheme in ("http", "https"):
        try:
            u = urlsplit(url)
            host = u.hostname
        except ValueError:
            return False
        return bool(host) and ("." in host or host == "localhost") and not u.username and not u.password
    if scheme == "mailto":
        return re.match(r"^[^@/\s]+@[^@/\s]+\.[^@/\s]+", rest) is not None
    if scheme in ("tel", "sms"):
        return re.match(r"^\+?[0-9][0-9\-().;=,a-zA-Z]{2,}$", rest) is not None
    return rest.startswith("//") and len(rest) >= 3


def _walk_strings(obj, path: str, errors: list[str], depth: int = 0) -> None:
    if depth > 24:
        errors.append(f"{path}: nested too deeply")
        return
    if isinstance(obj, str):
        if len(obj) > MAX_STRING:
            errors.append(f"{path}: text is longer than {MAX_STRING} characters")
        if obj[:5].lower() == "data:":
            errors.append(f"{path}: inline image data is not stored; upload the picture instead")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if k == "link" and isinstance(v, dict):                      # an element's link: any allowed link scheme, not only http(s)
                if not link_ok(v.get("url")):
                    errors.append(f"{path}.link.url: not a valid, allowed link")
                if isinstance(v.get("label"), str) and len(v["label"]) > 200:
                    errors.append(f"{path}.link.label: too long")
                continue
            if k == "data" and obj.get("kind") == "qr":                  # a QR code's destination
                if not link_ok(v):
                    errors.append(f"{path}.data: not a valid, allowed link for a QR code")
                continue
            if k == "url" and isinstance(v, str) and v != "":
                if len(v) > MAX_URL or not URL_OK.match(v):
                    errors.append(f"{path}.url: must be a relative path or an http(s) address of at most {MAX_URL} characters")
            _walk_strings(v, f"{path}.{k}", errors, depth + 1)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _walk_strings(v, f"{path}[{i}]", errors, depth + 1)


def _collect_assets(source, out: set[int], errors: list[str], path: str) -> None:
    if isinstance(source, dict) and source.get("kind") == "asset" and "assetId" in source and source["assetId"] is not None:
        aid = source["assetId"]
        if isinstance(aid, bool) or not isinstance(aid, int) or aid <= 0:
            errors.append(f"{path}.assetId: must be a positive whole number")
        else:
            out.add(aid)


ARTISTIC_PATTERN_CHANNELS = {"leaves-1":2,"leaves-2":2,"leaves-4":1,"leaves-5":2,"leaves-6":2,"leaves-7":3,"leaves-8":2,"leaves-9":4,"flower-3":1,"flower-4":1,"flower-5":4,"flower-6":1,"flower-7":3,"batik-2":2,"batik-4":3,"batik-5":2,"batik-6":2,"batik-7":3,"japanese-pattern-1":1,"japanese-pattern-2":1,"japanese-pattern-4":1,"japanese-pattern-6":1,"japanese-pattern-7":3,"japanese-pattern-8":1,"scales-3":1,"scales-6":1,"scales-7":1,"waves-8":1,"geometric-5":1,"geometric-6":1,"geometric-8":1,"geometric-9":1,"diamonds-9":1,"diamonds-13":1,"scales-9":1,"moroccan-1":3,"moroccan-2":4,"chinese-1":2,"chinese-2":1,"chinese-7":3,"chinese-13":1,"chinese-14":1,"songket-1":4,"waves-4":1,"waves-7":2,"waves-20":1,"herringbone-1":1,"rope-1":1}

def _artistic_pattern_ok(v):
    if not isinstance(v, dict) or not isinstance(v.get("id"), str):
        return False
    def color(value):
        if isinstance(value, dict):
            if not isinstance(value.get("token"), str) or not value["token"]:
                return False
            value = value.get("fallback")
        return isinstance(value, str) and bool(re.fullmatch(r"#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})", value))
    pos = v.get("position")
    return (set(v) <= {"id", "colors", "ground", "opacity", "scale", "spacing", "rotation", "position", "strokeWidth"}
            and v["id"] in ARTISTIC_PATTERN_CHANNELS
            and isinstance(v.get("colors"), list) and len(v["colors"]) == ARTISTIC_PATTERN_CHANNELS[v["id"]]
            and all(color(c) for c in v["colors"])
            and ("ground" not in v or color(v["ground"]))
            and all(_num(v.get(k), lo, hi) for k, lo, hi in (("opacity", 0, 1), ("scale", .05, 1.5), ("spacing", 0, .5), ("rotation", 0, 360), ("strokeWidth", .005, .12)))
            and isinstance(pos, dict) and _num(pos.get("x"), -1, 1) and _num(pos.get("y"), -1, 1))

CREATIVE_FRAME_IDS = frozenset(['hairline', 'bold', 'double', 'triple', 'rounded', 'dashed', 'beaded', 'crop', 'corner-double', 'top-bottom', 'side-rules', 'offset', 'open-edge', 'deco-chamfer', 'deco-stepped', 'deco-fan', 'deco-diamond', 'deco-sun', 'deco-arch', 'heritage-flourish', 'heritage-scallop', 'heritage-vine', 'heritage-scroll', 'heritage-rosette', 'heritage-trellis', 'ticket', 'squiggle', 'stitch', 'checker', 'ribbon'])

def _creative_frame_ok(v):
    if not isinstance(v, dict) or not isinstance(v.get("id"), str):
        return False
    def color(value):
        if isinstance(value, dict):
            if not isinstance(value.get("token"), str) or not value["token"]:
                return False
            value = value.get("fallback")
        return isinstance(value, str) and bool(re.fullmatch(r"#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})", value))
    return (set(v) <= {"id", "primary", "accent", "opacity", "thickness", "inset", "gap", "corner"}
            and v["id"] in CREATIVE_FRAME_IDS and color(v.get("primary")) and color(v.get("accent"))
            and all(_num(v.get(k), lo, hi) for k, lo, hi in (("opacity", 0, 1), ("thickness", .001, .035), ("inset", 0, .18), ("gap", .003, .07), ("corner", .015, .2))))

def _check_elements(elements, path: str, ids: set[str], assets: set[int], errors: list[str], depth: int) -> None:
    if depth > MAX_DEPTH:
        errors.append(f"{path}: groups are nested too deeply")
        return
    if not isinstance(elements, list):
        errors.append(f"{path}: must be a list")
        return
    if len(elements) > MAX_ELEMENTS_PER_SLIDE:
        errors.append(f"{path}: at most {MAX_ELEMENTS_PER_SLIDE} elements per slide")
        return
    for i, el in enumerate(elements):
        p = f"{path}[{i}]"
        if not isinstance(el, dict):
            errors.append(f"{p}: not an object")
            continue
        eid = el.get("id")
        if not isinstance(eid, str) or not ID_RE.match(eid):
            errors.append(f"{p}.id: missing or not a valid id")
        elif eid in ids:
            errors.append(f"{p}.id: duplicate element id")
        else:
            ids.add(eid)
        if el.get("type") not in ELEMENT_TYPES:
            errors.append(f"{p}.type: unknown element type")
            continue
        for key in ("dimensionsLocked", "maintainAspectRatio"):
            if key in el and not isinstance(el[key], bool):
                errors.append(f"{p}.{key}: must be boolean")
        if "creativeFrame" in el and (el.get("type") not in ("shape", "image") or not _creative_frame_ok(el["creativeFrame"])):
            errors.append(f"{p}.creativeFrame: invalid")
        if "artisticPattern" in el and (el.get("type") != "shape" or str(el.get("shape")).startswith("line") or not _artistic_pattern_ok(el["artisticPattern"])):
            errors.append(f"{p}.artisticPattern: invalid")
        if "depthEffect" in el:
            effect = el["depthEffect"]
            if not (isinstance(effect, dict)
                    and effect.get("style") in ("soft", "floating", "hard", "glow", "layered", "inner")
                    and effect.get("mode") in ("coordinated", "independent", "experimental")
                    and isinstance(effect.get("linked"), bool)
                    and isinstance(effect.get("color"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", effect["color"])
                    and _num(effect.get("direction"), 0, 360)
                    and _num(effect.get("opacity"), 0, 1)
                    and all(_num(effect.get(key), 0, .1) for key in ("distance", "blur", "spread"))):
                errors.append(f"{p}.depthEffect: invalid")
        if el.get("animations") is not None:
            _check_animations(el["animations"], p, errors)
        if el["type"] == "shape" and el.get("shape") not in SHAPE_KINDS:
            errors.append(f"{p}.shape: unknown shape")
        if el["type"] == "image":
            _collect_assets(el.get("source"), assets, errors, f"{p}.source")
        elif el["type"] == "group":
            _check_elements(el.get("children"), f"{p}.children", ids, assets, errors, depth + 1)


def validate_document(doc, expected_doc_id: str | None = None) -> tuple[dict, set[int]]:
    """Returns (the document to store - tokens stripped, the asset ids it references). Raises CarouselValidationError listing every problem found."""
    errors: list[str] = []
    if not isinstance(doc, dict):
        raise CarouselValidationError(["document: must be an object"])
    try:
        size = len(json.dumps(doc, separators=(",", ":")).encode("utf-8"))
    except (TypeError, ValueError):
        raise CarouselValidationError(["document: is not valid JSON data"])
    if size > MAX_DOC_BYTES:
        raise CarouselValidationError([f"document: is {size // 1024} KB; the limit is {MAX_DOC_BYTES // 1024} KB (images belong in the media library, not in the document)"])

    if doc.get("kind") != "post":
        errors.append('kind: must be "post"')
    if doc.get("schemaVersion") != SCHEMA_VERSION:
        errors.append(f"schemaVersion: expected {SCHEMA_VERSION}")
    did = doc.get("id")
    if not isinstance(did, str) or not ID_RE.match(did):
        errors.append("id: missing or not a valid id")
    elif expected_doc_id is not None and did != expected_doc_id:
        errors.append("id: does not match the carousel being saved")
    if not isinstance(doc.get("title"), str) or len(doc.get("title", "")) > 255:
        errors.append("title: must be text of at most 255 characters")
    fmt = doc.get("format")
    if not isinstance(fmt, dict) or not all(isinstance(fmt.get(k), str) and 0 < len(fmt[k]) <= 64 for k in ("platformKey", "formatKey")) \
            or not all(isinstance(fmt.get(k), (int, float)) and not isinstance(fmt.get(k), bool) and 0 < fmt[k] <= 8192 for k in ("width", "height")):
        errors.append("format: needs platformKey, formatKey and a width/height between 1 and 8192")

    pages = doc.get("pages")
    ids: set[str] = set()
    assets: set[int] = set()
    audio = doc.get("audio")
    if audio is not None:
        if not isinstance(audio, dict) or isinstance(audio.get("assetId"), bool) or not isinstance(audio.get("assetId"), int) or audio["assetId"] <= 0:
            errors.append("audio: needs the id of an audio file in your media library")
        else:
            assets.add(audio["assetId"])
            for key, hi in (("sourceMs", 86_400_000), ("trimStartMs", 86_400_000), ("trimEndMs", 86_400_000), ("offsetMs", 3_600_000), ("fadeInMs", 600_000), ("fadeOutMs", 600_000)):
                if not _num(audio.get(key), 0, hi):
                    errors.append(f"audio.{key}: 0 to {hi}")
            if not _num(audio.get("volume"), 0, 2):
                errors.append("audio.volume: 0 to 2")
            if audio.get("trimEndMs") and _num(audio.get("trimEndMs"), 0, 86_400_000) and audio["trimEndMs"] <= audio.get("trimStartMs", 0):
                errors.append("audio: the end of the trim must be after its start")
    if not isinstance(pages, list) or len(pages) < 1:
        errors.append("pages: a carousel needs at least one slide")
    else:
        page_ids: set[str] = set()
        for i, p in enumerate(pages):
            path = f"pages[{i}]"
            if not isinstance(p, dict):
                errors.append(f"{path}: not an object")
                continue
            pid = p.get("id")
            if not isinstance(pid, str) or not ID_RE.match(pid):
                errors.append(f"{path}.id: missing or not a valid id")
            elif pid in page_ids:
                errors.append(f"{path}.id: duplicate slide id")
            else:
                page_ids.add(pid)
            bg = p.get("background")
            if not isinstance(bg, dict) or bg.get("kind") not in BACKGROUND_KINDS:
                errors.append(f"{path}.background: invalid")
            elif bg.get("kind") == "image":
                _collect_assets(bg.get("source"), assets, errors, f"{path}.background.source")
            elif bg.get("kind") == "pattern" and bg.get("pattern") not in PATTERN_IDS:
                errors.append(f"{path}.background.pattern: unknown pattern")
            if "creativeFrame" in p and not _creative_frame_ok(p["creativeFrame"]):
                errors.append(f"{path}.creativeFrame: invalid")
            if "artisticPattern" in p and not _artistic_pattern_ok(p["artisticPattern"]):
                errors.append(f"{path}.artisticPattern: invalid")
            _check_page_motion(p, path, errors)
            _check_elements(p.get("elements"), f"{path}.elements", ids, assets, errors, 0)

    if len(ids) > MAX_TOTAL_ELEMENTS:
        errors.append(f"document: has {len(ids)} elements; the limit is {MAX_TOTAL_ELEMENTS}")
    # Independent platform snapshots share the master identity, but each has its own geometry and element IDs.
    snapshots = (doc.get("context") or {}).get("platformVersions") if isinstance(doc.get("context"), dict) else None
    if snapshots is not None:
        if not isinstance(snapshots, dict) or not set(snapshots).issubset({"Instagram", "Facebook", "TikTok", "LinkedIn", "X"}):
            errors.append("platformVersions: invalid platform map")
        else:
            for platform, snapshot in snapshots.items():
                path = f"platformVersions.{platform}"
                if not isinstance(snapshot, dict) or set(snapshot) != {"format", "pages"}:
                    errors.append(f"{path}: expected format and pages only")
                    continue
                if not isinstance(snapshot["pages"], list) or len(snapshot["pages"]) != 1:
                    errors.append(f"{path}: expected one post page")
                    continue
                expected = {"Instagram": (1080, 1350), "Facebook": (1080, 1080), "TikTok": (1080, 1920), "LinkedIn": (1080, 1080), "X": (1600, 900)}[platform]
                vf = snapshot["format"]
                if not isinstance(vf, dict) or (vf.get("width"), vf.get("height")) != expected:
                    errors.append(f"{path}: invalid platform dimensions")
                    continue
                try:
                    _, variant_assets = validate_document({"kind": "post", "schemaVersion": SCHEMA_VERSION, "id": did, "title": doc.get("title"), "format": vf, "pages": snapshot["pages"]})
                    assets.update(variant_assets)
                except CarouselValidationError as exc:
                    errors.extend(f"{path}: {error}" for error in exc.errors)
    _walk_strings(doc, "document", errors)
    if errors:
        raise CarouselValidationError(errors)
    return strip_media_tokens(doc), assets


async def check_asset_ownership(db: AsyncSession, user_id: int, asset_ids: set[int]) -> None:
    """Every referenced asset must belong to this user; the message does not reveal whether a missing id exists for somebody else."""
    if not asset_ids:
        return
    from app.models.user import User
    from app.services.media_access import allowed_shared_media
    user = await db.get(User, user_id)
    access = Asset.user_id == user_id
    # A managed workspace may use public library assets, never the actor’s private/staff-only library.
    from app.services.saas_access import native_scope, delegated_scope
    from app.services.media_access import PUBLISHED_MEDIA
    markers = {PUBLISHED_MEDIA} if native_scope(user_id) or delegated_scope.get() else allowed_shared_media(user)
    if markers:
        access = access | Asset.shared_workspace.in_(markers)
    rows = (await db.execute(select(Asset.id).where(Asset.id.in_(asset_ids), access))).scalars().all()
    missing = sorted(asset_ids - set(rows))
    if missing:
        raise CarouselValidationError([f"images: {', '.join(map(str, missing[:5]))} {'is' if len(missing) == 1 else 'are'} not in your media library"])


def extract_metadata(doc: dict) -> dict:
    """The few fields kept in their own columns so lists can be shown without loading every document."""
    prov = doc.get("provenance") or {}
    gen = prov.get("generation") or {}
    blueprint = prov.get("importRef", "")
    ref = next((r.get("id") for r in (gen.get("intelligenceRefs") or []) if isinstance(r, dict) and r.get("kind") == "reference_video"), None)
    try:
        ref_id = int(ref) if ref is not None else None
    except (TypeError, ValueError):
        ref_id = None
    fmt = doc.get("format") or {}
    return {
        "title": (doc.get("title") or "")[:255],
        "slide_count": len(doc.get("pages") or []),
        "platform_key": fmt.get("platformKey", ""),
        "format_key": fmt.get("formatKey", ""),
        "blueprint_id": blueprint[len("blueprint:"):][:64] if isinstance(blueprint, str) and blueprint.startswith("blueprint:") else None,
        "reference_video_id": ref_id,
    }


async def check_audio_asset(db: AsyncSession, user_id: int, doc: dict) -> None:
    """The background music must be an AUDIO file of this user's (ownership alone is checked with the other assets)."""
    audio = doc.get("audio")
    if not isinstance(audio, dict):
        return
    kind = (await db.execute(select(Asset.file_type).where(Asset.id == audio.get("assetId"), Asset.user_id == user_id))).scalar_one_or_none()
    if kind != "audio":
        raise CarouselValidationError(["audio: choose an audio file (MP3, WAV, M4A or AAC) from your media library"])
