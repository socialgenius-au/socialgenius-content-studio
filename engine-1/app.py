import asyncio
import datetime as dt
import logging
import re
import time
import textwrap
import io
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager, contextmanager, suppress
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field, model_validator
from reportlab.pdfgen import canvas

from audit import EXCEPTIONS, OPTIONAL, RULES, confirmed_fields, evaluate, next_quarter, normalize, result_priority, score
from checks import CHECKS, schedule_valid
from fixtures import fixture
import pilot
import eligibility
import discovery
from website import endpoint, inspect_website

ROOT = Path(__file__).parent
DATABASE_URL = os.getenv("DATABASE_URL")
MODES = {"STOREFRONT", "SERVICE_AREA", "HYBRID", "INELIGIBLE_OR_REVIEW"}
LOGGER = logging.getLogger(__name__)
LAST_SCHEDULE_TICK = None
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


def run(location, kind, exception=None, codes=None, preserve_correction=None):
    now = stamp()
    audit_id = secrets.token_hex(8)
    results = evaluate(location, EXCEPTIONS[exception] if exception else codes)
    for result in results:
        result.update(auditId=audit_id, locationId=location["id"], evaluatedAt=now)
        code = result["id"]
        previous = location["corrections"].get(code)
        if code == preserve_correction:
            continue
        if result["status"] == "PASS" and previous and previous["state"] not in {
            "VERIFIED", "RESOLVED_BY_RECHECK", "APPROVED", "VERIFICATION_FAILED",
        }:
            previous["state"] = "RESOLVED_BY_RECHECK"
            previous["history"].append({"state": previous["state"], "at": now,
                                        "version": previous["version"], "auditId": audit_id})
        if result["status"] not in {"FAIL", "REVIEW_REQUIRED"}:
            continue
        values = {key: result[key] for key in ("current", "proposed", "evidence")}
        values.update(action=result["action"], sources=result["sources"],
                      severity=result["severity"], name=result["name"])
        if previous and all(previous.get(key) == value for key, value in values.items()
                            if key not in {"name", "severity"}) and previous["state"] not in {
            "VERIFIED", "RESOLVED_BY_RECHECK",
        }:
            previous.update(name=result["name"], severity=result["severity"])
            continue
        location["corrections"][code] = {
            **values, "id": code, "state": "AWAITING_APPROVAL",
            "version": previous["version"] + 1 if previous else 1,
            "history": previous["history"] if previous else [],
        }
    record = {"id": audit_id, "kind": kind, "at": now, "results": results, **score(results)}
    location["audits"].insert(0, record)
    del location["audits"][100:]
    prior = location.get("fullAssessment")
    if prior:
        record_regressions(location, prior["results"], results, audit_id, now)
    if kind in {"onboarding", "quarterly", "reassessment"}:
        location["fullAssessment"] = record
    elif prior:
        updated = {row["id"]: row for row in results}
        merged = [updated.get(row["id"], row) for row in prior["results"]]
        location["fullAssessment"] = {**prior, **score(merged), "results":merged, "at":now}
    assessment = location.get("fullAssessment")
    ready = assessment and assessment["coverage"] == 100 and not assessment["critical"]
    if kind == "quarterly" or (ready and not location.get("next")):
        today = dt.datetime.now(ZoneInfo(location["timezone"])).date()
        location["next"] = next_quarter(today).isoformat()
        location.pop("confirmationDue", None)
    return record


def record_regressions(location, previous, results, audit_id, now):
    prior = {result["id"]: result["status"] for result in previous}
    events = location.setdefault("monitoringEvents", [])
    for result in results:
        code = result["id"]
        status = result["status"]
        before = prior.get(code)
        if before == "PASS" and status not in {"PASS", "NOT_APPLICABLE"}:
            events.insert(0, {
                "id": f"{audit_id}:{code}", "auditId": audit_id, "ruleId": code,
                "name": result["name"], "at": now, "status": status,
                "priority": result["severity"], "action": result["action"],
            })
        elif status in {"PASS", "NOT_APPLICABLE"}:
            for event in events:
                if event["ruleId"] == code and not event.get("resolvedAt"):
                    event["resolvedAt"] = now
    del events[100:]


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
        if index in {1,2,3}:
            fixture(location, index == 1, stamp())
        run(location, "onboarding")
        existing = query(connection, "SELECT data FROM locations WHERE id = ?", location["id"]).fetchone()
        if existing and index in {1,2,3}:
            previous = json.loads(existing[0])
            if previous.get("demo") and previous.get("fixtureVersion") != location["fixtureVersion"]:
                location["audits"].extend(previous.get("audits", []))
                location["next"] = previous.get("next", location.get("next"))
                save(connection, location)
        query(connection, "INSERT INTO locations VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
              location["id"], tenant, json.dumps(location))


def process_website_schedule():
    now = stamp()
    with database() as connection:
        ids = [row[0] for row in query(connection, "SELECT id FROM locations")]
    for location_id in ids:
        try:
            with database() as connection:
                location = get(connection, location_id, None)
            schedule = location.get("websiteMonitoring", {})
            if not eligibility.blocked(location) and schedule.get("enabled") and schedule.get("nextAt", "") <= now:
                update_website_check(location_id, location, automatic=True)
        except HTTPException as exc:
            if exc.status_code not in {404, 409, 422}:
                LOGGER.exception("Website monitoring failed for %s", location_id)


def process_schedule():
    with database() as connection:
        query(connection, "DELETE FROM identities WHERE expires_at <= ?", stamp())
        ids = [row[0] for row in query(connection, "SELECT id FROM locations")]
    for location_id in ids:
        with database() as connection:
            try:
                location = get(connection, location_id, None, edit=True)
            except HTTPException as exc:
                if exc.status_code == 404:
                    continue
                raise
            if location.get("simulation") and location["deleteAfter"] <= stamp():
                query(connection, "DELETE FROM location_photos WHERE location_id = ?", location_id)
                query(connection, "DELETE FROM identities WHERE tenant = ?", location["client"])
                query(connection, "DELETE FROM locations WHERE id = ?", location_id)
                continue
            if location.get("demo") or eligibility.blocked(location) or not location.get("next"):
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
    global LAST_SCHEDULE_TICK
    while True:
        try:
            await asyncio.to_thread(process_schedule)
            await asyncio.to_thread(process_website_schedule)
            LAST_SCHEDULE_TICK = stamp()
        except Exception:
            LOGGER.exception("Engine 1 quarterly scheduler run failed")
        await asyncio.sleep(900)


@asynccontextmanager
async def lifespan(app):
    with database() as connection:
        if DATABASE_URL:
            query(connection, "SELECT pg_advisory_xact_lock(73825131)")
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            query(connection, migration.read_text())
        if DEMO:
            seed(connection)
        if os.getenv("ENGINE_GBP_PILOT") == "1":
            location = dict(id=pilot.PILOT_ID,client=pilot.PILOT_ID,name="Smplee Packaging",city="Sydney",
                            country="AU",timezone="Australia/Sydney",industry="Food packaging wholesale and distribution",
                            classification="INELIGIBLE_OR_REVIEW",pilot=True,confirmed={"name":"Smplee Packaging"},
                            pilotStreet="3 Verona Street",audits=[],corrections={})
            query(connection,"INSERT INTO locations VALUES (?,?,?) ON CONFLICT(id) DO NOTHING",
                  pilot.PILOT_ID,pilot.PILOT_ID,json.dumps(location))
    tasks = []
    if os.getenv("ENGINE_SCHEDULER") == "1":
        tasks.append(asyncio.create_task(scheduler()))
    if os.getenv("ENGINE_DISCOVERY_PILOT_TEST") == "1":
        tasks.append(asyncio.create_task(asyncio.to_thread(places_smoke_check)))
    if resolution_url := os.getenv("ENGINE_MAPS_RESOLUTION_SMOKE_URL"):
        tasks.append(asyncio.create_task(asyncio.to_thread(maps_resolution_smoke,resolution_url,
                     os.getenv("ENGINE_MAPS_RESOLUTION_SMOKE_SHORT_URL"))))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

@app.middleware("http")
async def prevent_places_storage(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/discovery/") or path == "/api/preview-audit" or "/guided-discovery" in path or path.endswith(("/place","/competitors")):
        response.headers["Cache-Control"] = "no-store"
    return response


def session(authorization: str = Header(default="")):
    value = authorization.removeprefix("Bearer ")
    if value:
        digest = hashlib.sha256(value.encode()).hexdigest()
        with database() as connection:
            row = query(connection, "SELECT id, role, tenant, expires_at FROM identities WHERE token_hash = ?", digest).fetchone()
        if row and row[3] > stamp():
            return (row[1], row[2], row[0])
    if STAFF_KEY and secrets.compare_digest(value, STAFF_KEY):
        return ("staff", None, "legacy-staff")
    if CLIENT_KEY and CLIENT_ID and secrets.compare_digest(value, CLIENT_KEY):
        return ("client", CLIENT_ID, "legacy-client")
    demo_clients = {"demo-client":"demo-1", "demo-eligibility-correctable":"demo-2",
                    "demo-eligibility-awaiting":"demo-4","demo-eligibility-unsuitable":"demo-10"}
    if DEMO and (value == "demo-staff" or value in demo_clients):
        tenant = demo_clients.get(value)
        # Location identifiers are the tenant identifiers for these four fixtures.
        return ("demo", tenant, value)
    raise HTTPException(401, "Enter a valid access key")


def enforce(actor, location):
    if (actor[0] == "demo") != location.get("demo", False):
        raise HTTPException(404, "Location unavailable")



# Adapted from the original Social Genius D1 Places search/detail routines.
# Live display only: do not persist restricted Places response content.
class PlaceSearch(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    city: str = Field(default="", max_length=120)
    state: str = Field(default="",max_length=100)
    postcode: str = Field(default="",max_length=20)
    country: str = Field(default="AU",pattern=r"^(?:[A-Z]{2})?$")
    address: str = Field(default="",max_length=220)
    phone: str = Field(default="",max_length=40)
    website: str = Field(default="",max_length=240)
    locator: str = Field(default="",max_length=2000)


class PreviewInput(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    address: str = Field(min_length=3, max_length=220)
    postcode: str = Field(pattern=r"^[0-9]{4}$")
    phone: str = Field(default="",max_length=32)
    demo: bool = False


def preview_phone_key(value):
    if not re.fullmatch(r"[+0-9() .-]+",value):
        raise HTTPException(422,"Enter a valid Australian mobile or landline number.")
    number = discovery.phone(value)
    if not re.fullmatch(r"0[23478][0-9]{8}",number):
        raise HTTPException(422,"Enter a valid Australian mobile or landline number.")
    secret = os.getenv("ENGINE_PREVIEW_PHONE_SECRET")
    if not secret:
        raise HTTPException(503,"Live preview searches are currently unavailable.")
    return hmac.new(secret.encode(),number.encode(),hashlib.sha256).hexdigest()


class PreviewGrant(BaseModel):
    phone: str = Field(max_length=32)


@app.post("/api/preview-audit/grant",status_code=204)
def grant_preview(body: PreviewGrant,actor=Depends(session)):
    if actor[2] != "legacy-staff":
        raise HTTPException(403,"Owner access required.")
    identity = preview_phone_key(body.phone)
    track_usage(("preview",None,identity),"public preview grant","avoided")


@app.post("/api/preview-audit")
def preview_audit(body: PreviewInput):
    name, address = body.name.strip(), body.address.strip()
    if len(discovery.normalized(name)) < 2 or len(discovery.normalized(address)) < 3:
        raise HTTPException(422, "Enter a business name and street address.")
    search = PlaceSearch(name=name, address=address, postcode=body.postcode)
    timestamp = stamp()
    signals = []
    if body.demo:
        if not DEMO:
            raise HTTPException(404, "Example audit unavailable")
        location = {"name":"Harbour Appliance Co.","city":"Sydney","country":"AU","classification":"STOREFRONT","demo":True}
        fixture(location, True, timestamp)
        profile = {"name":location["name"],"address":"10 Example Street, Sydney NSW 2000"}
        source = "Fictional example"
    else:
        identity = preview_phone_key(body.phone)
        request = next(discovery.search_requests(search))
        mask = SEARCH_MASK + (",places.businessStatus,places.primaryTypeDisplayName,"
                              "places.regularOpeningHours,places.nationalPhoneNumber,places.websiteUri,places.location,places.photos")
        def lookup():
            with database() as connection:
                records = [json.loads(row[0]) for row in query(connection,"SELECT data FROM locations")]
            linked_ids = {record["placeId"] for record in records
                          if not record.get("demo") and not record.get("simulation")
                          and record.get("country") == search.country
                          and discovery.normalized(record.get("name","")) == discovery.normalized(search.name)
                          and discovery.IDENTIFIER.fullmatch(record.get("placeId") or "")}
            if len(linked_ids) == 1:
                place_id = next(iter(linked_ids))
                row = places_request("places/" + place_id, mask.replace("places.",""))
                return {"places":[row] if row.get("id") == place_id else []}
            return places_request("places:searchText", mask, request)
        try:
            data = tracked_places(("preview", None, identity), "public preview search",
                lookup)
        except HTTPException as error:
            if error.status_code == 429:
                raise
            LOGGER.warning("Public preview search unavailable (%d)",error.status_code)
            raise HTTPException(503, "Live preview searches are currently unavailable.") from None
        matches = {row["id"]: row for row in data.get("places", [])
                   if row.get("id") and not row.get("pureServiceAreaBusiness") and discovery.assess(row, search) == "exact"}
        if len(matches) != 1:
            return {"outcome":"no_reliable_match"}
        row = next(iter(matches.values()))
        profile = {"name":row["displayName"]["text"],"address":row.get("formattedAddress"),
                   "mapsUrl":row.get("googleMapsUri"),"attributions":row.get("attributions",[])}
        source = "Google Maps"
        signals = public_profile_checks(row)
        observed = {"name":profile["name"]}
        if profile["address"]:
            observed["address"] = profile["address"]
        if row.get("businessStatus"):
            observed["operatingStatus"] = row["businessStatus"]
        if row.get("primaryTypeDisplayName", {}).get("text"):
            observed["category"] = row["primaryTypeDisplayName"]["text"]
        location = {"country":"AU","classification":"INELIGIBLE_OR_REVIEW",
                    "confirmed":{"name":search.name},"observed":observed,"observedSource":source,"observedAt":timestamp}
    results = evaluate(location)
    findings = [{key:rule[key] for key in ("id","name","status","evidence","action")}
                for rule in sorted(results, key=result_priority) if rule["status"] in {"FAIL","REVIEW_REQUIRED"}][:5]
    return {"outcome":"complete","profile":profile,"source":source,"at":timestamp,
            "assessment":score(results),"findings":findings,"publicChecks":signals}


def public_profile_checks(row):
    checks = []
    def add(label, state, detail):
        checks.append({"label":label,"state":state,"detail":detail})

    phone = row.get("nationalPhoneNumber")
    if not phone:
        add("Public phone","Unavailable","Google did not return a phone number. Check the public listing and add the customer contact number if it is missing.")
    elif not re.fullmatch(r"(?:0[23478]\d{8}|13\d{4}|(?:1300|1800)\d{6})",discovery.phone(phone)) or not re.fullmatch(r"\+?[0-9 ().-]+",phone):
        add("Public phone","Review",f"{phone} has an unexpected Australian number format. Confirm the customer contact number.")
    else:
        add("Public phone","Found",phone)

    website = row.get("websiteUri")
    add("Website","Found" if website else "Unavailable",website or "Google did not return a website link. Add your official website if the listing is missing it.")
    pin = row.get("location") or {}
    has_pin = all(type(pin.get(axis)) in (int,float) and -bound <= pin[axis] <= bound
                  for axis,bound in (("latitude",90),("longitude",180)))
    add("Map pin","Found" if has_pin else "Unavailable",
        "A pin is published. Confirm that it leads to the customer entrance." if has_pin
        else "Google did not return coordinates. Check that the listing has a usable map pin and entrance directions.")
    add("Listing photos","Found" if row.get("photos") else "Unavailable",
        "Google returned photo references. Storefront match and photo age need a dated photo review." if row.get("photos")
        else "Google did not return photo references. Check whether the listing has a current storefront photo.")
    status = row.get("businessStatus")
    if status in {"CLOSED_TEMPORARILY","CLOSED_PERMANENTLY"}:
        add("Operating status","Review","Google shows this business as " + status.removeprefix("CLOSED_").lower() + " closed. Confirm that this is current.")

    hours = row.get("regularOpeningHours") or {}
    periods = hours.get("periods") or []
    days = ("Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday")
    def minute(point):
        day,hour,minute = (point[key] for key in ("day","hour","minute"))
        if not all(type(value) is int for value in (day,hour,minute)) or not (0 <= day < 7 and 0 <= hour < 24 and 0 <= minute < 60):
            raise ValueError("Invalid opening hours")
        return day * 1440 + hour * 60 + minute
    ranges = []
    problems = []
    for period in periods:
        try:
            start = minute(period["open"])
            if len(periods) == 1 and start == 0 and "close" not in period:
                continue  # Google represents continuously open businesses with this sentinel.
            end = minute(period["close"])
            if end < start and period["close"]["day"] != period["open"]["day"]:
                end += 10080
            day = days[start // 1440]
            if end <= start:
                problems.append(f"{day}: closing time is at or before opening. Check AM/PM or the overnight closing day.")
                continue
            if end - start < 30:
                problems.append(f"{day}: a trading period lasts only {end-start} minutes. Confirm that it is intentional.")
            ranges.append((start,end))
            if end > 10080:
                ranges.append((0,end-10080))
        except (KeyError,TypeError,ValueError):
            problems.append("A weekly period is incomplete or cannot be read. Compare it with the published schedule.")
    ordered = sorted(ranges)
    if any(right[0] < left[1] for left,right in zip(ordered,ordered[1:])):
        problems.append("Weekly trading periods overlap. Check for duplicate or conflicting entries.")
    descriptions = hours.get("weekdayDescriptions") or []
    if problems:
        add("Opening hours","Review"," ".join(dict.fromkeys(problems)))
    elif periods or descriptions:
        add("Opening hours","Found","Published schedule available. Compare it with your actual trading and holiday hours.")
    else:
        add("Opening hours","Unavailable","Google did not return regular hours. Check the listing and add your trading hours if they are missing.")
    if descriptions:
        checks[-1]["items"] = descriptions
    return checks

def places_request(path, mask, body=None):
    return google_json("https://places.googleapis.com/v1/" + path, "Google Places",
                       os.getenv("GOOGLE_PLACES_API_KEY"), body, mask)


def google_json(url, service, key, body, mask=None):
    from urllib.request import Request as URLRequest, HTTPRedirectHandler, build_opener
    from urllib.error import HTTPError, URLError
    if not key:
        raise HTTPException(503, f"{service} API key is not configured")
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    headers = {"X-Goog-Api-Key":key,"Content-Type":"application/json"}
    if mask:
        headers["X-Goog-FieldMask"] = mask
    req = URLRequest(url,data=json.dumps(body).encode() if body is not None else None,headers=headers)
    try:
        with build_opener(NoRedirect()).open(req, timeout=7) as response:
            return json.loads(response.read(2000000))
    except HTTPError as exc:
        reason = None
        with suppress(ValueError, TypeError, KeyError, AttributeError):
            payload = json.loads(exc.read(8192))
            reason = next((item["reason"] for item in payload["error"].get("details", [])
                           if item.get("domain") == "googleapis.com"
                           and re.fullmatch(r"[A-Z_]{3,80}", item.get("reason", ""))), None)
        detail = f"HTTP {exc.code}" + (f", {reason}" if reason else "")
        raise HTTPException(502, f"{service} request failed ({detail}). Check API access, billing and key restrictions.")
    except (URLError, TimeoutError, ValueError):
        raise HTTPException(502, f"{service} retrieval unavailable; retry later")

@app.post("/api/discovery/search")
def discover_places(body: PlaceSearch, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    return perform_discovery(body,actor)


def perform_discovery(body, actor):
    if len(discovery.normalized(body.name)) < 2:
        raise HTTPException(422, "Enter a business name")
    started = time.monotonic()
    direct = None
    if body.locator.strip():
        try:
            kind, target = discovery.link_target(body.locator.strip())
        except ValueError as exc:
            raise HTTPException(422,str(exc)) from None
        place_id = resolve_maps_url(target, actor) if kind == "url" else target
        details = tracked_places(actor,"place details",lambda:read_google_place(place_id))
        if details["profile"].get("id") != place_id:
            raise HTTPException(502,"Place Details did not return the resolved Place ID")
        rating = discovery.assess(details["profile"],body)
        results = [] if rating == "unrelated" else [{**details["profile"],"match":rating}]
        direct = {**details,"match":rating,"proof":prove_place(details["profile"],actor) if rating=="exact" else None} if results else None
    else:
        results = search_google_places(body, actor)
    if not direct and not any(item["match"] == "exact" for item in results) and time.monotonic()-started < 16 and not body.locator.strip() and body.country:
        try:
            fallback = autocomplete_place(body, actor)
        except HTTPException:
            fallback = None
        if fallback:
            direct = fallback
            results = [{**fallback["profile"],"match":fallback["match"]}]
    return {"places":results,"direct":direct,"source":"Google Maps",
            "elapsedMs":round((time.monotonic()-started)*1000),
            "outcome":"candidates" if results else "no_reliable_match"}


def resolve_maps_url(url, actor):
    def resolve():
        key = os.getenv("GOOGLE_MAPS_RESOLUTION_API_KEY") or os.getenv("GOOGLE_PLACES_API_KEY")
        payload = google_json("https://mapstools.googleapis.com/v1:resolveMapsUrls",
                              "Google Maps Resolution",key,{"urls":[url]})
        try:
            if "0" in payload.get("failedRequests",{}):
                raise HTTPException(422,"Google Resolution could not resolve this Maps link to one place")
            entities = payload["entities"]
            resource = entities[0]["place"] if len(entities)==1 else ""
            parent, _, place_id = resource.partition("/")
            if parent != "places" or not discovery.IDENTIFIER.fullmatch(place_id) or re.fullmatch(r"0x[0-9a-fA-F]+",place_id):
                raise ValueError
        except (KeyError,TypeError,ValueError,AttributeError,IndexError):
            raise HTTPException(502,"Google Resolution did not return a valid Place ID") from None
        return place_id
    return tracked_places(actor,"resolve Maps URL",resolve)


def maps_resolution_smoke(url, short_url=None):
    actor = ("staff",None,"acceptance-maps-resolution")
    base = {"city":"Auburn","state":"NSW","postcode":"2144","address":"3 Verona Street","country":"AU"}
    started = time.monotonic()
    try:
        result = discover_places(PlaceSearch(name="Smplee Packaging",phone="0469 311 789",locator=url,**base),actor)
        detail = result["direct"]
        if not detail or detail["match"]!="exact" or not detail["proof"]:
            LOGGER.warning("Maps resolution pilot Smplee Packaging: resolved details did not establish exact identity (%.2fs)",time.monotonic()-started)
            return
        smplee_id = detail["profile"]["id"]
        smplee_proof = detail["proof"]
        LOGGER.warning("Maps resolution pilot Smplee Packaging: PASS place ID %s; %dms total; %dms details",
                       smplee_id,result["elapsedMs"],detail["elapsedMs"])
        if short_url:
            short = discover_places(PlaceSearch(name="Smplee Packaging",phone="0469 311 789",locator=short_url,**base),actor)
            short_detail = short["direct"]
            LOGGER.warning("Maps resolution pilot Smplee Packaging short URL: same verified ID %s; %dms total",
                           bool(short_detail and short_detail["match"]=="exact" and short_detail["profile"]["id"]==smplee_id),short["elapsedMs"])
        other = PlaceSearch(name="Social Genius",website="socialgenius.com.au",**base)
        lookup_started = time.monotonic()
        matches = search_google_places(other,actor)
        candidates = [row for row in matches if row["match"]=="exact"]
        if len(candidates)!=1:
            LOGGER.warning("Maps resolution pilot Social Genius: exact candidate count %d",len(candidates))
            return
        result = discover_places(other.model_copy(update={"locator":candidates[0]["id"]}),actor)
        detail = result["direct"]
        if detail and detail["match"]=="exact" and detail["proof"]:
            social_id = detail["profile"]["id"]
            LOGGER.warning("Maps resolution pilot Social Genius: PASS place ID %s; %.2fs total; distinct IDs %s",
                           social_id,time.monotonic()-lookup_started,social_id!=smplee_id)
            if social_id!=smplee_id:
                for name,place_id,proof in (("Smplee Packaging",smplee_id,smplee_proof),
                                            ("Social Genius",social_id,detail["proof"])):
                    with database() as connection:
                        matches = [json.loads(row[0]) for row in query(connection,"SELECT data FROM locations")]
                    candidates = [row for row in matches if not row.get("demo") and not row.get("simulation")
                                  and discovery.normalized(row["name"])==discovery.normalized(name)
                                  and row["country"]=="AU"]
                    if len(candidates)!=1 or candidates[0].get("placeId") not in {None,"",place_id}:
                        LOGGER.warning("Maps resolution pilot %s: existing record link requires review",name)
                        continue
                    save_listing_link(candidates[0]["id"],PlaceLink(placeId=place_id,proof=proof),actor)
                    with database() as connection:
                        saved = get(connection,candidates[0]["id"],None)
                    LOGGER.warning("Maps resolution pilot %s: stored link verified %s",name,saved.get("placeId")==place_id)
        else:
            LOGGER.warning("Maps resolution pilot Social Genius: details identity mismatch")
    except HTTPException as exc:
        LOGGER.warning("Maps resolution pilot: %s (%.2fs)",exc.detail,time.monotonic()-started)


SEARCH_MASK = ("places.id,places.displayName,places.formattedAddress,places.addressComponents,"
               "places.googleMapsUri,places.attributions,places.pureServiceAreaBusiness")


def search_google_places(search, actor):
    matches = {}
    mask = SEARCH_MASK
    if search.phone:
        mask += ",places.nationalPhoneNumber"
    if search.website:
        mask += ",places.websiteUri"
    started = time.monotonic()
    for payload in discovery.search_requests(search):
        if time.monotonic()-started >= 15:
            break
        data = tracked_places(actor,"text search",lambda:places_request("places:searchText",mask,payload))
        for row in data.get("places",[]):
            rating = discovery.assess(row,search)
            if rating != "unrelated" and row.get("id"):
                matches[row["id"]] = {**row,"match":rating}
        if any(row["match"] == "exact" for row in matches.values()):
            break
    return sorted(matches.values(),key=lambda row:row["match"] != "exact")


def autocomplete_place(search, actor):
    request = {"input":" ".join(part for part in (search.name,search.address,search.city,search.state,search.postcode) if part),
               "includePureServiceAreaBusinesses":True}
    if search.country:
        request["includedRegionCodes"] = [search.country.lower()]
    result = tracked_places(actor,"autocomplete fallback",lambda:places_request(
        "places:autocomplete","suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat.mainText",request))
    matches = {row.get("placeId") for suggestion in result.get("suggestions",[])
               if (row := suggestion.get("placePrediction")) and
               discovery.normalized(row.get("structuredFormat",{}).get("mainText",{}).get("text","")) == discovery.normalized(search.name)}
    matches = {item for item in matches if isinstance(item,str) and discovery.IDENTIFIER.fullmatch(item)}
    if len(matches) != 1:
        return None
    place_id = next(iter(matches))
    detail = tracked_places(actor,"place details",lambda:read_google_place(place_id))
    rating = discovery.assess(detail["profile"],search)
    if rating == "unrelated":
        return None
    return {**detail,"match":rating,"proof":prove_place(detail["profile"],actor) if rating=="exact" else None}


def place_signature(actor, place_id, name, country, expires):
    secret = os.getenv("GOOGLE_PLACES_API_KEY")
    if not secret:
        raise HTTPException(503,"Google Places API key is not configured")
    data = json.dumps([actor[2],place_id,discovery.normalized(name),country.upper(),expires]).encode()
    return hmac.new(secret.encode(),b"engine-1-place-link:"+data,hashlib.sha256).hexdigest()


def prove_place(profile, actor):
    name = profile.get("displayName",{}).get("text","")
    country = next((c.get("shortText","") for c in profile.get("addressComponents",[]) if "country" in c.get("types",[])),"")
    if not name or not country:
        return None
    expires = int(time.time()) + 600
    return str(expires)+"."+place_signature(actor,profile["id"],name,country,expires)


def validate_place_proof(actor, place_id, name, country, proof):
    expiry, _, digest = (proof or "").partition(".")
    if not expiry.isascii() or not expiry.isdigit() or len(expiry) > 12 or int(expiry) < time.time():
        raise HTTPException(409,"Retrieve and confirm this Google listing before linking it")
    expected = place_signature(actor,place_id,name,country,int(expiry))
    if not hmac.compare_digest(digest,expected):
        raise HTTPException(409,"The listing identity differs from the business name or country")


@app.post("/api/discovery/verify/{place_id}")
def verify_discovery(place_id: str, body: PlaceSearch, actor=Depends(session)):
    result = discover_details(place_id,actor)
    return assess_discovery_detail(result,body)


def assess_discovery_detail(result, body):
    result["match"] = discovery.assess(result["profile"],body)
    if result["match"] != "exact":
        result["proof"] = None
    return result


@app.get("/api/discovery/places/{place_id}")
def discover_details(place_id: str, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    return discovery_details_for_actor(place_id,actor)


def discovery_details_for_actor(place_id,actor):
    if not discovery.IDENTIFIER.fullmatch(place_id):
        raise HTTPException(422, "Invalid place identifier")
    result = tracked_places(actor,"place details",lambda:read_google_place(place_id))
    return {**result,"proof":prove_place(result["profile"],actor)}


def read_google_place(place_id):
    start = time.monotonic()
    data = places_request("places/" + place_id,
        "id,displayName,formattedAddress,addressComponents,location,nationalPhoneNumber,websiteUri,regularOpeningHours,businessStatus,primaryTypeDisplayName,types,rating,userRatingCount,googleMapsUri,attributions,pureServiceAreaBusiness")
    return {"profile": data, "source": "Google Maps", "retrievedAt": stamp(),
            "elapsedMs": round((time.monotonic()-start)*1000)}


def places_smoke_check():
    actor = ("staff",None,"acceptance-discovery-smoke")
    address = "3 Verona Street"
    cases = [("Smplee Packaging",{"phone":"0469 311 789"}),("Social Genius",{"website":"socialgenius.com.au"})]
    if os.getenv("ENGINE_DISCOVERY_PILOT_TEST") != "1":
        return
    identifiers = set()
    for name, hints in cases:
        for mode in ("name only","full address"):
            started = time.monotonic()
            try:
                search = PlaceSearch(name=name,**({} if mode=="name only" else dict(city="Auburn",state="NSW",postcode="2144",address=address)))
                rows = search_google_places(search,actor)
                street = PlaceSearch(name=name,city="Auburn",state="NSW",postcode="2144",address=address)
                selected = next((row for row in rows if discovery.assess(row,street)=="exact"),None)
                if not selected:
                    if mode == "name only":
                        LOGGER.warning("Discovery pilot %s %s: no exact address match (%d eligible candidates, %.2fs)",name,mode,len(rows),time.monotonic()-started)
                        continue
                    assisted = PlaceSearch(**street.model_dump(exclude=set(hints)),**hints)
                    assisted_rows = search_google_places(assisted,actor)
                    selected = next((row for row in assisted_rows if row["match"]=="exact"),None)
                    if not selected:
                        result = autocomplete_place(street,actor)
                        if not result:
                            LOGGER.warning("Discovery pilot %s %s: no exact address match after identity and Autocomplete fallback (%d eligible candidates, %.2fs)",
                                           name,mode,len(rows)+len(assisted_rows),time.monotonic()-started)
                            continue
                    else:
                        result = tracked_places(actor,"place details",lambda:read_google_place(selected["id"]))
                else:
                    result = tracked_places(actor,"place details",lambda:read_google_place(selected["id"]))
                valid = discovery.assess(result["profile"],PlaceSearch(**street.model_dump(exclude=set(hints)),**hints))=="exact"
                elapsed = time.monotonic()-started
                if valid and mode=="full address":
                    identifiers.add(result["profile"]["id"])
                LOGGER.warning("Discovery pilot %s %s: %s, exact identity and details check; %.2fs total, %.2fs direct ID",
                    name,mode,("PASS" if elapsed<30 else "TIME LIMIT EXCEEDED") if valid else "DETAILS MISMATCH",elapsed,result["elapsedMs"]/1000)
            except HTTPException as exc:
                LOGGER.warning("Discovery pilot %s %s: %s (%.2fs)",name,mode,exc.detail,time.monotonic()-started)
    LOGGER.warning("Discovery pilot distinct IDs verified: %s",len(identifiers)==2)


class WebsiteMonitoringInput(BaseModel):
    enabled: bool


def eligible_website(location):
    url = location.get("confirmed", {}).get("website")
    if location.get("demo") or location.get("simulation") or not url:
        raise HTTPException(422, "Save a confirmed public business website first")
    try:
        endpoint(url)
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(422, "Save a valid public HTTP or HTTPS website on its standard port")
    return url


def update_website_check(location_id, snapshot, automatic=False):
    if snapshot.get("qualification",{}).get("category") == 4:
        raise HTTPException(409,"Reassess the prospect before checking its website")
    url = eligible_website(snapshot)
    state = inspect_website(url)
    state.update(checkedAt=stamp(), requestedWebsite=url)
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        if location.get("qualification",{}).get("category") == 4:
            raise HTTPException(409,"Reassess the prospect before checking its website")
        if eligible_website(location) != url:
            raise HTTPException(409, "The business website changed during the check")
        schedule = location.get("websiteMonitoring", {})
        if automatic and (not schedule.get("enabled")
                          or schedule.get("nextAt") != snapshot["websiteMonitoring"].get("nextAt")):
            raise HTTPException(409, "The website monitoring schedule changed")
        location["websiteCheck"] = state
        if schedule.get("enabled"):
            schedule["nextAt"] = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=7)).isoformat()
        if location.get("fullAssessment") and not location.get("pilot") and not eligibility.blocked(location):
            run(location, "verification", codes=["D04", "D05"])
        save(connection, location)
    return state


@app.post("/api/locations/{location_id}/website-check")
def check_website(location_id: str, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    return update_website_check(location_id, location_detail(location_id, actor))


@app.put("/api/locations/{location_id}/website-monitoring")
def configure_website_monitoring(location_id: str, body: WebsiteMonitoringInput, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        if body.enabled:
            eligible_website(location)
        schedule = location.get("websiteMonitoring", {})
        if schedule.get("enabled") != body.enabled:
            schedule = {"enabled": body.enabled, "nextAt": stamp() if body.enabled else None}
            location["websiteMonitoring"] = schedule
            save(connection, location)
    return schedule


class PlaceLink(BaseModel):
    proof: str = Field(default="",max_length=100)
    placeId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,300}$")


@app.put("/api/locations/{location_id}/place")
def link_place(location_id: str, body: PlaceLink, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    # Check the selected identifier with Google and persist only the identifier.
    return save_listing_link(location_id,body,actor)


def save_listing_link(location_id,body,actor):
    with database() as connection:
        location = get(connection, location_id, actor[1], edit=True)
        enforce(actor, location)
        if location.get("qualification",{}).get("category") == 4:
            raise HTTPException(409,"Reassess the prospect before changing its listing link")
        validate_place_proof(actor,body.placeId,location["name"],location["country"],body.proof)
        location["placeId"] = body.placeId
        save(connection, location)
    return {"placeId": body.placeId}


def guided_location(location_id,actor):
    if actor[0] == "demo":
        raise HTTPException(403,"Live discovery is available with a genuine business account")
    with database() as connection:
        location=get(connection,location_id,actor[1])
    enforce(actor,location)
    if location.get("qualification",{}).get("category")==4:
        raise HTTPException(409,"Request reassessment before searching Google")
    return location


def guided_criteria(location, body):
    if discovery.normalized(body.name)!=discovery.normalized(location["name"]):
        raise HTTPException(422,"Search using the name on the selected business record")
    return body.model_copy(update={"country":location["country"]})


@app.post("/api/locations/{location_id}/guided-discovery")
def guided_discovery(location_id: str, body: PlaceSearch, actor=Depends(session)):
    location=guided_location(location_id,actor)
    return perform_discovery(guided_criteria(location,body),actor)


@app.post("/api/locations/{location_id}/guided-discovery/{place_id}")
def guided_verify(location_id: str, place_id: str, body: PlaceSearch, actor=Depends(session)):
    location=guided_location(location_id,actor)
    criteria=guided_criteria(location,body)
    return assess_discovery_detail(discovery_details_for_actor(place_id,actor),criteria)


@app.put("/api/locations/{location_id}/guided-discovery")
def guided_link(location_id: str, body: PlaceLink, actor=Depends(session)):
    guided_location(location_id,actor)
    return save_listing_link(location_id,body,actor)


@app.get("/api/locations/{location_id}/place")
def linked_place(location_id: str, actor=Depends(session)):
    location = location_detail(location_id, actor)
    if location.get("qualification",{}).get("category") == 4:
        raise HTTPException(409,"Reassess the prospect before retrieving Google information")
    if not location.get("placeId"):
        raise HTTPException(404, "Link the business listing from Client connection first")
    return tracked_places(actor,"linked details",lambda:read_google_place(location["placeId"]),location_id)


class CompetitorQuery(BaseModel):
    category: str = Field(min_length=2, max_length=120)
    area: str = Field(min_length=2, max_length=120)


@app.post("/api/locations/{location_id}/competitors")
def competitors(location_id: str, body: CompetitorQuery, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    location = location_detail(location_id, actor)
    # Adapted from the original D1 local competitor lookup. Use the requested
    # market and Places Text Search instead of defaulting all clients to Sydney.
    if min(len(body.category.strip()), len(body.area.strip())) < 2:
        raise HTTPException(422, "Enter a category and search area")
    if eligibility.blocked(location):
        raise HTTPException(409,"Complete qualification before competitor discovery")
    phrase = f"{body.category.strip()} in {body.area.strip()}, {location['country']}"
    data = tracked_places(actor,"competitor search",lambda:places_request("places:searchText",
        "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,"
        "places.rating,places.userRatingCount,places.websiteUri,places.attributions",
        {"textQuery": phrase, "regionCode": location["country"], "pageSize": 10,
         "includePureServiceAreaBusinesses": True}),location_id)
    rows = [place for place in data.get("places", []) if place["id"] != location.get("placeId")
            and (location.get("placeId") or normalize("name", place.get("displayName", {}).get("text"))
                 != normalize("name", location["name"]))]
    return {"query": phrase, "places": rows, "retrievedAt": stamp()}


@app.get("/api/health")
def health():
    with database() as connection:
        query(connection, "SELECT 1").fetchone()
    return {"status": "ready", "demo": DEMO, "mapsEmbedKey": os.getenv("ENGINE_MAPS_EMBED_KEY", ""), "schedulerLastSuccessfulTick": LAST_SCHEDULE_TICK}


@app.get("/api/session")
def current_session(actor=Depends(session)):
    return {"role": "client" if actor[1] else "staff", "demo": actor[0] == "demo", "canIssueAccess": actor[2] == "legacy-staff"}


@app.get("/api/locations")
def locations(actor=Depends(session)):
    with database() as connection:
        rows = query(connection, "SELECT data FROM locations WHERE tenant = ?", actor[1]) if actor[1] else query(connection, "SELECT data FROM locations")
        data = [json.loads(row[0]) for row in rows]
    return [{**(client_view(row) if actor[1] else {**row, "qualificationHistory":None, "qualification": {"category":qualification_view(row,actor)["category"], "legacy":not bool(row.get("qualification") or row.get("demo"))}}), "fullAssessment": (None if not row.get("fullAssessment") else {k:v for k,v in row["fullAssessment"].items() if k != "results"}), "audits": [{key: value for key, value in audit.items() if key != "results"} for audit in row["audits"][:1]]}
            for row in data if row.get("demo", False) == (actor[0] == "demo")]


class LocationInput(BaseModel):
    placeProof: str = Field(default="",max_length=100)
    name: str = Field(min_length=1, max_length=200)
    city: str = Field(min_length=1, max_length=100)
    country: str = Field(pattern="^[A-Z]{2}$")
    timezone: str = Field(max_length=100)
    industry: str = Field(min_length=1, max_length=100)
    classification: str
    client: str | None = None
    placeId: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{1,300}$")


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
    if body.placeId:
        validate_place_proof(actor,body.placeId,body.name,body.country,body.placeProof)
    tenant = body.client or secrets.token_hex(10)
    location = {**body.model_dump(exclude_none=True,exclude={"placeProof"}), "client": tenant, "id": secrets.token_hex(10),
                "audits": [], "corrections": {}, "confirmed": {"name": body.name},
                "qualification":{"category":3,"reason":"Qualification pending","needed":["genuine","leadOnly","customersVisit","visitsCustomers","premises"]}}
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
    return client_view(location) if actor[1] else location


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
    classification: str | None = None
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(default="", max_length=100)
    website: str = Field(default="", max_length=500)
    hours: str | dict = ""
    address: str = Field(default="", max_length=500)
    latitude: float | None = Field(default=None, ge=-85, le=85)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def coordinate_pair(self):
        if isinstance(self.hours, str) and len(self.hours) > 500:
            raise ValueError("Opening hours must be 500 characters or fewer")
        if isinstance(self.hours, dict):
            try:
                valid = schedule_valid(self.hours)
            except (TypeError, ValueError):
                valid = False
            if not valid:
                raise ValueError("Invalid weekly opening intervals")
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
        if body.classification is not None:
            if not location.get("pilot") or actor[0] != "staff" or body.classification not in MODES:
                raise HTTPException(403, "Pilot classification requires staff access")
            location["classification"] = body.classification
        if location["classification"] not in {"STOREFRONT", "HYBRID"} and (
            body.address or body.latitude is not None
        ):
            raise HTTPException(422, "Only locations open to customers may save a public address or pin")
        previous = location["confirmed"]
        new = body.model_dump(exclude_defaults=True, exclude={"classification"})
        for code, task in location["corrections"].items():
            field = RULES[code]["field"]
            if field == "coordinates":
                candidate = confirmed_fields({"confirmed": new}).get(field)
            else:
                candidate = new.get(field, previous.get(field)) if field not in {"phone","website","hours","address"} else new.get(field)
            if field and task.get("proposed") != candidate and (field in new or field in {"phone","website","hours","address","coordinates"}):
                task.update(proposed=candidate, version=task["version"] + 1, state="AWAITING_APPROVAL")
        location["confirmed"] = {**previous, **new}
        registered = location.get("profileEvidence", {}).get("confirmed", {})
        for field in ("name", "phone", "website", "hours", "address", "coordinates"):
            registered.pop(field, None)
        location["confirmed"].pop("coordinates", None)
        for key in ("phone","website","hours","address","latitude","longitude"):
            if key not in new:
                location["confirmed"].pop(key, None)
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


class ApplicabilityInput(BaseModel):
    applies: bool
    reference: str = Field(min_length=5, max_length=1000)


@app.put("/api/locations/{location_id}/applicability/{code}")
def set_applicability(location_id: str, code: str, body: ApplicabilityInput, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    if code not in OPTIONAL or len(body.reference.strip()) < 5:
        raise HTTPException(422, "This rule requires evaluation or a valid applicability reference")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        excluded = location.setdefault("excluded", {})
        if body.applies:
            excluded.pop(code, None)
        else:
            excluded[code] = {"reference":body.reference.strip(),"recordedAt":stamp()}
        if location.get("fullAssessment") and not location.get("pilot") and not eligibility.blocked(location):
            run(location, "verification", codes=[code])
        save(connection, location)
    return {"status":"saved"}


class AuditInput(BaseModel):
    kind: str
    exception: str | None = None


@app.post("/api/locations/{location_id}/audits")
def audit_location(location_id: str, body: AuditInput, actor=Depends(session)):
    if actor[1]:
        raise HTTPException(403, "Staff access required")
    if body.kind not in {"onboarding", "quarterly", "exception", "reassessment"} or (
        (body.kind == "exception") != bool(body.exception) or body.exception and body.exception not in EXCEPTIONS
    ):
        raise HTTPException(422, "Invalid audit trigger")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        if eligibility.blocked(location):
            raise HTTPException(409, "Complete business qualification before running a full audit")
        if location.get("pilot"):
            raise HTTPException(409, "Run the read-only Google pilot from Client Connection")
        if location.get("demo"):
            copy = dict(location, audits=[], corrections={})
            return run(copy, body.kind, body.exception)
        if body.kind == "onboarding" and location.get("next") and location.get("fullAssessment", {}).get("coverage") == 100 and not location.get("fullAssessment", {}).get("critical"):
            raise HTTPException(409, "Onboarding audit already completed")
        if body.kind == "reassessment" and not location.get("fullAssessment"):
            raise HTTPException(409, "Run the onboarding assessment first")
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
                                "actor": actor[2], "approvedValue": task["proposed"] if body.decision == "approve" else None})
        if not location.get("demo"):
            save(connection, location)
    return task


class IdentityInput(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    role: str
    tenant: str | None = None


@app.post("/api/identities", status_code=201)
def create_identity(body: IdentityInput, actor=Depends(session)):
    if actor[0] != "staff" or actor[1] or actor[2] != "legacy-staff":
        raise HTTPException(403, "Identity administrator required")
    if body.role not in {"staff","client"} or (body.role == "client") != bool(body.tenant):
        raise HTTPException(422, "A client identity requires a tenant")
    token = secrets.token_urlsafe(32)
    identity = secrets.token_hex(16)
    with database() as connection:
        if body.tenant:
            row = query(connection, "SELECT data FROM locations WHERE tenant = ?", body.tenant).fetchone()
            if not row or json.loads(row[0]).get("demo"):
                raise HTTPException(404, "Tenant unavailable")
        query(connection, "INSERT INTO identities VALUES (?,?,?,?,?,?)", identity, body.name, body.role,
              body.tenant, hashlib.sha256(token.encode()).hexdigest(),
              (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=30)).isoformat())
    return {"id":identity,"token":token}


@app.delete("/api/identities/{identity_id}", status_code=204)
def revoke_identity(identity_id: str, actor=Depends(session)):
    if actor[0] != "staff" or actor[2] != "legacy-staff":
        raise HTTPException(403, "Identity administrator required")
    with database() as connection:
        query(connection, "DELETE FROM identities WHERE id = ?", identity_id)


@app.post("/api/simulations", status_code=201)
def create_simulation(actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    identity = secrets.token_hex(16)
    identifier = secrets.token_hex(12)
    token = secrets.token_urlsafe(32)
    expires = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)
    location = dict(id=identifier, client=identifier, name="Harbour Appliance Co. (simulation)",
                    city="Sydney", country="AU", timezone="Australia/Sydney",
                    classification="STOREFRONT", industry="Appliances", simulation=True,
                    deleteAfter=expires.isoformat(), audits=[], corrections={})
    fixture(location, True, stamp())
    run(location, "onboarding")
    with database() as connection:
        query(connection, "INSERT INTO locations VALUES (?,?,?)", identifier, identifier, json.dumps(location))
        query(connection, "INSERT INTO identities VALUES (?,?,?,?,?,?)", identity, "Synthetic approver", "client",
              identifier, hashlib.sha256(token.encode()).hexdigest(), expires.isoformat())
    return {"id":identifier, "clientToken":token}


class EvidenceInput(BaseModel):
    rule: str
    value: object
    reference: str = Field(min_length=5, max_length=500)


@app.put("/api/locations/{location_id}/evidence")
def record_evidence(location_id: str, body: EvidenceInput, actor=Depends(session)):
    if actor[1] or actor[0] == "demo":
        raise HTTPException(403, "Staff access required")
    if body.rule not in CHECKS or len(json.dumps(body.value)) > 10000:
        raise HTTPException(422, "Unknown evidence field or oversized value")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        source, key, *_ = CHECKS[body.rule]
        location.setdefault("evidence", {}).setdefault(source, {})[key] = {
            "value":body.value,"source":source,"reference":body.reference,"recordedAt":stamp(),
        }
        result = evaluate(location, [body.rule])[0]
        if result["missing"] and result["missing"][0].startswith("valid "):
            raise HTTPException(422, "Evidence format is invalid")
        save(connection, location)
    return result


@app.post("/api/locations/{location_id}/corrections/{code}/simulate")
def simulate(location_id: str, code: str, body: Decision, actor=Depends(session)):
    if actor[1] or actor[0] == "demo":
        raise HTTPException(403, "Staff access required")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        if not location.get("simulation"):
            raise HTTPException(409, "Simulation is available only for isolated synthetic records")
        task = location["corrections"].get(code)
        if not task or task["version"] != body.version:
            raise HTTPException(409, "Correction version is no longer current")
        if task["state"] == "VERIFIED":
            return task
        field = RULES[code]["field"]
        if task["state"] != "APPROVED" or not field or task["proposed"] is None:
            raise HTTPException(409, "A current approved and supported proposal is required")
        if location["observed"].get(field) != task["current"]:
            raise HTTPException(409, "Observed value changed since approval")
        for state in ("SUBMITTED","SIMULATED_RESULT"):
            task["history"].append({"state":state,"at":stamp(),"version":body.version})
        location["observed"][field] = task["proposed"]
        location["observedAt"] = stamp()
        mirrored = {"hours":"weeklyIntervals", "description":"description"}.get(field)
        if mirrored:
            item = location["evidence"]["profile"][mirrored]
            item.update(value=task["proposed"], recordedAt=location["observedAt"])
        record = run(location, "verification", codes=dependent_rules(code, field), preserve_correction=code)
        state = "VERIFIED" if record["results"][0]["status"] == "PASS" else "VERIFICATION_FAILED"
        task["state"] = state
        task["history"].append({"state":state,"at":stamp(),"version":body.version,"auditId":record["id"]})
        location["corrections"][code] = task
        for result in record["results"][1:]:
            check = location["corrections"].get(result["id"])
            if check and result["status"] == "PASS":
                check["state"] = "RESOLVED_BY_RECHECK"
        save(connection, location)
        return task


def dependent_rules(code, field):
    related = {
        "name": ["A03", "H01"], "phone": ["H03"], "address": ["D06", "H02"],
        "category": ["E03", "E04"], "secondaryCategories": ["E03", "E04"],
        "hours": ["C02"], "description": ["F01", "F02", "F03"],
        "services": ["F07"], "products": ["F07"], "website": ["D04", "D05", "D06"],
    }
    return [code, *(rule for rule in related.get(field, []) if rule != code)]


class ProfileEvidence(BaseModel):
    field: str
    value: object
    reference: str = Field(min_length=5, max_length=1000)
    side: str


def validate_profile_value(field, value):
    if field in {"eligibility", "addressPublic"}:
        return type(value) is bool
    if field == "coordinates":
        return (isinstance(value, list) and len(value) == 2
                and all(type(part) in {int, float} and -limit <= part <= limit
                        for part, limit in zip(value, (85, 180))))
    if field == "hours":
        try:
            return schedule_valid(value)
        except (TypeError, ValueError):
            return False
    if field in {"specialHours", "seasonalHours", "moreHours"}:
        return isinstance(value, dict)
    if field in {"name", "phone", "website", "address", "operatingStatus", "category", "description"}:
        return isinstance(value, str) and (bool(value.strip()) or field == "description")
    return isinstance(value, list) and all(isinstance(item, str) and item.strip() for item in value)


@app.put("/api/locations/{location_id}/profile-evidence")
def save_profile_evidence(location_id: str, body: ProfileEvidence, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    fields = {rule["field"] for rule in RULES.values()} - {None} | {"eligibility"}
    if (body.field not in fields or body.side not in {"confirmed", "observed"}
            or len(json.dumps(body.value)) > 10000 or len(body.reference.strip()) < 5
            or not validate_profile_value(body.field, body.value)):
        raise HTTPException(422, "Supply a supported field, correctly formatted value and evidence reference")
    if body.field in {"eligibility", "addressPublic"} and body.side != "observed":
        raise HTTPException(422, "Record this field as an observation")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        if body.field in {"address", "coordinates"} and location["classification"] == "SERVICE_AREA":
            raise HTTPException(422, "Service-area locations cannot save a public address or pin")
        store_profile_value(location, body.side, body.field, body.value, body.reference)
        save(connection, location)
    return {"status": "saved"}


def store_profile_value(location, side, field, value, reference):
    source = "staff observation" if side == "observed" else "business-supplied evidence"
    entry = {"source": source, "reference": reference.strip(), "recordedAt": stamp()}
    location.setdefault("profileEvidence", {}).setdefault(side, {})[field] = entry
    if field == "eligibility":
        location[field] = value
        return
    profile = location.setdefault(side, {})
    if side == "observed" and field == "website" and profile.get(field) != value:
        location.get("evidence", {}).pop("website", None)
        for dependent in ("D04", "D06", "H01", "H02", "H03"):
            location.get("reviews", {}).pop(dependent, None)
    profile[field] = value
    if field == "coordinates" and side == "confirmed":
        location["confirmed"].update(latitude=value[0], longitude=value[1])
    if side == "observed" and field in {"hours", "description"}:
        key = "weeklyIntervals" if field == "hours" else "description"
        location.setdefault("evidence", {}).setdefault("profile", {})[key] = {**entry, "value": value}


class CorrectionObservation(BaseModel):
    version: int
    value: object
    reference: str = Field(min_length=5, max_length=1000)


@app.post("/api/locations/{location_id}/corrections/{code}/reassess")
def reassess_correction(location_id: str, code: str, body: CorrectionObservation, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403, "Staff access required")
    if len(json.dumps(body.value)) > 10000 or len(body.reference.strip()) < 5:
        raise HTTPException(422, "Supply a valid observation and evidence reference")
    with database() as connection:
        location = get(connection, location_id, None, edit=True)
        enforce(actor, location)
        task = location["corrections"].get(code)
        field = RULES.get(code, {}).get("field")
        if eligibility.blocked(location) or location.get("pilot") or location.get("simulation") or not field or not task or task["version"] != body.version:
            raise HTTPException(409, "This correction cannot be reassessed through this workflow")
        if task["state"] == "VERIFIED":
            return task
        if task["state"] not in {"APPROVED", "VERIFICATION_FAILED"}:
            raise HTTPException(409, "A current approved correction is required")
        if type(body.value) is not type(task["proposed"]):
            raise HTTPException(422, "Use the same value format as the approved correction")
        captured = stamp()
        if not validate_profile_value(field, body.value) and not (
                field == "hours" and isinstance(body.value, str) and body.value.strip()):
            raise HTTPException(422, "Invalid observed value")
        store_profile_value(location, "observed", field, body.value, body.reference)
        location.get("reviews", {}).pop(code, None)
        record = run(location, "verification", codes=dependent_rules(code, field), preserve_correction=code)
        result = record["results"][0]
        verified = result["status"] == "PASS" and normalize(field, body.value, location["country"]) == normalize(field, task["proposed"], location["country"])
        task["state"] = "VERIFIED" if verified else "VERIFICATION_FAILED"
        task["history"].append({"state": task["state"], "at": captured, "version": body.version,
                                "actor": actor[2], "auditId": record["id"], "reference": body.reference})
        location["corrections"][code] = task
        save(connection, location)
    return task


@app.get("/api/locations/{location_id}/intelligence")
def business_intelligence(location_id: str, actor=Depends(session)):
    location = location_detail(location_id, actor)
    assessment = location.get("fullAssessment")
    return {
        "schemaVersion": 1,
        "locationId": location_id,
        "business": {key: location[key] for key in ("name", "city", "country", "industry", "classification")},
        "assessment": assessment,
        "nextAudit": location.get("next"),
        "websiteCheck": location.get("websiteCheck"),
        "openMonitoringEvents": [event for event in location.get("monitoringEvents", []) if not event.get("resolvedAt")],
    }


@app.get("/api/locations/{location_id}/requests/{code}")
def request_draft(location_id: str, code: str, actor=Depends(session)):
    location = location_detail(location_id, actor)
    if code not in RULES:
        raise HTTPException(404, "Unknown check")
    result = evaluate(location, [code])[0]
    if not result["missing"]:
        raise HTTPException(409, "This check has no missing inputs")
    return {"delivery":"draft","message":f"Could you provide {', '.join(result['missing'])} for {location['name']}? This will help us check {result['name'].lower()}."}


@app.get("/api/locations/{location_id}/report.pdf")
def report(location_id: str, actor=Depends(session)):
    location = location_detail(location_id, actor)
    buffer = io.BytesIO()
    document = canvas.Canvas(buffer)
    title = "Demonstration report" if location.get("demo") else "Profile Health Report"
    document.setTitle(title)
    assessment = location.get("fullAssessment") or {}
    lines = [title, "Social Genius | Engine 1", location["name"], location["city"],
             f"Next audit: {location.get('next', 'Unscheduled')}", "",
             f"Readiness: {assessment.get('readiness', 'Awaiting assessment')}",
             f"Coverage: {assessment.get('coverage', 'Unavailable')}", ""]
    if not location.get("demo"):
        with database() as connection:
            source = get(connection, location_id, actor[1])
        decision = qualification_view(source, actor)
        heading = decision.get("title") if actor[1] else f"Qualification category {decision['category']}"
        lines.extend([heading, decision.get("reason") or "Awaiting review", ""])
    for result in sorted(assessment.get("results", []), key=result_priority):
        lines.extend([f"{result['id']} {result['name']} — {result['status']}", result["evidence"]])
        if result.get("action"):
            lines.append(result["action"])
        for source in result.get("sources", []):
            lines.append(" | ".join(str(source[key]) for key in ("source", "reference", "recordedAt") if source.get(key)))
        lines.append("")
    events = [event for event in location.get("monitoringEvents", []) if not event.get("resolvedAt")]
    if events:
        lines.extend(["Open monitoring alerts", *(
            f"{event['at'][:10]}  {event['ruleId']}  {event['name']}  |  {event['status']}" for event in events
        ), ""])
    lines.extend(["Audit history", *(
        f"{audit['at'][:10]}  {audit['kind']}  |  Health {audit['health']}  |  Coverage {audit['coverage']}"
        for audit in location["audits"][:25]
    )])
    text = document.beginText(48, 780)
    for line in lines:
        for part in textwrap.wrap(line, 85) or [""]:
            if text.getY() < 52:
                document.drawText(text)
                document.showPage()
                text = document.beginText(48, 780)
            text.textLine(part)
    document.drawText(text)
    document.save()
    return Response(buffer.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": 'attachment; filename="profile-health.pdf"'})


def usage_limit():
    return int(os.getenv("ENGINE_PLACES_DAILY_LIMIT","100"))


def track_usage(actor, operation, status, elapsed=0, location_id=None):
    with database() as connection:
        query(connection,"INSERT INTO place_usage VALUES (?,?,?,?,?,?,?)",secrets.token_hex(12),
              actor[2],location_id,operation,status,stamp(),elapsed)


def tracked_places(actor, operation, call, location_id=None):
    start = time.monotonic()
    with database() as connection:
        if DATABASE_URL:
            query(connection,"SELECT pg_advisory_xact_lock(240148)")
        else:
            connection.execute("BEGIN IMMEDIATE")
        if operation == "public preview search":
            allowance = os.getenv("ENGINE_PUBLIC_PREVIEW_REQUESTS", "0")
            allowance = int(allowance) if re.fullmatch(r"[0-9]{1,5}", allowance) else 0
            used = query(connection,"SELECT COUNT(*) FROM place_usage WHERE operation = ?",operation).fetchone()[0]
            if used >= allowance:
                raise HTTPException(503, "Live preview searches are currently unavailable.")
            attempts = query(connection,"SELECT COUNT(*) FROM place_usage WHERE operation = ? AND actor = ?",operation,actor[2]).fetchone()[0]
            grants = query(connection,"SELECT COUNT(*) FROM place_usage WHERE operation = ? AND actor = ?","public preview grant",actor[2]).fetchone()[0]
            if attempts >= 2 + grants:
                raise HTTPException(429,"This phone number has used its free attempts. Contact Social Genius for another attempt.")
        date = stamp()[:10]
        count = query(connection,"SELECT COUNT(*) FROM place_usage WHERE at >= ? AND status <> 'avoided'",date).fetchone()[0]
        if count >= usage_limit():
            raise HTTPException(429,"Daily Google retrieval limit reached")
        event = secrets.token_hex(12)
        query(connection,"INSERT INTO place_usage VALUES (?,?,?,?,?,?,?)",event,actor[2],location_id,operation,"pending",stamp(),0)
    status = "failed"
    try:
        result = call()
        status = "success"
        return result
    finally:
        with database() as connection:
            query(connection,"UPDATE place_usage SET status = ?, elapsed_ms = ? WHERE id = ?",
                  status,round((time.monotonic()-start)*1000),event)


@app.post("/api/qualification/usage/avoided",status_code=204)
def record_avoided(actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403,"Staff access required")
    track_usage(actor,"reused selected result","avoided")


@app.get("/api/qualification/usage")
def usage_view(actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403,"Staff access required")
    with database() as connection:
        rows = list(query(connection,"SELECT location_id, operation, status, at FROM place_usage WHERE at >= ? AND operation <> ?",stamp()[:10],"public preview grant"))
    success = sum(row[2]=="success" for row in rows)
    failed = sum(row[2]=="failed" for row in rows)
    avoided = sum(row[2]=="avoided" for row in rows)
    price = os.getenv("ENGINE_PLACES_ESTIMATE_USD")
    counts = {}
    for location_id,operation,status,_ in rows:
        key = (location_id or "Unlinked discovery",operation)
        counts[key] = counts.get(key,0)+1
    return {"success":success,"failed":failed,"avoided":avoided,"requests":len(rows)-avoided,"limit":usage_limit(),
            "estimate":(len(rows)-avoided)*float(price) if price else None,
            "last":max((row[3] for row in rows if row[2]=="success"),default=None),
            "breakdown":[{"location":k[0],"operation":k[1],"count":v} for k,v in counts.items()]}


def client_view(location):
    public = {key:value for key,value in location.items() if key not in {"qualification","qualificationHistory"}}
    def clean(assessment):
        return {**assessment, "results":[({**row,"sources":[]} if row["id"]=="A01" else row)
                                        for row in assessment.get("results", [])]}
    if public.get("fullAssessment"):
        public["fullAssessment"] = clean(public["fullAssessment"])
    public["audits"] = [clean(audit) for audit in public.get("audits",[])]
    return public


def qualification_view(location, actor):
    demo_facts = {
        "demo-1":{"genuine":True,"leadOnly":False,"customersVisit":True,"visitsCustomers":False,"premises":"commercial","staffed":True,"signage":True},
        "demo-2":{"genuine":True,"leadOnly":False,"customersVisit":False,"visitsCustomers":True,"premises":"home","publicAddress":True},
        "demo-10":{"genuine":True,"leadOnly":False,"customersVisit":False,"visitsCustomers":False,"premises":"online","exception":False},
    }
    sample = eligibility.assess({k:{"value":v} for k,v in demo_facts.get(location["id"],{}).items()}) if location.get("demo") else None
    q = location.get("qualification") or sample or {"legacy":bool(location.get("audits")), **eligibility.assess({})}
    q = {**q}
    if q["category"]==3 and "needed" not in q:
        q["needed"] = eligibility.assess(q.get("evidence",{}))["needed"]
    history = location.get("qualificationHistory", [])
    if not actor[1]:
        return {**q, "history":history, "policy":eligibility.POLICY}
    labels = {1:"Your business qualifies",2:"Your business qualifies. We can help.",
              3:"We need a little more information",4:"This service is not suitable at present"}
    return {"title":labels[q["category"]], "reason":q.get("reason"),
            "needed":q.get("needed") or [], "fix":q.get("fix"), "model":q.get("model"),
            "requests":q.get("requests", []), "updatedAt":q.get("updatedAt"),
            "clientEvidence":{key:item for key,item in q.get("evidence",{}).items()
                              if item.get("source") == "client"},
            "case": {key:value for key,value in q.get("case",{}).items()
                     if key in {"state","proposal","verification","version"}},
            "history":[{"at":item["at"],"title":labels[item["category"]]} for item in history]}


class QualificationInput(BaseModel):
    answers: dict[str, bool | str] = Field(default_factory=dict, max_length=12)
    reference: str = Field(min_length=5,max_length=800)
    confirmDecline: bool = False
    risk: str = "Medium"


@app.get("/api/locations/{location_id}/qualification")
def get_qualification(location_id: str, actor=Depends(session)):
    with database() as connection:
        location = get(connection, location_id, actor[1])
    enforce(actor, location)
    return qualification_view(location, actor)


@app.put("/api/locations/{location_id}/qualification")
def assess_qualification(location_id: str, body: QualificationInput, actor=Depends(session)):
    if actor[0] == "demo":
        raise HTTPException(403,"Demo qualifications are read-only")
    if body.risk not in {"Low","Medium","High","Critical"}:
        raise HTTPException(422,"Choose a valid correction risk")
    for key,value in body.answers.items():
        if key == "premises":
            if value not in eligibility.PREMISES:
                raise HTTPException(422,"Choose a premises type")
        elif key not in eligibility.QUESTIONS or type(value) is not bool:
            raise HTTPException(422,"Answer questions with yes or no")
    with database() as connection:
        location = get(connection, location_id, actor[1], edit=True)
        enforce(actor, location)
        q = location.get("qualification", {})
        evidence = dict(q.get("evidence", {}))
        now = stamp()
        for key,value in body.answers.items():
            prior = evidence.get(key)
            entry = {"value":value,"source":"client" if actor[1] else "staff",
                     "reference":body.reference,"at":now,"actor":actor[2]}
            if actor[1] and prior and prior["source"] == "staff":
                q.setdefault("clientSubmissions",[]).append({"field":key,**entry})
            else:
                evidence[key] = entry
        calculation = eligibility.assess(evidence)
        if actor[1] and q.get("category") in (1,2,4):
            calculation = {key:q.get(key) for key in ("category","reason","needed","model","fix")}
        elif actor[1] and calculation["category"] != 3:
            calculation = {**calculation,"category":3,"reason":"Your information is ready for staff review."}
        elif calculation["category"] == 4 and not body.confirmDecline:
            calculation = {**calculation,"category":3,"reason":"Staff confirmation is required before declining this service."}
        case = q.get("case", {})
        if calculation.get("category") == 2 and not actor[1] and (case.get("proposal") != calculation.get("fix") or case.get("risk") != body.risk or evidence != q.get("evidence")):
            case = {"state":"AWAITING_APPROVAL","proposal":calculation["fix"],"risk":body.risk,
                    "owner":actor[2],"history":[],"version":case.get("version",0)+1,
                    "impact":"Keep the listing aligned with how customers are served."}
        elif calculation.get("category") != 2:
            case = {}
        updated = {**q,**calculation,"case":case,"evidence":evidence,"updatedAt":now,"legacy":False}
        if actor[1] and not body.answers:
            updated.setdefault("requests",[]).append({"at":now,"state":"client_reassessment","message":body.reference})
        if actor[1] and body.answers:
            for request in updated.get("requests",[]):
                if request["state"] == "open":
                    request["state"] = "response_received"
        if not actor[1] and updated.get("model") and updated["category"] in (1,2):
            location["classification"] = updated["model"]
            if updated["model"] == "SERVICE_AREA":
                for key in ("address","coordinates","latitude","longitude"):
                    location.get("confirmed",{}).pop(key,None)
        location["qualification"] = updated
        if not actor[1]:
            location.setdefault("qualificationHistory",[]).append({**calculation,"at":now,"actor":actor[2],
                    "evidence":dict(evidence)})
        save(connection,location)
    return qualification_view(location,actor)


class QualificationRequest(BaseModel):
    message: str = Field(min_length=5,max_length=800)


@app.post("/api/locations/{location_id}/qualification/request")
def qualification_request(location_id: str, body: QualificationRequest, actor=Depends(session)):
    if actor[0] != "staff" or actor[1]:
        raise HTTPException(403,"Staff access required")
    with database() as connection:
        location = get(connection,location_id,None,edit=True)
        enforce(actor,location)
        q = location.setdefault("qualification", {"category":3})
        if q["category"] == 4:
            raise HTTPException(409,"Reassess the prospect before requesting information")
        q.setdefault("requests",[]).append({"at":stamp(),"state":"open","message":body.message})
        save(connection,location)
    return qualification_view(location,actor)


class CaseAction(BaseModel):
    action: str
    version: int
    evidence: str = Field(min_length=5,max_length=800)


@app.post("/api/locations/{location_id}/qualification/case")
def qualification_case(location_id: str, body: CaseAction, actor=Depends(session)):
    if actor[0] == "demo":
        raise HTTPException(403,"Demo qualifications are read-only")
    with database() as connection:
        location = get(connection,location_id,actor[1],edit=True)
        enforce(actor,location)
        q = location.get("qualification",{})
        case = q.get("case",{})
        expected = {"approve":("AWAITING_APPROVAL","APPROVED"),
                    "decline":("AWAITING_APPROVAL","DECLINED"),
                    "review":("APPROVED","REVIEWED"),
                    "completed":("REVIEWED","AWAITING_VERIFICATION"),
                    "verify":("AWAITING_VERIFICATION","VERIFIED")}
        if (body.action in {"approve","decline"}) != bool(actor[1]):
            raise HTTPException(403,"This action requires the designated client or staff role")
        transition = expected.get(body.action)
        if q.get("category") != 2 or not transition or case.get("version") != body.version or case.get("state") != transition[0]:
            raise HTTPException(409,"This case has changed or is not ready for that action")
        case["state"] = transition[1]
        case.setdefault("history",[]).append({"at":stamp(),"state":case["state"],
                                             "actor":actor[2],"evidence":body.evidence})
        if body.action == "verify":
            case["verification"] = body.evidence
        save(connection,location)
    return qualification_view(location,actor)


@app.post("/api/pilot/google/start")
def start_google_pilot(actor=Depends(session)):
    if actor[0] != "staff" or actor[1] or os.getenv("ENGINE_GBP_PILOT") != "1":
        raise HTTPException(403, "Pilot staff access required")
    return pilot.start()


@app.get("/api/pilot/google/callback")
def google_pilot_callback(request: Request, state: str = "", code: str = "", error: str = ""):
    if os.getenv("ENGINE_GBP_PILOT") != "1":
        raise HTTPException(404, "Pilot unavailable")
    if error or not code:
        raise HTTPException(400, "Google authorisation was incomplete")
    profile = pilot.retrieve(code, state, request.cookies.get(pilot.COOKIE))
    timestamp = stamp()
    with database() as connection:
        location = get(connection, pilot.PILOT_ID, None)
    location.update(observed=pilot.observed(profile), observedAt=timestamp,
                    observedSource="Google Business Profile Business Information API")
    results = evaluate(location)
    return pilot.report(results, profile, timestamp, location["confirmed"], location.get("evidence", {}))


if (ROOT / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="frontend")
