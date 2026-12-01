"""Rule evaluation for client-confirmed facts and reviewer-supplied evidence."""
import calendar
import datetime as dt
import ipaddress
import re
import unicodedata
from collections import Counter
from urllib.parse import urlsplit

from checks import CHECKS, distance, phone_key, structured

GROUPS = dict(zip("ABCDEFGHI", [
    "Identity and eligibility", "Location and maps", "Opening hours",
    "Contact and website", "Categories", "Description and services",
    "Attributes", "Reputation and consistency", "Account integrity",
]))
POLICY = "https://support.google.com/business/answer/3038177"
CRITICAL = {"A01", "A04", "I01", "I03"}
FIELDS = {
    "A02": "name", "A06": "operatingStatus", "B01": "address", "B03": "coordinates",
    "B05": "addressPublic", "B06": "serviceAreas", "C01": "hours",
    "C03": "specialHours", "C04": "seasonalHours", "C05": "moreHours",
    "D01": "phone", "D02": "otherPhones", "D03": "website",
    "D07": "bookingLinks", "D08": "socialLinks", "E01": "category",
    "E02": "secondaryCategories", "F04": "description", "F05": "services",
    "F06": "products", "G01": "accessibility", "G02": "payments",
    "G03": "amenities", "G04": "serviceOptions",
}
EXCEPTIONS = {
    "access": ["I01"], "verification": ["A04"], "restriction": ["I03"],
    "address": ["B01", "B02", "B03", "B05", "H02"],
    "hours": ["C01", "C02"], "holiday": ["C03"],
    "website": ["D03", "D04", "D05", "D06"],
    "suggestion": ["I02"], "customer": ["A02", "C01", "D01", "D03"],
}
NORMALISE_SPACE = re.compile(r"\s+")
OPTIONAL = {
    "C04", "C05", "D02", "D06", "D07", "D08", "E02", "F05", "F06",
    "G01", "G02", "G03", "G04", "H04", "H05",
}

def catalogue():
    rules = {}
    for line in open(__file__.replace("audit.py", "rules.txt"), encoding="utf-8"):
        code, name = line.strip().split(" — ", 1)
        group = code[0]
        policy = "https://support.google.com/business/answer/9157481" if code in {"B05", "B06"} else POLICY
        if group == "C":
            policy = "https://support.google.com/business/answer/15300403"
        if group in {"D", "E", "F", "G"}:
            policy = "https://support.google.com/business/answer/3039617"
        if group == "H":
            policy = "https://support.google.com/business/answer/7091"
        if group == "I":
            policy = "https://developers.google.com/my-business/content/policies"
        rules[code] = {
            "id": code, "name": name, "category": GROUPS[group], "policy": policy,
            "severity": "Critical" if code in CRITICAL else "Standard",
            "weight": 4 if code in CRITICAL else 1,
            "version": "1", "field": FIELDS.get(code),
            "manual": f"Review {name.lower()} against client evidence and the current Business Profile guidance.",
        }
    return rules


RULES = catalogue()

def next_quarter(day):
    target = day.month - 1 + 3
    year = day.year + target // 12
    month = target % 12 + 1
    return dt.date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def normalize(field, value, country=None):
    if not isinstance(value, str):
        return value
    value = unicodedata.normalize("NFC", value).strip()
    if field == "phone":
        return phone_key(value, country)
    if field in {"name", "address"}:
        return NORMALISE_SPACE.sub(" ", value.casefold())
    if field == "website":
        url = urlsplit(value)
        return (url.scheme.lower(), url.netloc.lower(), url.path or "/", url.query, url.fragment)
    return value


def valid_website(value):
    try:
        url = urlsplit(value)
        hostname = url.hostname
        if url.scheme not in {"https", "http"} or not hostname or "." not in hostname or url.username or url.password:
            return False
        try:
            return ipaddress.ip_address(hostname).is_global
        except ValueError:
            return url.scheme in {"https", "http"} and not hostname.endswith((".local", ".internal", ".localhost"))
    except ValueError:
        return False


def applicable(code, location):
    kind = location["classification"]
    if kind == "SERVICE_AREA" and code in {"B01", "B02", "B03", "B04", "B07", "B08", "H02"}:
        return False
    if kind == "STOREFRONT" and code == "B06":
        return False
    return not (code in OPTIONAL and location.get("excluded", {}).get(code))


def automated(code, location):
    profile = location.get("observed", {})
    confirmed = confirmed_fields(location)
    if code == "A01" and location.get("eligibility") is not None:
        return "PASS" if location["eligibility"] else "FAIL"
    if code == "B05" and isinstance(profile.get("addressPublic"), bool):
        kind = location["classification"]
        if kind in {"STOREFRONT", "HYBRID", "SERVICE_AREA"}:
            return "PASS" if profile["addressPublic"] == (kind != "SERVICE_AREA") else "FAIL"
    if code == "D05" and isinstance(profile.get("website"), str):
        url = profile["website"]
        return "PASS" if valid_website(url) and urlsplit(url).scheme == "https" else "FAIL"
    if code == "F02" and isinstance(profile.get("description"), str):
        return "PASS" if len(profile["description"]) <= 750 else "FAIL"
    if code == "B03" and "coordinates" in profile and "coordinates" in confirmed:
        try:
            return "PASS" if distance(profile["coordinates"], confirmed["coordinates"]) <= 30 else "REVIEW_REQUIRED"
        except (TypeError, ValueError):
            return "UNABLE_TO_VERIFY"
    field = FIELDS.get(code)
    if field and field in confirmed and field in profile:
        try:
            return "PASS" if normalize(field, confirmed[field], location.get("country")) == normalize(field, profile[field], location.get("country")) else "REVIEW_REQUIRED"
        except ValueError:
            return "REVIEW_REQUIRED"
    return "UNABLE_TO_VERIFY"


def confirmed_fields(location):
    confirmed = dict(location.get("confirmed", {}))
    if all(confirmed.get(axis) is not None for axis in ("latitude", "longitude")):
        confirmed["coordinates"] = [confirmed["latitude"], confirmed["longitude"]]
    return confirmed


def website_observation(code, check):
    if code == "D04":
        action = "Open the listed website, fix the destination or update the listing URL, then run the check again."
        status_code = check.get("status")
        if status_code in {401, 403, 429} or status_code is None:
            return "UNABLE_TO_VERIFY", action, check.get("reason") or f"The audit request received HTTP {status_code}."
        if 200 <= status_code < 300:
            return "PASS", action, f"The final website destination returned HTTP {status_code}."
        return "FAIL", action, f"The final website destination returned HTTP {status_code}."
    action = "Use a working HTTPS destination with a valid certificate and update the website link in the listing."
    if check["state"] == "certificate_error":
        return "FAIL", action, check["reason"]
    if check["state"] != "observed":
        return "UNABLE_TO_VERIFY", action, check.get("reason", "The destination could not be reached.")
    if check.get("tlsVerified"):
        return "PASS", action, "The final HTTPS connection passed certificate verification."
    return "FAIL", action, "The final website destination used an unencrypted HTTP connection."


def evaluate(location, codes=None):
    results = []
    observed = location.get("observed", {})
    website_check = location.get("websiteCheck", {})
    confirmed = confirmed_fields(location)
    safe = {key: value for key, value in observed.items() if key not in {"address", "coordinates"}} if location["classification"] == "SERVICE_AREA" else observed
    for code in RULES if codes is None else codes:
        rule = RULES[code]
        review = location.get("reviews", {}).get(code, {})
        note = review.get("evidence", "").strip()
        action = rule["manual"]
        field = rule["field"]
        missing, sources = [], []
        current, proposed = safe.get(field), confirmed.get(field)
        if code == "B05":
            proposed = location["classification"] != "SERVICE_AREA"
        qualification = location.get("qualification")
        if code == "A01" and qualification and not qualification.get("legacy"):
            status = {1:"PASS",2:"PASS",3:"UNABLE_TO_VERIFY",4:"FAIL"}[qualification["category"]]
            reason = qualification.get("reason","Qualification pending")
            missing = qualification.get("needed",[])
            sources = [{"source":item["source"],"reference":item["reference"],"recordedAt":item["at"]}
                       for item in qualification.get("evidence",{}).values()]
            action = qualification.get("fix") or action
        elif not applicable(code, location):
            status, reason = "NOT_APPLICABLE", "Excluded for this business type or declared applicability."
            current = proposed = None
            exclusion = location.get("excluded", {}).get(code)
            if isinstance(exclusion, dict):
                sources = [{"source":"staff applicability review", "reference":exclusion["reference"],
                            "recordedAt":exclusion["recordedAt"]}]
                reason = "Applicability review recorded for this business."
        elif code in {"D04", "D05"} and website_check and website_check.get("requestedWebsite") == safe.get("website"):
            status, action, reason = website_observation(code, website_check)
            if status == "UNABLE_TO_VERIFY":
                missing = ["a reachable public website response"]
            sources = [{"source": "first-party website check", "reference": website_check.get("finalUrl", website_check["source"]),
                        "recordedAt": website_check["checkedAt"]}]
        elif code in CHECKS:
            status, missing, sources, action, reason = structured(code, location, safe)
        else:
            status = automated(code, location)
            requirements = {"A01":["eligibility"],"B05":["observed.addressPublic"],
                            "D05":["observed.website"],"F02":["observed.description"]}
            if status == "UNABLE_TO_VERIFY":
                missing = requirements.get(code, [side+"."+str(field) for side, data in (("observed",safe),("confirmed",confirmed)) if field not in data])
                if not missing:
                    missing = ["valid " + str(field) + " input"]
                reason = "Required evidence is missing or invalid."
            else:
                subject = (rule["name"] if not field else re.sub(r"(?<!^)(?=[A-Z])", " ", field).lower())
                if code == "B03" and status != "UNABLE_TO_VERIFY":
                    separation = distance(current, proposed)
                    reason = f"The listing pin is {separation:.0f} metres from the confirmed location. The audit tolerance is 30 metres."
                elif field and field in confirmed and field in safe:
                    matched = "matches" if status == "PASS" else "differs from"
                    reason = f"The observed {subject} {matched} the business-supplied value."
                else:
                    reason = {"PASS":"The available inputs satisfy this check.", "FAIL":"The observed evidence did not satisfy this check.",
                              "REVIEW_REQUIRED":"The recorded evidence requires further review."}[status]
                sources = [{"source": "synthetic fixture" if location.get("demo") else location.get("observedSource", "recorded profile data"),
                            "recordedAt": location.get("observedAt")}]
                provenance = location.get("profileEvidence", {})
                observation = provenance.get("observed", {}).get(field or ("eligibility" if code == "A01" else None))
                if observation:
                    sources = [observation]
                if code == "D05" and status == "PASS":
                    status, reason = "UNABLE_TO_VERIFY", "The listed URL uses HTTPS. Certificate verification requires a website check."
                    if location.get("demo") or location.get("simulation") or location.get("fixtureVersion"):
                        status, reason = "PASS", "The synthetic fixture uses a valid HTTPS URL."
                    else:
                        missing = ["first-party website check"]
                if field in confirmed:
                    sources.append(provenance.get("confirmed", {}).get(field) or {"source":"client-confirmed information","recordedAt":location.get("confirmedAt")})
            if field and status in {"FAIL","REVIEW_REQUIRED"} and proposed is not None:
                action = f"Confirm the proposed {field} before applying it. Recheck the listing after the change."
        if applicable(code, location) and note and (review.get("conflict") or review.get("status") in {"PASS", "FAIL", "REVIEW_REQUIRED"}):
            recorded = review.get("status")
            sources.append({"source": "staff review", "recordedAt": review.get("at")})
            if review.get("conflict") or (status in {"PASS", "FAIL"} and recorded != status):
                status = "REVIEW_REQUIRED"
                reason = f"{reason} Staff review requires reconciliation. {note}"
            elif status == "UNABLE_TO_VERIFY" or recorded == "FAIL" or recorded == status:
                status, reason, missing = recorded, note, []
            elif status == "REVIEW_REQUIRED":
                reason = f"{reason} Staff evidence: {note}"
        results.append({
            **rule, "version":"2", "profileField":field or ("eligibility" if code == "A01" else "website" if code == "D05" else "description" if code == "F02" else None), "evidenceField":".".join(CHECKS[code][:2]) if code in CHECKS else None, "status":status, "evidence":reason, "sources":sources, "optional":code in OPTIONAL,
            "missing":missing, "current":current, "proposed":proposed,
            "action":action if status not in {"PASS","NOT_APPLICABLE"} else None,
        })
    return results


def result_priority(row):
    unresolved = row["status"] not in {"PASS", "NOT_APPLICABLE"}
    return (not unresolved, row["severity"] != "Critical",
            row["status"] not in {"FAIL", "REVIEW_REQUIRED"}, row["id"])


def score(results):
    counts = Counter(row["status"] for row in results)
    applicable_weight = sum(row["weight"] for row in results if row["status"] != "NOT_APPLICABLE")
    completed = sum(row["weight"] for row in results if row["status"] in {"PASS", "FAIL"})
    passed = sum(row["weight"] for row in results if row["status"] == "PASS")
    critical = [row["id"] for row in results if row["id"] in CRITICAL and row["status"] not in {"PASS", "NOT_APPLICABLE"}]
    return {
        "health": round(100 * passed / completed) if completed else None,
        "coverage": round(100 * completed / applicable_weight) if applicable_weight else None,
        "critical": critical, "counts": dict(counts),
        "readiness": "Critical review" if critical else "Incomplete" if completed != applicable_weight or not applicable_weight else "Corrections required" if passed != completed else "Healthy",
    }
