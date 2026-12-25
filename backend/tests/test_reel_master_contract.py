"""Standard-library-only contract checks; can run without database or paid services."""
import copy
import unittest
from app.services.reel_master import (
    ReelError, approved_calendar_context, available_calendar_reel_topics, brand_snapshot, initial_draft,
    link_calendar_master, validate_native_draft,
)


def strategy():
    return {"context": {"workflow": {"strategyRoom": {
        "versions": [{"version": 7, "brand": "Example", "brandKitId": 9,
                      "decisions": {"positioning": "P", "differentiation": "D", "voice": "V", "creative_dna": "DNA", "objective": "B", "pillars": "Pillars", "message": "Core", "indicators": "Measure"},
                      "months": [{"month": 1, "theme": "Theme", "objective": "Month objective"}]}],
        "calendarVersions": [7], "entries": [
            {"id": "approved", "version": 7, "approved": True, "format": "Reel", "month": 1, "title": "Topic",
             "objective": "Objective", "audience": "Audience", "message": "Message", "visual": "Visual", "cta": "Action", "platform": "Instagram",
             "publishDate": "2027-01-02", "enrichment": {"creativeApproach": "Approved"}, "status": "planned"},
            {"id": "untouched", "version": 7, "approved": True, "format": "Post", "status": "planned"},
        ]
    }}}}


class ReelContract(unittest.TestCase):
    def test_approved_context_exact_not_regenerated(self):
        entry, brief = approved_calendar_context(strategy(), "approved")
        self.assertEqual(brief["enrichment"], entry["enrichment"])
        self.assertEqual([brief[k] for k in ("positioning", "differentiation", "voice", "creativeDNA", "theme", "publishDate", "brandKitId", "businessObjective", "coreMessage")],
                         ["P", "D", "V", "DNA", "Theme", "2027-01-02", 9, "B", "Core"])
    def test_reject_unapproved_wrong_type_inactive(self):
        data = strategy()
        with self.assertRaises(ReelError):
            approved_calendar_context(data, "untouched")
        data["context"]["workflow"]["strategyRoom"]["calendarVersions"] = []
        with self.assertRaises(ReelError):
            approved_calendar_context(data, "approved")
    def test_link_idempotently_and_preserve_other_entries(self):
        doc = strategy()
        old = copy.deepcopy(doc)
        linked = link_calendar_master(doc, "approved", 8)
        self.assertEqual(link_calendar_master(linked, "approved", 8), linked)
        self.assertEqual(doc, old)
        entries = linked["context"]["workflow"]["strategyRoom"]["entries"]
        self.assertEqual(entries[0]["reelProjectId"], 8)
        self.assertEqual(entries[0]["status"], "created")
        self.assertEqual(entries[1], doc["context"]["workflow"]["strategyRoom"]["entries"][1])
        with self.assertRaises(ReelError):
            link_calendar_master(linked, "approved", 9)
    def test_calendar_options_only_unassigned_approved_active_reels(self):
        doc = strategy()
        self.assertEqual(available_calendar_reel_topics(doc), [{"id":"approved","title":"Topic","brand_kit_id":9,"date":"2027-01-02"}])
        self.assertEqual(available_calendar_reel_topics(link_calendar_master(doc,"approved",8)), [])
        doc["context"]["workflow"]["strategyRoom"]["calendarVersions"] = []
        self.assertEqual(available_calendar_reel_topics(doc), [])
    def test_brand_frozen_and_versioned(self):
        source = {"colors":{"background":"#112233","text":"#FFFFFF","primary":"#AA0000"},"logos":[{"asset_id":3}], "font_roles":{"heading":"Inter"}}
        saved = brand_snapshot(7, "Brand", source, "2026-12-24")
        source["colors"]["background"] = "#FFFFFF"
        self.assertEqual(saved["kit"]["colors"]["background"], "#112233")
        self.assertNotEqual(brand_snapshot(7, "Brand", source, "2026-12-24")["version"], saved["version"])
        self.assertIn("#112233",initial_draft("One",brand=saved)["canvasStyle"])
        self.assertIn("#AA0000",initial_draft("One",brand=saved,mode="inspired")["canvasStyle"])
        self.assertNotIn("#112233",initial_draft("One",brand=saved,mode="freedom")["canvasStyle"])
    def test_native_v3_snapshot_compatible_blank_slots(self):
        for aspect in ("9:16", "16:9", "1:1"):
            draft = initial_draft("Topic", aspect)
            validate_native_draft(draft)
            self.assertEqual([c["track"] for c in draft["clips"]], list(range(7)))
            self.assertTrue(all(c["asset"] is None and c["label"]=="Empty" for c in draft["clips"]))
    def test_reject_unsafe_clip_data(self):
        for patch in ({"asset":"local-image"},{"track":7},{"duration":0},{"duration":float("inf")}):
            draft=initial_draft("Topic")
            draft["clips"][0].update(patch)
            with self.assertRaises(ReelError):
                validate_native_draft(draft)
    def test_keyframes_bounded_and_ordered(self):
        from app.services.reel_master import validate_reel_design
        point={"timeMs":0,"dx":0,"dy":0,"scale":1,"rotation":0,"opacity":1,"easing":"linear"}
        draft=initial_draft("Fixture")
        draft["reelDesign"]={"kind":"post","schemaVersion":1,"format":{"width":1080,"height":1920},"pages":[{"elements":[{"type":"text","keyframes":[point,{**point,"timeMs":1000,"dx":.2}]}]}]}
        self.assertEqual(validate_reel_design(draft),(set(),set()))
        for invalid in ([{**point,"timeMs":-1}],[point,point],[{**point,"opacity":2}],[{**point,"scale":float("nan")}],[{**point,"easing":"unsafe"}]):
            bad=copy.deepcopy(draft)
            bad["reelDesign"]["pages"][0]["elements"][0]["keyframes"]=invalid
            with self.assertRaises(ReelError):validate_reel_design(bad)
