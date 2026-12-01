"""Evaluate structured, source-attributed evidence; no external requests."""
import re
from math import asin, cos, radians, sin, sqrt

# Each predicate describes the fact that can be verified from the named input.
CHECKS = {
    "A03": ("branding", "tradingName", lambda v, o: isinstance(v, str) and v.casefold().strip() == o.get("name", "").casefold().strip(), "Compare the listing name with the documented trading name."),
    "A04": ("account", "verification", lambda v, o: v == "VERIFIED", "Confirm the verification state in the account."),
    "A05": ("account", "duplicateIds", lambda v, o: isinstance(v, list) and not v, "Review matching profile IDs before merging anything."),
    "B02": ("profile", "addressComponents", lambda v, o: isinstance(v, dict) and all(v.get(k) for k in ("street", "city", "postalCode", "country")), "Complete the missing address components."),
    "B04": ("site", "entrance", lambda v, o: isinstance(v, dict) and v.get("public") is True and bool(v.get("directions")), "Confirm where customers should enter."),
    "B07": ("site", "premises", lambda v, o: isinstance(v, dict) and v.get("receivesCustomers") is True and v.get("staffed") is True, "Confirm the premises receive customers and are staffed."),
    "B08": ("site", "signage", lambda v, o: isinstance(v, dict) and v.get("permanent") is True and bool(v.get("reference")), "Supply a dated reference showing permanent signage."),
    "C02": ("profile", "weeklyIntervals", lambda v, o: schedule_valid(v), "Check that opening intervals are valid and do not overlap."),
    "D04": ("website", "httpStatus", lambda v, o: type(v) is int and 200 <= v < 300, "Check the response from the final website destination."),
    "D06": ("website", "locationAddress", lambda v, o: isinstance(v, str) and v.casefold().strip() == o.get("address", "").casefold().strip(), "Use the landing page that identifies this location."),
    "E03": ("business", "supportedCategories", lambda v, o: isinstance(v, list) and {o.get("category"), *o.get("secondaryCategories", [])} <= set(v), "Remove categories that lack business evidence."),
    "E04": ("catalogue", "availableCategories", lambda v, o: isinstance(v, list) and {o.get("category"), *o.get("secondaryCategories", [])} <= set(v), "Check category IDs against the regional catalogue."),
    "F01": ("profile", "description", lambda v, o: isinstance(v, str) and bool(v.strip()), "Supply a non-empty business description."),
    "F03": ("policy", "descriptionIssues", lambda v, o: isinstance(v, list) and not v, "Review the description against the documented policy findings."),
    "F07": ("business", "retiredOfferings", lambda v, o: isinstance(v, list) and not set(v).intersection(o.get("services", []) + o.get("products", [])), "Remove retired products or services still listed."),
    "H01": ("website", "name", lambda v, o: isinstance(v, str) and v.casefold().strip() == o.get("name", "").casefold().strip(), "Confirm the trading name on the website and listing."),
    "H02": ("website", "address", lambda v, o: isinstance(v, str) and v.casefold().strip() == o.get("address", "").casefold().strip(), "Confirm the public address on both sources."),
    "H03": ("website", "phone", lambda v, o: isinstance(v, str) and digits(v) == digits(o.get("phone", "")), "Confirm the primary phone across sources."),
    "H04": ("reviews", "baseline", lambda v, o: isinstance(v, dict) and type(v.get("count")) is int and v["count"] >= 0 and (v["count"] == 0 or 1 <= v.get("rating", 0) <= 5), "Record the review count and rating as a baseline."),
    "H05": ("reviews", "responses", lambda v, o: isinstance(v, dict) and all(type(v.get(k)) is int for k in ("total","answered")) and 0 <= v["answered"] <= v["total"], "Record total reviews and the number answered."),
    "I01": ("account", "role", lambda v, o: v in ("OWNER","MANAGER"), "Confirm an authorised owner or manager role."),
    "I02": ("account", "pendingFields", lambda v, o: isinstance(v, list) and not v, "Review the pending Google-suggested fields."),
    "I03": ("account", "restricted", lambda v, o: v is False, "Confirm restrictions from an account source."),
}

OBSERVED = {"A03":"name","D06":"address","E03":"category","E04":"category",
            "H01":"name","H02":"address","H03":"phone","F03":"description","F07":"services"}


def digits(value):
    return re.sub(r"\D", "", value)


def phone_key(value, country=None):
    if not isinstance(value, str):
        raise ValueError("Expected a telephone number")
    prefix = {"AU": "61", "NZ": "64", "GB": "44"}.get(country)
    stripped = value.strip()
    if not re.fullmatch(r"\+?[0-9 ().-]+", stripped):
        return stripped.casefold()
    number = digits(stripped)
    if prefix and len(number) > 1 and number.startswith("0") and not number.startswith("00"):
        return prefix + number[1:]
    return number[2:] if number.startswith("00") else number


def schedule_valid(value):
    if not isinstance(value, dict) or set(value) != {"Mon","Tue","Wed","Thu","Fri","Sat","Sun"}:
        return False
    for intervals in value.values():
        if not isinstance(intervals, list):
            return False
        last = 0
        for start, end in sorted(intervals):
            if type(start) is not int or type(end) is not int or not last <= start < end <= 1440:
                return False
            last = end
    return True


def distance(first, second):
    a,b = map(radians, first)
    c,d = map(radians, second)
    h = sin((a-c)/2)**2 + cos(a)*cos(c)*sin((b-d)/2)**2
    return 12_742_000 * asin(sqrt(min(1,h)))


def structured(code, location, profile):
    source, key, predicate, action = CHECKS[code]
    entry = location.get("evidence", {}).get(source, {}).get(key)
    missing = [f"{source}.{key}"] if not entry or not entry.get("recordedAt") else []
    observed = OBSERVED.get(code)
    if observed and observed not in profile:
        missing.append("observed." + observed)
    if missing:
        return "UNABLE_TO_VERIFY", missing, [], action, "Required evidence is missing."
    try:
        if code == "H03":
            country = location.get("country")
            passed = (bool(digits(entry["value"])) and
                      phone_key(entry["value"], country) == phone_key(profile["phone"], country))
        else:
            passed = predicate(entry["value"], profile)
    except (KeyError, TypeError, ValueError, AttributeError):
        return "UNABLE_TO_VERIFY", [f"valid {source}.{key}"], [entry], action, "Evidence format is invalid."
    outcome = "PASS" if passed else "REVIEW_REQUIRED"
    return outcome, [], [entry], action, "Recorded evidence supports this check." if passed else "Recorded evidence requires follow-up."
