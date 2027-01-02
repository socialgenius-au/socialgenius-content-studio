# MUSE-INT-01 — Phase 03 common AI integration foundation

**Date:** 2 January 2027  
**Decision:** Ayub approved MUSE-03 only.  
**Base:** `feature/content-studio-ui-v3` at `7f2b47ef46dd21def0ca3bb63ab2cece246691f3`.  
**Scope:** isolated acceptance development/testing. No hosted deployment, live inference, billing activation, or customer data changes.

## Architecture and reuse

The existing text AI router, provider classes, dedicated OpenAI/Gemini services,
Meta Muse Image pilot, UI, native documents, asset library, and SaaS metering routes
are untouched. This additive module sits in the existing `app.services.ai` package.

```text
Future Post / Carousel / Reel caller (server-side, authenticated)
    -> prepare final CreativeRequest (existing prompt builder to be connected later)
    -> explicit model capability + deterministic validation + mock pricing
    -> review exact prompt, scope, reference hashes, parameters, cost and intent UUID
    -> execute_mock (isolated test database only; recompute approval digest)
    -> existing saas_gateway.execute_generation
       -> existing SaaS scope, allowance, budget, idempotency reservation
       -> commit before dispatch
       -> CreativeProvider contract -> MockCreativeProvider
       -> fixture job/status/result/import receipt
       -> existing SaaS settlement and reporting
```

- `backend/app/services/ai/providers/creative.py`: immutable request, reference, capability,
  quote, job, result and usage contracts; common provider protocol and structural validation.
- `backend/app/services/ai/providers/mock_creative.py`: explicit Meta image/video,
  OpenAI text/image, Google Gemini text and Anthropic text fixture capabilities. No external
  clients, keys or runtime activation switches. Non-Meta model IDs/rates are synthetic.
- `backend/app/services/ai/creative_gateway.py`: common mock discovery, preflight,
  approval digest and reservation/receipt seam reusing `saas_gateway.py`,
  `saas.py`, and `SaaSUsage`. No new database table or API route.
- `backend/tests/test_muse03_creative_foundation.py`: automated zero-credit acceptance
  tests against real SQLite SaaS data and the mock provider.

## Spending and validation

- Default one result and stable intent UUID; carousel requests are single-slide only.
- Validate model, exact prompt, output parameters, scoped project/slot identifiers, and
  reference descriptors (including content hash, MIME and video metadata).
- The approval digest binds actor, workspace, project, slot, intent ID, model,
  prompt, references, parameters, simulated usage and pricing revision. It is change
  detection, **not** authentication or a persisted approval grant. These server-side
  inputs must be authorised before later HTTP wiring.
- Revalidate and reprice before reserving. Reuse existing entitlement checks, atomic
  reservation, shared spending ceiling and receipt settlement. No retry or fallback.
- Reserve only provider-related metrics: one API request per submitted batch, image
  count, or conservative billable video seconds (output plus input video seconds).
  Do not double-charge native posts, carousels or reels during media generation.
- Duplicate/replayed intent returns its existing reservation; a changed, reapproved
  payload with the same UUID is an idempotency conflict.
- Simulated known failure retains reported synthetic cost. Unknown dispatch retains
  full ceiling, never silently refunds or resubmits.
- Mock execution refuses the normal application session factory; it accepts only an
  explicitly marked SQLite test session. No application routes import the new path.
- Example simulated Meta costs from the preceding audit: USD 0.01 per image,
  USD 0.32 for four seconds of output video, plus USD 0.08 per input video second.
  These are fixture quotes to exercise budgeting, not verification of current live
  prices or authorisation to spend. OpenAI/Gemini/Anthropic fixture prices are invented
  solely for test arithmetic. All ledger receipts written during testing are synthetic
  and isolated in temporary test databases.

## Verification

Executed the following suites in an isolated local copy of the audited backend
(the relevant baseline source files were verified against Git blob SHAs).
Test dependencies were installed locally; no application dependency changes.
Outbound socket connect/connect_ex and address resolution were blocked for the run;
existing HTTP transport tests used mocks.

```sh
cd backend
python -m pytest -q \
  tests/test_muse03_creative_foundation.py tests/test_ai_router.py \
  tests/test_ai_spend_gate_creative_tools.py tests/test_meta_images.py \
  tests/test_saas.py tests/test_post_creator_ai.py \
  tests/test_field_assistant_gemini.py tests/test_carousel_storyboard.py
```

**Result: 77 passed, 5 subtests passed.** Coverage: capability and quote,
invalid prompt/format/duration/count/reference, approval invalidation, all three
creators through a common path, independent transaction reservation before dispatch,
concurrent duplicate and distinct-intent budget enforcement, workspace isolation,
zero budget, failed/uncertain settlement, and mock video status/result/import
contract. Existing AI router, spending gate, Meta image, OpenAI post, Gemini field
and carousel storyboard, and SaaS tests passed. No real asset, video, output file,
or production database was touched. No full frontend/browser or hosted acceptance
test was conducted: there are no UI or route changes in this phase.

## Boundaries and next approval

This is a testable foundation **not** a working hosted Muse generator. No existing
legacy provider path has been moved to the new gateway, and this change does not
claim to govern those legacy paths yet. UI remains exactly as before. No active
provider/API key was read or provisioned, and no generation requests were sent.
The mock simulator's status transitions and result references are intentionally
in-memory/synthetic, not real media assets or restart-safe provider jobs.

Outstanding (separately approved stages): real adapter transport and correct model
configuration, prompt preparation and brand/strategy checks, persisted approval and
idempotency across refresh, real project/reference ownership and bytes validation,
existing media-library import and deduplication, image/slide integration, durable
video job tracking and reconciliation, timeline placement and export. Additional
reference media such as audio and scene continuation are deferred to the verified
video adapter stage; the simulator supports the initial image/video reference subset.
Before live use: server-side global spend gate and provider-specific access, trusted
pricing and workspace-level policy integration, actual receipt reconciliation,
full offline acceptance, and a **separate** Ayub-approved live test budget.
No merge to the existing feature branch or deployment is part of this checkpoint.

**Stop here. Ayub to approve the next controlled milestone.**
