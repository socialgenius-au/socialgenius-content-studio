import asyncio
import datetime as dt
import logging
import io
import json
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager, contextmanager, suppress
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field, model_validator
from reportlab.pdfgen import canvas

from audit import EXCEPTIONS, RULES, evaluate, next_quarter, score

ROOT = Path(__file__).parent
DATABASE_URL = os.getenv("DATABASE_URL")
MODES = {"STOREFRONT", "SERVICE_AREA", "HYBRID", "INELIGIBLE_OR_REVIEW"}
LOGGER = logging.getLogger(__name__)
DEMO = os.getenv("ENGINE_DEMO") == "1"
STAFF_KEY = os.getenv("ENGINE_STAFF_KEY")
CLIENT_KEY = os.getenv("ENGINE_CLIENT_KEY")
CLIENT_ID = os.getenv("ENGINE_CLIENT_ID")

@contextmanager
def database():
    if DATABASE_URL:
        import psycopg
        connection = psycopg.connect(DATABASE_URL)
    else:
        connection = sqlite3.connect(os.getenv("ENGINE_DB", str(ROOT / "engine.sqlite3")))
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def query(connection, sql, *params):
    return connection.execute(sql.replace("?", "%s") if DATABASE_URL else sql, params)


def stamp():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def get(connection, location_id, tenant, edit=False):
    lock = " FOR UPDATE" if DATABASE_URL and edit else ""
    if edit and not DATABASE_URL:
        connection.execute("BEGIN IMMEDIATE")
    row = query(connection, "SELECT tenant, data FROM locations WHERE id = ?" + lock, location_id).fetchone()
    if not row or (tenant and row[0] != tenant):
        raise HTTPException(404, "Location unavailable")
    return json.loads(row[1])


def save(connection, location):
    query(connection, "UPDATE locations SET data = ? WHERE id = ?", json.dumps(location), location["id"])


def run(location, kind, exception=None):
    now = stamp()
    audit_id = secrets.token_hex(8)
    results = evaluate(location, EXCEPTIONS[exception] if exception else None)
    for result in results:
        result.update(auditId=audit_id, locationId=location["id"], evaluatedAt=now)
        code = result["id"]
        if result["status"] not in {"FAIL", "REVIEW_REQUIRED"}:
            continue
        previous = location["corrections"].get(code)
        values = {key: result[key] for key in ("current", "proposed", "evidence")}
        if previous and all(previous[key] == value for key, value in values.items()):
            continue
        location["corrections"][code] = {
            **values, "id": code, "state": "AWAITING_APPROVAL",
            "version": previous["version"] + 1 if previous else 1,
            "history": previous["history"] if previous else [],
        }
    record = {"id": audit_id, "kind": kind, "at": now, "results": results, **score(results)}
    location["audits"].insert(0, record)
    if kind in {"onboarding", "quarterly"}:
        today = dt.datetime.now(ZoneInfo(location["timezone"])).date()
        location["next"] = next_quarter(today).isoformat()
        location.pop("confirmationDue", None)
    return record


def seed(connection):
    examples = [
        ("Harbour Appliance Co.", "Appliances", "Sydney", "STOREFRONT", "appliance-showroom"),
        ("Blue Wattle Plumbing", "Plumbing", "Parramatta", "SERVICE_AREA", "plumber"),
        ("Lumen Hair Studio", "Beauty", "North Sydney", "STOREFRONT", "beauty-salon"),
        ("Banksia Dental Rooms", "Dental", "Chatswood", "STOREFRONT", "dental-clinic"),
        ("Bayleaf Kitchen", "Hospitality", "Newtown", "STOREFRONT", None),
        ("Cove Home Retail", "Retail", "Penrith", "HYBRID", "storefront"),
        ("Cove Home Retail", "Retail", "Liverpool", "STOREFRONT", "storefront"),
        ("Paperbark Alterations", "Tailoring", "Burwood", "STOREFRONT", None),
        ("Fern Homewares", "Retail", "Auckland", "STOREFRONT", "storefront"),
        ("Cloud Only Shop", "Online retail", "Sydney", "INELIGIBLE_OR_REVIEW", None),
    ]
    for index, (name, industry, city, mode, photo) in enumerate(examples, 1):
        tenant = "demo-6" if index == 7 else f"demo-{index}"
        location = dict(
            id=f"demo-{index}", client=tenant, name=name, city=city,
            country="NZ" if index == 9 else "AU",
            timezone="Pacific/Auckland" if index == 9 else "Australia/Sydney",
            classification=mode, industry=industry, photo=photo,
            confirmed={"name": name, "phone": "+61 2 5550 0100"},
            observed={"name": name, "phone": "+61 2 5550 0101", "addressPublic": mode != "SERVICE_AREA"},
            eligibility=index != 10, demo=True, audits=[], corrections={},
        )
        run(location, "onboarding")
        query(connection, "INSERT INTO locations VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
              location["id"], tenant, json.dumps(location))


def process_schedule():
    with database() as connection:
        ids = [row[0] for row in query(connection, "SELECT id FROM locations")]
    for location_id in ids:
        with database() as connection:
            location = get(connection, location_id, None, edit=True)
            if location.get("demo") or not location.get("next"):
                continue
            today = dt.datetime.now(ZoneInfo(location["timezone"])).date()
            due = dt.date.fromisoformat(location["next"])
            if today >= due:
                run(location, "quarterly")
                save(connection, location)
            elif (due - today).days <= 7 and location.get("confirmationRequestedFor") != due.isoformat():
                location["confirmationDue"] = due.isoformat()
                location["confirmationRequestedFor"] = due.isoformat()
                save(connection, location)


async def scheduler():
    while True:
        try:
            await asyncio.to_thread(process_schedule)
        except Exception:
            LOGGER.error("Engine 1 quarterly scheduler run failed")
        await asyncio.sleep(900)


@asynccontextmanager
async def lifespan(app):
    with database() as connection:
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            query(connection, migration.read_text())
        if DEMO:
            seed(connection)
    task = asyncio.create_task(scheduler()) if os.getenv("ENGINE_SCHEDULER") == "1" else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

def session(authorization: str = Header(default="")):
    value = authorization.removeprefix("Bearer ")
    if STAFF_KEY and secrets.compare_digest(value, STAFF_KEY):
        return ("staff", None)
    if CLIENT_KEY and CLIENT_ID and secrets.compare_digest(value, CLIENT_KEY):
        return ("client", CLIENT_ID)
    if DEMO and value in {"demo-staff", "demo-client"}:
        return ("demo", "demo-1" if value == "demo-client" else None)
    raise HTTPException(401, "Enter a valid access key")


def enforce(actor, location):
    if (actor[0] == "demo") != location.get("demo", False):
        raise HTTPException(404, "Location unavailable")


@app.get("/api/health")
def health():
    with database() as connection:
        query(connection, "SELECT 1").fetchone()
    return {"status": "ready", "demo": DEMO, "mapsEmbedKey": os.getenv("ENGINE_MAPS_EMBED_KEY", "")}


@app.get("/api/session")
def current_session(actor=Depends(session)):
    return {"role": "client" if actor[1] else "staff", "demo": actor[0] == "demo"}


@app.get("/api/locations")
def locations(actor=Depends(session)):
    with database() as connection:
        rows = query(connection, "SELECT data FROM locations WHERE tenant = ?", actor[1]) if actor[1] else query(connection, "SELECT data FROM locations")
        data = [json.loads(row[0]) for row in rows]
    return [{**row, "audits": [{key: value for key, value in audit.items() if key != "results"} for audit in row["audits"][:1]]}
            for row in data if row.get("demo", False) == (actor[0] == "demo")]


class LocationInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    city: str = Field(min_length=1, max_length=100)
    country: str = Field(pattern="^[A-Z]{2}$")
    timezone: str = Field(max_length=100)
    industry: str = Field(min_length=1, max_length=100)
    classification: str
    client: str | None = None


@app.post("/api/locations", status_code=201)
def create_location(body: LocationInput, actor=Depends(session)):
    if actor[1] or actor[0] == "demo":
        raise HTTPException(403, "Creating locations requires a staff account")
    if body.classification not in MODES:
        raise HTTPException(422, "Unknown business classification")
    try:
        ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Use an IANA time zone")
    tenant = body.client or secrets.token_hex(10)
    location = {**body.model_dump(), "client": tenant, "id": secrets.token_hex(10),
                "audits": [], "corrections": {}, "confirmed": {"name": body.name}}
    with database() as connection:
        if body.client and not query(connection, "SELECT id FROM locations WHERE tenant = ?", tenant).fetchone():
            raise HTTPException(404, "Client unavailable")
        query(connection, "INSERT INTO locations VALUES (?, ?, ?)", location["id"], tenant, json.dumps(location))
    return location


@app.get("/api/locations/{location_id}")
def location_detail(location_id: str, actor=Depends(session)):
    with database() as connection:
        location = get(connection, location_id, actor[1])
    enforce(actor, location)
    return location


class PhotoTooLarge(Exception):
    pass


def prepare_front_photo(data):
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as original:
            if original.width * original.height > 20_000_000:
                raise PhotoTooLarge
            photo = ImageOps.exif_transpose(original)
            photo.thumbnail((1500, 1100))
            output = io.BytesIO()
            photo.convert("RGB").save(output, format="WEBP", quality=84)
            return output.getvalue()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, PhotoTooLarge):
        raise HTTPException(422, "Choose a valid JPEG, PNG or WebP photo under 20 megapixels")


@app.put("/api/locations/{location_id}/front-photo")
async def put_front_photo(location_id: str, request: Request, actor=Depends(session)):
    location = await asyncio.to_thread(location_detail, location_id, actor)
    if location.get("demo"):
        raise HTTPException(403, "The shared demo is read-only")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > 5_000_000:
            raise HTTPException(413, "Choose a photo smaller than 5 MB")
        content.extend(chunk)
    photo = await asyncio.to_thread(prepare_front_photo, content)
    await asyncio.to_thread(store_front_photo, location_id, actor, photo)
    return {"status": "saved"}


def store_front_photo(location_id, actor, photo):
    with database() as connection:
        location = get(connection, location_id, actor[1], edit=True)
        enforce(actor, location)
        query(connection, """
            INSERT INTO location_photos (location_id, photo) VALUES (?, ?)
            ON CONFLICT(location_id) DO UPDATE SET photo = excluded.photo
        """, location_id, photo)


@app.get("/api/locations/{location_id}/front-photo")
def front_photo(location_id: str, actor=Depends(session)):
    with database() as connection:
        location = get(connection, location_id, actor[1])
        enforce(actor, location)
        row = query(connection, "SELECT photo FROM location_photos WHERE location_id = ?", location_id).fetchone()
    if not row:
        raise HTTPException(404, "No front photo supplied")
    return Response(bytes(row[0]), media_type="image/webp", headers={"Cache-Control": "private, no-store"})


class ProfileInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(default="", max_length=100)
    website: str = Field(default="", max_length=500)
    hours: str = Field(default="", max_length=500)
    address: str = Field(default="", max_length=500)
    latitude: float | None = Field(default=None, ge=-85, le=85)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def coordinate_pair(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Supply both latitude and longitude")
        return self


@app.put("/api/locations/{location_id}/information")
def confirmation(location_id: str, body: ProfileInput, actor=Depends(session)):
    with database() as connection:
        location = get(connection, location_id, actor[1], edit=True)
        enforce(actor, location)
        if location.get("demo"):
            raise HTTPException(403, "The shared demo is read-only")
        if location["classification"] not in {"STOREFRONT", "HYBRID"} and (
            body.address or body.latitude is not None
        ):
            raise HTTPException(422, "Only locations open to customers may save a public address or pin")
        previous = location["confirmed"]
        new = body.model_dump(exclude_defaults=True)
        for code, task in location["corrections"].items():
            field = RULES[code]["field"]
            if field and previous.get(field) != new.get(field):
                task.update(proposed=new.get(field), version=task["version"] + 1, state="AWAITING_APPROVAL")
        location["confirmed"] = new
        location["confirmedAt"] = stamp()
        location.pop("confirmationDue", None)
        save(connection, location)
    return location


class ManualReview(BaseModel):
    status: str
    evidence: str = Field(min_length=5, max_length=2000)


@app.put("/api/locations/{location_id}/reviews/{code}")
def save_review(location_id: str, code: str, body: ManualReview, actor=Depends(session)):
    if actor[1] or actor[0] == "demo":
        raise HTTPException(403, "Staff access required")
    if code not in RULES or body.status not in {"PASS", "FAIL", "REVIEW_REQUIRED"} or len(body.evidence.strip()) < 5:
        raise HTTPException(422, "Provide a rule status and supporting evidence")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        location.setdefault("reviews", {})[code] = {
            **body.model_dump(), "at": stamp(),
        }
        save(connection, location)
    return {"status": "saved"}


class AuditInput(BaseModel):
    kind: str
    exception: str | None = None


@app.post("/api/locations/{location_id}/audits")
def audit_location(location_id: str, body: AuditInput, actor=Depends(session)):
    if actor[1]:
        raise HTTPException(403, "Staff access required")
    if body.kind not in {"onboarding", "quarterly", "exception"} or (
        (body.kind == "exception") != bool(body.exception) or body.exception and body.exception not in EXCEPTIONS
    ):
        raise HTTPException(422, "Invalid audit trigger")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        if location.get("demo"):
            copy = dict(location, audits=[], corrections={})
            return run(copy, body.kind, body.exception)
        if body.kind == "onboarding" and location.get("next"):
            raise HTTPException(409, "Onboarding audit already completed")
        if body.kind == "quarterly":
            today = dt.datetime.now(ZoneInfo(location["timezone"])).date().isoformat()
            if not location.get("next") or today < location["next"]:
                raise HTTPException(409, "Quarterly audit is not due")
        record = run(location, body.kind, body.exception)
        save(connection, location)
    return record


class Decision(BaseModel):
    version: int
    decision: str

@app.post("/api/locations/{location_id}/corrections/{code}")
def decision(location_id: str, code: str, body: Decision, actor=Depends(session)):
    states = {"approve": "APPROVED", "reject": "REJECTED", "changes": "REVIEW_REQUIRED"}
    if body.decision not in states:
        raise HTTPException(422, "Unknown decision")
    if not actor[1]:
        raise HTTPException(403, "Client approval is required")
    with database() as connection:
        location = get(connection, location_id, actor[1], edit=True)
        enforce(actor, location)
        task = location["corrections"].get(code)
        if not task or task["version"] != body.version or task["state"] != "AWAITING_APPROVAL":
            raise HTTPException(409, "Correction has changed. Reload before making a decision.")
        if body.decision == "approve" and task["proposed"] is None:
            raise HTTPException(422, "A proposed value is required before approval")
        task["state"] = states[body.decision]
        task["history"].append({"state": task["state"], "version": body.version, "at": stamp(),
                                "actor": actor[1], "approvedValue": task["proposed"] if body.decision == "approve" else None})
        if not location.get("demo"):
            save(connection, location)
    return task


@app.get("/api/locations/{location_id}/report.pdf")
def report(location_id: str, actor=Depends(session)):
    location = location_detail(location_id, actor)
    buffer = io.BytesIO()
    document = canvas.Canvas(buffer)
    title = "Demonstration report" if location.get("demo") else "Profile Health Report"
    document.setTitle(title)
    text = document.beginText(48, 780)
    for line in [title, "Social Genius | Engine 1", location["name"], location["city"],
                 f"Next audit: {location.get('next', 'Unscheduled')}", "",
                 "Internal Social Genius audit metrics", ""]:
        text.textLine(line)
    for audit in location["audits"][:25]:
        text.textLine(f"{audit['at'][:10]}  {audit['kind']}  |  Health {audit['health']}  |  Coverage {audit['coverage']}")
    document.drawText(text)
    document.save()
    return Response(buffer.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": 'attachment; filename="profile-health.pdf"'})


if (ROOT / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="frontend")
