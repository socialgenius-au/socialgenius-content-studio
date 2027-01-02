"""MUSE-03: provider-neutral creative contract. No SDK, credentials or network I/O.

The existing text adapters remain compatible and unchanged. This sibling contract
supports creative operations and asynchronous handles before later stages connect
real transports, asset ownership/storage and durable video jobs.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol
import re
from uuid import UUID

from .base import AIProviderError

Modality = Literal["text", "image", "video"]
Creator = Literal["post_creator", "carousel_creator", "reel_creator"]
JobState = Literal["queued", "running", "succeeded", "failed"]
IMAGE_SIZES = ((1080, 1080), (1080, 1350), (1080, 1920), (1920, 1080))
VIDEO_SIZES = {
    "16:9": (1280, 720), "9:16": (720, 1280), "4:3": (960, 720),
    "3:4": (720, 960), "1:1": (720, 720), "21:9": (1680, 720),
}
IMAGE_MIMES = frozenset(("image/png", "image/jpeg", "image/webp"))
VIDEO_MIMES = frozenset(("video/mp4", "video/quicktime"))


class CreativeError(AIProviderError):
    """Stable, safe errors: never include raw prompts, reference URLs or secrets."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def reject(code: str, message: str):
    raise CreativeError(code, message)


@dataclass(frozen=True)
class ReferenceAsset:
    """Trusted server-resolved metadata; never a remote URL or inline secret.

    Real adapters must independently authorise the asset, verify its content hash
    and resolve its bytes from existing storage before live use (later phases).
    MUSE-03 uses fixture descriptors only.
    """
    asset_id: str
    sha256: str
    mime_type: str
    duration_seconds: int | None = None
    width: int | None = None
    height: int | None = None
    fps: int | None = None
    rotation: int = 0


@dataclass(frozen=True)
class CreativeRequest:
    actor_id: int
    workspace_id: str
    project_id: str
    target_slot: str
    request_key: str  # stable UUID for this approved intent, NOT regenerated on retry
    tool: Creator
    provider: str
    model: str
    modality: Modality
    prompt: str
    system_prompt: str = ""
    count: int = 1
    size: tuple[int, int] | None = None
    ratio: str | None = None
    duration_seconds: int | None = None
    max_output_tokens: int | None = None
    references: tuple[ReferenceAsset, ...] = ()


@dataclass(frozen=True)
class Capability:
    provider: str
    model: str
    modality: Modality
    max_count: int = 1
    image_refs: int = 0
    video_refs: int = 0
    asynchronous: bool = False
    simulation_only: bool = True
    sizes: tuple[tuple[int, int], ...] = ()
    ratios: tuple[str, ...] = ()
    duration_bounds: tuple[int, int] | None = None
    max_output_tokens: int = 0


@dataclass(frozen=True)
class Quote:
    """USD integer micros, same unit as the existing SaaS ledger.

    These quotations are marked simulated; never present fixture prices as live
    OpenAI/Gemini quotes. Units are immutable and contain no native master counts.
    """
    pricing_revision: str
    units: tuple[tuple[str, int], ...]
    ceiling_micros: int
    currency: str = "USD"
    simulation_only: bool = True


@dataclass(frozen=True)
class Job:
    id: str
    provider: str
    model: str
    modality: Modality
    state: JobState


@dataclass(frozen=True)
class CreativeResult:
    job: Job
    result_refs: tuple[str, ...]
    mime_type: str
    text: str | None = None
    simulation_only: bool = True


@dataclass(frozen=True)
class Usage:
    units: tuple[tuple[str, int], ...]
    actual_micros: int | None
    success: bool
    error_code: str | None = None


class CreativeProvider(Protocol):
    """One interface shared across all creators; no provider auto-fallback."""

    def capabilities(self) -> tuple[Capability, ...]: ...
    def validate(self, request: CreativeRequest) -> Capability: ...
    def estimate(self, request: CreativeRequest) -> Quote: ...
    async def generate(self, request: CreativeRequest) -> Job: ...
    async def job_status(self, job: Job) -> Job: ...
    async def retrieve_result(self, job: Job) -> CreativeResult: ...
    async def import_result(self, result: CreativeResult) -> str: ...
    def usage(self, job: Job, quote: Quote) -> Usage: ...


def _identifier(value: str) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z0-9_.:-]{1,160}", value))


def _positive_int(value, maximum: int) -> bool:
    return type(value) is int and 1 <= value <= maximum


def validate_request(request: CreativeRequest, capability: Capability) -> None:
    """Deterministic structural checks. Brand/strategy conflict review is MUSE-04+."""
    if (request.provider, request.model, request.modality) != (
        capability.provider, capability.model, capability.modality
    ):
        reject("unsupported_model", "Select an explicitly supported model and operation.")
    if type(request.actor_id) is not int or request.actor_id < 1 or not all(
        _identifier(value) for value in (request.workspace_id, request.project_id, request.target_slot)
    ):
        reject("invalid_scope", "Actor, workspace, project and target are required.")
    try:
        canonical_uuid = str(UUID(request.request_key))
    except (ValueError, TypeError, AttributeError):
        reject("invalid_request_key", "An approved intent needs a stable UUID.")
    if canonical_uuid != request.request_key:
        reject("invalid_request_key", "Use a canonical UUID for this intent.")
    if request.tool not in ("post_creator", "carousel_creator", "reel_creator"):
        reject("unsupported_tool", "Select an existing creator.")
    if request.modality == "video" and request.tool != "reel_creator":
        reject("unsupported_tool", "Video generation targets the Reel Creator.")
    if not isinstance(request.prompt, str) or not request.prompt.strip() or len(request.prompt) > 30000 or "\0" in request.prompt:
        reject("invalid_prompt", "A non-empty final prompt (up to 30,000 characters) is required.")
    if not isinstance(request.system_prompt, str) or len(request.system_prompt) > 30000 or "\0" in request.system_prompt:
        reject("invalid_prompt", "Invalid system prompt.")
    try:
        request.prompt.encode("utf-8")
        request.system_prompt.encode("utf-8")
    except UnicodeEncodeError:
        reject("invalid_prompt", "Prompt must contain valid UTF-8 text.")
    if not _positive_int(request.count, capability.max_count):
        reject("invalid_count", "The selected model does not support this output count.")
    if request.modality == "text":
        if any(v is not None for v in (request.size, request.ratio, request.duration_seconds)) or request.references:
            reject("invalid_parameters", "This text fixture accepts no media parameters.")
        if not _positive_int(request.max_output_tokens, capability.max_output_tokens):
            reject("invalid_tokens", "Specify a positive output token limit.")
    elif request.modality == "image":
        if request.size not in capability.sizes or not isinstance(request.size, tuple) or any(type(v) is not int for v in request.size):
            reject("invalid_size", "Select a supported Content Studio image size.")
        if request.ratio is not None or request.duration_seconds is not None or request.max_output_tokens is not None or request.system_prompt:
            reject("invalid_parameters", "Image generation accepts image size, not video or text parameters.")
        if request.tool == "carousel_creator" and request.count != 1:
            reject("invalid_count", "Generate one selected carousel slide at a time.")
    else:
        if not isinstance(request.ratio, str) or request.ratio not in capability.ratios:
            reject("invalid_ratio", "Select a supported video aspect ratio.")
        if type(request.duration_seconds) is not int or not capability.duration_bounds or not capability.duration_bounds[0] <= request.duration_seconds <= capability.duration_bounds[1]:
            reject("invalid_duration", "Video duration must be 4–30 whole seconds.")
        if request.size is not None or request.max_output_tokens is not None or request.system_prompt:
            reject("invalid_parameters", "Video uses its native aspect ratio and duration.")

    if not isinstance(request.references, tuple):
        reject("invalid_references", "Use an immutable list of resolved references.")
    images = videos = video_seconds = 0
    for ref in request.references:
        if not isinstance(ref, ReferenceAsset) or not _identifier(ref.asset_id) or not isinstance(ref.sha256, str) or not re.fullmatch(r"[a-f0-9]{64}", ref.sha256):
            reject("invalid_reference", "A reference requires an asset ID and verified content hash.")
        if not isinstance(ref.mime_type, str):
            reject("invalid_reference", "Reference media type is required.")
        if ref.mime_type in IMAGE_MIMES:
            images += 1
            if (any(v is not None for v in (ref.duration_seconds, ref.fps))
                or type(ref.rotation) is not int or ref.rotation != 0
                or ((ref.width is None) != (ref.height is None))
                or (ref.width is not None and
                    not (_positive_int(ref.width, 100000) and _positive_int(ref.height, 100000)))):
                reject("invalid_reference", "Image reference metadata is inconsistent.")
        elif ref.mime_type in VIDEO_MIMES and request.modality == "video":
            videos += 1
            if (type(ref.duration_seconds) is not int or not 4 <= ref.duration_seconds <= 30
                or type(ref.fps) is not int or ref.fps != 24
                or type(ref.width) is not int or type(ref.height) is not int
                or (ref.width, ref.height) != VIDEO_SIZES[request.ratio]
                or type(ref.rotation) is not int or ref.rotation != 0):
                reject("invalid_video_reference", "Video reference must match native size, 24 fps, duration and rotation requirements.")
            video_seconds += ref.duration_seconds
        else:
            reject("unsupported_reference", "Unsupported reference media for this model.")
    if images > capability.image_refs or videos > capability.video_refs or video_seconds > 30:
        reject("reference_limit", "Too many references or too much reference video.")
    if len({ref.asset_id for ref in request.references}) != len(request.references):
        reject("duplicate_reference", "Do not submit the same reference twice.")
