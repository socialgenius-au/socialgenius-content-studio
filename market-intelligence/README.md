# Social Genius Market Intelligence Research Centre

The Railway acceptance service runs this directory and uses its existing DATABASE_URL. The app starts only after it can initialise the dedicated market_intelligence PostgreSQL schema and import the versioned historical seed. GET /health checks database connectivity. Node 22+ and PostgreSQL 18 are supported.

## Staff access

1. Open the service's HTTPS domain. A Railway administrator can retrieve SETUP_TOKEN in the acceptance service variables, then select **Set up administrator** and enter their email and a strong password of at least 14 characters.
2. Sign in and open **Account settings → Staff access**. Create a separate email and temporary password for each staff member and share credentials privately. Staff can change the password under Account settings.
3. Use **Disable** or **Reset and re-enable** to revoke existing sessions. The bootstrap token is rejected after the first administrator is created. Remove it from Railway Variables when convenient.

## Import and refresh

Use **Review current month**, select the geography and taxonomy, copy the missing keywords, and run the search in Keyword Planner. Upload a historical metrics export or paste the historical readings and preview the results. Use a consistent origin and source label for a recurring series. Importing a new period retains the previous snapshots. Repeating an identical observation for the same origin, source, and period skips it. Changed metrics append a revision. The demand view uses the latest imported historical reading for each keyword in the selected geography and month.

The initial import includes the restaurant keyword CSV, the V2 taxonomy and batch terms, 25 previously transcribed prototype observations, and eight rows from the January 2027 forecast export. The prototype's blanket competition and change defaults are omitted. The original forecast fields and segments are retained in the archive. Prototype and forecast rows are visible in the library and excluded from historical demand calculations. Staff can restore JSON exports from the earlier browser-based tools via **Restore backup**. Browser-local data needs to be exported from the browser that originally stored it.

**Backup JSON** includes taxonomy, keyword links, and observations. Restore merges a research backup into an initialized database. Staff credentials and sessions are outside this portable research backup. **Export CSV** includes all research types and escapes text that spreadsheet software might execute. Use the JSON backup for full-fidelity restoration.

## PostgreSQL acceptance smoke test

From this directory, install dependencies with `npm ci`. Install the temporary PostgreSQL test dependency using `npm install --no-save --no-package-lock embedded-postgres@18.3.0-beta.17` and allow its native package post-install if prompted. Run `node test/postgres.mjs`. The test starts a disposable PostgreSQL cluster and an application on loopback ports 54902 and 54903. It validates access, migration, concurrent imports, revision history, persistence across restarts, and restoration into a separate database.

## Business prospecting

Open **Business prospecting** from the signed-in Research Centre. Choose the existing staff workspace and assignment to find businesses, capture listings, track follow-ups, or export the daily Excel workbook. Signed-in staff can open the named workspaces, with each register filtered by staff selection. Prospect records and search progress are stored in PostgreSQL. If another staff member saves while you are editing, the workspace rejects stale saves and asks you to refresh.

To migrate existing browser-local records, export **Backup JSON** from the original V4 tool and choose **Restore backup** in the new **Prospects** tab. Restore merges by record ID and keeps the shared version when a record or search task is already saved. Research observations and prospecting backups have separate import controls.

## Research assignments

Administrators can open **Manage research assignments**, select an active staff account and assign an industry, category, product or variety. Staff research access starts when a topic is assigned. The assignment applies to its descendants. A more specific assignment takes priority independently of its parent assignment. An exact topic can belong to one staff account at a time. Remove an existing assignment before giving the same topic to someone else.

Assign multiple industries to the same person when they cover a wider sector. Administrator research access covers the full taxonomy and archive. Prospecting continues to use its existing staff and zone workflow.

To import a previously downloaded Excel workbook, select the staff workspace and open **Prospects → Upload past Excel work**. The original .xlsx is stored in PostgreSQL and remains downloadable by signed-in staff. Import reads the main prospect sheet once and skips matching prospects within the selected staff workspace. It also imports recognised search-progress entries where a central entry does not already exist. Valid Excel workbooks with unfamiliar layouts can still be stored for download.

## Intelligence Reports

Open **Intelligence Reports** to scope a report, inspect evidence readiness and save the resulting version. The acceptance case uses the original Biryani taxonomy, 25 unverified prototype observations and the distinct stored forecast archive. A forecast or prototype row contributes no historical demand count. A zero coverage percentage means zero measured library targets and says nothing about market demand.

The reporting importer archives original CSV, TSV or XLSX bytes, validates recognized headers and saves a quarantine log alongside accepted observation records. The original initial forecast is retained byte-for-byte. Administrator, creator, researcher, reviewer and restricted client-viewer roles use the existing staff login. Assign a client role to a separately created user account, then grant a specific saved client report version. Reporting data never becomes public.

Reports save their original scope, section content and observation evidence against each version. Edits and refreshes produce new versions. An export refers to a version and is recorded in export history. The existing PostgreSQL acceptance smoke test covers report versioning, partial research, validation, charts' data and access controls.

## Market & Positioning Intelligence Centre

Use **Command Centre** to reach the new topic workspaces. The existing staff and
topic assignments apply to evidence and journeys. Observations record the
original source reference, policy basis, date and visibility. Evidence with an
elapsed permission expiry is excluded from workspace and strategy reads.
Private evidence and strategy assessments are available only to their authors.
Source integrations are manual: record permitted excerpts as derived aspect codes,
never names or copied review text. The optional review helper runs in the browser.

An administrator or assigned reviewer can verify shared observations. Research
tasks link relevant evidence and need a stated reason when inapplicable. The
Biryani case journey is seeded without inventing results. Reports may include
reviewed shared evidence that has an eligible source policy and no expiry;
private or expiring source records are excluded. Strategy JSON is the handoff
format for future Content Studio integration. Existing prospecting, reports and
imports continue to use their existing routes.

Illustrative photograph: [Chicken Biryani in plate](https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg)
by Chinchu.c, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
The app uses a resized copy under the same license.

## Sydney market report

The supplied 18-chapter design is available at `/market-report/`. Sign in with
the existing account, select a library product or variation, a Sydney
geography and a single observation month, then apply criteria. Creators
and administrators can save a version to PostgreSQL. The existing
Intelligence Reports interface handles version grants and PDF/JSON export.
In the 18-chapter view, Print / PDF includes all chapters and excludes
advertising. Source-reported search ranges retain their original bounds.
Trends scores are shown on their separate 0–100 scale.

This view is preliminary. It reuses exact origin and period matching
and excludes private commercial observations. Existing-business reports,
provider collection, market leaders and independently verified coverage
require additional evidence and integrations. The Biryani presentation
photo is illustrative and appears only with its eligible benchmark evidence.

## Auburn business intelligence pilot

The first public-source business report is a dated snapshot for Student
Biryani Auburn and two local comparator venues. Startup imports the
reviewed source pack into the existing report and report-version tables once.
Open `/market-report/?report=67ad6234-7c53-4cda-bcfd-a7be491a2144&version=1`
with an administrator or an account assigned to the Biryani topic.
The saved report keeps the original factual observations, links and limits.
Prices and rating bands come from Uber Eats, and the included photo is a
licensed food illustration. The sample has no verified local demand series
or Google rating data. Refresh requires another source review.

For staff-assisted work, record independently sourced competitor and public
menu observations in Command Centre and send them for evidence review.
Use **Local search and GBP** to capture a manually confirmed Place ID with
an exact Google Maps Search URL, independent address reference and business
locality. Only a verified ID should be entered. The URL and ID are checked for
consistency; reviewer confirmation supplies the independent identity check.
Use the existing research-file workflow for a genuine geographical Keyword
Planner or Trends export. Keep the original file, origin and month. A saved
case is not re-labelled when broader evidence is added.

## Automated public-source research

Applying current-month criteria in the 18-chapter report starts research
under the existing creator and topic permissions. Results are saved by scope
in PostgreSQL and reused for seven days. A failed or empty run waits
15 minutes before another external request. The acceptance service allows
20 collection runs per Sydney day; each uses one OpenStreetMap Overpass endpoint plus one alternate on failure,
and up to two public publisher websites. There are no paid-provider calls.

Directory candidates use named local search and applicable OpenStreetMap
category tags. The radius is a discovery sample and does not establish exact
suburb boundaries or complete coverage. Publisher evidence records an
explicit locality/postcode match where the design exposes a suburb or CBD
postcode. The collector respects robots restrictions, checks public DNS
destinations at each hop and extracts limited publisher data. It retains
source links and attribution. See Research & evidence for attempted sources,
failures and staff alternatives. Exact Google identifiers, independent review
samples and Sydney demand still use their separately authorised evidence
workflows. Historical months use eligible saved imports.

The optional acceptance smoke script drives the actual report form in Chromium
using two fresh business scopes and reports provider outcomes. It uses the
acceptance database, an ephemeral creator and a local-only server process.
Run it only in acceptance with `SGMI_ACCEPTANCE_TEST=1` and
`SGMI_BROWSER_PACKAGES` pointing to a directory containing Playwright and
the Sparticuz Chromium package.

The report criteria support searchable Industry, Business Category, Product
and Product Variation fields. Typing a new topic and applying criteria
registers it under the creator's assigned scope. Administrators can register
any scope. Duplicate normalized paths reuse the existing topic. The research
depth changes discovery limits and remains part of the saved configuration.
