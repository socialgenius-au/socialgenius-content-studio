import datetime as dt
import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
import website
from audit import RULES, evaluate, next_quarter, score

class Rules(unittest.TestCase):
    def test_public_listing_flags_bad_hours_and_preserves_overnight_hours(self):
        def point(day,hour,minute=0):
            return dict(day=day,hour=hour,minute=minute)
        def checks(periods):
            return {row["label"]:row for row in app.public_profile_checks({
                "nationalPhoneNumber":"0470 ABC 123",
                "regularOpeningHours":{"periods":periods},
            })}
        overnight = {"open":point(6,19),"close":point(0,2)}
        self.assertEqual(checks([overnight])["Opening hours"]["state"],"Found")
        self.assertEqual(checks([{"open":point(0,0)}])["Opening hours"]["state"],"Found")
        flagged = checks([overnight,{"open":point(0,1),"close":point(0,1,15)},
                          {"open":point(1,18),"close":point(1,9)}])
        for text in ("overlap","15 minutes","at or before opening"):
            self.assertIn(text,flagged["Opening hours"]["detail"])
        self.assertEqual(flagged["Public phone"]["state"],"Review")
        self.assertEqual(flagged["Listing photos"]["state"],"Unavailable")

    def test_discovery_accepts_street_without_house_number(self):
        profile = {"displayName":{"text":"Budget mart"},
                   "formattedAddress":"85 Auburn Rd, Auburn NSW 2144, Australia",
                   "addressComponents":[{"types":[key],"shortText":value} for key,value in
                     (("country","AU"),("postal_code","2144"),("administrative_area_level_1","NSW"),
                      ("street_number","85"),("route","Auburn Road"))]}
        query = app.PlaceSearch(name="Budget Mart",address="Auburn Rd, Auburn NSW",postcode="2144")
        self.assertEqual(app.discovery.assess(profile,query),"exact")
        for changes in ({"address":"Auburn St, Auburn NSW"},{"address":"87 Auburn Rd, Auburn NSW"},{"postcode":"2145"}):
            self.assertEqual(app.discovery.assess(profile,query.model_copy(update=changes)),"unrelated")

    def test_discovery_accepts_arcade_unit_and_street_range(self):
        search = app.PlaceSearch(name="Nayaab Restaurant",postcode="2144",
            address="inside the auburn arcade, 15/75-77 Auburn Rd, Auburn NSW")
        fields = {"country":"AU","postal_code":"2144","administrative_area_level_1":"NSW",
                  "street_number":"75","route":"Auburn Road","subpremise":"15"}
        def listing(**overrides):
            return {"displayName":{"text":"Nayaab Restaurant"},"addressComponents":[
                {"types":[key],"shortText":value} for key,value in (fields | overrides).items()]}
        self.assertEqual(app.discovery.assess(listing(),search),"exact")
        self.assertEqual(app.discovery.assess(listing(street_number="75-77"),search),"exact")
        self.assertEqual(app.discovery.assess(listing(subpremise="16"),search),"unrelated")
        self.assertEqual(app.discovery.assess(listing(street_number="79"),search),"unrelated")
        query=next(app.discovery.search_requests(search))["textQuery"]
        self.assertIn("75-77 Auburn Rd",query)
        self.assertNotIn("inside",query)

    def test_catalogue_missing_evidence(self):
        rows = evaluate({"classification": "HYBRID"})
        self.assertEqual(len(rows), 50)
        self.assertEqual(set(RULES), {row["id"] for row in rows})
        self.assertTrue(all(row["status"] == "UNABLE_TO_VERIFY" for row in rows))
        self.assertIsNone(score(rows)["health"])

    def test_service_area_private_address(self):
        rows = evaluate({"classification": "SERVICE_AREA", "observed": {"addressPublic": False}}, ["B01", "B05"])
        self.assertEqual([row["status"] for row in rows], ["NOT_APPLICABLE", "PASS"])

    def test_normalization_and_conflict(self):
        data = {"classification": "HYBRID", "confirmed": {"phone": "+61 2 5550 0100"}, "observed": {"phone": "+61 (2) 5550-0100"}}
        self.assertEqual(evaluate(data, ["D01"])[0]["status"], "PASS")
        data["reviews"] = {"D01": {"conflict": True, "evidence": "Client raised a dispute"}}
        self.assertEqual(evaluate(data, ["D01"])[0]["status"], "REVIEW_REQUIRED")

    def test_local_phone_formats_and_conflicting_review(self):
        data = {"country":"AU","classification":"STOREFRONT",
                "confirmed":{"phone":"02 5550 0100"}, "observed":{"phone":"+61 2 5550 0100"}}
        self.assertEqual(evaluate(data, ["D01"])[0]["status"], "PASS")
        data["reviews"] = {"D01":{"status":"FAIL","evidence":"Owner reported an incorrect phone."}}
        result = evaluate(data, ["D01"])[0]
        self.assertEqual(result["status"], "REVIEW_REQUIRED")
        self.assertIn("reconciliation", result["evidence"])
        self.assertGreater(len(result["sources"]), 1)

    def test_calendar_quarter(self):
        self.assertEqual(next_quarter(dt.date(2023, 11, 30)), dt.date(2024, 2, 29))
        self.assertEqual(next_quarter(dt.date(2024, 11, 30)), dt.date(2025, 2, 28))

class WebsiteTests(unittest.TestCase):
    def test_landing_page_signals_and_redirect(self):
        html = b'<title> Example &amp; Co </title><meta name="description" content="Sydney retail"><link rel="canonical" href="/"><script type="application/ld+json">{}</script>'
        responses = [(301, [("Location", "https://store.example.com/")], b""),
                     (200, [("X-Robots-Tag","bingbot: noindex")], html)]
        with patch.object(website, "fetch", side_effect=responses) as fetch:
            result = website.inspect_website("http://store.example.com")
        self.assertEqual(fetch.call_args.args[0], "https://store.example.com/")
        self.assertTrue(result["tlsVerified"])
        self.assertFalse(result["signals"]["noindex"])
        self.assertEqual(result["signals"]["title"], "Example & Co")
        self.assertTrue(result["signals"]["jsonLdPresent"])

    def test_nonpublic_addresses_are_rejected_before_connect(self):
        with patch.object(website.socket,"getaddrinfo",return_value=[(None,None,None,None,("127.0.0.1",80))]), \
             patch.object(website.socket,"create_connection") as connect:
            result = website.inspect_website("http://public.example.com/")
        connect.assert_not_called()
        self.assertEqual(result["state"], "unavailable")


class API(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {"ENGINE_DB": directory + "/test.db", "ENGINE_PREVIEW_PHONE_SECRET":"test-preview-secret"}))
        self.enterContext(patch.multiple(app, DEMO=True, DATABASE_URL=None, STAFF_KEY="test-staff"))
        self.client = self.enterContext(TestClient(app.app))
        self.staff = {"Authorization": "Bearer demo-staff"}
        self.owner = {"Authorization": "Bearer demo-client"}

    def test_preview_is_read_only_and_uses_one_bounded_search(self):
        payload = {"name":"Example Wholesale","address":"3 Verona Street, Auburn NSW","postcode":"2144","phone":"0469 311 789"}
        profile = {"id":"one","displayName":{"text":"Example Wholesale"},"formattedAddress":"3 Verona Street, Auburn NSW 2144",
                   "addressComponents":[{"types":[key],"shortText":value} for key,value in
                       (("country","AU"),("street_number","3"),("route","Verona Street"),
                        ("postal_code","2144"),("administrative_area_level_1","NSW"))]}
        unrelated = {**profile,"id":"different","displayName":{"text":"Different Wholesale"}}
        with patch.object(app,"places_request",return_value={"places":[profile,unrelated]}) as places:
            with patch.dict(os.environ,{"ENGINE_PUBLIC_PREVIEW_REQUESTS":"0"}):
                self.assertEqual(self.client.post("/api/preview-audit",json=payload).status_code,503)
                places.assert_not_called()
            with patch.dict(os.environ,{"ENGINE_PUBLIC_PREVIEW_REQUESTS":"1"}):
                response = self.client.post("/api/preview-audit",json=payload)
                self.assertEqual(response.status_code,200)
                self.assertEqual(response.headers["Cache-Control"],"no-store")
                self.assertEqual(response.json()["profile"]["name"],"Example Wholesale")
                self.assertLess(response.json()["assessment"]["coverage"],100)
                self.assertEqual(self.client.post("/api/preview-audit",json=payload).status_code,503)
                places.assert_called_once()
        self.assertEqual(self.client.get("/api/locations").status_code,401)

    def test_preview_phone_limit_and_staff_override(self):
        payload = {"name":"Example Wholesale","address":"3 Verona Street","postcode":"2144","phone":"0469 311 789"}
        headers = {"Authorization":"Bearer test-staff"}
        with patch.dict(os.environ,{"ENGINE_PUBLIC_PREVIEW_REQUESTS":"10"}), patch.object(app,"places_request",return_value={"places":[]}) as places:
            for phone in ("0469 311 789","+61 469 311 789"):
                self.assertEqual(self.client.post("/api/preview-audit",json={**payload,"phone":phone}).status_code,200)
            self.assertEqual(self.client.post("/api/preview-audit",json=payload).status_code,429)
            self.assertEqual(self.client.post("/api/preview-audit/grant",json={"phone":payload["phone"]},headers=self.owner).status_code,403)
            self.assertEqual(self.client.post("/api/preview-audit/grant",json={"phone":payload["phone"]},headers=headers).status_code,204)
            self.assertEqual(self.client.post("/api/preview-audit",json=payload).status_code,200)
            self.assertEqual(self.client.post("/api/preview-audit",json=payload).status_code,429)
            self.assertEqual(places.call_count,3)

    def test_preview_rejects_wrong_postcode_and_labels_example(self):
        payload = {"name":"Harbour Appliance Co.","address":"10 Example Street","postcode":"2000","phone":"0469 311 789"}
        example = self.client.post("/api/preview-audit",json={**payload,"demo":True})
        self.assertEqual(example.json()["source"],"Fictional example")
        self.assertTrue(example.json()["findings"])
        wrong = {"id":"one","displayName":{"text":payload["name"]},"formattedAddress":"10 Example Street",
                 "addressComponents":[{"types":["postal_code"],"shortText":"3000"}]}
        with patch.dict(os.environ,{"ENGINE_PUBLIC_PREVIEW_REQUESTS":"1"}), patch.object(app,"places_request",return_value={"places":[wrong]}):
            self.assertEqual(self.client.post("/api/preview-audit",json=payload).json(),{"outcome":"no_reliable_match"})

    def qualify_storefront(self, staff, path):
        evidence = {"genuine":True,"leadOnly":False,"premises":"commercial","customersVisit":True,
                    "visitsCustomers":False,"staffed":True,"signage":True}
        result = self.client.put(path+"/qualification",headers=staff,json={"answers":evidence,"reference":"Staff storefront evidence"})
        self.assertEqual(result.json()["category"],1)

    def create_live_location(self, qualify=True):
        staff = {"Authorization": "Bearer test-staff"}
        created = self.client.post("/api/locations", headers=staff, json={
            "name": "Unit Test Company", "city": "Sydney", "country": "AU",
            "timezone": "Australia/Sydney", "industry": "Retail",
            "classification": "STOREFRONT",
        })
        self.assertEqual(created.status_code, 201)
        path = "/api/locations/" + created.json()["id"]
        if qualify:
            self.qualify_storefront(staff,path)
        return staff, path, created.json()

    def test_places_link_retains_only_identifier_and_competitor_lookup_excludes_subject(self):
        staff, path, _ = self.create_live_location()
        remote = {"id": "company-1", "displayName": {"text": "Unit Test Company"}, "rating": 4.8, "addressComponents":[{"types":["country"],"shortText":"AU"}]}
        with patch.dict(os.environ,{"GOOGLE_PLACES_API_KEY":"test-key"}), patch.object(app, "places_request", return_value=remote) as places:
            proof = self.client.post("/api/discovery/verify/company-1",headers=staff,json={"name":"Unit Test Company"}).json()["proof"]
            self.assertEqual(self.client.put(path+"/place",headers=staff,json={"placeId":"other-company","proof":proof}).status_code,409)
            link = self.client.put(path+"/place", headers=staff, json={"placeId":"company-1","proof":proof})
            self.assertEqual(link.json(), {"placeId": "company-1"})
            self.assertEqual(self.client.get(path+"/place", headers=staff).json()["profile"], remote)
            places.assert_called_with("places/company-1", unittest.mock.ANY)
        location = self.client.get(path, headers=staff).json()
        self.assertNotIn("Provider data", str(location))
        self.assertNotIn("rating", location)
        with patch.object(app, "places_request", return_value={"places": [remote, {"id":"rival-1"}]}) as places:
            result = self.client.post(path+"/competitors", headers=staff,
                                      json={"category":"Retail","area":"Sydney"})
            self.assertEqual(result.json()["places"], [{"id":"rival-1"}])
            self.assertEqual(places.call_args.args[2]["regionCode"], "AU")
        self.assertEqual(self.client.get(path+"/place", headers=self.owner).status_code, 404)

    def test_profile_evidence_correction_recheck_and_intelligence(self):
        staff, path, location = self.create_live_location()
        with app.database() as db:
            app.query(db, "INSERT INTO identities VALUES (?,?,?,?,?,?)",
                      "test-client", "Test client", "client", location["client"],
                      app.hashlib.sha256(b"test-client-token").hexdigest(), "2099-01-01")
        owner = {"Authorization": "Bearer test-client-token"}
        confirmed = {"field":"phone","value":"+61 2 5550 9001","side":"confirmed","reference":"Owner records"}
        observed = {**confirmed,"value":"+61 2 5550 9002","side":"observed","reference":"Listing screenshot"}
        for item in (confirmed, observed):
            outcome = self.client.put(path+"/profile-evidence", headers=staff, json=item)
            self.assertEqual(outcome.status_code, 200, outcome.text)
        invalid = self.client.put(path+"/profile-evidence", headers=staff, json={**observed, "value": True})
        self.assertEqual(invalid.status_code, 422)
        audit = self.client.post(path+"/audits", headers=staff, json={"kind":"onboarding"}).json()
        rule = next(row for row in audit["results"] if row["id"] == "D01")
        self.assertEqual(rule["status"], "REVIEW_REQUIRED")
        self.assertEqual([item["reference"] for item in rule["sources"]], ["Listing screenshot","Owner records"])
        correction = path+"/corrections/D01"
        payload = {"version":1,"value":confirmed["value"],"reference":"Fresh listing screenshot"}
        self.assertEqual(self.client.post(correction+"/reassess", headers=staff, json=payload).status_code,409)
        self.assertEqual(self.client.post(correction,headers=owner,json={"version":1,"decision":"approve"}).status_code,200)
        self.assertEqual(self.client.post(correction+"/reassess",headers=owner,json=payload).status_code,403)
        failed = self.client.post(correction+"/reassess",headers=staff,json={**payload,"value":observed["value"]})
        self.assertEqual(failed.json()["state"],"VERIFICATION_FAILED")
        approved = self.client.post(correction+"/reassess", headers=staff, json=payload)
        self.assertEqual(approved.json()["state"], "VERIFIED", approved.text)
        self.assertEqual(self.client.post(correction+"/reassess", headers=staff, json=payload).json(), approved.json())
        snapshot = self.client.get(path+"/intelligence", headers=owner).json()
        assessment = snapshot["assessment"]
        self.assertEqual(len(assessment["results"]), 50)
        self.assertEqual(next(row for row in assessment["results"] if row["id"]=="D01")["status"], "PASS")
        self.assertEqual(self.client.get(path+"/intelligence",headers=self.owner).status_code,404)

    def test_reassessment_records_and_resolves_one_monitoring_event(self):
        staff, path, _ = self.create_live_location()
        phone = {"field":"phone","value":"02 5550 9001","side":"confirmed","reference":"Business records"}
        observed = {**phone, "side":"observed", "reference":"Listing screenshot"}
        for body in (phone, observed):
            self.assertEqual(self.client.put(path+"/profile-evidence",headers=staff,json=body).status_code,200)
        self.assertEqual(self.client.post(path+"/audits",headers=staff,json={"kind":"onboarding"}).status_code,200)
        self.client.put(path+"/profile-evidence",headers=staff,json={**observed,"value":"02 5550 9002"})
        for _ in range(2):
            self.assertEqual(self.client.post(path+"/audits",headers=staff,json={"kind":"reassessment"}).status_code,200)
        events = self.client.get(path+"/intelligence",headers=staff).json()["openMonitoringEvents"]
        self.assertEqual([event["ruleId"] for event in events], ["D01"])
        self.client.put(path+"/profile-evidence",headers=staff,json=observed)
        self.client.post(path+"/audits",headers=staff,json={"kind":"reassessment"})
        self.assertEqual(self.client.get(path+"/intelligence",headers=staff).json()["openMonitoringEvents"], [])
        self.assertIn("resolvedAt", self.client.get(path,headers=staff).json()["monitoringEvents"][0])

    @staticmethod
    def place(name, identifier, country="AU", state="NSW", postcode="2144", number="3"):
        fields={"country":country,"administrative_area_level_1":state,"postal_code":postcode,
                "street_number":number,"route":"Verona Street","locality":"Auburn"}
        return {"id":identifier,"displayName":{"text":name},"addressComponents":[
            {"types":[key],"shortText":value,"longText":value} for key,value in fields.items()]}

    def test_discovery_geography_matching_and_bounded_fallback(self):
        staff={"Authorization":"Bearer test-staff"}
        smplee=self.place("Smplee Packaging","smplee")
        outsider=self.place("Smplee Packaging","wrong-country","US","WA","98001")
        other=self.place("Social Genius","social")
        request={"name":"Smplee Packaging","city":"Auburn","state":"NSW","postcode":"2144",
                 "address":"3 Verona Street, Auburn NSW 2144, Australia"}
        with patch.object(app,"places_request",side_effect=[{"places":[outsider,other]},{"places":[smplee]}]) as places:
            response=self.client.post("/api/discovery/search",headers=staff,json=request)
            self.assertEqual([row["id"] for row in response.json()["places"]],["smplee"])
            self.assertEqual(response.json()["places"][0]["match"],"exact")
            self.assertEqual(places.call_count,2)
            self.assertEqual(places.call_args_list[0].args[2]["regionCode"],"AU")
            self.assertIn("locationBias",places.call_args_list[0].args[2])
        with patch.object(app,"places_request",return_value={"places":[smplee]}) as places:
            no_match=self.client.post("/api/discovery/search",headers=staff,json={**request,"address":"33 Verona Street"})
            self.assertEqual(no_match.json()["outcome"],"no_reliable_match")
            self.assertEqual(places.call_count,4)
        with patch.object(app,"places_request",return_value={"places":[self.place("Smplee Packagings","nearby")]}) as places:
            near=self.client.post("/api/discovery/search",headers=staff,json={"name":"Smplee Packaging"})
            self.assertEqual(near.json()["places"][0]["match"],"possible")
            self.assertEqual(places.call_args_list[0].args[2]["textQuery"],"Smplee Packaging")

    def test_direct_google_maps_links_verify_identity(self):
        staff={"Authorization":"Bearer test-staff"}
        smplee=self.place("Smplee Packaging","smplee")
        link="https://www.google.com/maps/search/?api=1&query=Smplee&query_place_id=smplee"
        with patch.dict(os.environ,{"GOOGLE_PLACES_API_KEY":"test"}), patch.object(app,"places_request",return_value=smplee) as places:
            lookup=self.client.post("/api/discovery/search",headers=staff,json={"name":"Smplee Packaging","locator":link})
            self.assertEqual(lookup.json()["direct"]["match"],"exact")
            self.assertTrue(lookup.json()["direct"]["proof"])
            self.assertEqual(places.call_count,1)
            wrong=self.client.post("/api/discovery/search",headers=staff,json={"name":"Social Genius","locator":"smplee"})
            self.assertIsNone(wrong.json()["direct"])
            blocked=self.client.post("/api/discovery/search",headers=staff,json={"name":"Smplee Packaging","locator":"https://www.google.com@example.org/maps/?query_place_id=smplee"})
            self.assertEqual(blocked.status_code,422)
            self.assertEqual(places.call_count,2)

    def test_provider_smoke_uses_two_distinct_ids(self):
        a={**self.place("Smplee Packaging","smplee"),"nationalPhoneNumber":"0469 311 789"}
        b={**self.place("Social Genius","social"),"websiteUri":"https://socialgenius.com.au"}
        responses=[{"places":[a]},a,{"places":[a]},a,{"places":[b]},b,{"places":[b]},b]
        with patch.dict(os.environ,{"ENGINE_DISCOVERY_PILOT_TEST":"1"}), patch.object(app,"places_request",side_effect=responses) as places:
            with self.assertLogs(app.LOGGER,level="WARNING") as logs:
                app.places_smoke_check()
        self.assertEqual(places.call_count,8)
        self.assertIn("distinct IDs verified: True",logs.output[-1])

    def test_website_monitoring_updates_audit_once_and_preserves_website_evidence(self):
        staff, path, _ = self.create_live_location()
        site = "https://business.example.com/"
        for side in ("confirmed", "observed"):
            body = {"field":"website","value":site,"side":side,"reference":"Business website record"}
            self.assertEqual(self.client.put(path+"/profile-evidence",headers=staff,json=body).status_code,200)
        self.assertEqual(self.client.post(path+"/audits",headers=staff,json={"kind":"onboarding"}).status_code,200)
        self.assertEqual(self.client.put(path+"/website-monitoring",headers=self.owner,json={"enabled":True}).status_code,403)
        settings = self.client.put(path+"/website-monitoring",headers=staff,json={"enabled":True})
        self.assertTrue(settings.json()["enabled"])
        check = {"state":"observed","source":site,"finalUrl":site,"status":200,"tlsVerified":True}
        with patch.object(app,"inspect_website",return_value=check) as inspector:
            app.process_website_schedule()
            app.process_website_schedule()
        inspector.assert_called_once_with(site)
        snapshot = self.client.get(path+"/intelligence",headers=staff).json()
        rows = {row["id"]:row for row in snapshot["assessment"]["results"]}
        for code in ("D04","D05"):
            self.assertEqual(rows[code]["status"],"PASS")
            self.assertEqual(rows[code]["sources"][0]["source"],"first-party website check")
        self.assertGreater(self.client.get(path,headers=staff).json()["websiteMonitoring"]["nextAt"], app.stamp())

    def test_optional_rule_exclusion_requires_reference(self):
        staff, path, _ = self.create_live_location()
        self.client.post(path+"/audits", headers=staff, json={"kind":"onboarding"})
        self.assertEqual(self.client.put(path+"/applicability/A01",headers=staff,
                                        json={"applies":False,"reference":"Owner confirmation"}).status_code,422)
        self.assertEqual(self.client.put(path+"/applicability/D07",headers=staff,
                                        json={"applies":False,"reference":"Owner confirms no bookings or ordering"}).status_code,200)
        assessment = self.client.get(path+"/intelligence",headers=staff).json()["assessment"]
        row = next(row for row in assessment["results"] if row["id"] == "D07")
        self.assertEqual(row["status"], "NOT_APPLICABLE")
        self.assertEqual(row["sources"][0]["reference"], "Owner confirms no bookings or ordering")
        self.client.put(path+"/applicability/D07",headers=staff,json={"applies":True,"reference":"Online ordering introduced"})
        assessment = self.client.get(path+"/intelligence",headers=staff).json()["assessment"]
        self.assertEqual(next(row for row in assessment["results"] if row["id"] == "D07")["status"],"UNABLE_TO_VERIFY")

    def test_no_session(self):
        self.assertEqual(self.client.get("/api/locations").status_code, 401)

    def test_demo_tenant_isolation(self):
        self.assertEqual(len(self.client.get("/api/locations", headers=self.staff).json()), 10)
        self.assertEqual(len(self.client.get("/api/locations", headers=self.owner).json()), 1)
        self.assertEqual(self.client.get("/api/locations/demo-2", headers=self.owner).status_code, 404)
        self.assertEqual(self.client.get("/api/locations/demo-1", headers={"Authorization": "Bearer test-staff"}).status_code, 404)

    def test_exception_is_targeted(self):
        url = "/api/locations/demo-1/audits"
        result = self.client.post(url, headers=self.staff, json={"kind": "exception", "exception": "hours"})
        self.assertEqual([row["id"] for row in result.json()["results"]], ["C01","C02"])
        self.assertEqual(self.client.post(url, headers=self.owner, json={"kind": "onboarding"}).status_code, 403)

    def test_approval_version_and_role(self):
        url = "/api/locations/demo-1/corrections/D01"
        self.assertEqual(self.client.post(url, headers=self.staff, json={"decision": "approve", "version": 1}).status_code, 403)
        self.assertEqual(self.client.post(url, headers=self.owner, json={"decision": "approve", "version": 2}).status_code, 409)
        allowed = self.client.post(url, headers=self.owner, json={"decision": "approve", "version": 1})
        self.assertEqual(allowed.json()["state"], "APPROVED")

    def test_pdf(self):
        pdf = self.client.get("/api/locations/demo-1/report.pdf", headers=self.owner)
        self.assertTrue(pdf.content.startswith(b"%PDF"))
        self.assertEqual(self.client.get("/api/locations/demo-2/report.pdf", headers=self.owner).status_code, 404)

    def test_quarterly_worker_idempotency(self):
        staff = {"Authorization": "Bearer test-staff"}
        created = self.client.post("/api/locations", headers=staff, json={
            "name": "Unit Test Company", "city": "Sydney", "country": "AU",
            "timezone": "Australia/Sydney", "industry": "Retail",
            "classification": "STOREFRONT",
        })
        path = "/api/locations/" + created.json()["id"]
        self.qualify_storefront(staff,path)
        self.assertEqual(self.client.post(path + "/audits", headers=staff, json={"kind": "onboarding"}).status_code, 200)
        with app.database() as db:
            location = app.get(db, created.json()["id"], None)
            location["next"] = "2020-01-01"
            app.save(db, location)
        app.process_schedule()
        app.process_schedule()
        self.assertEqual([run["kind"] for run in self.client.get(path, headers=staff).json()["audits"]], ["quarterly","onboarding"])

    def test_photo_and_public_pin(self):
        import io
        from PIL import Image

        staff = {"Authorization": "Bearer test-staff"}
        sample = {"name": "Unit Test Company", "city": "Sydney", "country": "AU",
                  "timezone": "Australia/Sydney", "industry": "Retail"}
        storefront = self.client.post("/api/locations", headers=staff, json={
            **sample, "classification": "STOREFRONT",
        }).json()
        service = self.client.post("/api/locations", headers=staff, json={
            **sample, "classification": "SERVICE_AREA",
        }).json()
        store_path = "/api/locations/" + storefront["id"]
        service_path = "/api/locations/" + service["id"]
        coords = {"name": sample["name"], "latitude": -33.8, "longitude": 151.1}
        self.assertEqual(self.client.put(store_path + "/information", headers=staff, json=coords).status_code, 200)
        self.assertEqual(self.client.put(service_path + "/information", headers=staff, json=coords).status_code, 422)
        self.assertEqual(self.client.put(store_path + "/front-photo", headers=staff, content=b"bad").status_code, 422)
        buffer = io.BytesIO()
        Image.new("RGB", (40, 50), "blue").save(buffer, "PNG")
        response = self.client.put(store_path + "/front-photo", headers=staff, content=buffer.getvalue())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(store_path + "/front-photo", headers=self.owner).status_code, 404)
        photo = self.client.get(store_path + "/front-photo", headers=staff)
        self.assertEqual(photo.headers["content-type"], "image/webp")
        self.assertEqual(Image.open(io.BytesIO(photo.content)).size, (40, 50))

    def test_full_rule_scenarios_and_simulation(self):
        expectations = {
            "demo-2": {"PASS":42, "NOT_APPLICABLE":8},
            "demo-3": {"PASS":49, "NOT_APPLICABLE":1},
        }
        for identifier, expected in expectations.items():
            doc = self.client.get("/api/locations/"+identifier, headers=self.staff).json()
            self.assertEqual(doc["fullAssessment"]["counts"], expected)
            for row in doc["fullAssessment"]["results"]:
                if row["status"] == "PASS":
                    self.assertTrue(row["sources"], row["id"])
                if row["status"] == "NOT_APPLICABLE":
                    self.assertIsNone(row["current"])
        staff = {"Authorization":"Bearer test-staff"}
        simulation = self.client.post("/api/simulations", headers=staff).json()
        owner = {"Authorization":"Bearer "+simulation["clientToken"]}
        prefix = "/api/locations/"+simulation["id"]
        before = self.client.get(prefix, headers=owner).json()
        ten = ["A02","B01","B03","C01","D01","D03","E01","F04","F05","G01"]
        self.assertEqual(len(before["fullAssessment"]["results"]),50)
        self.assertEqual(self.client.get(prefix, headers=self.owner).status_code,404)
        for code in ten:
            self.assertIn(code, before["corrections"])
            path = prefix+"/corrections/"+code
            self.assertEqual(self.client.post(path+"/simulate",headers=staff,json={"decision":"simulate","version":1}).status_code,409)
            self.assertEqual(self.client.post(path,headers=owner,json={"decision":"approve","version":1}).status_code,200)
            result = self.client.post(path+"/simulate",headers=staff,json={"decision":"simulate","version":1})
            self.assertEqual(result.json()["state"],"VERIFIED",result.text)
            repeat = self.client.post(path+"/simulate",headers=staff,json={"decision":"simulate","version":1})
            self.assertEqual(repeat.json()["history"],result.json()["history"])
        after = self.client.get(prefix,headers=owner).json()
        self.assertEqual(after["fullAssessment"]["counts"],{"PASS":49,"NOT_APPLICABLE":1})
        self.assertIsNone(before.get("next"))
        self.assertTrue(after["next"])

    def test_each_rule_has_evidence_or_a_documented_exclusion(self):
        from fixtures import fixture
        location = {"name":"Synthetic hybrid","city":"Sydney","classification":"HYBRID"}
        fixture(location, False, "2026-11-28T00:00:00+00:00")
        for result in evaluate(location):
            with self.subTest(rule=result["id"]):
                self.assertEqual(result["status"], "PASS")
                self.assertIsNotNone(result["sources"][0]["recordedAt"])

    def test_identity_revocation_and_expiring_simulation(self):
        staff = {"Authorization":"Bearer test-staff"}
        work = self.client.post("/api/simulations",headers=staff).json()
        identity = self.client.post("/api/identities",headers=staff,json={
            "name":"Named approver","role":"client","tenant":work["id"],
        }).json()
        headers={"Authorization":"Bearer "+identity["token"]}
        path="/api/locations/"+work["id"]
        self.assertEqual(self.client.get(path,headers=headers).status_code,200)
        self.assertEqual(self.client.delete("/api/identities/"+identity["id"],headers=staff).status_code,204)
        self.assertEqual(self.client.get(path,headers=headers).status_code,401)
        with app.database() as db:
            location=app.get(db,work["id"],None)
            location["deleteAfter"]="2020-01-01T00:00:00+00:00"
            app.save(db,location)
        app.process_schedule()
        self.assertEqual(self.client.get(path,headers=staff).status_code,404)

    def test_live_pilot_uses_only_one_google_read_and_does_not_persist_google_content(self):
        import time
        from unittest.mock import patch
        import pilot
        env = {"ENGINE_GBP_PILOT":"1","ENGINE_GBP_CLIENT_ID":"test-client",
               "ENGINE_GBP_CLIENT_SECRET":"test-secret","ENGINE_GBP_LOCATION_ID":"1234"}
        with patch.dict(os.environ, env), TestClient(app.app, base_url="https://testserver") as client:
            self.assertEqual(client.post("/api/pilot/google/start",headers=self.staff).status_code,403)
            staff = {"Authorization":"Bearer test-staff"}
            self.assertEqual(client.post("/api/pilot/google/start",headers=staff).status_code,200)
            proof = client.cookies.get(pilot.COOKIE)
            deadline = str(int(time.time()) + 300)
            state = deadline + "." + pilot.signature("test-secret",proof,deadline)
            profile = {"name":"locations/1234","title":"Smplee Packaging","websiteUri":"https://test.example",
                       "storefrontAddress":{"addressLines":["3 Verona Street"]}}
            with patch.object(pilot,"fetch_json",side_effect=[{"access_token":"mock"},profile]) as network:
                rejected = client.get("/api/pilot/google/callback",params={"code":"test","state":"bad"})
                self.assertEqual(rejected.status_code,400)
                self.assertEqual(network.call_count,0)
                response = client.get("/api/pilot/google/callback",params={"code":"test","state":state})
                self.assertEqual(response.status_code,200,response.text)
                self.assertIn("https://test.example",response.text)
                self.assertEqual(response.headers["Cache-Control"],"no-store")
                self.assertEqual([call.args[0].get_method() for call in network.call_args_list],["POST","GET"])
                self.assertTrue(network.call_args_list[1].args[0].full_url.startswith(pilot.LOCATION+"1234?"))
            location = client.get("/api/locations/"+pilot.PILOT_ID,headers=staff).json()
            self.assertEqual(location["audits"],[])
            self.assertNotIn("observed",location)
            self.assertEqual(client.get("/api/locations/"+pilot.PILOT_ID,headers=self.staff).status_code,404)

    def test_qualification_client_lifecycle_and_audit_gate(self):
        staff,path,location = self.create_live_location(qualify=False)
        audit = path+"/audits"
        q = path+"/qualification"
        self.assertEqual(self.client.post(audit,headers=staff,json={"kind":"onboarding"}).status_code,409)
        identity = self.client.post("/api/identities",headers=staff,json={"role":"client","name":"Named client","tenant":location["client"]}).json()
        client = {"Authorization":"Bearer "+identity["token"]}
        self.assertEqual(self.client.get(q,headers=self.owner).status_code,404)
        self.assertEqual(self.client.post(q+"/request",headers=staff,json={"message":"Confirm whether customers visit your premises."}).status_code,200)
        facts = {"genuine":True,"leadOnly":False,"premises":"home","customersVisit":False,"visitsCustomers":True,"publicAddress":True}
        reply = self.client.put(q,headers=client,json={"answers":facts,"reference":"The business delivers to customers."}).json()
        self.assertEqual(reply["title"],"We need a little more information")
        self.assertEqual(reply["requests"][0]["state"],"response_received")
        case = self.client.put(q,headers=staff,json={"answers":facts,"reference":"Staff verified delivery service.","risk":"High"}).json()
        self.assertEqual(case["category"],2)
        version = case["case"]["version"]
        def advance(action,actor,expected):
            result = self.client.post(q+"/case",headers=actor,json={"action":action,"version":version,"evidence":"Documented confirmation"})
            self.assertEqual(result.status_code,expected,result.text)
            return result.json()
        advance("completed",staff,409)
        advance("approve",client,200)
        advance("review",staff,200)
        advance("completed",staff,200)
        self.assertEqual(advance("verify",staff,200)["case"]["state"],"VERIFIED")
        self.assertEqual(self.client.post(audit,headers=staff,json={"kind":"onboarding"}).status_code,200)
        online = {"customersVisit":False,"visitsCustomers":False,"premises":"online","exception":False}
        self.assertEqual(self.client.put(q,headers=staff,json={"answers":online,"reference":"Documented online-only operation"}).json()["category"],3)
        self.assertEqual(self.client.put(q,headers=staff,json={"answers":online,"reference":"Documented online-only operation","confirmDecline":True}).json()["category"],4)
        self.assertEqual(self.client.post(audit,headers=staff,json={"kind":"reassessment"}).status_code,409)
        public = self.client.get(q,headers=client).json()
        self.assertEqual(public["title"],"This service is not suitable at present")
        self.assertNotIn("category", public)
        self.assertNotIn("qualification",self.client.get(path,headers=client).json())
        self.qualify_storefront(staff,path)

    def test_qualification_scenarios(self):
        from eligibility import assess
        base = {"genuine":True,"leadOnly":False,"customersVisit":True,"visitsCustomers":False,
                "premises":"commercial","staffed":True,"signage":True}
        cases = [(base,1),({**base,"visitsCustomers":True},1),
                 ({**base,"customersVisit":False,"visitsCustomers":True,"premises":"home","publicAddress":False},1),
                 ({**base,"customersVisit":False,"visitsCustomers":True,"publicAddress":True},2),
                 ({**base,"premises":"coworking","staffed":False},3),({**base,"premises":"online"},3),
                 ({**base,"premises":"virtual"},4),({**base,"leadOnly":True},4),
                 ({**base,"customersVisit":False,"premises":"online","exception":False},4),({},3)]
        for values,wanted in cases:
            self.assertEqual(assess({key:{"value":value} for key,value in values.items()})["category"],wanted)

    def test_usage_counts_and_cap(self):
        staff = {"Authorization":"Bearer test-staff"}
        with patch.dict(os.environ, {"ENGINE_PLACES_DAILY_LIMIT":"2","ENGINE_PLACES_ESTIMATE_USD":"0.02"}), patch.object(app,"places_request",return_value={"places":[]} ) as retrieval:
            for _ in range(2):
                response = self.client.post("/api/discovery/search",headers=staff,json={"name":"Sample business","country":""})
                self.assertEqual(response.status_code,200)
                self.assertEqual(response.headers["cache-control"],"no-store")
            self.assertEqual(self.client.post("/api/discovery/search",headers=staff,json={"name":"Sample business","country":""}).status_code,429)
            self.assertEqual(retrieval.call_count,2)
        self.assertEqual(self.client.post("/api/qualification/usage/avoided",headers=staff).status_code,204)
        usage = self.client.get("/api/qualification/usage",headers=staff).json()
        self.assertEqual((usage["requests"],usage["success"],usage["avoided"]),(2,2,1))

    def test_maps_resolution_uses_official_provider_and_reuses_details(self):
        staff = {"Authorization":"Bearer test-staff"}
        for url in ("https://maps.app.goo.gl/AbC123",
                    "https://www.google.com/maps/place/Smplee+Packaging/data=!1s0x123:0xab"):
            remote = self.place("Smplee Packaging","ChIJ-test")
            with patch.dict(os.environ,{"GOOGLE_PLACES_API_KEY":"test-places","GOOGLE_MAPS_RESOLUTION_API_KEY":"test-resolver"}), patch.object(app,"google_json",side_effect=[{"entities":[{"place":"places/ChIJ-test"}]},remote]) as calls:
                response = self.client.post("/api/discovery/search",headers=staff,json={"name":"Smplee Packaging","locator":url})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()["direct"]["profile"]["id"],"ChIJ-test")
                self.assertEqual(response.headers["cache-control"],"no-store")
                self.assertEqual(calls.call_count,2)
                self.assertEqual(calls.call_args_list[0].args,(
                    "https://mapstools.googleapis.com/v1:resolveMapsUrls","Google Maps Resolution","test-resolver",{"urls":[url]}))
                self.assertEqual(calls.call_args_list[1].args[0],"https://places.googleapis.com/v1/places/ChIJ-test")

    def test_failed_resolution_never_fetches_place_details(self):
        staff = {"Authorization":"Bearer test-staff"}
        for payload,wanted in [
            ({"entities":[{}],"failedRequests":{"0":{"code":3}}},422),
            ({"entities":[{"place":"places/0xabcd"}]},502),
            ({"entities":[{"place":"places/g/11_1xf0njm"}]},502),
        ]:
            with patch.object(app,"google_json",return_value=payload) as sent:
                response = self.client.post("/api/discovery/search",headers=staff,json={
                    "name":"Smplee Packaging","locator":"https://maps.app.goo.gl/AbC123"})
                self.assertEqual(response.status_code,wanted,response.text)
                self.assertEqual(sent.call_count,1)

    def test_guided_routes_are_tenant_scoped_and_keep_identity_proof(self):
        staff,path,location = self.create_live_location(qualify=False)
        token = self.client.post("/api/identities",headers=staff,json={"role":"client","name":"Pilot client","tenant":location["client"]}).json()["token"]
        client = {"Authorization":"Bearer "+token}
        criteria={"name":"Unit Test Company","country":"US"}
        place=self.place("Unit Test Company","ChIJ-unit")
        with patch.dict(os.environ,{"GOOGLE_PLACES_API_KEY":"test"}), patch.object(app,"places_request",side_effect=[{"places":[place]},place]) as provider:
            self.assertEqual(self.client.post(path+"/guided-discovery",headers=self.owner,json=criteria).status_code,403)
            self.assertEqual(self.client.post(path+"/guided-discovery",headers=client,json={"name":"Other business"}).status_code,422)
            response=self.client.post(path+"/guided-discovery",headers=client,json=criteria)
            self.assertEqual(response.json()["places"][0]["match"],"exact")
            self.assertEqual(provider.call_args.args[2]["regionCode"],"AU")
            proof=self.client.post(path+"/guided-discovery/ChIJ-unit",headers=client,json=criteria).json()["proof"]
            link=self.client.put(path+"/guided-discovery",headers=client,json={"proof":proof,"placeId":"ChIJ-unit"})
            self.assertEqual(link.json(),{"placeId":"ChIJ-unit"})
            self.assertEqual(provider.call_count,2)
        self.assertEqual(self.client.get(path,headers=client).json()["placeId"],"ChIJ-unit")
        self.assertEqual(self.client.get(path,headers=self.owner).status_code,404)
