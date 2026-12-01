# Social Genius Engine 1 acceptance checkpoint

FastAPI and React application with a PostgreSQL deployment path. Use the demo staff and client buttons to explore fictional records. Demo approvals and re-audits are temporary so visitors cannot change shared fixtures. The supplied photographs are synthetic demonstration assets.

Local run: install requirements and npm dependencies, run `npm exec vite build`, then start with `ENGINE_DEMO=1 uvicorn app:app`. Run backend tests with `python -m unittest -v` (requires httpx). Set DATABASE_URL for PostgreSQL. The app applies migrations/001.sql at startup. SQLite is available for local testing. Set ENGINE_SCHEDULER=1 to enable background quarterly audits and in-app confirmation requests. GitHub and Railway acceptance use an isolated branch and project.

This checkpoint implements the catalogue, selected deterministic comparisons and evidence-driven review logic. Rules without enough evidence return unable to verify. It does not implement Google OAuth, API submissions, public-state polling, external confirmation delivery, communication integration, complete evidence management or all production security controls. The exact proposed category weighting and individual policy mapping still require validation. Public Google Maps results are fetched for live viewing. The app saves only the listing identifier from Places.

Official references
- Business eligibility, representation and profile fields: https://support.google.com/business/answer/3038177
- Service area and address visibility: https://support.google.com/business/answer/9157481
- Business Profile APIs policy and storage restrictions: https://developers.google.com/my-business/content/policies
- API access prerequisites: https://developers.google.com/my-business/content/prereqs

The location panel shows supplied synthetic photos and illustrative demo areas. Live storefront and hybrid clients can confirm a public street address and enter coordinates for an exact pin. Service-area clients cannot save a public pin. Set ENGINE_MAPS_EMBED_KEY to a referrer-restricted Google Maps Embed API key for embedded Google Maps. Without it, known coordinates show an OpenStreetMap preview and available locations have an Open in Google Maps link.
Staff and clients can upload a supplied front photo to their authorised location. Photos are decoded and re-encoded to WebP and served through the authenticated location endpoint.

Acceptance fixtures: Harbour Appliance Co. is the faulty storefront, Lumen Hair Studio is the consistent storefront, and Blue Wattle Plumbing is the service-area example. The shared samples are read-only. Authorised staff can create a private 24-hour simulation from Client Connection. Its temporary client credential can approve a proposal, after which Corrections & Approvals allows a simulated submission and dependent recheck. The simulation performs no external network operations. Named identities can be issued or revoked by the bootstrap administrator. Worker retention removes expired synthetic workspaces and identities, and audit history is capped at 100 runs per location. Google-sourced retention, production identity integration and outbound communications are separate.


## Acceptance workflows

- Client connection supports live Google Maps discovery and linking by place ID. Configure
  `GOOGLE_PLACES_API_KEY` for server-side Places API (New) calls. Google-returned business
  fields stay in the live view. Enter independently sourced business facts and observations
  for durable assessments.
- Audit workspace accepts structured evidence with references and supports full reassessment.
  Staff can retest an approved manual correction with a fresh observation in Corrections & approvals.
- Local SEO & competitors shows live comparator listings and first-party website checks.
  With `ENGINE_SCHEDULER=1`, staff can enable weekly website checks per location.
  The website check inspects one public HTTP(S) landing page and its redirects over IPv4.
  It records HTTP status, TLS verification and page metadata. Search engine indexing itself is
  outside that measurement.
- Reports & history includes downloadable PDF findings and a versioned intelligence JSON export.
  `GET /api/locations/{id}/intelligence` applies the same tenant access controls as the service.
- An optional `ENGINE_PLACES_SMOKE_QUERY` and `ENGINE_PLACES_SMOKE_CITY` run a read-only provider
  timing test at startup. The log reports timing or a provider error without listing content.
