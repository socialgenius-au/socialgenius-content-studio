import pytest
from app.services.brand_kit_validation import validate_kit, BrandKitValidationError

def test_approved_applications_round_trip():
    clean, _, _ = validate_kit({"applications": {"card": 0, "website": 4}}, 1)
    assert clean["applications"] == {"card": 0, "website": 4}

@pytest.mark.parametrize("value", [{"card": 5}, {"unknown": 0}, {"card": True}, []])
def test_invalid_application_rejected(value):
    with pytest.raises(BrandKitValidationError):
        validate_kit({"applications": value}, 1)
