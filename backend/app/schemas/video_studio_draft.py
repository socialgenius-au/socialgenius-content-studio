from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class VideoStudioDraftCreate(BaseModel):
    name: str
    project_json: dict


class VideoStudioDraftUpdate(BaseModel):
    name: str
    project_json: dict
    expected_reel_revision: int | None = None


class ReelReviewAction(BaseModel):
    revision: int = Field(gt=0)
    action: Literal["review", "approve"]


class ReelMasterCreate(BaseModel):
    pathway: Literal["independent", "calendar", "reference"]
    request_key: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_.:-]+$")
    topic_id: str | None = Field(default=None, max_length=100)
    brand_kit_id: int | None = Field(default=None, gt=0)
    brand_mode: Literal["respect", "inspired", "freedom"] = "respect"
    aspect: Literal["9:16", "16:9", "1:1"] = "9:16"
    brief: dict = Field(default_factory=dict)
    reference_id: int | None = Field(default=None, gt=0)
    handoff_id: int | None = Field(default=None, gt=0)



# List view — deliberately omits project_json (Requirement: "Each saved draft must at minimum
# display: name, last saved/updated date/time, an Open/Continue action" — the list only needs
# to render that, not ship every clip/overlay/asset over the wire for every row).
class VideoStudioDraftSummary(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    name: str
    created_at: datetime
    updated_at: datetime



# Full detail view — used only by GET /{id}, which is what "Open/Continue Editing" calls.
class VideoStudioDraftResponse(VideoStudioDraftSummary):
    project_json: dict
