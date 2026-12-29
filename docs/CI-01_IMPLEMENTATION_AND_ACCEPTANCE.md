# CI-01 | Commercial Intelligence implementation and acceptance record
Date: 29 December 2026 (Sydney)
Scope: acceptance only; feature/content-studio-ui-v3
Status: implemented locally; synthetic integration verified; owner acceptance blocked.

## Architecture audit (CI-01A)
- Reused existing authentication, JWT, SQLAlchemy database/session, startup additive table creation, SaaS workspace membership/grants, plan entitlements, legacy Post Creator access control, Vite/React shell, notification bell and existing creator routes.
- Existing Strategic Intelligence data relates to creative/video analysis, not commercial research. The legacy intelligence and ops service files are mock implementations; no real Market Intelligence Research Centre source was found in the checkout. No new research engine, external API, database or Railway service was introduced. The legacy mock client-ID routes were not mapped into the real workspace authority.
- Reused native Brand Kit, Strategy Room (market positioning, audience, plan/calendar), Guided Post Wizard, AI Creative Director/Artistic Style, Post Creator workflow, Carousel Wizard and Reel Creator. Research references are on demand and manual creation remains available.

## Persistent storage and permissions (CI-01B)
Additive tables: ci_workspace_markets, ci_original_blobs, ci_reports, ci_refresh_requests. Original bytes stored in existing database with SHA-256 addressing; unique research series/version and fingerprints. Report rows keep structured research, ordered attachments, lifecycle, owner/workspace or exact normalized shared market, source dates, and next review. Private commercial recommendations remain client/workspace-scoped. Only approved matching shared industry/competitor reports are retrieved by authorized clients. Admin role is required to manage research, and SaaS entitlements control intelligence access/downloads. Client refresh requests are persisted. No existing table or projects deleted.

## Import and viewing (CI-01C–E)
Administrator imports original PDF, PNG/JPG/WebP pages, structured JSON and supporting documents/notes/URLs; can reorder image attachments, preview PDF/images/JSON, validate, save draft, submit and explicitly approve after privacy/visual review. Original files are retained, duplicates prevented by hash/fingerprint. PDFium renders original PDF pages locally. Office supporting documents are download-only. Report viewer provides thumbnails, page navigation, zoom, fullscreen, original file and ZIP downloads, dates, sources, versions and refresh. Nine competitor comparison modes derive from imported research only. Evidence kinds distinguish verified, observation, estimate, hypothesis and recommendation; absent information is shown as not recorded. Verified findings require source and observation date. Shared structured recommendations are rejected; administrator must manually check that visual attachments do not disclose private research. No automated fact checking.

## Refresh and integration (CI-01F–G)
3/6 month review intervals; duplicate active owner/series requests prevented; admin refresh queue and existing bell badge; approval activates new version and archives preceding versions. No automatic external research, external staff mail/push or assignment infrastructure. Common context service retrieves approved records and supports optional evidence-labelled Strategy Room AI context and explicit draft audience selection in Guided Wizard. No automatic change to previously approved content or strategies. Creator references do not redraw existing interfaces. Feature remains disabled by default.

## Verification (local isolated acceptance fixture only)
- Backend: 38 passed (commercial intelligence, post creator access, SaaS regressions), including actual SQLite persistence, fresh login, access checks, versioning, duplicate checks, ZIP and PDF original retrieval.
- Frontend: 34 passed across five targeted test files (commercial intelligence, Post workflow, Strategy Room, Carousel, Reel).
- Production-mode frontend build: passed with chunk-size warning.
- Chromium browser with actual React app + auth/CI API and isolated database: imported synthetic 12 pages and structured JSON, preview/reorder/validate/approve, read and download, 18 competitor benchmarks and 7 opportunities, audience, refresh deduplication, sign-out/in persistence, Strategy Room and Guided Wizard retrieval, outsider denial. No AI API called. Data is synthetic and expressly not Flourish research. Isolated app used actual routers; entire application runtime startup against deployed infrastructure not verified.
- No production deployment, database mutation outside isolated fixture, external paid API, or real client account change.
- CI-01H actual Flourish acceptance BLOCKED: December 2026 visual pages and structured research were not available in the task or discovered Library results. Do not approve inferred or mock research.

## Owner acceptance and controlled setup
1. Review CI-only patch against the supplied local working baseline (the earlier unrelated staged work was preserved); apply only in acceptance. Build with VITE_COMMERCIAL_INTELLIGENCE_ENABLED=true and set COMMERCIAL_INTELLIGENCE_ENABLED=true for the acceptance backend. Install requirements. Confirm additive tables on the acceptance database, backups/permissions and restart. Do not enable or deploy in production.
2. Sign in as actual administrator. Confirm Kelly Salzmann/Flourish Wellness user/workspace binding and plan access; authorize Greater Sydney, Australia / Wellness Coaching (consistent geography and industry metadata).
3. Supply the 12 original December 2026 visual pages or original PDF, corresponding structured JSON, source documents and source URLs. Import shared industry/competitor data separately from private Flourish recommendations; inspect every report page against original, correct source visual errors before approval. Do not invent missing fields.
4. Validate counts (18 benchmarks, 7 opportunities) against evidence, published pricing, positioning and target audience; approve only verified import after authorized staff review. Read and download originals, test historical versions and logout/login.
5. Use a separate non-admin client in the same market to verify shared research reuse and that private data cannot be accessed. Test unrelated market denial and restricted Post Creator access; verify entitlement on managed workspaces.
6. Click Request Refresh twice, verify one admin queue entry/bell, upload subsequent version as draft, approve and confirm historical retention, prior strategy unchanged. Verify manual 3/6 month review.
7. Inspect Strategy Room and Guided Wizard approved retrieval, use optional context in a draft only; confirm Brand Kit, plan/calendar and creator reference access, and original manual flow. Owner signs off only after actual data and deployed acceptance validation.

No push or deployment completed: copied current local branch from prior working checkout, preserving its pre-existing staged changes. Remote CLI access was unavailable; CI-only patch does not include earlier staged modifications. No real Flourish findings can be asserted.
