# PCL-01 — Professional Creative Library package specification (v1)

This is the authoring contract for offline Social Genius creative collection preparation. Supply editable, native PostDocuments, not flattened designs. The bundled example is a technical format fixture, not a production design; no actual collection is installed by this implementation.

## Import procedure (acceptance only)

1. Sign in to [Post Creator](https://v3-acceptance-web-preview.up.railway.app/post-creator-v2) or [Carousel Creator](https://v3-acceptance-web-preview.up.railway.app/carousel-creator) as an active administrator whose email is on the existing Social Genius shared-template staff allowlist (`SG_SHARED_TEMPLATE_STAFF_EMAILS`).
2. Open the existing Templates selector, expand Professional Creative Library and select Manage collections.
3. Select/drop the ZIP, validate, inspect the manifest, asset count, design thumbnails and missing-font warnings. Choose a supported exact-weight/style substitute for each unavailable face and validate again. The existing native renderer generates missing thumbnails. Inspect the design previews before confirming; inspect every page of the saved draft before publication.
4. Confirm import as a draft; a higher version requires explicit update confirmation. Review drafts using the management interface. Publish only reviewed drafts. Published designs appear in professional template selection for authenticated customers. Archive removes the master from discovery without altering customer copies or deleting media. Export downloads a portable ZIP.

## ZIP structure and rules

```
manifest.json
assets/
  photograph-01.jpg
  illustration-01.png
templates/
  design-01.json
thumbnails/
  design-01.webp  (optional)
```

A single enclosing folder is allowed. All files must be declared, and paths are exact/case-sensitive (case-insensitive duplicates are rejected). Use safe relative paths within the required directories, no symlinks, encrypted entries, nested archives or extra files. IDs are 1–64 ASCII letters, digits, underscores or hyphens and unique case-insensitively within each asset/template namespace. Template names must be unique ignoring case and redundant spaces.

The exact [manifest JSON Schema](manifest.schema.json) specifies all fields, defaults, required properties, bounds and types; the runnable [example ZIP](example-collection.zip) includes a valid manifest. Additional fields are forbidden. Collection industry and professions are fallbacks when a template omits or leaves them empty. Classifications require primary purpose, creative style, layout family, artistic finish, typography treatment and image placement mode. Supporting purposes must be unique and different from the primary purpose. Use the exact purpose identifiers below, not display labels:

- `identity_credibility` — identity and credibility
- `pain_points` — customer pain points
- `solution_spotlight` — solution spotlight
- `education` — education and awareness
- `services_products` — services and products
- `value_benefits` — value and benefits
- `expertise_workmanship` — expertise and workmanship
- `faq` — FAQs and objections
- `call_to_action` — calls to action

Optional creative fingerprint keys (string values, up to 240 characters each): `composition`, `image_treatment`, `typography`, `text_hierarchy`, `colour_treatment`, `element_proportions`, `alignment`, `artistic_treatment`, `visual_density`. Omitted keys receive basic derived descriptors; no AI is called.

## Editable document and media references

Native schema version **1** (`kind: "post", schemaVersion: 1`). The [complete example PostDocument](example-post.json) illustrates the actual coordinate and style convention. The complete native type contract is in [native-schema.md](native-schema.md); its optional properties are not mandatory. A single page is discoverable in Post Creator; Carousel Creator also supports compatible multi-page templates. Use the format matrix below and native Page and Element fields. Respect the existing limits of up to 1,000 elements per page/group and six group levels, the original platform limits and existing PostDocument validation. Use editable element IDs unique within the page, and unique page IDs. Native geometry x/y/width/height are 0–1 relative to canvas width/height; x/y non-negative, width/height positive. Text may use height "auto". Font size, line spacing offsets, strokes and padding use shorter-side fractions, while lineHeight is a unitless multiplier. Layer order is the array order (back to front). Use literal hex colours, native gradients or brand tokens with literal fallbacks. No customer-specific Brand Kit or workflow binding, audio, embedded base64, external/private media URLs or existing numeric asset IDs. Native brand logo/mark slots and token fallbacks are supported.

For packaged images use the exact source object:

```json
{"kind":"asset","url":"/pcl-assets/photograph-01"}
```

The suffix is the manifest asset **ID**, not a path or filename. Use the same reference syntax in native background image sources, groups and native subject mask/layer `sourceUrl`. The importer resolves these to Asset Library storage and numeric asset IDs where the native schema supports them. The package must contain every referenced asset; no remote fetching or private media references. Each asset requires provenance, usage rights, and literal `shared_use_authorized: true`. Declare only images that Social Genius has rights to reuse for its customers. Byte-identical assets with matching rights and provenance deduplicate only against the professional pool, never against private customer assets. Thumbnail images can be supplied or generated by the native browser renderer; thumbnails are not the editable document.

## Limits

- ZIP 100 MiB compressed; 180 MiB expanded; 1,000 entries (including directory entries); each JSON 4 MiB; each image 15 MiB; each thumbnail 2 MiB.
- Valid static PNG, JPEG (.jpg/.jpeg), WebP and single-frame GIF; thumbnails PNG/JPEG/WebP. Real file type must match extension. Each image at most 8,192 px on either axis and 40 million pixels. No SVG, PDF, animated GIF, audio or video assets. Use transparent PNG/WebP for illustrations that require transparency.
- ZIP entries larger than 1 MiB must not exceed 200:1 compression ratio. Validation previews (downsampled images plus editable JSON) are capped at 24 MiB. Generated preview upload plus ZIP is capped at 140 MiB. Split oversized packages into successive explicitly confirmed append versions. A consolidated exported backup can exceed a single import's size/entry limits; split for reimport in that case.
- All manifest and document JSON must be valid UTF-8 without duplicate keys or non-finite numbers.
- Existing renderer and native validation define supported element capabilities. Static thumbnails do not show motion; supported animation and depth settings are preserved in document data.
- The simple preflight checks package integrity and renderer compatibility; it does not certify artistic quality, textual fit or offline licensing. Administrators review designs and attest asset rights.

## Versioning

Use a stable `collection_id` and a positive integer `version`. New imports start in draft. Reimport of the same or lower version fails without writing or replacing templates; higher versions require explicit confirmation. Replace is a complete new collection with its own masters. Append adds new template IDs/names to the latest version, copying existing masters into new records; existing asset IDs may only be reused with identical bytes, path and rights. Ensure all file paths are distinct across appended versions, other than identical reused assets. Publish archives the previously published version of that collection. Archived versions and published media are retained; no customer working copies change. Metadata and classification can be edited from the management interface; archived versions are immutable.

## Supported platform/format IDs and fonts

The following matrix is generated from the existing format and bundled creative font catalog. Use matching width, height, and ratio. Custom is 100–4096 px in each dimension, with ratio string (normally CUSTOM). Font weights are exact numeric values; set native italic=true for italic, omit or false for normal. A token may be used with an exact bundled-family fallback. Unavailable faces require explicit replacement with a family providing the same weight/style; no silent substitution.

| platformKey | formatKey | width | height | ratio |
|---|---|---:|---:|---|
| instagram | reel_story | 1080 | 1920 | 9:16 |
| instagram | feed_portrait | 1080 | 1350 | 4:5 |
| instagram | square | 1080 | 1080 | 1:1 |
| instagram | landscape | 1080 | 566 | 1.91:1 |
| instagram | carousel | 1080 | 1350 | 4:5 |
| facebook | reel_story | 1080 | 1920 | 9:16 |
| facebook | feed_portrait | 1080 | 1350 | 4:5 |
| facebook | square | 1080 | 1080 | 1:1 |
| facebook | landscape | 1920 | 1080 | 16:9 |
| facebook | link_post | 1200 | 630 | 1.91:1 |
| tiktok | vertical | 1080 | 1920 | 9:16 |
| youtube | standard | 1920 | 1080 | 16:9 |
| youtube | square | 1080 | 1080 | 1:1 |
| linkedin | landscape_video | 1920 | 1080 | 16:9 |
| linkedin | portrait_video | 1080 | 1350 | 4:5 |
| linkedin | square | 1080 | 1080 | 1:1 |
| linkedin | link_post | 1200 | 627 | 1.91:1 |
| pinterest | pin | 1000 | 1500 | 2:3 |
| pinterest | square | 1000 | 1000 | 1:1 |
| x | landscape | 1920 | 1080 | 16:9 |
| x | square | 1080 | 1080 | 1:1 |
| google_business | landscape | 1200 | 900 | 4:3 |
| google_business | square | 1200 | 1200 | 1:1 |
| website | full_hd_landscape | 1920 | 1080 | 16:9 |
| website | hd_landscape | 1280 | 720 | 16:9 |
| website | square | 1080 | 1080 | 1:1 |
| website | vertical | 1080 | 1920 | 9:16 |
| website | custom | 1080 | 1080 | CUSTOM |

| Exact font family | Normal weights | Italic weights |
|---|---|---|
| Albert Sans | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| Allura | 400 | — |
| Archivo Black | 400 | — |
| Baskervville | 400, 500, 600, 700 | 400, 500, 600, 700 |
| Bebas Neue | 400 | — |
| Bodoni Moda | 400, 500, 600, 700, 800, 900 | 400, 500, 600, 700, 800, 900 |
| Bona Nova | 400, 700 | 400 |
| Bricolage Grotesque | 200, 300, 400, 500, 600, 700, 800 | — |
| Cinzel Decorative | 400, 700, 900 | — |
| Cormorant Garamond | 300, 400, 500, 600, 700 | 300, 400, 500, 600, 700 |
| DM Serif Display | 400 | 400 |
| Forum | 400 | — |
| Fraunces | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| GFS Didot | 400 | — |
| Gloock | 400 | — |
| Great Vibes | 400 | — |
| Instrument Serif | 400 | 400 |
| Italiana | 400 | — |
| Jost | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| Julius Sans One | 400 | — |
| League Spartan | 100, 200, 300, 400, 500, 600, 700, 800, 900 | — |
| Manrope | 200, 300, 400, 500, 600, 700, 800 | — |
| Marcellus | 400 | — |
| Montserrat | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| Mrs Saint Delafield | 400 | — |
| Ms Madi | 400 | — |
| Oswald | 200, 300, 400, 500, 600, 700 | — |
| Outfit | 100, 200, 300, 400, 500, 600, 700, 800, 900 | — |
| Pinyon Script | 400 | — |
| Playfair Display | 400, 500, 600, 700, 800, 900 | 400, 500, 600, 700, 800, 900 |
| Poiret One | 400 | — |
| Prata | 400 | — |
| Raleway | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| Rye | 400 | — |
| Sora | 100, 200, 300, 400, 500, 600, 700, 800 | — |
| Space Grotesk | 300, 400, 500, 600, 700 | — |
| Syne | 400, 500, 600, 700, 800 | — |
| The Nautigal | 400, 700 | — |
| Unbounded | 200, 300, 400, 500, 600, 700, 800, 900 | — |
| Unna | 400, 700 | 400, 700 |
| Urbanist | 100, 200, 300, 400, 500, 600, 700, 800, 900 | 100, 200, 300, 400, 500, 600, 700, 800, 900 |
| Waterfall | 400 | — |
| Yeseva One | 400 | — |

## Supported roles

- `primary_headline`
- `secondary_headline`
- `supporting_text`
- `body_text`
- `price`
- `proof_point`
- `legal_text`
- `hero_image`
- `product_image`
- `brand_logo`
- `primary_cta`
- `secondary_cta`
- `badge`
- `decorative`
- `background_graphic`
- `other`
