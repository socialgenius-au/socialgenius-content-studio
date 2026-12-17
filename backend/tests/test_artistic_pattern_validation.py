"""An artistic pattern stores a preset and independent edit controls, not markup."""
import copy
import pytest
from app.services.carousel_validation import ARTISTIC_PATTERN_CHANNELS, validate_document, CarouselValidationError

def document():
    pid = next(iter(ARTISTIC_PATTERN_CHANNELS))
    pattern = {"id": pid, "colors": ["#947149"] * ARTISTIC_PATTERN_CHANNELS[pid],
               "opacity": .25, "scale": .25, "spacing": .1, "rotation": 45,
               "position": {"x": .1, "y": -.1}, "strokeWidth": .025}
    return {"kind": "post", "schemaVersion": 1, "id": "pattern-test", "title": "Pattern acceptance",
            "format": {"platformKey": "website", "formatKey": "custom", "width": 480, "height": 480},
            "pages": [{"id": "page", "background": {"kind": "solid", "color": "#ffffff"},
                       "artisticPattern": pattern, "elements": [{"id": "shape", "type": "shape",
                       "shape": "ellipse", "artisticPattern": copy.deepcopy(pattern)}]}]}

def test_pattern_round_trip():
    doc = document()
    clean, assets = validate_document(doc)
    assert clean == doc
    assert not assets
    assert len(ARTISTIC_PATTERN_CHANNELS) == 48

@pytest.mark.parametrize("field,value", [("id", "external.png"), ("colors", []), ("ground", "url(bad)"),
    ("opacity", 2), ("scale", 0), ("spacing", .6), ("rotation", 361), ("strokeWidth", 0),
    ("position", {"x": 2, "y": 0}), ("markup", "<path/>")])
def test_invalid_pattern_refused(field, value):
    doc = document()
    doc["pages"][0]["artisticPattern"][field] = value
    with pytest.raises(CarouselValidationError, match="artisticPattern"):
        validate_document(doc)

def test_non_shape_refused():
    doc = document()
    doc["pages"][0]["elements"][0].update(type="text")
    with pytest.raises(CarouselValidationError, match="artisticPattern"):
        validate_document(doc)
