"""Intelligent shadow settings are preserved in project and template JSON without a schema migration."""
import copy
import pytest
from app.services.carousel_validation import validate_document, CarouselValidationError

def document():
    return {
        "kind": "post", "schemaVersion": 1, "id": "depth-test", "title": "Depth acceptance",
        "format": {"platformKey": "website", "formatKey": "custom", "width": 480, "height": 480},
        "pages": [{"id": "page", "background": {"kind": "solid", "color": "#ffffff"},
                   "elements": [{"id": "shape", "type": "shape", "shape": "ellipse",
                                 "depthEffect": {"style": "soft", "direction": 360, "distance": .01,
                                                 "blur": .02, "spread": .03, "opacity": .7,
                                                 "color": "#ff00aa", "mode": "experimental", "linked": False}}]}],
    }

@pytest.mark.parametrize("style", ["soft", "floating", "hard", "glow", "layered", "inner"])
@pytest.mark.parametrize("mode", ["coordinated", "independent", "experimental"])
def test_depth_round_trip(style, mode):
    doc = document()
    effect = doc["pages"][0]["elements"][0]["depthEffect"]
    effect.update(style=style, mode=mode)
    clean, assets = validate_document(doc)
    assert clean["pages"][0]["elements"][0]["depthEffect"] == effect
    assert not assets

@pytest.mark.parametrize("field,value", [
    ("style", "unknown"), ("mode", {}), ("direction", 361), ("distance", -.01),
    ("blur", .11), ("spread", .11), ("opacity", 1.1), ("color", "url(bad)"), ("linked", 1),
])
def test_invalid_effect_refused(field, value):
    doc = document()
    doc["pages"][0]["elements"][0]["depthEffect"][field] = value
    with pytest.raises(CarouselValidationError, match="depthEffect"):
        validate_document(doc)

def test_legacy_document_still_valid():
    doc = document()
    del doc["pages"][0]["elements"][0]["depthEffect"]
    clean, _ = validate_document(doc)
    assert clean == doc
