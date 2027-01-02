"""MUSE-03: approved-intent seam into the EXISTING SaaS reservation gateway.

No route, settings switch, secret or actual transport is registered here.
Only explicit mock execution in isolated acceptance tests is supported.
Do not use this against customer/production databases. A later approved
stage must supply actual asset authorisation, persisted approval and durable
async job state; this module is not a browser authentication mechanism.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from hmac import compare_digest

from app.services import saas
from app.services.saas_gateway import Receipt, execute_generation

from .providers.creative import Capability, CreativeProvider, CreativeRequest, Quote, reject
from .providers.mock_creative import MockCreativeProvider, Scenario


@dataclass(frozen=True)
class PreparedCreative:
    request: CreativeRequest
    quote: Quote
    approval_digest: str


def mock_capabilities(provider: str) -> tuple[Capability, ...]:
    """Offline discovery only. Does not confirm real account eligibility."""
    return MockCreativeProvider(provider).capabilities()


def _payload(request: CreativeRequest, quote: Quote) -> dict:
    return {"contract": "muse-03-v1", "mode": "mock", "request": asdict(request), "quote": asdict(quote)}


def prepare_mock(request: CreativeRequest) -> PreparedCreative:
    """No reservation, provider call, asset write or token expenditure."""
    quote = MockCreativeProvider(request.provider).estimate(request)
    return PreparedCreative(request, quote, saas.digest(_payload(request, quote)))


async def execute_mock(session_factory, *, request: CreativeRequest,
                       approved_digest: str, scenario: Scenario = "success"):
    """Execute a specifically reviewed MOCK request through the existing ledger.

    Caller supplies a trusted, authenticated actor/workspace and an approval
    digest previously shown to that actor. Digest is change detection, NOT an
    authorisation token. The SaaS gateway rechecks write access and allowance.
    The request's UUID must survive refresh/transport retry. No automatic retry.
    """
    # Require an explicitly labelled local test database, not the application's
    # normal session factory (including a configured acceptance/production DB).
    options = getattr(session_factory, "kw", {})
    bind = options.get("bind")
    if (getattr(getattr(bind, "url", None), "drivername", None) != "sqlite+aiosqlite"
        or (options.get("info") or {}).get("muse03_mock_only") is not True):
        reject("mock_database_required", "MUSE-03 execution requires an isolated mock-only SQLite session.")
    prepared = prepare_mock(request)  # revalidate & reprice server-side
    if (not isinstance(approved_digest, str) or not approved_digest.isascii()
        or not compare_digest(prepared.approval_digest, approved_digest)):
        reject("approval_required", "Review and approve the exact current prompt, parameters and cost.")
    adapter: CreativeProvider = MockCreativeProvider(request.provider, scenario)

    async def dispatch() -> Receipt:
        job = await adapter.generate(request)
        # This short deterministic progression is SIMULATION ONLY. Later video
        # jobs must persist the upstream ID and reconcile in separate transactions.
        for _ in range(2):
            if job.state in ("queued", "running"):
                job = await adapter.job_status(job)
        usage = adapter.usage(job, prepared.quote)
        result_ref = None
        if usage.success:
            result_ref = await adapter.import_result(await adapter.retrieve_result(job))
        return Receipt(result_ref, dict(usage.units), usage.actual_micros,
                       usage.success, usage.error_code)

    return await execute_generation(
        session_factory, actor_id=request.actor_id, workspace_id=request.workspace_id,
        request_key=request.request_key, tool=request.tool, units=dict(prepared.quote.units),
        alternatives=request.count, payload=_payload(request, prepared.quote),
        provider="mock:" + request.provider, ceiling_micros=prepared.quote.ceiling_micros,
        dispatch=dispatch,
    )
