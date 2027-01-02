from app.services.master_positioning import select_positioning

def test_positioning_is_scoped_and_latest_approved():
    data = {"positioningProfiles": {"1": [
        {"brandKitId": 1, "version": 1, "approvedAt": "date", "fields": {"positioning": "Packaging"}},
        {"brandKitId": 1, "version": 2, "approvedAt": "date", "fields": {"positioning": "Branding"}},
        {"brandKitId": 2, "version": 3, "approvedAt": "date", "fields": {"positioning": "Foreign"}},
        {"brandKitId": 1, "version": 4, "fields": {"positioning": "Draft"}}
    ]}, "versions": [{"brandKitId": 2, "version": 1, "approvedAt": "date", "decisions": {"positioning": "Wellbeing"}}]}
    assert select_positioning(data, 1)["fields"]["Master brand positioning"] == "Branding"
    assert select_positioning(data, 2)["fields"]["positioning"] == "Wellbeing"
    assert select_positioning(data, 3) == {}
    assert select_positioning(data, None) == {}
