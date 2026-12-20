# CC-01 — Common Design Engine

## Contract for future development

Default all general-purpose editor features to COMMON. POST-SPECIFIC means, for
example, the single-post publishing/strategy flow, post-only AI composition or
independent platform-version workspace. CAROUSEL-SPECIFIC means navigation,
storyboard production, selected-slide operations and multi-page output. The two
shells must not maintain separate design catalogues or algorithms.

- Model and validation: `frontend/src/lib/postDocument/`; use backward-compatible
  optional fields and existing normalization.
- Common operations, history and selection: `lib/carousel/ops.ts`,
  `pages/carousel-creator/editorState.ts`; both workspaces already consume them.
- Common interactive stage: `pages/carousel-creator/components/StageCanvas.tsx`.
  Both shells consume `COMMON_STAGE_SETTINGS` and `CommonDesignToolbar`.
- Register new common canvas tools in
  `frontend/src/components/common-design/capabilities.tsx`. Add one catalogue/
  operation/property component and one registry entry with `classification:
  'COMMON'` and a `Panel` implementing `ToolPanelProps`. Both toolbars and the
  canvas use this registry. The special colour entry is contextual; no need
  to edit either shell for a new registered panel. Do not add duplicated
  hard-coded toolbar entries or per-creator rendering logic.
- Shared properties: `Inspector`, `ElementControls`, `PostImageProperties`,
  `LayersPanel`, `DesignPanel`, and the `TextRoleEditor` / `FontCombinationPicker`.
  The historic location under one creator is not an ownership boundary.
  Modify these shared components in place. Common image replacement uses
  `imageReplacement`, which preserves the frame and crop.
- Shared rendering: `PostRenderer`, `SlideView`, rasterizer, SVG, PDF and ZIP
  exporters. All media access uses the existing signed-media path resolver.
- Shared assets: `ImagePicker`, virtual media, `brandKit.ts`, account stores,
  saved templates, and `illustratedTemplates.ts`. No new library/storage.
- Application-specific adapters: each shell owns its page selection and
  persistence lifecycle. Post's existing single-page guard remains authoritative.
  Carousel adds its selection-aware inspector activation and scoped copy panel.
  The scoped copy engine is an immutable operation recorded with one shared
  reducer `commitDoc` (one undo/redo). Source content, geometry, IDs and
  calendar association are never replaced by scoped styling. Existing literal
  styles are preserved by default; legacy documents lack override provenance,
  so different literals can only be overwritten by explicit consent. Whole
  coordinated palette recolouring requires that consent. It invokes existing
  `recolorPage` rather than a separate colour engine.
- Regression safeguards: `capabilities.test.tsx` asserts both real shells
  consume the registry and shared stage settings, and registers a test-only
  capability to prove the common toolbar and panel expose it without changing
  either shell. Fixtures never enter the runtime registry.
  `designScope.test.ts` checks role targeting, override protection,
  identity, undo/redo. Run full Vitest, build and the SR-14 browser fixture with
  `CC01_ACCEPTANCE=1` and an installed Playwright/Chromium. No live AI.
- Updating a common catalogue (fonts, palettes, patterns, frames, shadows)
  or shared properties changes both creators immediately on the next build.
  New application-wide workflows are not automatically common; explicitly
  classify them and add an adapter only if required. Do not label feature
  parity for a capability that has no underlying model/renderer support.

## Phase 1 — source audit matrix (before CC-01)

All listed source was inspected on branch head `a02e42b`. "Shared" refers to
actual imports or the same model/operation, not a visual resemblance.

| Capability | Post Creator | Carousel Creator before | Shared implementation | Action / risk |
|---|---|---|---|---|
| Document schema, validation, normalized geometry | Yes | Yes | postDocument, ops | Reuse / low |
| Canvas and thumbnail rendering | Yes | Yes | PostRenderer, SlideView | Reuse / low |
| General editing reducer, undo/redo | Yes | Yes | editorState, ops | Reuse / low |
| Select, precise bounds, click slide, marquee, nested selection, direct text, move/resize/rotate, shortcuts, copy/paste | Professional mode | Basic mode | StageCanvas, geometry | Enable common pro settings; measure adapter / medium |
| Snap edges/centre/objects/grid, aspect/dimension locks, grouping and layering | Professional controls | Basic controls | geometry, reducer, LayersPanel, Inspector | Enable measured dispatch and same controls / medium |
| Typography catalogue, family, size, weight, italic, align, letter/line spacing, text effects, colour | Yes | Existing standard controls | Inspector, ElementControls, creativeFonts | Enable context hover and same inspector / low |
| Coordinated font combinations, coded text changes | Yes | No visible entry | TextRoleEditor, FontCombinationPicker | Reuse active-page adapter / low |
| Underlining, arbitrary rich-text runs, per-glyph gradient/pattern | Not supported by TextStyle model | Not supported | TextStyle / renderer | Do not invent support / schema risk |
| Colour wheel, hex, palettes, hover, independent override | Contextual | Simple colours | ColorPreviewPicker, creativeColors, ColorWheel | Common registry, local-first default in carousel / medium |
| Gradients, stops, direction, geometry, contrast | Contextual | Basic presets | GradientEditor, gradientDesign, gradientPaint | Enable registry / low |
| Six intelligent shadows and lighting, direction, blur, colour | Contextual | Basic image/text shadow | DepthEditor, depthEffects | Enable registry / low |
| Artistic patterns and scale, tint, geometry | Contextual | Basic presets | PatternEditor, artisticPatternCatalog/design/paint | Enable registry / low |
| Creative borders collections, colours, inset, geometry | Contextual | Basic corner/border | FrameEditor, creativeFrameCatalog/design/paint | Enable registry / low |
| Textures, tints, strength, blend, position | Contextual | Basic design | TextureEditor, textureCatalog/design | Enable registry / low |
| Image insertion, crop, zoom, pan, fit/fill, flip, masks, opacity, adjustment | Professional property panel | Inspector standard | PostImageProperties, ImageExtras, ImagePicker | Reuse image panel and advanced inspector; preserve crop / medium |
| Remove background, QR, text inside shape, adjusted images | Supported, server-backed removal | Shared inspector tools | ImageBackgroundTools, ElementControls, InfoControls | Retain advanced inspector / low; no live processing test |
| Shapes, lines, icons from native shapes/media, map/date/countdown/QR, graphics | Available | Available | DesignPanel, shapes, designLibrary, InfoControls | Preserve / low |
| Collage via multi-image insertion | Existing reducer | Existing inspector | addImages, ImagePicker | Preserve advanced controls / low |
| Selection-based property visibility | Professional | Basic | Inspector, StageCanvas | Enable contextual selection; route tab when object clicked / medium |
| Built-in illustrated templates, editable saved templates | Both catalogue and account templates | Account templates | illustratedTemplates, templates, assetsStore | Expose same catalogue; insert or explicitly replace / medium |
| Kit colours/fonts, logo and name, swatches, brand asset management | Yes | Yes | BrandPanel, kitTokens, assetsStore | Retain; resolve relative uploads correctly / medium |
| My Media, upload, Pexels, Pixabay, Unsplash reference, AI artwork | Shared pickers + post AI flow | SR14 picker + paid artwork | ImagePicker, virtual assets, SR14 | Retain; provider calls mocked / low |
| Logo/artwork rendering for saved relative uploads | Brand preview resolves API URL | SlideView passed raw relative URLs | mediaAccess, PostRenderer, browser exporter | Resolve existing relative /uploads paths for all surfaces; graceful failed-image rendering / medium |
| Save/reopen, account isolation, export | Single-page session | Multi-page SyncEngine | shared stores and export/raster model | No persistence migration / medium |
| Platform adaptation and live/expanded master versions | Post-specific UI | Existing format resize | platformPreview vs FormatPanel | Preserve existing format controls. No new multi-platform variant workflow / high |
| AI post generation, alternatives, creative assistant | Single-page workflow | SR14 storyboard workflow | quotas/asset library | Retain separate workflows, no backend edits / high |
| Slide selection, reorder, duplicate, multi-page export and storyboard | No (single post) | Yes | reducer, exporter | Preserve; scopes use one commit / low |

## Artwork investigation

SR-14 intentionally does not fill slides automatically. A visual description
is not an image; text-only/native slides use text or an editable accent, not
fabricated manufacturing diagrams. Selected artwork, including a saved legacy
cover asset, is copied as an editable image reference. Browser fixture exercises
that route and verifies loaded image pixels and the automatic Brand Kit logo.
Some Brand Kit constructors save relative /uploads paths; previous code sent
them to the frontend domain. Corrected in signed media resolution, so existing
projects can render without rewriting their documents. This is a confirmed
source defect, not a readout of the customer's live asset record. A missing/
deleted/unauthorized image still requires the owner to replace it; failed
images no longer show a browser broken-image icon on the canvas. Verify the
actual Smplee project after deployment; do not generate or select artwork
without the owner's action.

## Known limits

All registry panels use existing target support. Text patterns/frames are not
supported as a per-letter treatment; use text colour/shadow/outline or an
editable shape/background. Whole-carousels can copy selected existing design
properties, not bulk overwrite slide copy or arbitrary canvas transforms.
Multi-platform editable master variants and post-specific AI alternatives
remain separate creation workflow features; no conversion of those workflows.
No changes to SR-14 backend/protocol/quotas, credentials, or data model.
