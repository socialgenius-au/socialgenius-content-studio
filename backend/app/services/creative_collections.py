"""PCL-01 package preflight. No DB writes, filesystem extraction, or network fetches."""
from __future__ import annotations

import base64
import hashlib
import io
import json
import math
import re
import stat
import warnings
import zipfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import Literal

from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.services.carousel_validation import CarouselValidationError, validate_document

CATALOG = json.loads(Path(__file__).with_name("creative_collection_catalog.json").read_text())
PURPOSES = ["identity_credibility", "pain_points", "solution_spotlight", "education", "services_products", "value_benefits", "expertise_workmanship", "faq", "call_to_action"]
Purpose = Literal["identity_credibility", "pain_points", "solution_spotlight", "education", "services_products", "value_benefits", "expertise_workmanship", "faq", "call_to_action"]
ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"
REF_PREFIX = "/pcl-assets/"
MAX_ZIP = 100 * 1024 * 1024
MAX_EXPANDED = 180 * 1024 * 1024
MAX_FILES = 1000
MAX_IMAGE = 15 * 1024 * 1024
MAX_THUMB = 2 * 1024 * 1024
MAX_JSON = 4 * 1024 * 1024
MAX_PREVIEW = 24 * 1024 * 1024
from app.services.media_access import DRAFT_MEDIA, PUBLISHED_MEDIA


class PackageError(ValueError):
    pass


def reject(message: str):
    raise PackageError(message)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class FontRequirement(StrictModel):
    family: str = Field(min_length=1, max_length=120)
    weight: int = Field(ge=100, le=900)
    style: Literal["normal", "italic"] = "normal"


class AssetEntry(StrictModel):
    id: str = Field(pattern=ID_PATTERN)
    path: str = Field(min_length=1, max_length=240)
    provenance: str = Field(min_length=1, max_length=1500)
    usage_rights: str = Field(min_length=1, max_length=1500)
    # Deliberate, positive declaration. Nothing is imported from existing
    # customer storage, and the package preparer attests reusable rights.
    shared_use_authorized: Literal[True]


class Classification(StrictModel):
    primary_purpose: Purpose
    supporting_purposes: list[Purpose] = Field(default_factory=list, max_length=8)
    industry: str | None = Field(default=None, max_length=120)
    professions: list[str] = Field(default_factory=list, max_length=80)
    creative_style: str = Field(min_length=1, max_length=120)
    layout_family: str = Field(min_length=1, max_length=120)
    artistic_finish: str = Field(min_length=1, max_length=120)
    typography_treatment: str = Field(min_length=1, max_length=120)
    image_placement_mode: str = Field(min_length=1, max_length=120)
    tags: list[str] = Field(default_factory=list, max_length=80)
    creative_fingerprint: dict[str, str] = Field(default_factory=dict, max_length=9)

    @field_validator("professions", "tags")
    @classmethod
    def strings(cls, values):
        if any(not x.strip() or len(x)>100 for x in values):
            raise ValueError("values must contain 1–100 characters")
        return list(dict.fromkeys(x.strip() for x in values))

    @field_validator("creative_fingerprint")
    @classmethod
    def fingerprint(cls, values):
        allowed = {"composition","image_treatment","typography","text_hierarchy","colour_treatment","element_proportions","alignment","artistic_treatment","visual_density"}
        if not set(values) <= allowed or any(len(x)>240 for x in values.values()):
            raise ValueError("unknown fingerprint key or value longer than 240 characters")
        return values


class TemplateEntry(StrictModel):
    id: str = Field(pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    path: str = Field(min_length=1, max_length=240)
    thumbnail: str | None = Field(default=None, max_length=240)
    platform_key: str = Field(min_length=1, max_length=64)
    format_key: str = Field(min_length=1, max_length=64)
    classification: Classification
    font_requirements: list[FontRequirement] = Field(default_factory=list, max_length=100)


class Manifest(StrictModel):
    schema_version: Literal[1]
    collection_id: str = Field(pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    industry: str = Field(min_length=1, max_length=120)
    professions: list[str] = Field(min_length=1, max_length=80)
    version: int = Field(ge=1, le=2147483647)
    creator: str = Field(min_length=1, max_length=120)
    created_at: datetime
    assets: list[AssetEntry] = Field(default_factory=list)
    templates: list[TemplateEntry] = Field(min_length=1)

    @field_validator("professions")
    @classmethod
    def professions_valid(cls, values):
        return Classification.strings(values)


@dataclass
class Package:
    manifest: Manifest
    documents: dict[str, dict]
    assets: dict[str, bytes]
    thumbnails: dict[str, bytes]
    missing_fonts: list[dict]
    used_assets: dict[str, set[str]]
    digest: str


def _unique(values, label):
    if len(values) != len(set(values)):
        reject(f"Duplicate {label} in package")


def _path(value: str) -> str:
    if not isinstance(value, str) or not value or len(value)>240 or "\\" in value or ":" in value or "\x00" in value or value.startswith("/"):
        reject(f"Unsafe package path: {value!r}")
    parts = value.split("/")
    if any(p in {"", ".", ".."} for p in parts) or any(ord(c)<32 for c in value):
        reject(f"Unsafe package path: {value!r}")
    return value


def _json(data: bytes, label: str):
    if len(data)>MAX_JSON:
        reject(f"{label}: JSON exceeds 4 MB")
    def duplicate_keys(pairs):
        result = {}
        for k,v in pairs:
            if k in result:
                reject(f"{label}: duplicate JSON key {k}")
            result[k]=v
        return result
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=duplicate_keys,
                          parse_constant=lambda v: reject(f"{label}: non-finite number {v}"))
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        reject(f"{label}: invalid UTF-8 JSON ({exc})")


IMAGE_FORMATS = {".jpg": ("JPEG", "image/jpeg"), ".jpeg": ("JPEG", "image/jpeg"), ".png": ("PNG", "image/png"), ".webp": ("WEBP", "image/webp"), ".gif": ("GIF", "image/gif")}


def image_info(data: bytes, label: str, thumb: bool = False) -> tuple[str, str]:
    ext = PurePosixPath(label).suffix.lower()
    if ext not in IMAGE_FORMATS or (thumb and ext==".gif"):
        reject(f"{label}: expected a PNG, JPEG, WebP{' or GIF' if not thumb else ''} image; SVG/executables are not accepted")
    if not data or len(data)>(MAX_THUMB if thumb else MAX_IMAGE):
        reject(f"{label}: image exceeds {'2' if thumb else '15'} MB or is empty")
    fmt, mime = IMAGE_FORMATS[ext]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as img:
                if img.format != fmt or img.width<1 or img.height<1 or max(img.size)>8192 or img.width*img.height>40_000_000:
                    reject(f"{label}: incorrect file type or unsafe image dimensions")
                if getattr(img, "n_frames", 1)>1:
                    reject(f"{label}: use a static image, not animated media")
                img.verify()
            with Image.open(io.BytesIO(data)) as img:
                img.load() # verify decompression, not only the signature
    except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning, UnidentifiedImageError) as exc:
        reject(f"{label}: damaged or unsafe image ({exc})")
    return ext, mime


def preview_bytes(data: bytes) -> str:
    with Image.open(io.BytesIO(data)) as img:
        img.thumbnail((768,768))
        out = io.BytesIO()
        img.convert("RGBA").save(out, format="WEBP", quality=78)
    return base64.b64encode(out.getvalue()).decode("ascii")


def normalize_name(s: str) -> str:
    return " ".join(s.split()).casefold()


def _font_family(ref) -> str:
    value = ref.get("fallback") if isinstance(ref,dict) else ref
    if not isinstance(value,str) or not value.strip():
        reject("Text fontFamily must contain a named bundled font or token fallback")
    return value.split(",")[0].strip().strip('"\'')


def _face_key(f: FontRequirement) -> str:
    return f"{f.family}|{f.weight}|{f.style}"


def has_face(f: FontRequirement) -> bool:
    return {"weight":f.weight,"style":f.style} in CATALOG["fonts"].get(f.family, [])


def _face(style: dict) -> FontRequirement:
    return FontRequirement(family=_font_family(style.get("fontFamily")),weight=style.get("fontWeight"),style="italic" if style.get("italic") is True else "normal")


def font_resolution(doc: dict, entry: TemplateEntry, replacements: dict[str,str], missing: dict):
    faces = {}
    def resolve(f):
        key=_face_key(f)
        if key in replacements:
            replacement=FontRequirement(family=replacements[key],weight=f.weight,style=f.style)
            if not has_face(replacement):
                reject(f"{key}: replacement {replacement.family} does not provide that weight/style")
            f=replacement
        elif not has_face(f):
            missing[key]={"key":key,**f.model_dump(),"templates":sorted(set(missing.get(key,{}).get("templates",[])+[entry.id])),
                          "choices":[name for name,fs in CATALOG["fonts"].items() if {"weight":f.weight,"style":f.style} in fs]}
        faces[_face_key(f)]=f
        return f
    def walk(item):
        if isinstance(item,dict):
            if "fontFamily" in item and "fontWeight" in item:
                f=_face(item); new=resolve(f)
                if new.family!=f.family:
                    ref=item["fontFamily"]; family=f'"{new.family}"'
                    item["fontFamily"]={**ref,"fallback":family} if isinstance(ref,dict) else family
            for v in item.values(): walk(v)
        elif isinstance(item,list):
            for v in item: walk(v)
    walk(doc)
    for f in entry.font_requirements: resolve(f)
    entry.font_requirements=list(faces.values())


def _number(v, low, high):
    return isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and low<=v<=high


def _color(v):
    if isinstance(v,dict):
        return isinstance(v.get("token"),str) and bool(v["token"]) and _color(v.get("fallback"))
    return isinstance(v,str) and bool(re.fullmatch(r"#[0-9a-fA-F]{3}(?:[0-9a-fA-F]|[0-9a-fA-F]{3}|[0-9a-fA-F]{5})?",v))


def _paint(v):
    if _color(v): return True
    return isinstance(v,dict) and v.get("kind")=="gradient" and _number(v.get("angle"),-36000,36000) and isinstance(v.get("stops"),list) and 2<=len(v["stops"])<=64 and all(isinstance(s,dict) and _number(s.get("offset"),0,1) and _color(s.get("color")) for s in v["stops"])


def _style(style, label):
    if not isinstance(style,dict) or not _number(style.get("fontSize"),.00001,1) or not _number(style.get("lineHeight"),.1,10) or not _number(style.get("fontWeight"),100,900) or style.get("align") not in ("left","center","right") or not _color(style.get("color")):
        reject(f"{label}: invalid native text style")
    if "italic" in style and not isinstance(style["italic"],bool):
        reject(f"{label}: italic must be boolean")
    _font_family(style.get("fontFamily"))


def _elements(elements, label):
    for i,e in enumerate(elements):
        path=f"{label}[{i}]"
        if e.get("role") not in CATALOG["roles"] or not isinstance(e.get("name"),str):
            reject(f"{path}: unknown element role or missing name")
        if not all(_number(e.get(k),0,1) for k in ["x","y","opacity"]) or not _number(e.get("width"),.000001,1) or not _number(e.get("rotation"),-36000,36000):
            reject(f"{path}: invalid native geometry")
        if not (e.get("height")=="auto" and e["type"]=="text") and not _number(e.get("height"),.000001,1):
            reject(f"{path}: invalid height")
        if not all(isinstance(e.get(k),bool) for k in ("visible","locked")):
            reject(f"{path}: visible and locked must be boolean")
        if e["type"]=="text":
            if not isinstance(e.get("content"),str) or len(e["content"])>20000 or e.get("autoSize") not in ("fixed","auto-height","auto-width","shrink-to-fit"):
                reject(f"{path}: invalid editable text")
            _style(e.get("style"),path)
            if "box" in e and (not isinstance(e["box"],dict) or "fill" in e["box"] and not _paint(e["box"]["fill"])):
                reject(f"{path}: invalid text-box paint")
        if e["type"]=="shape":
            if "fill" in e and not _paint(e["fill"]):
                reject(f"{path}: invalid shape paint")
            if "text" in e:
                if not isinstance(e["text"],dict) or not isinstance(e["text"].get("content"),str):
                    reject(f"{path}: invalid shape label")
                _style(e["text"].get("style"),path+".text")
        if e["type"]=="image" and (not isinstance(e.get("source"),dict) or e.get("fit") not in ("cover","contain") or not isinstance(e.get("lockAspect"),bool)):
            reject(f"{path}: invalid editable image")
        if e["type"]=="group":
            _elements(e["children"],path+".children")


def _format(fmt, label):
    key=f'{fmt.get("platformKey")}/{fmt.get("formatKey")}'
    supported=CATALOG["formats"].get(key)
    if not supported or not all(isinstance(fmt.get(k),int) and not isinstance(fmt[k],bool) for k in ("width","height")):
        reject(f"{label}: unsupported platform/format {key}")
    if key=="website/custom":
        if not all(100<=fmt[k]<=4096 for k in ("width","height")) or not isinstance(fmt.get("ratio"),str):
            reject(f"{label}: custom dimensions must be 100–4096 px with ratio")
    elif any(fmt.get(k)!=supported[k] for k in ("width","height","ratio")):
        reject(f"{label}: dimensions/ratio do not match {key}")


def validate_native(doc: dict, entry: TemplateEntry, known: set[str]) -> set[str]:
    try:
        _, legacy_assets = validate_document(doc)
    except CarouselValidationError as e:
        reject(f"{entry.id}: " + "; ".join(e.errors[:12]))
    except (TypeError,ValueError,AttributeError,RecursionError):
        reject(f"{entry.id}: malformed native document")
    if legacy_assets or doc.get("audio") is not None:
        reject(f"{entry.id}: do not reference existing numeric assets or audio; use package image references")
    if not isinstance(doc.get("revision"),int) or doc["revision"]<0 or not isinstance(doc.get("context"),dict) or not isinstance(doc.get("provenance"),dict) or doc["provenance"].get("origin") not in ("manual","template","imported","adapted","ai_generated"):
        reject(f"{entry.id}: incomplete native PostDocument metadata")
    for k in ("createdAt","updatedAt"):
        try: datetime.fromisoformat(doc[k].replace("Z","+00:00"))
        except (KeyError,ValueError,AttributeError,TypeError): reject(f"{entry.id}: {k} must be an ISO timestamp")
    if doc["context"].get("brand") or doc["context"].get("workflow"):
        reject(f"{entry.id}: remove private client/Brand Kit/workflow context; use native brand tokens and logo slots")
    _format(doc["format"], entry.id)
    if (doc["format"]["platformKey"],doc["format"]["formatKey"])!=(entry.platform_key,entry.format_key):
        reject(f"{entry.id}: manifest platform/format differs from document")
    for p in doc["pages"]:
        bg=p["background"]; kind=bg["kind"]
        if kind=="solid" and not _color(bg.get("color")) or kind=="gradient" and not _paint(bg) or kind=="image" and (not isinstance(bg.get("source"),dict) or bg.get("fit") not in ("cover","contain")) or kind=="pattern" and not (_color(bg.get("color")) and _color(bg.get("background")) and _number(bg.get("scale"),.25,6)):
            reject(f"{entry.id}/{p['id']}: invalid background")
        _elements(p["elements"],f"{entry.id}/{p['id']}")
    # Validate any independent platform snapshots' geometry as well. The
    # existing server checks their allowable dimensions and shape.
    for snap in doc["context"].get("platformVersions",{}).values():
        for p in snap["pages"]: _elements(p["elements"],f"{entry.id}/platformVersions/{p['id']}")
    referenced=set()
    def ref(s):
        if not isinstance(s,str) or not s.startswith(REF_PREFIX) or s[len(REF_PREFIX):] not in known:
            reject(f"{entry.id}: missing or non-package asset reference {str(s)[:180]}")
        referenced.add(s[len(REF_PREFIX):])
    def walk(v, parent=""):
        if isinstance(v,dict):
            if "assetId" in v: reject(f"{entry.id}: numeric assetId is forbidden in a collection package")
            if v.get("kind")=="asset": ref(v.get("url"))
            if parent=="source" and v.get("kind") not in ("asset","brand","placeholder","qr"):
                reject(f"{entry.id}: invalid image source")
            if parent=="source" and v.get("kind")=="brand" and v.get("slot") not in ("logo","mark"):
                reject(f"{entry.id}: invalid brand slot")
            if "sourceUrl" in v: ref(v["sourceUrl"])
            for k,x in v.items():
                # URLs other than explicit element links must be package assets.
                if k=="url" and parent!="link" and v.get("kind")!="asset":
                    reject(f"{entry.id}: unexpected external or private media URL")
                walk(x,k)
        elif isinstance(v,list):
            for x in v: walk(x,parent)
    walk(doc)
    return referenced


def resolve_document(doc: dict, mapping: dict[str,dict]) -> dict:
    """Copy and resolve every native image (groups/backgrounds/snapshots/masks)."""
    def walk(v):
        if isinstance(v,dict):
            out={k:walk(x) for k,x in v.items()}
            if v.get("kind")=="asset" and isinstance(v.get("url"),str) and v["url"].startswith(REF_PREFIX):
                asset=mapping[v["url"][len(REF_PREFIX):]]
                out["url"]=asset["url"];out["assetId"]=asset["id"]
            if isinstance(v.get("sourceUrl"),str) and v["sourceUrl"].startswith(REF_PREFIX):
                out["sourceUrl"]=mapping[v["sourceUrl"][len(REF_PREFIX):]]["url"]
            return out
        if isinstance(v,list): return [walk(x) for x in v]
        return v
    return walk(doc)


def package_document(doc: dict, mapping: dict[str,dict]) -> dict:
    reverse={v["url"]:k for k,v in mapping.items()}
    def walk(v):
        if isinstance(v,dict):
            out={k:walk(x) for k,x in v.items()}
            if v.get("kind")=="asset":
                key=reverse.get(v.get("url"))
                if key is None: reject("Stored template has a media reference not in its collection inventory")
                out["url"]=REF_PREFIX+key;out.pop("assetId",None)
            if "sourceUrl" in v:
                key=reverse.get(v["sourceUrl"])
                if key is None: reject("Stored mask source is missing from collection inventory")
                out["sourceUrl"]=REF_PREFIX+key
            return out
        if isinstance(v,list): return [walk(x) for x in v]
        return v
    return walk(doc)


def read_package(file, replacements: dict[str,str] | None = None) -> Package:
    replacements=replacements or {}
    if not isinstance(replacements,dict) or len(replacements)>200 or any(not isinstance(k,str) or not isinstance(v,str) or len(k)>200 or len(v)>120 for k,v in replacements.items()):
        reject("Invalid font replacements")
    file.seek(0,2);size=file.tell();file.seek(0)
    if not 0<size<=MAX_ZIP: reject("ZIP must be nonempty and at most 100 MB")
    digest=hashlib.file_digest(file,"sha256").hexdigest();file.seek(0)
    try:
        archive=zipfile.ZipFile(file)
        with archive:
            infos=archive.infolist()
            if len(infos)>MAX_FILES or sum(i.file_size for i in infos)>MAX_EXPANDED:
                reject("ZIP exceeds 1,000 entries or 180 MB expanded")
            files={}
            for info in infos:
                path=_path(info.filename.rstrip("/") if info.is_dir() else info.filename)
                if info.flag_bits & 1 or stat.S_IFMT(info.external_attr>>16) not in (0,stat.S_IFREG,stat.S_IFDIR) or info.compress_type not in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED):
                    reject(f"{path}: encrypted, linked or unsupported ZIP entry")
                if info.is_dir(): continue
                if info.file_size>MAX_IMAGE or info.file_size>1024*1024 and info.file_size>max(1,info.compress_size)*200:
                    reject(f"{path}: unsafe ZIP entry size/compression ratio")
                if path.casefold() in {p.casefold() for p in files}: reject(f"Duplicate ZIP path {path}")
                files[path]=info
            manifests=[p for p in files if p=="manifest.json" or p.count("/")==1 and p.endswith("/manifest.json")]
            if len(manifests)!=1: reject("ZIP needs exactly one manifest.json, at root or under a single collection folder")
            root=manifests[0][:-len("manifest.json")]
            if any(not p.startswith(root) for p in files): reject("Unexpected file outside collection folder")
            files={p[len(root):]:i for p,i in files.items()}
            def read(path,limit):
                _path(path)
                info=files.get(path)
                if not info: reject(f"Missing package file: {path}")
                if info.file_size>limit: reject(f"{path}: exceeds file size limit")
                with archive.open(info) as stream:
                    data=stream.read(limit+1)
                if len(data)!=info.file_size or len(data)>limit: reject(f"{path}: invalid expanded size")
                return data
            manifest=Manifest.model_validate(_json(read("manifest.json",MAX_JSON),"manifest.json"))
            _unique([a.id.casefold() for a in manifest.assets],"asset IDs")
            _unique([t.id.casefold() for t in manifest.templates],"template IDs")
            _unique([normalize_name(t.name) for t in manifest.templates],"template names")
            paths=["manifest.json"]+[a.path for a in manifest.assets]+[t.path for t in manifest.templates]+[t.thumbnail for t in manifest.templates if t.thumbnail]
            _unique([p.casefold() for p in paths],"declared paths")
            if set(paths)!=set(files): reject("ZIP contains missing/undeclared files; list every file in the manifest")
            assets={};thumbs={};docs={};used={};missing={}
            for a in manifest.assets:
                if not a.path.startswith("assets/"): reject(f"{a.id}: asset path must begin assets/")
                data=read(a.path,MAX_IMAGE);image_info(data,a.path);assets[a.id]=data
            for t in manifest.templates:
                if not t.path.startswith("templates/") or not t.path.endswith(".json"): reject(f"{t.id}: expected templates/… .json")
                if t.classification.primary_purpose in t.classification.supporting_purposes or len(set(t.classification.supporting_purposes))!=len(t.classification.supporting_purposes):
                    reject(f"{t.id}: communication purposes must be unique")
                doc=_json(read(t.path,MAX_JSON),t.path)
                used[t.id]=validate_native(doc,t,set(assets))
                font_resolution(doc,t,replacements,missing)
                docs[t.id]=doc
                if t.thumbnail:
                    if not t.thumbnail.startswith("thumbnails/"): reject(f"{t.id}: thumbnail path must begin thumbnails/")
                    data=read(t.thumbnail,MAX_THUMB);image_info(data,t.thumbnail,True);thumbs[t.id]=data
            return Package(manifest,docs,assets,thumbs,list(missing.values()),used,digest)
    except ValidationError as exc:
        reject("Manifest/font validation: "+"; ".join(".".join(str(v) for v in e["loc"])+": "+e["msg"] for e in exc.errors()[:12]))
    except (zipfile.BadZipFile, zipfile.LargeZipFile, RuntimeError, OSError, OverflowError, RecursionError) as exc:
        reject(f"Invalid ZIP package: {exc}")


def package_preview(pkg: Package) -> dict:
    images={k:preview_bytes(v) for k,v in pkg.assets.items()}
    if sum(len(v) for v in images.values()) + len(json.dumps(pkg.documents, ensure_ascii=False).encode("utf-8"))>MAX_PREVIEW:
        reject("Collection preview is too large; split the import into smaller version packages")
    return {"manifest":pkg.manifest.model_dump(mode="json"),"documents":pkg.documents,"asset_previews":images,
            "missing_fonts":pkg.missing_fonts,"asset_count":len(pkg.assets),"template_count":len(pkg.documents),
            "missing_thumbnails":[k for k in pkg.documents if k not in pkg.thumbnails],"package_digest":pkg.digest}


def fingerprint(doc:dict, c:Classification) -> dict:
    elements=[e for p in doc["pages"] for e in p["elements"]]
    texts=[e for e in elements if e["type"]=="text"]
    defaults={"composition":c.layout_family,"image_treatment":c.image_placement_mode,"typography":c.typography_treatment,
              "text_hierarchy":", ".join(dict.fromkeys(e["role"] for e in texts)) or "none",
              "colour_treatment":doc["pages"][0]["background"]["kind"],"element_proportions":f"{len(elements)} top-level elements / {len(doc['pages'])} pages",
              "alignment":", ".join(dict.fromkeys(e["style"]["align"] for e in texts)) or "none",
              "artistic_treatment":c.artistic_finish,"visual_density":f"{len(elements)/len(doc['pages']):.1f} elements/page"}
    return {**defaults,**c.creative_fingerprint}
