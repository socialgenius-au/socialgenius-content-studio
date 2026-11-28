"""One-session Google Business Profile retrieval for the authorised pilot."""
import base64
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import time
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from fastapi import HTTPException
from fastapi.responses import HTMLResponse, JSONResponse

PILOT_ID = "pilot-smplee-packaging"
CALLBACK = "https://engine-1-acceptance.up.railway.app/api/pilot/google/callback"
SCOPE = "https://www.googleapis.com/auth/business.manage"
COOKIE = "__Secure-engine1-pilot"
TOKEN = "https://oauth2.googleapis.com/token"
LOCATION = "https://mybusinessbusinessinformation.googleapis.com/v1/locations/"
FIELDS = "name,title,storefrontAddress,phoneNumbers,categories,websiteUri,regularHours,specialHours,moreHours,serviceArea,latlng,openInfo,profile,serviceItems"
PRIVATE = {"Cache-Control":"no-store", "Referrer-Policy":"no-referrer", "X-Content-Type-Options":"nosniff",
           "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def config():
    client = os.getenv("ENGINE_GBP_CLIENT_ID", "")
    secret = os.getenv("ENGINE_GBP_CLIENT_SECRET", "")
    location = os.getenv("ENGINE_GBP_LOCATION_ID", "")
    if not client or not secret or not location.isascii() or not location.isdigit() or len(location) > 30:
        raise HTTPException(503, "Google client credentials and the existing Smplee location ID are required")
    return client, secret, location


def signature(secret, verifier, deadline):
    return hmac.new(secret.encode(), f"{verifier}:{deadline}".encode(), hashlib.sha256).hexdigest()


def start():
    client, secret, _ = config()
    verifier = secrets.token_urlsafe(48)
    deadline = str(int(time.time()) + 600)
    state = f"{deadline}.{signature(secret, verifier, deadline)}"
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params = dict(client_id=client, redirect_uri=CALLBACK, response_type="code", scope=SCOPE,
                  access_type="online", prompt="select_account", state=state, code_challenge=challenge,
                  code_challenge_method="S256")
    response = JSONResponse({"url":"https://accounts.google.com/o/oauth2/v2/auth?"+urlencode(params)}, headers=PRIVATE)
    response.set_cookie(COOKIE, verifier, max_age=600, secure=True, httponly=True, samesite="lax",
                        path="/api/pilot/google/callback")
    return response


def fetch_json(request):
    with build_opener(NoRedirect()).open(request, timeout=12) as response:
        payload = response.read(1_000_001)
        if len(payload) > 1_000_000:
            raise ValueError("Response too large")
        return json.loads(payload)


def retrieve(code, state, verifier):
    client, secret, location_id = config()
    deadline, _, digest = state.partition(".")
    if (not verifier or not deadline.isascii() or not deadline.isdigit() or len(deadline) > 12
        or int(deadline) < time.time() or not hmac.compare_digest(digest, signature(secret, verifier, deadline))):
        raise HTTPException(400, "Google authorisation expired or did not match this browser. Start again.")
    token_request = Request(TOKEN, data=urlencode(dict(code=code, client_id=client, client_secret=secret,
        redirect_uri=CALLBACK, grant_type="authorization_code", code_verifier=verifier)).encode(),
        headers={"Content-Type":"application/x-www-form-urlencoded"}, method="POST")
    try:
        token = fetch_json(token_request)["access_token"]
        url = LOCATION + location_id + "?" + urlencode({"readMask":FIELDS})
        profile = fetch_json(Request(url, headers={"Authorization":"Bearer "+token}, method="GET"))
    except (URLError, ValueError, KeyError, TimeoutError, TypeError):
        raise HTTPException(502, "Google retrieval failed. Check project access, enabled APIs, listing permissions and OAuth configuration.") from None
    if (profile.get("name") != "locations/"+location_id or " ".join(profile.get("title","").casefold().split()) != "smplee packaging"):
        raise HTTPException(409, "The authorised response did not match the configured Smplee Packaging listing")
    lines = profile.get("storefrontAddress", {}).get("addressLines", [])
    if lines and not any(re.match(r"^3 verona (?:street|st)\b", " ".join(line.lower().split())) for line in lines):
        raise HTTPException(409, "The listing returned a different street address. Confirm its location ID.")
    return profile


def observed(profile):
    phone = profile.get("phoneNumbers", {})
    address = profile.get("storefrontAddress", {})
    coordinates = profile.get("latlng", {})
    categories = profile.get("categories", {})
    result = {"name":profile["title"]}
    mapping = {
        "phone":phone.get("primaryPhone"), "otherPhones":phone.get("additionalPhones"),
        "address":", ".join([*address.get("addressLines", []), address.get("locality",""),
                              address.get("administrativeArea",""), address.get("postalCode","")]).strip(", "),
        "coordinates":[coordinates["latitude"],coordinates["longitude"]] if {"latitude","longitude"} <= coordinates.keys() else None,
        "website":profile.get("websiteUri"), "hours":profile.get("regularHours"), "specialHours":profile.get("specialHours"),
        "moreHours":profile.get("moreHours"), "description":profile.get("profile",{}).get("description"),
        "operatingStatus":profile.get("openInfo",{}).get("status"),
        "category":categories.get("primaryCategory",{}).get("name"),
        "secondaryCategories":[item["name"] for item in categories["additionalCategories"] if "name" in item] if "additionalCategories" in categories else None,
    }
    result.update({key:value for key,value in mapping.items() if value is not None and value != ""})
    return result


def report(results, profile, timestamp, confirmed, evidence):
    escape = lambda value: html.escape(str(value))
    def entries(data):
        return "".join(f"<dt>{escape(key)}</dt><dd>{escape(json.dumps(value,ensure_ascii=False))}</dd>" for key,value in data.items())
    rows = "".join(f"<tr><td>{escape(row['id'])} {escape(row['name'])}</td><td>{escape(row['status'])}</td>"
                   f"<td>{escape(row['evidence'])}<br>{escape(row['action'] or '')}<br>{escape(', '.join(row['missing']))}"
                   f"<br>Observed: {escape(row['current'])} · Confirmed/proposed: {escape(row['proposed'])}</td>" 
                   f"<td>{escape(', '.join(str(entry.get('source','')) for entry in row['sources']))}</td></tr>" for row in results)
    response = HTMLResponse(f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Smplee Packaging | live pilot audit</title><style>body{{background:#171411;color:#f7eedf;font:16px system-ui;margin:2rem}}
a,h1,h2,th{{color:#edc476}}td,th{{padding:.65rem;text-align:left;border-bottom:1px solid #66563e}}dd{{overflow-wrap:anywhere}}dt{{font-weight:bold}}</style>
<a href="/#connection">Return to Engine 1</a><h1>Smplee Packaging · read-only pilot</h1>
<p>Google Business Profile Business Information API · retrieved {escape(timestamp)} UTC</p>
<p>This report is generated for this session. Engine 1 does not save the Google response or audit results.</p>
<h2>Google-retrieved information</h2><dl>{entries(profile)}</dl><h2>Client-confirmed information</h2><dl>{entries(confirmed)}</dl>
<h2>Independent and staff-recorded evidence</h2><dl>{entries(evidence)}</dl>
<h2>Audit findings</h2><div style="overflow:auto"><table><thead><tr><th>Rule</th><th>Outcome</th><th>Finding, action and missing inputs</th><th>Source</th></tr></thead>
<tbody>{rows}</tbody></table></div></html>""", headers=PRIVATE)
    response.delete_cookie(COOKIE, path="/api/pilot/google/callback", secure=True, httponly=True, samesite="lax")
    return response
