"""MUSE-03 offline simulator. Never imports or calls a paid provider.

The catalog is deliberately a local fixture, not an account/model availability
check. Meta names and indicative price examples follow the audited pilot; all
other model names and prices are synthetic. No real output asset is persisted.
"""
from __future__ import annotations

from dataclasses import replace
import hashlib
import json
from typing import Literal

from .creative import (
    Capability, CreativeRequest, CreativeResult, Job, Quote, Usage,
    IMAGE_SIZES, VIDEO_SIZES, VIDEO_MIMES, reject, validate_request,
)

Scenario = Literal["success", "failed", "unknown"]

_CATALOG = (
    Capability("meta", "muse-image-2.0", "image", max_count=4, image_refs=3, sizes=IMAGE_SIZES),
    Capability("meta", "muse-video-2.0", "video", image_refs=20, video_refs=5, asynchronous=True,
               ratios=tuple(VIDEO_SIZES), duration_bounds=(4, 30)),
    Capability("openai", "mock-openai-text", "text", max_output_tokens=32768),
    Capability("openai", "mock-openai-image", "image", image_refs=3, sizes=IMAGE_SIZES),
    Capability("google", "mock-gemini-text", "text", max_output_tokens=32768),
    Capability("anthropic", "mock-anthropic-text", "text", max_output_tokens=32768),
)
MOCK_PRICING_REVISION = "muse-03-fixture-v1"


class MockCreativeProvider:
    """Short-lived, local test adapter implementing every creative contract method."""

    def __init__(self, provider: str, scenario: Scenario = "success"):
        if not isinstance(provider, str) or provider not in {cap.provider for cap in _CATALOG}:
            reject("unsupported_provider", "Provider has no mock adapter.")
        if scenario not in ("success", "failed", "unknown"):
            reject("invalid_scenario", "Unknown simulation scenario.")
        self.provider = provider
        self.scenario = scenario
        self._job: Job | None = None
        self._count = 0

    def capabilities(self) -> tuple[Capability, ...]:
        return tuple(cap for cap in _CATALOG if cap.provider == self.provider)

    def validate(self, request: CreativeRequest) -> Capability:
        capability = next((cap for cap in self.capabilities()
                           if (cap.provider, cap.model, cap.modality) ==
                              (request.provider, request.model, request.modality)), None)
        if capability is None:
            reject("unsupported_model", "No matching mock model; no automatic fallback.")
        validate_request(request, capability)
        return capability

    def estimate(self, request: CreativeRequest) -> Quote:
        self.validate(request)
        units = {"api_requests": 1}
        if request.modality == "image":
            units["ai_images"] = request.count
            # Meta example: USD .01/image. Other prices are invented test fixtures.
            cost = request.count * (10_000 if self.provider == "meta" else 20_000)
        elif request.modality == "video":
            # Count billable output AND source-video seconds conservatively.
            units["video_seconds"] = request.duration_seconds + sum(
                ref.duration_seconds for ref in request.references if ref.mime_type in VIDEO_MIMES
            )
            cost = units["video_seconds"] * 80_000
        else:
            cost = 1_000  # synthetic ceiling, not a live token quotation
        return Quote(MOCK_PRICING_REVISION, tuple(sorted(units.items())), cost)

    async def generate(self, request: CreativeRequest) -> Job:
        capability = self.validate(request)
        if self._job is not None:
            reject("duplicate_dispatch", "This simulator has already submitted a job.")
        if self.scenario == "unknown":
            raise TimeoutError("Simulated uncertain dispatch")
        state = "failed" if self.scenario == "failed" else (
            "queued" if capability.asynchronous else "succeeded"
        )
        scope = (request.actor_id, request.workspace_id, request.project_id, request.target_slot,
                 request.request_key, request.provider, request.model)
        scope_hash = hashlib.sha256(json.dumps(scope, separators=(",", ":")).encode()).hexdigest()
        self._job = Job("mock:" + scope_hash, self.provider, request.model,
                        request.modality, state)
        self._count = request.count
        return self._job

    def _check_job(self, job: Job) -> None:
        if self._job is None or job != self._job:
            reject("unknown_job", "Unknown or stale mock job handle.")

    async def job_status(self, job: Job) -> Job:
        self._check_job(job)
        if job.state == "queued":
            self._job = replace(job, state="running")
        elif job.state == "running":
            self._job = replace(job, state="succeeded")
        return self._job

    async def retrieve_result(self, job: Job) -> CreativeResult:
        self._check_job(job)
        if job.state != "succeeded":
            reject("result_not_ready", "No completed mock result is available.")
        mime = {"text": "text/plain", "image": "image/png", "video": "video/mp4"}[job.modality]
        return CreativeResult(job, tuple(f"{job.id}:fixture:{i}" for i in range(self._count)),
                              mime, "Simulated AI result" if job.modality == "text" else None)

    async def import_result(self, result: CreativeResult) -> str:
        self._check_job(result.job)
        if result != await self.retrieve_result(result.job):
            reject("invalid_result", "Result does not belong to this mock job.")
        # Placeholder receipt only. This is NOT an actual media-library write.
        return result.job.id + ":result-group"

    def usage(self, job: Job, quote: Quote) -> Usage:
        self._check_job(job)
        if job.state == "succeeded":
            return Usage(quote.units, quote.ceiling_micros, True)
        if job.state == "failed":
            # Deliberately model a billed failure; failure does NOT imply free.
            return Usage(quote.units, quote.ceiling_micros, False, "mock_provider_failed")
        reject("job_pending", "Do not settle a pending job.")
