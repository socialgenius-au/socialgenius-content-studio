"""Creative frames are compact editable document properties, never arbitrary markup."""
import copy
import pytest
from app.services.carousel_validation import CREATIVE_FRAME_IDS, validate_document, CarouselValidationError

def fixture():
    frame = {"id": "deco-chamfer", "primary": "#947149", "accent": "#344334",
             "opacity": .9, "thickness": .005, "inset": .035, "gap": .02, "corner": .12}
    return {"kind": "post", "schemaVersion": 1, "id": "frame-test", "title": "Frame acceptance",
            "format": {"platformKey": "website", "formatKey": "custom", "width": 480, "height": 480},
            "pages": [{"id": "page", "background": {"kind": "solid", "color": "#ffffff"},
                       "creativeFrame": frame, "elements": [{"id": "shape", "type": "shape",
                       "shape": "ellipse", "creativeFrame": copy.deepcopy(frame)}]}]}

def test_frame_round_trip():
    doc = fixture()
    clean, assets = validate_document(doc)
    assert clean == doc
    assert not assets
    assert len(CREATIVE_FRAME_IDS) == 30

@pytest.mark.parametrize("field,value", [("id", "external.png"), ("primary", "url(bad)"), ("accent", {}),
    ("opacity", 2), ("thickness", 0), ("inset", .6), ("gap", 0), ("corner", .9), ("markup", "<path/>")])
def test_invalid_frame_refused(field, value):
    doc = fixture()
    doc["pages"][0]["creativeFrame"][field] = value
    with pytest.raises(CarouselValidationError, match="creativeFrame"):
        validate_document(doc)

def test_non_surface_refused():
    doc = fixture()
    doc["pages"][0]["elements"][0].update(type="text")
    with pytest.raises(CarouselValidationError, match="creativeFrame"):
        validate_document(doc)
