# SG-AI-01 — controlled implementation checkpoint

Base: feature/content-studio-ui-v3 / 7f2b47ef46dd21def0ca3bb63ab2cece246691f3.
Scope: acceptance candidate branch only. No OpenAI network request, production change, new database, schema migration, new service, or model billing activation.

## Integration

- The focused creative gateway uses the existing human authentication, active subscription seat/grant, SaaSUsage reservations, and native creation accounting. Provider operations do not masquerade as the storage owner. Legacy/delegated accounts without a billable managed seat fail closed; establishing an approved legacy payment mapping remains a separate operator decision.
- Requests are quoted from the configured model/pricing policy, with an expiring HMAC-bound one-time request key, actor/workspace/context fingerprint, reservation before the provider request, quota safety cap, exact reported usage where pricing is complete, and uncertainty retained otherwise. Result recovery is read-only and actor/workspace scoped. No silent provider fallback or automated retry. Validated proposals are stored beneath the private, non-media-accessible .creative-results subdirectory of the existing upload storage; verify persistent volume availability in acceptance before enabling. The private result is not a universal cross-tenant cache.
- Existing native Post Creator: separate text proposal, explicit editable preview and separate optional image quote; native elements, Brand Kit tokens and user-selected layout. Text-only is the default.
- Existing Planned Carousel: explicit OpenAI option beside the existing manual/Gemini path; native storyboard and one-slide revision, optional separately quoted artwork. Server re-reads the approved topic/project and current workspace Brand Kit.
- Existing Intelligent Reel Director: OpenAI script and shot-direction proposal for one to six unprotected native scenes on independent/calendar masters. Preserves scene IDs, durations and existing timeline; existing edit, protect, approve and save mechanism. Reference path is unmodified. No TTS or video generation.
- Existing original image transport shared by the creative gateway and legacy wrappers; validates one PNG, decoded size, and requested aspect dimensions. No public path or full private report to the provider. Scope remains separate for unrelated tools. Generic AI_TEXT_PROVIDER routing is not switched.
- Commercial Intelligence is read-only; only latest approved, authorised snippets if the plan grants intelligence. Source identity, version and confidence are retained; missing context is explicitly warned.
- Legacy unquoted creative POST /generate/post-creator/create and /carousel-artwork return 409 rather than allowing a bypass. Use /generate/creative/quote and /confirm. Legacy manual workflows do not depend on these paid routes.

## Configuration (do not set without approval)

Existing AI_SPEND_ENABLED, POST_CREATOR_AI_ENABLED, POST_CREATOR_AI_IMAGE_ENABLED,
POST_CREATOR_OPENAI_API_KEY, POST_CREATOR_AI_TEXT_MODEL, POST_CREATOR_AI_IMAGE_MODEL,
POST_CREATOR_AI_*_LIMIT and COMMERCIAL_INTELLIGENCE_ENABLED are retained.

New SG_CREATIVE_ENABLED=false, SG_CREATIVE_MONTHLY_CAP_MICROS=0, SG_CREATIVE_PRICES_JSON empty.
Do not copy any test prices into an environment. The operator must confirm the exact models, access,
supported reasoning/quality parameters, dated official rates and USD cap. JSON keys:

- version (dated price-table identifier)
- models: mapping of exact model IDs
- text model: input_per_million_micros, output_per_million_micros, operation_cap_micros,
  optional cached_input_per_million_micros, optional reasoning (supported values only).
- image model: text_input_per_million_micros, image_input_per_million_micros,
  output_per_million_micros, ceiling_micros (conservative maximum for one medium-quality image
  including prompt and all supported aspects), operation_cap_micros.

All rate and ceiling values are integer USD micros, price per million tokens for token rates.
A positive global cap is required. The global quota table conservatively holds full ceilings until
UTC reset; the existing SaaSUsage remains the actual commercial accounting system.
The subscription must have the relevant creator enabled, active editor/manager grant,
api_requests, ai_images (if needed), revision policy (if needed) and positive monthly budget.
No allowance or plan pricing is modified by this patch.

## Rollback

Do not enable until acceptance test workspace and model policy are approved. Disable
SG_CREATIVE_ENABLED to stop all new focused calls (no draft or asset deletion). Revert the
candidate commit if needed; no data migration to reverse. Any uncertain reservation requires
operator reconciliation, not automatic retry. Existing CI, SaaS and native editor data stay in
their existing tables. Do not roll back the global spending protection independently.

## Remaining acceptance gates

Local mocked tests do not establish deployed availability, real project model access, official
current price amounts, browser visual acceptance, or live provider charge. Complete exact
acceptance matrix A01–A22 from the brief in isolated acceptance, especially browser save/reopen,
full dashboard/model-level receipts, persistence/recovery under process loss, and multi-tenant
tests covering production-equivalent PostgreSQL. Screenshot evidence, acceptance health and the
four separately capped live smoke requests require explicit owner approval. No production merge.

## Read-only infrastructure evidence (2 January 2027)

Railway SG-Content-Studio-V3-Preview, environment preview, has v3-acceptance-api,
v3-acceptance-web, v3-acceptance-db and v3-ui-preview. API and web track the original
feature/content-studio-ui-v3 branch; the API volume is mounted at /data. Dedicated key
and global spend variable names exist, but values were not read. SG_CREATIVE_* names were
not configured. Current services' most recent deployments were reported SUCCESS before this
work; no deployment or configuration was changed.
Existing acceptance web: https://v3-acceptance-web-preview.up.railway.app/
Existing acceptance API: https://v3-acceptance-api-preview.up.railway.app/
These are the existing deployment, not the new candidate.

Local verification: 57 focused backend tests (including four SG-AI-01 integration tests);
39 targeted native design frontend tests. Broader backend regression: 21 passed,
1 skipped, 34 PostgreSQL-dependent setup errors (local server unavailable).
The initial and subsequent TypeScript checks and frontend builds are separate from
actual browser screenshot and deployed acceptance verification.
