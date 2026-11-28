"""Synthetic acceptance inputs. Outcomes always come from the evaluator."""
from copy import deepcopy

BAD_FIELDS = {
    "name": "Discount appliance keyword outlet", "address": "99 Sample Road",
    "coordinates": [-34.1, 151.4], "hours": {"Mon": [[660, 720]]},
    "phone": "+61 2 5550 0101", "website": "https://wrong.example.com",
    "category": "dentist", "description": "Incorrect description",
    "services": [], "accessibility": [],
}


def fixture(location, flawed, stamp):
    facts = {
        "name":location["name"], "address":"10 Example Street", "coordinates":[-33.86,151.2],
        "hours":{day: [[540,1020]] if day != "Sun" else [] for day in ("Mon","Tue","Wed","Thu","Fri","Sat","Sun")},
        "phone":"+61 2 5550 0100", "website":"https://business.example.com",
        "category":"plumber" if location["classification"] == "SERVICE_AREA" else "appliance_store",
        "description":"An independently operated local business.", "services":["delivery"],
        "accessibility":["accessible entry"], "operatingStatus":"OPEN", "addressPublic":True,
        "serviceAreas":["Parramatta"], "specialHours":{}, "seasonalHours":{}, "moreHours":{},
        "otherPhones":[], "bookingLinks":[], "socialLinks":[], "secondaryCategories":[],
        "products":["washers"], "payments":["card"], "amenities":["parking"], "serviceOptions":["pickup"],
    }
    if location["classification"] == "SERVICE_AREA":
        facts["addressPublic"] = False
        facts.pop("coordinates")
        facts.pop("address")
        location["excluded"] = {"D06": True}
    observations = {**deepcopy(facts), **(deepcopy(BAD_FIELDS) if flawed else {})}
    records = {
        "branding":{"tradingName":facts["name"]},
        "account":{"verification":"VERIFIED","duplicateIds":[],"role":"OWNER","pendingFields":[],"restricted":False},
        "profile":{"addressComponents":{"street":"10 Example Street","city":location["city"],"postalCode":"2000","country":"AU"},
                   "weeklyIntervals":observations["hours"], "description":observations["description"]},
        "site":{"entrance":{"public":True,"directions":"Front door"},"premises":{"receivesCustomers":True,"staffed":True},
                "signage":{"permanent":True,"reference":"Synthetic signage record"}},
        "website":{"httpStatus":200,"locationAddress":facts.get("address"),"name":facts["name"],"address":facts.get("address"),"phone":facts["phone"]},
        "business":{"supportedCategories":[facts["category"]],"retiredOfferings":[]},
        "catalogue":{"availableCategories":[facts["category"]]},
        "policy":{"descriptionIssues":[]},
        "reviews":{"baseline":{"count":12,"rating":4.6},"responses":{"total":12,"answered":10}},
    }
    location.update(confirmed=facts, observed=observations, observedAt=stamp, confirmedAt=stamp,
                    evidence={source:{key:{"value":value,"source":"synthetic "+source,"recordedAt":stamp}
                                     for key,value in values.items()} for source,values in records.items()},
                    eligibility=True, fixtureVersion=2)
