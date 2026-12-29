"""Validated research contract and the common approved-intelligence context service.

No external research, generation or strategy mutations occur here. Evidence is
imported, not inferred; staff review is the only way a new version becomes active.
"""
from __future__ import annotations

import calendar
import hashlib
import io
import json
import math
from threading import Lock
import uuid
from datetime import date
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import HTTPException
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import or_, select
from app.models.commercial_intelligence import IntelligenceMarket, IntelligenceReport, IntelligenceBlob
from app.models.saas import SaaSWorkspace
from app.models.user import User
from app.services.saas import scope_for, has_managed_seat

Category = Literal["industry", "competitor", "business", "opportunity", "audience"]
EvidenceKind = Literal["verified", "observation", "estimate", "hypothesis", "recommendation"]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
SHARED_CATEGORIES = {"industry", "competitor"}
MAX_FILE = 16 * 1024 * 1024
# Preserve complete private original PDF reports without increasing the shared or non-PDF limits.
MAX_PRIVATE_PDF = 40 * 1024 * 1024
MAX_TOTAL = 80 * 1024 * 1024
MAX_PAGES = 150
MAX_VIEW_WIDTH = 4800
MAX_VIEW_HEIGHT = 6400
MAX_VIEW_PIXELS = 16_000_000
PDFIUM_LOCK = Lock()  # PDFium is not thread safe across concurrent page renders/parsing.


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


def valid_url(v):
    try:
        x = urlsplit(v)
        if x.scheme in ("https", "http") and x.hostname and not x.username and not x.password and not any(c.isspace() for c in v):
            return v
    except ValueError:
        pass
    raise ValueError("Use a valid HTTP(S) source URL")


class Market(Strict):
    country: Short
    state: Short
    city: Short
    region: Short
    industry: Short
    sub_industry: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""


class Evidence(Strict):
    value: Text
    kind: EvidenceKind
    sources: list[Url] = Field(default_factory=list, max_length=30)
    observation_date: date | None = None
    confidence: Literal["high", "medium", "low", "unknown"] = "unknown"

    @field_validator("sources")
    @classmethod
    def check_sources(cls, v):
        return [valid_url(x) for x in v]

    @model_validator(mode="after")
    def verified_requires_source(self):
        if self.kind == "verified" and (not self.sources or not self.observation_date):
            raise ValueError("Verified findings require a source URL and observation date")
        return self


class Competitor(Strict):
    business_name: Short
    website: Url | None = None
    geographical_market: Short
    classification: Literal["direct", "indirect", "alternative"]
    observation_date: date | None = None
    sources: list[Url] = Field(default_factory=list, max_length=30)
    confidence: Literal["high", "medium", "low", "unknown"] = "unknown"
    target_audience: Evidence | None = None
    market_positioning: Evidence | None = None
    unique_selling_proposition: Evidence | None = None
    products_services: Evidence | None = None
    published_pricing: Evidence | None = None
    business_revenue_models: Evidence | None = None
    marketing_channels: Evidence | None = None
    social_media_presence: Evidence | None = None
    content_themes_formats: Evidence | None = None
    customer_acquisition: Evidence | None = None
    lead_generation: Evidence | None = None
    observed_strengths: Evidence | None = None
    potential_weaknesses: Evidence | None = None
    differentiation_opportunities: Evidence | None = None

    @field_validator("website")
    @classmethod
    def check_website(cls, v):
        return valid_url(v) if v else v

    @field_validator("sources")
    @classmethod
    def check_sources(cls, v):
        return [valid_url(x) for x in v]


class Finding(Evidence):
    title: Short


class StructuredResearch(Strict):
    schema_version: Literal[1] = 1
    findings: list[Finding] = Field(default_factory=list, max_length=200)
    competitors: list[Competitor] = Field(default_factory=list, max_length=200)
    opportunities: list[Finding] = Field(default_factory=list, max_length=100)
    audiences: list[Finding] = Field(default_factory=list, max_length=100)
    recommendations: list[Finding] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_records(self):
        keys = [(x.business_name.casefold(), x.geographical_market.casefold()) for x in self.competitors]
        if len(set(keys)) != len(keys):
            raise ValueError("Duplicate competitor benchmark within research")
        if any(f.kind != "recommendation" for f in self.recommendations):
            raise ValueError("Recommendations must be explicitly labelled recommendation")
        return self


class ImportMetadata(Strict):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    market: Market
    category: Category
    private_owner_id: int | None = Field(default=None, gt=0)
    research_date: date
    review_months: Literal[3, 6]
    notes: str = Field(default="", max_length=20000)
    source_urls: list[Url] = Field(default_factory=list, max_length=200)
    structured: StructuredResearch | None = None
    file_roles: list[Literal["visual", "structured", "source"]] = Field(default_factory=list, max_length=100)

    @field_validator("source_urls")
    @classmethod
    def check_urls(cls, v):
        return [valid_url(x) for x in v]

    @model_validator(mode="after")
    def validate_scope(self):
        if self.private_owner_id is None and self.category not in SHARED_CATEGORIES:
            raise ValueError("Business, opportunity and audience intelligence must be client-private")
        return self


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical(data) -> bytes:
    return json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def market_key(market: dict) -> str:
    return digest(canonical({k: " ".join(v.casefold().split()) for k, v in market.items()}))


def series_key(mkey: str, category: str, owner_id: int | None) -> str:
    return digest(canonical([mkey, category, owner_id]))


def review_date(d: date, months: int):
    month = d.month - 1 + months
    y, m = d.year + month // 12, month % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def validate_shared(structured: StructuredResearch, private_owner_id):
    if private_owner_id is not None:
        return
    values = structured.model_dump(mode="json")
    def contains_recommendation(v):
        if isinstance(v, dict):
            return v.get("kind") == "recommendation" or any(contains_recommendation(x) for x in v.values())
        if isinstance(v, list):
            return any(contains_recommendation(x) for x in v)
        return False
    if values["recommendations"] or contains_recommendation(values):
        raise HTTPException(422, "Keep client recommendations in a private report. Shared research may record observations and hypotheses.")


def clean_filename(name: str) -> str:
    return Path((name or "file").replace("\\", "/")).name.replace("\r", "").replace("\n", "")[:240] or "file"


def inspect_file(data: bytes, filename: str, role: str) -> tuple[str, int]:
    """Verify payload type from bytes; never serve active HTML or SVG uploads."""
    if not data:
        raise ValueError("Empty file")
    if data.startswith(b"%PDF-"):
        if role == "structured":
            raise ValueError("Structured research must be JSON")
        with PDFIUM_LOCK:
            import pypdfium2 as pdfium
            pdf = pdfium.PdfDocument(data)
            try:
                pages = len(pdf)
                if not 1 <= pages <= MAX_PAGES:
                    raise ValueError("PDF page count exceeds limit")
                # Force the parser to open each page before accepting the report.
                for i in range(pages):
                    p = pdf[i]
                    try:
                        width, height = p.get_size()
                        if not 0 < width <= 20000 or not 0 < height <= 20000:
                            raise ValueError("Unsupported PDF page dimensions")
                    finally:
                        p.close()
            finally:
                pdf.close()
        return "application/pdf", pages if role == "visual" else 0
    try:
        with Image.open(io.BytesIO(data)) as im:
            fmt = im.format
            if fmt not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError("Unsupported image type")
            if im.width * im.height > 40_000_000 or getattr(im, "n_frames", 1) != 1:
                raise ValueError("Unsupported image dimensions or animation")
            im.verify()
        if role == "structured":
            raise ValueError("Structured research must be JSON")
        return {"PNG":"image/png","JPEG":"image/jpeg","WEBP":"image/webp"}[fmt], int(role == "visual")
    except Image.UnidentifiedImageError:
        pass
    if role == "visual":
        raise ValueError("Visual files must be PDF, PNG, JPEG or WebP")
    if filename.lower().endswith(".json") or role == "structured":
        json.loads(data)
        return "application/json", 0
    if filename.lower().endswith((".txt", ".csv", ".md")):
        data.decode("utf-8")
        return "text/plain", 0
    # Supporting Office docs are preserved as download-only ZIP containers.
    if filename.lower().endswith((".docx", ".xlsx", ".pptx")):
        import zipfile
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if "[Content_Types].xml" not in z.namelist():
                raise ValueError("Invalid Office document")
        return "application/octet-stream", 0
    raise ValueError("Unsupported supporting file")


def render_pdf_page(data: bytes, index: int, width: int) -> bytes:
    with PDFIUM_LOCK:
        import pypdfium2 as pdfium
        pdf = pdfium.PdfDocument(data)
        try:
            page = pdf[index]
            try:
                w, h = page.get_size()
                scale = min(width / w, MAX_VIEW_HEIGHT / h, math.sqrt(MAX_VIEW_PIXELS / (w * h)))
                bitmap = page.render(scale=scale)
                try:
                    output = io.BytesIO()
                    bitmap.to_pil().save(output, format="PNG")
                    return output.getvalue()
                finally:
                    bitmap.close()
            finally:
                page.close()
        finally:
            pdf.close()


def render_image_page(data: bytes, width: int) -> bytes:
    """Display-only PNG rendition, no original file metadata or original download.
    Keep original pixels when within the requested dimensions and safety budget.
    """
    with Image.open(io.BytesIO(data)) as src:
        im = ImageOps.exif_transpose(src)
        scale = min(1, width / im.width, MAX_VIEW_HEIGHT / im.height,
                    math.sqrt(MAX_VIEW_PIXELS / (im.width * im.height)))
        if scale < 1:
            im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.Resampling.LANCZOS)
        # Convert to fresh pixels without metadata (including original EXIF and source bytes).
        mode = "RGBA" if "A" in im.getbands() or "transparency" in im.info else "RGB"
        converted = im.convert(mode)
        clean = Image.new(mode, converted.size)
        clean.paste(converted)
        output = io.BytesIO()
        clean.save(output, format="PNG")
        return output.getvalue()


async def target_owner(db, owner_id: int) -> User:
    user = await db.get(User, owner_id)
    if user and user.role == "workspace_storage":
        active = await db.scalar(select(SaaSWorkspace.id).where(SaaSWorkspace.storage_owner_id == owner_id, SaaSWorkspace.active.is_(True)))
        if active:
            return user
    if user and user.is_active and user.role != "workspace_storage" and not await has_managed_seat(db, user.id):
        return user
    raise HTTPException(404, "Workspace not found")


async def permitted_owner(db, actor, workspace: str | None, explicit_owner: int | None = None, *, download: bool = False) -> int:
    """Existing legacy account owner or validated SaaS workspace storage owner.

    A request cannot switch client via a query param or a spoofed workspace
    header. Admin is the sole operator with global private-research access.
    """
    from app.services.client_workspace import account_scope, global_admin
    if workspace and workspace.startswith("account:"):
        sc=await account_scope(db,actor,workspace)
        if explicit_owner is not None and explicit_owner != sc.owner.id:
            raise HTTPException(404,"Workspace not found")
        return sc.owner.id
    if explicit_owner is not None:
        if not global_admin(actor):
            raise HTTPException(404, "Workspace not found")
        return (await target_owner(db, explicit_owner)).id
    if workspace:
        if global_admin(actor):
            w = await db.get(SaaSWorkspace, workspace)
            if not w or not w.active:
                raise HTTPException(404, "Workspace not found")
            return w.storage_owner_id
        scope = await scope_for(db, actor.id, workspace)
        if not scope.config.features.get("intelligence", False):
            raise HTTPException(403, "Commercial Intelligence is not enabled for this workspace")
        if download and not scope.config.features.get("download", False):
            raise HTTPException(403, "Downloads are not enabled for this workspace")
        return scope.workspace.storage_owner_id
    if actor.role == "saas_member" or await has_managed_seat(db, actor.id):
        raise HTTPException(403, "Choose an authorised workspace")
    return actor.id


async def approved_scope(db, owner_id: int):
    profile = await db.get(IntelligenceMarket, owner_id)
    scope = IntelligenceReport.private_owner_id == owner_id
    if profile:
        scope = or_(scope, (IntelligenceReport.private_owner_id.is_(None)) & (IntelligenceReport.market_key == profile.market_key))
    return scope & (IntelligenceReport.status == "approved")


async def approved_reports(db, owner_id: int) -> list[IntelligenceReport]:
    scope = await approved_scope(db, owner_id)
    return list((await db.scalars(select(IntelligenceReport).where(scope).order_by(IntelligenceReport.series_key, IntelligenceReport.version.desc()))).all())


def latest_reports(rows):
    latest = {}
    for row in rows:
        if row.series_key not in latest or row.version > latest[row.series_key].version:
            latest[row.series_key] = row
    return list(latest.values())


def report_view(row, include_data=True, include_internal=True):
    out = {k: getattr(row, k) for k in (
        "id", "series_key", "market", "private_owner_id", "category", "title", "version", "status",
        "research_date", "review_months", "next_review_date", "files", "notes", "source_urls",
        "created_at", "reviewed_at", "review_notes")}
    if not include_internal:
        out["review_notes"] = None
    if include_data:
        out["structured"] = row.structured
    return out


async def approved_context(db, owner_id):
    rows = latest_reports(await approved_reports(db, owner_id))
    # This is the single structured source all creation workflows consume.
    return {"reports": [{**{k: getattr(r, k) for k in ("id","title","category","version","research_date","market","next_review_date")},
                         "visibility": "private" if r.private_owner_id is not None else "shared",
                         "structured": r.structured, "source_urls": r.source_urls} for r in rows]}
