"""Commercial configuration and pure quota maths (money is integer USD micros, not floats)."""
from datetime import datetime, timezone
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator

NonNegative = Annotated[int, Field(strict=True, ge=0, le=10**12)]
TOOLS = ("post_creator", "carousel_creator", "reel_creator", "communications", "lead_hub", "intelligence",
         "brand_kit", "manual_edit", "preview", "save", "download", "export")
METRICS = ("posts", "carousels", "slides", "reels", "ai_images", "video_seconds", "revisions", "api_requests",
           "communications", "lead_hub", "intelligence")
BASE_FEATURES = {k: k in ("post_creator", "brand_kit", "manual_edit", "preview", "save", "download", "export") for k in TOOLS}


class PlanConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    features: dict[str, bool] = Field(default_factory=lambda: dict(BASE_FEATURES))
    allowances: dict[str, NonNegative | None] = Field(default_factory=lambda: dict.fromkeys(METRICS))
    alternatives: Annotated[int, Field(strict=True, ge=1, le=100)] = 1
    seat_limit: Annotated[int, Field(strict=True, ge=1, le=10000)] = 1
    client_limit: NonNegative | None = 1
    brand_kit_limit: NonNegative | None = None
    price_minor: NonNegative | None = None
    seat_price_minor: NonNegative | None = None
    currency: str | None = None
    billing_period: Literal["month", "year"] | None = None
    trial_days: NonNegative | None = None
    promotional_allowances: dict[str, NonNegative] = Field(default_factory=dict)
    monthly_api_budget_micros: NonNegative | None = None
    allowance_mode: Literal["per_seat", "pooled"] = "per_seat"
    revision_policy: Literal["separate", "post", "included"] = "separate"

    @field_validator("features", "allowances", "promotional_allowances")
    @classmethod
    def keys(cls, value):
        import re
        if len(value) > 100 or any(not re.fullmatch(r"[a-z][a-z0-9_]{0,49}", k) for k in value):
            raise ValueError("Invalid metric or feature identifiers")
        return value

    @field_validator("currency")
    @classmethod
    def currency_code(cls, value):
        if value is not None and (len(value) != 3 or not value.isascii() or not value.isalpha() or value != value.upper()):
            raise ValueError("Currency must be an uppercase three-letter code")
        return value


def initial_plans():
    for code, name, posts, alternatives, seats in (
        ("free", "Free", 5, 1, 1), ("pro", "Pro", 10, 1, 1), ("plus", "Plus", None, 4, 1),
        ("business_single", "Business Single", None, 1, 1), ("business_team", "Business Team", None, 1, 5),
    ):
        config = PlanConfig(alternatives=alternatives, seat_limit=seats,
                            price_minor=0 if code == "free" else None,
                            allowances={**dict.fromkeys(METRICS), "posts": posts})
        yield code, name, config.model_dump()


def month(now=None):
    return (now or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m")


def allowance(config: PlanConfig, metric: str):
    base = config.allowances.get(metric)
    return None if base is None else base + config.promotional_allowances.get(metric, 0)


def held_usage(row):
    if row.state in ("reserved", "uncertain"):
        return row.planned
    # Failed requests can still incur provider costs and operational units, but do not consume
    # customer content limits. Internal provider metrics are NOT silently discarded.
    if row.state == "failed":
        return {k: v for k, v in row.actual.items() if k in ("ai_images", "video_seconds", "api_requests")}
    return row.actual


def held_cost(row):
    if row.state in ("reserved", "uncertain") or row.actual_micros is None:
        return max(row.ceiling_micros, row.actual_micros or 0)
    return row.actual_micros


FEATURE_FOR_METRIC = {"posts":"post_creator", "carousels":"carousel_creator", "slides":"carousel_creator",
                      "reels":"reel_creator", "communications":"communications", "lead_hub":"lead_hub", "intelligence":"intelligence"}
