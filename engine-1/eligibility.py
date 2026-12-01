"""A01 qualification from explicitly attested operational evidence."""
QUESTIONS = {
    "genuine": "Is this an operating business with a verifiable trading identity?",
    "customersVisit": "Do customers visit your premises during stated business hours?",
    "visitsCustomers": "Does your team serve customers in person at their locations?",
    "staffed": "Is the location staffed by your own team during stated hours?",
    "signage": "Does it have permanent business signage?",
    "leadOnly": "Does this business only generate leads for other businesses?",
    "exception": "Is there a documented exception to Google's in-person requirement?",
    "publicAddress": "Is the current listing's address visible to customers?",
}
PREMISES = {"commercial", "home", "coworking", "virtual", "online", "none"}
POLICY = "https://support.google.com/business/answer/3038177"


def assess(evidence):
    def value(key):
        return evidence.get(key, {}).get("value")

    def result(category, reason, *needs, model=None, fix=None):
        return {"category":category,"reason":reason,"needed":list(needs),"model":model,"fix":fix}

    critical = ("genuine", "leadOnly", "customersVisit", "visitsCustomers", "premises")
    missing = [key for key in critical if value(key) is None]
    if missing:
        return result(3,"Confirm how the business operates and meets customers.",*missing)
    genuine, lead, storefront, mobile, premises = (value(k) for k in critical)
    exception = value("exception")
    if (premises == "online" and (storefront or mobile)) or (premises == "none" and storefront):
        return result(3,"The operating model conflicts with the premises information.","premises","customersVisit","visitsCustomers")
    if exception is True:
        return result(3,"A claimed exception needs policy review and supporting evidence.","exception")
    if not genuine or lead:
        return result(4,"The evidence indicates no independently operating eligible business or a lead-generation-only operation.")
    if not storefront and not mobile:
        if exception is None:
            return result(3,"Check whether a documented exception applies before making a decision.","exception")
        return result(4,"The business has no in-person customer contact and no documented exception.")
    if storefront:
        if premises == "virtual":
            if mobile:
                return result(2,"The mailing address cannot be used as a storefront. In-person customer visits support a service-area route.",
                              model="SERVICE_AREA",fix="Use a genuine operating base and hide the mail-only address.")
            return result(4,"Customers cannot be served from a mail-only virtual address.")
        if value("staffed") is None or value("signage") is None:
            return result(3,"Confirm your own staffing and permanent signage at the customer-facing address.","staffed","signage")
        if not value("staffed") or not value("signage"):
            return result(3,"Staff must review the premises evidence and establish a legitimate route.","staffed","signage")
        return result(1,"The evidence supports a staffed customer-facing location.",
                      model="HYBRID" if mobile else "STOREFRONT")
    if value("publicAddress") is None:
        return result(3,"Confirm whether the listing shows an address customers cannot visit.","publicAddress")
    if value("publicAddress"):
        return result(2,"The business serves customers off-site and shows an address customers cannot visit.",
                      model="SERVICE_AREA",fix="Hide the address and retain the legitimate service area.")
    return result(1,"The evidence supports an in-person service-area business with a hidden address.",model="SERVICE_AREA")


def blocked(location):
    current = location.get("qualification")
    return bool(current and not current.get("legacy") and current.get("category",3) in (3,4))
