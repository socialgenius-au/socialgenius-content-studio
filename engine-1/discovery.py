"""Normalize and compare Places results without persisting provider data."""
import re
import unicodedata
from difflib import SequenceMatcher
from urllib.parse import parse_qs, urlsplit

IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,300}")
AU = {"low":{"latitude":-44.0,"longitude":112.0},"high":{"latitude":-9.0,"longitude":154.0}}
STATES = {"new south wales":"nsw","victoria":"vic","queensland":"qld","south australia":"sa",
          "western australia":"wa","tasmania":"tas","northern territory":"nt","australian capital territory":"act"}

def normalized(value):
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC",value).casefold()))


def address_words(value):
    terms = {"st":"street","rd":"road","ave":"avenue","dr":"drive","ln":"lane","ct":"court"}
    return [terms.get(word,word) for word in normalized(value).split()]


STREET_LINE = re.compile(r"^\s*(?:(?:(?:shop|unit|suite)\s+)?(?P<unit>\d+[a-z]?)\s*/\s*)?"
                         r"(?P<number>\d+[a-z]?(?:\s*[-–]\s*\d+[a-z]?)?)\s+(?P<street>.+)$",re.I)


def street_line(value):
    return next((match for segment in value.split(",") if (match := STREET_LINE.fullmatch(segment))),None)


def same_street_number(left,right):
    left,right = [re.sub(r"\s+","",value.lower()).replace("–","-") for value in (left,right)]
    if left == right:
        return True
    for single,span in ((left,right),(right,left)):
        if single.isdigit() and re.fullmatch(r"\d+-\d+",span):
            first,last = map(int,span.split("-"))
            return first <= int(single) <= last
    return False


def domain(value):
    try:
        return (urlsplit(value if "://" in value else "//"+value).hostname or "").lower().removeprefix("www.")
    except ValueError:
        return ""


def phone(value):
    digits = re.sub(r"\D","",value)
    return "0"+digits[2:] if digits.startswith("61") and len(digits)==11 else digits


def assess(place, search):
    title = normalized(place.get("displayName",{}).get("text",""))
    name = normalized(search.name)
    if not title or not name:
        return "unrelated"
    same_name = name == title
    approx = SequenceMatcher(None,name,title).ratio() >= .77
    if not same_name and not approx:
        return "unrelated"
    components = {kind:component for component in place.get("addressComponents",[])
                  for kind in component.get("types",[])}
    def parts(*names):
        return {normalized(components[key].get(field,"")) for key in names if key in components
                for field in ("shortText","longText")} - {""}
    checks = []
    if search.country:
        checks.append((normalized(search.country),parts("country")))
    if search.state:
        checks.append((STATES.get(normalized(search.state),normalized(search.state)),parts("administrative_area_level_1")))
    if search.postcode:
        checks.append((normalized(search.postcode),parts("postal_code")))
    if search.city:
        checks.append((normalized(search.city),parts("locality","sublocality","postal_town","sublocality_level_1")))
    if search.address:
        street = parts("route")
        number = {components["street_number"].get(field,"") for field in ("shortText","longText")} - {""} if "street_number" in components else set()
        wanted = address_words(search.address)
        submitted_line = street_line(search.address)
        listed_line = street_line(place.get("formattedAddress",""))
        if listed_line and not number:
            number = {listed_line["number"]}
        if listed_line and not street:
            street = {listed_line["street"]}
        if submitted_line and street and number:
            wanted_street = address_words(submitted_line["street"])
            match = any(same_street_number(submitted_line["number"],n)
                        and wanted_street[:len(address_words(s))] == address_words(s) for n in number for s in street)
            units = parts("subpremise")
            if listed_line and listed_line["unit"]:
                units.add(normalized(listed_line["unit"]))
            if submitted_line["unit"] and units and normalized(submitted_line["unit"]) not in units:
                return "unrelated"
            if not match:
                return "unrelated"
            checks.append(("matched",{"matched"}))
        elif not submitted_line and street and not re.match(r"\s*\d",search.address):
            submitted_route = address_words(search.address.split(",",1)[0])
            if not any(submitted_route == address_words(route) for route in street):
                return "unrelated"
            checks.append(("matched",{"matched"}))
        elif street and number:
            match = any(wanted[:len(address_words(n+" "+s))]==address_words(n+" "+s) for n in number for s in street)
            if not match:
                return "unrelated"
            checks.append(("matched",{"matched"}))
        else:
            returned = address_words(place.get("formattedAddress",""))
            first_segment = address_words(search.address.split(",")[0])
            if returned and returned[:len(first_segment)] != first_segment:
                return "unrelated"
            checks.append(("matched",{"matched"} if returned else set()))
    embedded = search.address.split(",",1)[1] if "," in search.address else ""
    embedded_state = next((part for part in normalized(embedded).split() if part in STATES.values()), None)
    embedded_postcode = next((part for part in normalized(embedded).split() if part.isdigit() and len(part)==4), None)
    if embedded_state and not search.state:
        checks.append((embedded_state,parts("administrative_area_level_1")))
    if embedded_postcode and not search.postcode:
        checks.append((embedded_postcode,parts("postal_code")))
    if search.phone:
        returned = place.get("nationalPhoneNumber") or place.get("internationalPhoneNumber")
        checks.append((phone(search.phone),{phone(returned)} if returned else set()))
    if search.website:
        returned = domain(place.get("websiteUri",""))
        checks.append((domain(search.website),{returned} if returned else set()))
    if any(options and value not in options for value,options in checks):
        return "unrelated"
    if same_name and all(options for _,options in checks):
        return "exact"
    return "possible"


def search_requests(search):
    region = search.country.upper()
    country = "Australia" if region == "AU" else region
    locality = " ".join(x.strip() for x in (search.city,search.state,search.postcode,country) if x.strip())
    line = street_line(search.address)
    address = search.address.strip()
    if line:
        suffix = search.address.split(line.group(),1)[1]
        address = f'{line["number"]} {line["street"]}{suffix}'.strip()
    variants = [f"{search.name.strip()} {address} {locality}".strip(),
                f"{search.name.strip()} {locality}".strip(),
                search.name.strip()]
    if not any((search.address,search.city,search.state,search.postcode)):
        variants = [search.name.strip(), f"{search.name.strip()} {country}".strip()]
    if search.phone:
        number = phone(search.phone)
        variants = [variants[0], f"+61{number[1:]} {country}".strip() if region == "AU" and number.startswith("0") else f"{search.phone} {country}".strip(), variants[-1]]
    for query in dict.fromkeys(" ".join(v.split()) for v in variants):
        body = {"textQuery":query,"pageSize":12,"includePureServiceAreaBusinesses":True}
        if region:
            body["regionCode"] = region
        if region == "AU":
            body["locationBias"] = {"rectangle":AU}
        yield body


def link_target(value):
    """Allow supported Maps locators; send URLs only to the fixed Google resolver."""
    if IDENTIFIER.fullmatch(value) and not re.fullmatch(r"0x[0-9a-fA-F]+",value):
        return "id", value
    try:
        url = urlsplit(value)
        if url.scheme != "https" or url.username or url.password or url.port not in {None,443}:
            raise ValueError
        if url.hostname == "maps.app.goo.gl" and re.fullmatch(r"/[A-Za-z0-9_-]+/?",url.path):
            return "url", value
        if url.hostname not in {"www.google.com","maps.google.com","www.google.com.au","google.com"}:
            raise ValueError
        if not (url.path == "/maps" or url.path.startswith("/maps/") or
                url.hostname == "maps.google.com" and url.path in {"","/"}):
            raise ValueError
        params = parse_qs(url.query)
        candidate = (params.get("query_place_id") or [""])[0]
        query = (params.get("query") or params.get("q") or [""])[0]
        if not candidate and query.startswith("place_id:"):
            candidate = query[9:]
        if IDENTIFIER.fullmatch(candidate) and not re.fullmatch(r"0x[0-9a-fA-F]+",candidate):
            return "id", candidate
        if re.match(r"^/maps/place/[^/]+",url.path):
            return "url", value
    except ValueError:
        pass
    raise ValueError("Enter a Google Place ID or a Google Maps link pointing to one listing.")
