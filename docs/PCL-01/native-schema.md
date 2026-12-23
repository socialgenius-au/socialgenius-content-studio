# Native editable PostDocument v1 type reference

The package restrictions in [README](README.md) further constrain this native schema. This is the existing Common Design Engine data model, not a new template engine.

```typescript
// Post Document — the data model of a "Post" in SocialGenius.
//
// A post is DATA, not markup: PostDocument -> PostPage -> PostElement -> (renderer) -> canvas. Pure TypeScript; no React, no DOM,
// no dependency on Video Studio's timeline model or on any AI provider.
//
// UNITS (the rules every field below follows)
//  * Geometry is CANVAS-RELATIVE, 0..1 — never screen/browser pixels:
//      x, width  = fraction of the canvas WIDTH        y, height = fraction of the canvas HEIGHT
//      x/y is the element's top-left corner; text may use height 'auto' (sized by its content).
//  * Typography, strokes, corner radii and padding are fractions of the canvas SHORTER side (min(width, height)). A headline with
//    fontSize 0.07 is 7% of the shorter side whatever the export size, so it scales with the canvas.
//  * Rotation is in degrees, opacity is 0..1.
//
// LAYERING: the order of `PostPage.elements` IS the paint order (index 0 = back, last = front). There is deliberately no zIndex and no
// separate layer-order array, so nothing can disagree with the array. Group children follow the same rule inside their group.
//
// COLOURS are document/brand colours, independent of the SocialGenius UI theme: a literal hex, or a brand token with a literal fallback.
import type { PostElementRole } from './roles'

export const POST_DOCUMENT_SCHEMA_VERSION = 1 as const

// ── paints ───────────────────────────────────────────────────────────────────────────────────

/** A literal hex colour ("#1E8A55") or a brand token that always carries a literal fallback so the document renders without a Brand Kit. */
export type ColorRef = string | { token: string; fallback: string }
export type FontRef = string | { token: string; fallback: string }

export interface GradientStop { offset: number; color: ColorRef }
/** CSS-style angle in degrees (0 = to top, 90 = to right, 180 = to bottom). */
export interface Gradient {
  kind: 'gradient'
  /** Absent means the original linear-gradient format (backward compatible). */
  mode?: 'linear' | 'radial' | 'mesh'
  angle: number
  stops: GradientStop[]
  /** Normalised radial or mesh focal point. */
  center?: Point
  /** Transition spread: .15–1. Default 1. */
  spread?: number
  /** Strength of the gradient paint. */
  opacity?: number
}
export type Paint = ColorRef | Gradient

/** Independent, non-destructive surface texture. Tile size and offsets are fractions of the canvas shorter side. */
export interface TextureOverlay {
  id: string
  tint: ColorRef
  opacity: number
  intensity: 1 | 2 | 3
  scale: number
  rotation: number
  position: Point
  blend: 'normal' | 'multiply' | 'soft-light' | 'overlay'
}

/** Repeatable vector artwork, painted over the original fill and texture. */
export interface ArtisticPatternOverlay {
  id: string
  colors: ColorRef[]
  ground?: ColorRef
  opacity: number
  scale: number
  spacing: number
  rotation: number
  position: Point
  strokeWidth: number
}

/** A removable vector border or photo frame, relative to the shorter side of its own surface. */
export interface CreativeFrameOverlay {
  id: string
  primary: ColorRef
  accent: ColorRef
  opacity: number
  thickness: number
  inset: number
  gap: number
  corner: number
}

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }

// ── image sources ────────────────────────────────────────────────────────────────────────────

export type ImageSource =
  | { kind: 'asset'; assetId?: number; url?: string }
  /** A slot filled from the Brand Kit later (not resolved in P2). */
  | { kind: 'brand'; slot: 'logo' | 'mark' }
  /** No real image yet (e.g. the mock logo wordmark, or an AI-generated image still to come). */
  | { kind: 'placeholder'; label: string; glyph?: 'sparkles' | 'none' }
  /** A QR code drawn from `data` (a web address or other link). It is generated, not uploaded, so the destination stays editable. */
  | { kind: 'qr'; data: string; fg?: string; bg?: string }

/** Brightness / contrast / colour changes applied to a picture. 100 = unchanged for the percentages. `blur` is a fraction of the shorter canvas side. */
export interface ImageAdjust { brightness?: number; contrast?: number; saturation?: number; blur?: number; grayscale?: number; sepia?: number; hue?: number }

export type PatternKind = 'dots' | 'dots-fine' | 'stripes' | 'diagonal' | 'grid' | 'checker' | 'zigzag' | 'plus' | 'crosshatch' | 'grain'

export type Background =
  | { kind: 'solid'; color: ColorRef }
  | Gradient
  | { kind: 'image'; source: ImageSource; fit: 'cover' | 'contain'; focal?: Point; adjust?: ImageAdjust; overlay?: { color: ColorRef; opacity: number } }
  /** A repeating pattern or texture: `color` drawn on `background`; `scale` 1 = the pattern's default tile size. */
  | { kind: 'pattern'; pattern: PatternKind; color: ColorRef; background: ColorRef; scale: number }

// ── reserved: platform adaptation hints (schema only — no behaviour in P2) ───────────────────

export type AdaptAnchor = 'top-left' | 'top-center' | 'top-right' | 'middle-left' | 'center' | 'middle-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
export type AdaptPriority = 'must' | 'high' | 'normal' | 'low'

export interface AdaptHints {
  anchor?: AdaptAnchor
  priority?: AdaptPriority
  /** Allowed scale range as multiples of the master size. */
  scale?: { min?: number; max?: number }
  keepAspect?: boolean
  /** How the element relates to a platform's UI safe area. */
  safeArea?: 'inside' | 'avoid-ui' | 'ignore'
  allowCrop?: boolean
  allowHide?: boolean
  /** Readability floor for text, as a fraction of the shorter side. */
  minFontSize?: number
}

// ── provenance (provider-neutral) ────────────────────────────────────────────────────────────

export type ProvenanceOrigin = 'manual' | 'template' | 'ai_generated' | 'imported' | 'adapted'

export interface Provenance {
  origin: ProvenanceOrigin
  templateId?: string
  importRef?: string
  adaptedFrom?: { documentId: string; platformKey: string; formatKey: string }
  generation?: {
    briefRef?: string
    intelligenceRefs?: { kind: string; id: string }[]
    promptSummary?: string
    generatedAt?: string
    /** Free-text label of whatever produced it. Deliberately not tied to any provider. */
    engine?: string
  }
  note?: string
}

// ── motion (used by animated video export; static exports ignore all of it) ──────────────────

export type EasingName = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'back' | 'bounce'
export type MotionDirection = 'left' | 'right' | 'up' | 'down'
export type AnimationPhase = 'entrance' | 'exit' | 'emphasis'
export type EntranceKind = 'fade' | 'slide' | 'pop' | 'zoom' | 'bounce' | 'rotate' | 'typewriter'
export type EmphasisKind = 'pulse' | 'bounce' | 'rotate' | 'zoom' | 'fade'

/** One animation of an element. An element has at most one entrance, one exit and one emphasis. Times are milliseconds from the start of the slide (entrance, emphasis) or back from its end (exit). */
export interface ElementAnimation {
  id: string
  phase: AnimationPhase
  kind: EntranceKind | EmphasisKind
  durationMs: number
  /** entrance / emphasis: wait after the slide (or its sequence slot) starts. exit: finish this much EARLIER than the slide's end. */
  delayMs: number
  easing: EasingName
  direction?: MotionDirection
  /** emphasis only: how many times it plays. */
  repeat?: number
}

export type TransitionKind = 'none' | 'fade' | 'dissolve' | 'slide' | 'push' | 'wipe' | 'zoom' | 'flip'

/** How a slide arrives from the previous one. The first slide's transition is ignored. */
export interface SlideTransition { kind: TransitionKind; durationMs: number; easing: EasingName; direction?: MotionDirection }

/** How a slide's element entrances are timed: together (each uses its own delay), staggered (each starts `staggerMs` after the previous layer), or one by one (each waits for the previous to finish). */
export interface SlideSequence { mode: 'together' | 'stagger' | 'one-by-one'; staggerMs: number }

// ── elements ─────────────────────────────────────────────────────────────────────────────────

export type DepthStyle = 'soft' | 'floating' | 'hard' | 'glow' | 'layered' | 'inner'
export type DepthColorMode = 'coordinated' | 'independent' | 'experimental'
export interface DepthEffect {
  style: DepthStyle
  direction: number
  distance: number
  blur: number
  spread: number
  opacity: number
  color: string
  mode: DepthColorMode
  linked: boolean
}

/** Common to every element. */
export interface ElementBase {
  id: string
  /** WHY the element exists (see roles.ts) — not how it looks. */
  role: PostElementRole
  /** Human-readable layer name. */
  name: string
  x: number
  y: number
  width: number
  /** A fraction of the canvas height, or 'auto' (text only: sized by its content). */
  height: number | 'auto'
  rotation: number
  opacity: number
  visible: boolean
  /** Data only in P2: the flag survives save/reopen; nothing enforces it yet. */
  locked: boolean
  /** Optional editing constraints. Missing means off for existing documents. */
  dimensionsLocked?: boolean
  maintainAspectRatio?: boolean
  /** Intelligent shadow/depth effect; optional so old projects remain unchanged. */
  depthEffect?: DepthEffect
  /** Reserved for platform adaptation. Most elements will not need it: role defaults will supply it. */
  adapt?: AdaptHints
  /** Who made this element (lets AI Select distinguish hand-made from generated elements). */
  origin?: ProvenanceOrigin
  /** Entrance / exit / emphasis animations, played only in the animated video export and the motion preview. */
  animations?: ElementAnimation[]
  /** A link attached to the element. Clickable only in PDF exports (and wherever the finished design is shared as a web page); image and video exports cannot contain clickable links. */
  link?: ElementLink
}

export interface ElementLink { url: string; label?: string }

export interface TextStyle {
  fontFamily: FontRef
  /** Fraction of the shorter canvas side. */
  fontSize: number
  fontWeight: number
  italic?: boolean
  /** Unitless multiplier. */
  lineHeight: number
  /** Fraction of the shorter canvas side. */
  letterSpacing?: number
  align: 'left' | 'center' | 'right'
  color: ColorRef
  /** Outline around each letter (width: fraction of the shorter side). */
  stroke?: { color: ColorRef; width: number }
  /** Drop shadow (blur and offsets: fractions of the shorter side). */
  shadow?: { color: ColorRef; blur: number; offsetX: number; offsetY: number }
}

/** Optional chip/pill behind the text — this is how a CTA or badge is modelled (a text element with a box). All lengths: shorter-side fractions. */
export interface TextBox {
  fill?: Paint
  stroke?: { color: ColorRef; width: number }
  radius?: number
  paddingX?: number
  paddingY?: number
}

export interface ElementAction {
  kind: 'link' | 'call' | 'message' | 'none'
  value?: string
}

export type TextSlotCode = 'H' | 'B' | 'HERO' | 'C' | 'CTA' | 'L' | 'O' | `${'H' | 'B' | 'HERO' | 'C' | 'CTA' | 'L' | 'O'}${number}`

export type TextMode = 'background' | 'independent' | 'shape'
export type TextFitMode = 'scale' | 'reflow' | 'auto-fit' | 'fixed' | 'auto-expand'
export interface TextComposition {
  mode: TextMode
  fit?: TextFitMode
  textOpacity?: number
  boxOpacity?: number
  boxBorderOpacity?: number
  readability?: { color: ColorRef; opacity: number; spread: number; kind?: 'radial' | 'linear' | 'soft'; direction?: number; feather?: number }
  /** Remaining foreground subject opacity in glyph intersections. */
  depthReveal?: { subjectOpacity: number; variant?: 'solid' | 'outline' | 'gradient'; direction?: number; feather?: number; intensity?: number }
}
export interface TextElement extends ElementBase {
  /** Optional COMMON composition properties; absent means legacy rendering. */
  composition?: TextComposition
  type: 'text'
  /** Editor-only semantic replacement code; never painted on the finished post. */
  textSlot?: TextSlotCode
  /** Original copy retained when the user accepts a CIQE shortening. */
  originalContent?: string
  /** Plain text; "\n" is a line break. (Rich-text runs are deferred.) */
  content: string
  style: TextStyle
  /**
   * fixed          — the box is exactly x/y/width/height (height numeric).
   * auto-height    — width fixed, height follows the content.
   * auto-width     — shrink-wraps the content; `width` is the maximum.
   * shrink-to-fit  — RESERVED (font shrinks to fit; adaptation feature).
   */
  autoSize: 'fixed' | 'auto-height' | 'auto-width' | 'shrink-to-fit'
  maxLines?: number
  box?: TextBox
  action?: ElementAction
  /** A date, time, countdown or timer: the text shown is computed (see lib/carousel/dynamicText.ts); `content` is the fallback. */
  dynamic?: DynamicText
}

export type DynamicKind = 'date' | 'time' | 'datetime' | 'countdown' | 'timer'
/**
 * date / time / datetime: show `iso` (a local date-time such as 2026-12-31T18:30) in the chosen style. countdown: time left until `iso`, counting down during an animated export. timer: a
 * stopwatch from `seconds` that counts down (or up) across the slide in an animated export. Static exports show the value at the start of the slide.
 */
export interface DynamicText { kind: DynamicKind; iso?: string; style?: 'long' | 'medium' | 'short' | 'numeric' | '12h' | '24h'; seconds?: number; direction?: 'down' | 'up'; format?: 'auto' | 'mm:ss' | 'hh:mm:ss' | 'ss'; label?: string }

/** Shape an image is clipped to. 'rounded' uses cornerRadius. */
export type PolygonShapeKind = 'arch' | 'triangle' | 'right-triangle' | 'diamond' | 'parallelogram' | 'trapezoid' | 'cross' | 'heart' | 'pentagon' | 'hexagon' | 'octagon' | 'star-4' | 'star-5' | 'star-6' | 'burst' | 'arrow-right' | 'arrow-left' | 'arrow-up' | 'arrow-down' | 'arrow-double' | 'chevron' | 'bubble' | 'bubble-round' | 'line-arrow' | 'line-arrow-double'
export type ImageMask = 'none' | 'circle' | 'rounded' | PolygonShapeKind

export type ImageMode = 'background' | 'independent' | 'shape'
export interface ImageComposition {
  mode: ImageMode
  imageOpacity?: number
  imageRotation?: number
  savedMask?: ImageMask
  savedRadius?: number
  returnFrame?: Rect & { layerIndex?: number; rotation: number; mask?: ImageMask; cornerRadius?: number; dimensionsLocked?: boolean; maintainAspectRatio?: boolean }
  container?: { fill: Paint; fillOpacity: number; placement: 'under' | 'overlay'; border?: { color: ColorRef; width: number }; borderOpacity: number; texture?: TextureOverlay; artisticPattern?: ArtisticPatternOverlay }
}
export interface ImageElement extends ElementBase {
  /** A shape container and photo share geometry, but not paint or opacity. */
  composition?: ImageComposition
  type: 'image'
  source: ImageSource
  /** 'cover' or 'contain' only — an image is never stretched. */
  fit: 'cover' | 'contain'
  /** Normalized crop rectangle within the source (reserved; not rendered in P2). */
  crop?: Rect
  /** Focal point within the source, 0..1 each. */
  focal?: Point
  /** Zoom into the picture (1 = fitted to the frame, up to 8), centred on the focal point. Only for fit 'cover'. */
  zoom?: number
  adjust?: ImageAdjust
  /** Soft shadow blur as a fraction of the shorter canvas side. */
  shadow?: number
  flipX?: boolean
  flipY?: boolean
  /** Crop: hide this fraction of the picture from each edge (0..0.9). */
  trim?: { top: number; right: number; bottom: number; left: number }
  /** Clip the picture to a shape. */
  mask?: ImageMask
  /** Optional solid colour behind the photograph, clipped to the same frame. Independent of the image source. */
  frameFill?: ColorRef
  creativeFrame?: CreativeFrameOverlay
  alt?: string
  /** Always true for a brand_logo. */
  lockAspect: boolean
  /** Fraction of the shorter side. */
  cornerRadius?: number
  /** Brand clear-space around a logo as a fraction of the logo's height (reserved). */
  clearSpace?: number
}

export interface ShapeElement extends ElementBase {
  type: 'shape'
  shape: 'rect' | 'ellipse' | 'line' | PolygonShapeKind
  texture?: TextureOverlay
  artisticPattern?: ArtisticPatternOverlay
  creativeFrame?: CreativeFrameOverlay
  /** Text shown inside the shape, centred. */
  text?: { content: string; style: TextStyle }
  fill?: Paint
  stroke?: { color: ColorRef; width: number }
  cornerRadius?: number
}

export interface GroupElement extends ElementBase {
  type: 'group'
  /** Paint order back -> front. Child geometry is relative to THIS group's box (0..1 of the group). */
  children: PostElement[]
  clip?: boolean
}

export type PostElement = TextElement | ImageElement | ShapeElement | GroupElement
export type PostElementType = PostElement['type']

// ── pages & document ─────────────────────────────────────────────────────────────────────────

/** One canvas. A normal post has exactly one page; a future carousel has several. */
/** One editable still-photo subject outline, in original photo coordinates. */
export interface SubjectMask {
  sourceUrl: string
  sourceWidth: number
  sourceHeight: number
  points: Point[]
}
export type SubjectBlend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light'
/** A separately composited foreground cutout; the stored original pixels are never altered.
 * afterElementId is a stable layer anchor, null places it above the original photograph. */
export interface SubjectLayer extends SubjectMask {
  id: string
  name: string
  afterElementId: string | null
  opacity: number
  feather: number
  blend: SubjectBlend
  visible: boolean
}
export interface PostPage {
  subjectMask?: SubjectMask
  subjectLayers?: SubjectLayer[]
  id: string
  name?: string
  background: Background
  texture?: TextureOverlay
  artisticPattern?: ArtisticPatternOverlay
  creativeFrame?: CreativeFrameOverlay
  /** PAINT ORDER, back -> front. The single authority for layering. */
  elements: PostElement[]
  /** Motion: how this slide arrives, how long it is held, and how its element animations are sequenced. */
  transition?: SlideTransition
  durationMs?: number
  sequence?: SlideSequence
}

/** Snapshot of the registry choice this document was designed for (export pixels). Stored, so a reopened post never shifts if the registry changes. */
export interface DocumentFormat {
  platformKey: string
  formatKey: string
  width: number
  height: number
  ratio: string
}

// ── reserved: master + variants (schema only — nothing creates or applies these in P2) ────────
//
// The master pages above stay authoritative. A variant is a set of SPARSE manual overrides keyed by element id, layered on top of a layout
// that is computed from the master (never stored), so a master edit or a re-adapt can never silently overwrite a manual variant edit.

export interface ElementPatch {
  x?: number; y?: number; width?: number; height?: number | 'auto'
  rotation?: number; opacity?: number; visible?: boolean
  /** Text-only overrides (e.g. a shorter headline for a smaller format). */
  content?: string
  fontSize?: number
}

export interface PostVariant {
  /** `${platformKey}/${formatKey}` */
  key: string
  format: DocumentFormat
  /** 'linked' = computed from the master + overrides; 'detached' = a fully independent copy (reserved escape hatch). */
  mode: 'linked' | 'detached'
  /** Master `revision` this variant's overrides were last reconciled against (stale/conflict detection). */
  basedOnRevision: number
  overrides: Record<string, ElementPatch>
  /** Variant-only elements, per page id. */
  addedElements?: Record<string, PostElement[]>
}

/** One background music track, taken from the user's media library. Times are milliseconds. */
export interface AudioTrack {
  assetId: number
  url: string
  name: string
  /** Length of the source file. */
  sourceMs: number
  /** Play from this point of the file... */
  trimStartMs: number
  /** ...to this point (0 = to the end of the file). */
  trimEndMs: number
  /** Where on the video's timeline the music starts. */
  offsetMs: number
  /** 0..2 (1 = as recorded). */
  volume: number
  fadeInMs: number
  fadeOutMs: number
  muted: boolean
}

export interface PostDocument {
  kind: 'post'
  schemaVersion: typeof POST_DOCUMENT_SCHEMA_VERSION
  id: string
  title: string
  /** Incremented on every content edit of the master. */
  revision: number
  format: DocumentFormat
  /** P2: exactly one. The renderer draws pages[0]. */
  pages: PostPage[]
  context: {
    brand?: { clientId?: string; clientName?: string; brandKitId?: string }
    message?: { keyMessage?: string; audience?: string; objective?: string; cta?: string; language?: string; socialCaption?: string; hashtags?: string[] }
    /** Post Creator only: the brief, the user's own research notes and the chosen reference pictures, saved with the post so a reopened draft restores every stage. Read defensively (see pages/post-creator-v2/workflow.ts). */
    workflow?: Record<string, unknown>
  }
  provenance: Provenance
  variants?: Record<string, PostVariant>
  /** Background music for the animated video export (MP4). GIFs are silent. */
  audio?: AudioTrack
  createdAt: string
  updatedAt: string
}


```

## Native element roles

```typescript
// Post Document — semantic roles.
//
// A role says WHY an element exists ("this is the primary call to action"), not what it looks like. Later features act on roles:
// AI creation (which slot to fill), platform adaptation and layout priority, safe-area handling, Brand Kit styling by role,
// accessibility (alt text, contrast, reading order), AI Select ("replace the hero image") and template reuse (map content by role).
// Keep this list small and controlled; `other` is the documented escape hatch.

export const POST_ELEMENT_ROLES = [
  // text
  'primary_headline',
  'secondary_headline',
  'supporting_text',
  'body_text',
  'price',
  'proof_point',
  /** Disclaimers / terms: never dropped, never shrunk below a legibility floor. */
  'legal_text',
  // imagery
  'hero_image',
  'product_image',
  'brand_logo',
  // calls to action and badges
  'primary_cta',
  'secondary_cta',
  'badge',
  // non-content
  'decorative',
  'background_graphic',
  'other',
] as const

export type PostElementRole = (typeof POST_ELEMENT_ROLES)[number]

export const isPostElementRole = (v: unknown): v is PostElementRole => typeof v === 'string' && (POST_ELEMENT_ROLES as readonly string[]).includes(v)


/** Editor text slots are optional and independent of existing semantic element roles. */
export const isTextSlotCode = (v: unknown): v is import('./types').TextSlotCode => typeof v === 'string' && /^(HERO|CTA|H|B|C|L|O)([1-9][0-9]{0,4})?$/.test(v)

```
