# UI-01 — application theme and contrast protection

## Root cause and architecture

CC-01 exposed the existing Post toolbar class in Carousel. Its base CSS set a
pale #f9f8ff surface with no matching text colour, while Carousel's inherited
foreground was #f5e9d2. Computed contrast was **1.14:1** (normal) and **1.03:1**
(hover). Post-only overrides never matched Carousel.

There were also multiple incomplete local token declarations: shell, creator,
light/dark root, legacy editor and isolated V3 HTML. In particular the same
`--border` was a complete CSS colour in one theme and HSL channels in another;
`var(--card,#fff)` and `var(--foreground,#...)` were mistakenly used directly
as colours. These invalid values fall back to inherited/default browser styles.

**Authoritative palette:** `frontend/src/styles/ui-theme.css`. Existing
`ThemeProvider` controls global light/dark/auto, and the existing black/gold
shell and two creator classes share the branded gold scope. HSL CSS channel
tokens are consumed through Tailwind or `hsl(var(--...))`. Existing full-colour
legacy consumers use `--ui-border`, `--text-primary`, `--text-secondary`,
`--panel-bg`, etc.; aliases are resolved at each theme boundary. Do not mix
channel triplets with full CSS colors. Explicit background/foreground pairs
cover app, card, toolbar, popover/modal, input, placeholders, button, hover,
selection, focus, status surfaces and control borders. Disabled controls can be
dimmed; an enabled card, label or re-enable switch must not be dimmed.

The common-design registry and editing functionality are unchanged. The
shared existing toolbar class now pairs surface, foreground, selected, hover,
pressed and focus styles. Existing shared Radix wrappers (button, input,
textarea, select, badge, tabs, switch, dialog, sheet, dropdown, popover, tooltip)
consume semantic tokens. Portalled surfaces use the branded palette when a
branded workspace is mounted. Existing fixed-light legacy forms explicitly
own their light surface and foreground. Video Studio V2's distinct existing
timeline colour scheme is retained; its muted UI labels consume theme
aliases. V3 standalone/iframe receives the gold palette from the same
canonical file via `node scripts/sync_ui_v3_theme.cjs`; the HTML copy is generated,
not separately maintained.

## Application-wide source and rendered audit

The route scanner visited 46 registered authenticated entry routes in light
and dark OS modes, including client-scoped sample workspaces, with mocked
read-only identity/API fixtures. The actual Post and Carousel editing workflow
was also exercised with a saved legacy project, brand logo, and mocked
storyboard. V3's iframe was explicitly inspected rather than only its wrapper.

| Module | Root/issue found | Action |
| --- | --- | --- |
| Home, role dashboard, client chooser, clients | Client initials white on bright brand swatches | Compute readable black/white foreground for UI initials only. |
| Dashboard classic | Dark heading on black, pale inherited text on white cards, faint descriptions | Semantic paired cards, labels and icons. |
| Navigation, overview, intelligence, positioning, audit, strategy, campaigns, create, repurpose, publish, calendar, leads, inbox, tasks, analytics, knowledge, connections | Partially overridden theme; low-contrast status badges; dark-green evidence links | Complete gold scope, paired status surfaces, success text, shared controls. |
| Settings, administrative AI spending, service configurator | Shared badges, disabled-card opacity dimmed readable labels and available switch | Correct badge variants; only dim disabled controls. |
| Post Creator & Carousel Creator | Separate toolbar mismatched inherited colours, inputs/legacy overrides | Shared toolbar and theme tokens, actual interaction tests. |
| Content strategy/calendar and Brand Kit | Shared editor/portal controls; legacy light form placeholders | Preserve workflow, inherit semantic chrome, correct native placeholders/legacy labels. |
| Media and asset library | Invalid channel token CSS, faded file/filter text | Repair card/foreground values; use muted semantic text. |
| Template library | Invalid channel CSS, pale labels and icon | Correct chrome only, mark authored previews as artwork. |
| Content brief, generator workflow | Native placeholders, light screen OS-dark native input surface, faded selected caption | Paired native input colours and light colour scheme; retain all workflows. |
| Video Studio V2, legacy editor | Muted label/control contrast, mismatched raw border alias | Correct labels, arrows, and alias; retain timeline/clip colors. |
| Video Studio V3 (iframe and standalone) | Native AI placeholder at 3.41:1 | Generated gold palette; scoped chrome, native placeholder/focus/hover/selected controls. |
| Deconstructor / Reconstructor V3 / asset finder | Pale placeholders | Paired placeholders. |
| Earlier Deconstructor | Light step backgrounds with gold inherited labels; other-mode opacity | Light scoped step surface and dashed distinction. |
| Planner, brand management, legacy jobs, template design, collage splitter, virtual library | Legacy light parent inherited OS-dark ink, placeholder and muted legacy labels | Light scope, semantic text; no functionality changes. |
| Reel Creator | No separately registered Reel Creator route located; reel/video paths inspected through existing format and Video Studio routes | No editing-engine extension. |

## Verified evidence

- Baseline suite: 1,811 passed, 5 existing failures, 25 skipped. Final suite:
  1,897 passed, same 5 failures, 25 skipped (86 additional passing theme tests).
- Browser route audit: 92 route/theme snapshots, 6,068 measurable text/control
  combinations, zero measured failures; 944 combinations over images,
  gradients, or otherwise unresolved surfaces were **unmeasured**, not passed.
  See [route summary](ui01-evidence/route-contrast-summary.json). A route's
  entry/empty state is not a claim that every possible sub-dialog or real
  account-data state passed WCAG.
- Actual Carousel toolbar: all 11 normal labels, their hover and six selected
  states, pointer press, focus outline, responsive width 768/390 and isolated
  disabled state. Minimum interactive measured ratio 10.22:1; normal 14.72:1.
  Both creators exercise actual compiled UI, not hand-authored replicas.
- Deliberate invalid fixture: #eeeeee over #ffffff measured 1.16:1; rejected by
  browser and deliberately invalid hardcoded class rejected by static gate.
  Test fixtures are removed from live DOM and do not ship in the app.
- Export protection: same isolated 540×675 PNG before/after theme was identical
  byte for byte; SHA-256
  `b9ae0f3012dbebed07bcbb35f9c32c1af5f3cda1cf1a380b5e0e73a6517555d4`.
  Native design values, template artwork, saved Brand Kits, rendering logic
  and all backend/AI settings unchanged (only an artwork audit marker was
  added to the existing renderer's root DOM element).
- Screenshots (actual browser, isolated project):
  [before](ui01-evidence/before-toolbar.png),
  [after](ui01-evidence/after-toolbar.png),
  [tablet](ui01-evidence/after-768-toolbar.png),
  [mobile](ui01-evidence/after-390-toolbar.png),
  [Post before](ui01-evidence/before-post-toolbar.png),
  [Post after](ui01-evidence/after-post-toolbar.png).
- The five baseline failures concern shell responsive wiring, carousel panel
  scrolling, Post rendering fixtures and format wiring. No new failures.
- Known gaps: not a formal whole-product accessibility certification.
  Gradient/image layers, real account states with populated assets, every
  dialog, mobile/tablet routes beyond core creator controls, screen-reader
  usability and full screenshot pixel-diff approval remain for manual review.
  No real user project was mutated. No API provider requests were transmitted.

## Mandatory development rules

1. **COMMON UI by default.** Add/adjust semantic tokens only in
   `frontend/src/styles/ui-theme.css`; use existing `components/ui` primitives.
   Keep app-specific workflows, user artwork and creative design values separate.
2. Pair surface and foreground, including placeholder, active, hover, selected,
   focus, errors/success and disabled semantics. Normal text >=4.5:1; large
   text and indispensable icons/bounds >=3:1. Focus must be visible; never
   communicate important state through colour alone. Test light/dark/gold.
3. Do not introduce fixed UI colour strings or new module palette tables.
   `docs/ui-theme-legacy-colours.json` is a per-file literal fingerprint/count
   inventory of existing legacy code. `node scripts/check_ui_theme.cjs` rejects
   previously unreviewed literal UI colours. It deliberately errs conservatively.
   Do not refresh the inventory merely to silence failures: prefer tokens,
   remove old literal entries as migrating them, and explicitly review a
   narrow exception only for artwork (renderer, template art, brand swatches,
   media overlays, timeline semantic clips, charts or legitimate logos).
   Add an audit marker only to actual illustration/canvas content, never UI.
4. Run `npm run theme:check` in frontend, token tests, production build
   and the browser checks in `.github/workflows/ui-theme-acceptance.yml`.
   The workflow runs for V3 changes and PRs to main, uploads screenshot
   evidence and hard-fails tested contrast regressions. Railway's existing
   preview auto-deploy configuration has not been altered: CI does not
   itself impose a new Railway branch-protection policy. Run the acceptance
   checks locally before pushing an authorised deployment.
5. `node scripts/sync_ui_v3_theme.cjs` updates generated standalone HTML
   palette; `--check` detects drift. Do not manually modify the generated block.
6. Do not apply global foreground or background overrides to creative content.
   Preserve explicit RGB, kit values, effects, art and exports.
