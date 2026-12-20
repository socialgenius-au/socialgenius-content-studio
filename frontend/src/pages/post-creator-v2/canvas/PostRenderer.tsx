import CreativeFrameLayer from './CreativeFrameLayer'
import ArtisticPatternLayer from './ArtisticPatternLayer'
import TextureLayer from './TextureLayer'
// PostRenderer draws a PostDocument's first page. It contains NO creative content: every string, colour, size and position comes from the
// document. Geometry is canvas-relative (percentages of the canvas box); typography, strokes and radii are fractions of the canvas's shorter
// side, rendered with container-query units (cqmin) of the enclosing canvas box, which must be a size container (see PostCanvas and the CSS).
//
// Creative colours come only from the document (literal hex, or brand token -> fallback). Nothing here reads the SocialGenius UI theme,
// so Light/Dark mode cannot change a design.
import {cloneElement,isValidElement,useId,useEffect,useRef,useState,type CSSProperties,type ReactNode,type ReactElement} from 'react'
import {depthFilterMarkup} from '../../../lib/carousel/depthEffects'
import { Sparkles } from 'lucide-react'
import {
  primaryPage, resolveColor, resolveFont,
  type Background, type BrandTokens, type ImageElement, type Paint, type PostDocument, type PostElement, type ShapeElement, type TextElement, type TextStyle,
} from '../../../lib/postDocument'
import {gradientCss} from '../../../lib/carousel/gradientPaint'
import { maskClipPath } from '../../../lib/carousel/masks'
import { clipPathOf, polygonOf, svgPoints } from '../../../lib/carousel/shapes'
import { PATTERN_BY_ID, tileDataUrl } from '../../../lib/carousel/patterns'
import { cssFilter } from '../../../lib/carousel/adjust'
import { displayText } from '../../../lib/carousel/dynamicText'
import { qrFor, qrPath, QrError } from '../../../lib/carousel/qr'

/** Rounded so floating-point noise (7.000000000000001) never reaches the DOM. */
const r4 = (n: number) => Math.round(n * 1e4) / 1e4
const pct = (n: number) => `${r4(n * 100)}%`
/** A shorter-side fraction as a container-query length. */
const u = (n: number) => `${r4(n * 100)}cqmin`

/** A paint as a CSS background value. */
function paintCss(p: Paint, tokens?: BrandTokens): string {
  return typeof p === 'object' && 'kind' in p ? gradientCss(p, tokens) : resolveColor(p, tokens)
}

/** Maps a stored media URL to the one to display (adds the current short-lived media token). Identity by default. */
export type ResolveUrl = (url: string) => string
const identity: ResolveUrl = u => u

/** Solid, gradient and pattern backgrounds are painted by the page itself; a picture background is its own layer (see BackgroundLayer). */
function backgroundStyle(bg: Background, tokens?: BrandTokens): CSSProperties {
  if (bg.kind === 'solid') return { background: resolveColor(bg.color, tokens) }
  if (bg.kind === 'gradient') return { background: gradientCss(bg, tokens) }
  if (bg.kind === 'pattern') {
    const def = PATTERN_BY_ID[bg.pattern]
    const fg = resolveColor(bg.color, tokens), back = resolveColor(bg.background, tokens)
    return def ? { backgroundColor: back, backgroundImage: tileDataUrl(def, fg, back), backgroundSize: u(def.size * bg.scale), backgroundRepeat: 'repeat' } : { background: back }
  }
  return { background: '#808080' }   // a picture background without a loadable picture: neutral fill
}

function BackgroundLayer({ bg, tokens, resolve }: { bg: Extract<Background, { kind: 'image' }>; tokens?: BrandTokens; resolve: ResolveUrl }): ReactNode {
  const filter = cssFilter(bg.adjust)
  const hasImg = bg.source.kind === 'asset' && bg.source.url
  return (
    <>
      <div data-testid="pcv2-bg-layer" style={{ position: 'absolute', inset: 0, background: '#808080', ...(hasImg ? { backgroundImage: `url(${resolve((bg.source as { url: string }).url)})`, backgroundSize: bg.fit, backgroundPosition: `${(bg.focal?.x ?? 0.5) * 100}% ${(bg.focal?.y ?? 0.5) * 100}%`, backgroundRepeat: 'no-repeat' } : {}), filter }} />
      {bg.overlay && bg.overlay.opacity > 0 && <div data-testid="pcv2-bg-overlay" style={{ position: 'absolute', inset: 0, background: resolveColor(bg.overlay.color, tokens), opacity: bg.overlay.opacity }} />}
    </>
  )
}

/** Position, size, opacity and rotation shared by every element type. All canvas-relative. */
function frameStyle(el: PostElement): CSSProperties {
  return {
    position: 'absolute',
    left: pct(el.x), top: pct(el.y), width: pct(el.width),
    height: el.height === 'auto' ? undefined : pct(el.height),
    opacity: el.opacity,
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
    boxSizing: 'border-box',
  }
}

function attrs(el: PostElement) {
  return {
    'data-element-id': el.id,
    'data-role': el.role,
    'data-type': el.type,
    'data-locked': el.locked ? 'true' : undefined,
    'data-link': el.link ? el.link.url : undefined,
  } as const
}

/** The look of text: font, size, weight, spacing, colour, outline and shadow. Shared by text elements and text inside shapes. */
function textStyleCss(style: TextStyle, tokens?: BrandTokens): CSSProperties {
  const css: CSSProperties = {
    fontFamily: resolveFont(style.fontFamily, tokens),
    fontSize: u(style.fontSize),
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? 'italic' : undefined,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing ? u(style.letterSpacing) : undefined,
    textAlign: style.align,
    color: resolveColor(style.color, tokens),
  }
  if (style.stroke && style.stroke.width > 0) { (css as Record<string, unknown>).WebkitTextStroke = `${u(style.stroke.width)} ${resolveColor(style.stroke.color, tokens)}`; (css as Record<string, unknown>).paintOrder = 'stroke fill' }
  if (style.shadow) css.textShadow = `${u(style.shadow.offsetX)} ${u(style.shadow.offsetY)} ${u(style.shadow.blur)} ${resolveColor(style.shadow.color, tokens)}`
  return css
}

function renderText(el: TextElement, tokens?: BrandTokens, timeMs = 0): ReactNode {
  const { style, box } = el
  const css: CSSProperties = {
    ...frameStyle(el),
    ...textStyleCss(style, tokens),
    whiteSpace: el.maxLines === 1 ? 'nowrap' : 'pre-wrap',
    overflowWrap: 'break-word',
    margin: 0,
  }
  if (el.autoSize === 'auto-width') { css.width = 'fit-content'; css.maxWidth = pct(el.width) }
  if (box) {
    if (box.fill) css.background = paintCss(box.fill, tokens)
    if (box.radius !== undefined) css.borderRadius = u(box.radius)
    if (box.stroke) css.border = `${u(box.stroke.width)} solid ${resolveColor(box.stroke.color, tokens)}`
    if (box.paddingX !== undefined || box.paddingY !== undefined) css.padding = `${u(box.paddingY ?? 0)} ${u(box.paddingX ?? 0)}`
  }
  return <div key={el.id} {...attrs(el)} style={css}>{displayText(el, timeMs)}</div>
}

function renderImage(el: ImageElement, resolve: ResolveUrl = identity, tokens?: BrandTokens,canvasShort=1000): ReactNode {
  const frame=el.creativeFrame&&el.source.kind!=='qr'?<CreativeFrameLayer frame={el.creativeFrame} element={el} canvasShort={canvasShort} tokens={tokens}/>:null
  const css: CSSProperties = { ...frameStyle(el), borderRadius: el.cornerRadius ? u(el.cornerRadius) : undefined, overflow: 'hidden' }
  if (el.mask === 'circle') css.borderRadius = '50%'
  else if (el.mask === 'rounded' && !el.cornerRadius) css.borderRadius = u(0.04)
  const clip = maskClipPath(el.mask)
  if (clip) css.clipPath = clip
  if (el.frameFill) css.background = resolveColor(el.frameFill, tokens)
  const src = el.source
  let inner: ReactNode = null
  const t = el.trim
  const trimClip = t && (t.top || t.right || t.bottom || t.left) ? `inset(${pct(t.top)} ${pct(t.right)} ${pct(t.bottom)} ${pct(t.left)})` : undefined
  if (src.kind === 'qr') {
    const q = qrFor(src.data)
    if (q instanceof QrError) {
      css.display = 'flex'; css.alignItems = 'center'; css.justifyContent = 'center'; css.background = '#fff'; css.color = '#b91c1c'; css.fontSize = '2.4cqmin'; css.textAlign = 'center'
      return <div key={el.id} {...attrs(el)} role="img" aria-label="QR code could not be made" style={css}><span>{q.message}</span></div>
    }
    const n = q.size + 4
    inner = <svg viewBox={`0 0 ${n} ${n}`} preserveAspectRatio="xMidYMid meet" shapeRendering="crispEdges" style={{ width: '100%', height: '100%', display: 'block' }}><rect width={n} height={n} fill={src.bg ?? '#FFFFFF'} /><path d={qrPath(q)} fill={src.fg ?? '#000000'} /></svg>
    return <div key={el.id} {...attrs(el)} role="img" aria-label={el.alt ?? `QR code for ${src.data}`} style={css}>{inner}{frame}</div>
  }
  if (src.kind === 'asset' && src.url) {
    const zoom = el.fit === 'cover' && el.zoom && el.zoom > 1 ? el.zoom : 1
    const fx = (el.focal?.x ?? 0.5) * 100
    const fy = (el.focal?.y ?? 0.5) * 100
    const flip = `${el.flipX ? 'scaleX(-1)' : ''}${el.flipY ? ' scaleY(-1)' : ''}`.trim()
    const filter = [cssFilter(el.adjust), el.shadow ? `drop-shadow(0 ${u(el.shadow * .32)} ${u(el.shadow / 2)} #0009)` : undefined].filter(Boolean).join(' ') || undefined
    const img = <img src={resolve(src.url)} alt={el.alt ?? ''} draggable={false} onError={e=>{e.currentTarget.style.visibility='hidden';e.currentTarget.parentElement?.setAttribute('title','Artwork unavailable — select the element to replace it.')}} onLoad={e=>{e.currentTarget.style.visibility='visible';e.currentTarget.parentElement?.removeAttribute('title')}} style={{ width: '100%', height: '100%', objectFit: el.fit, objectPosition: `${fx}% ${fy}%`, display: 'block', transform: zoom > 1 ? `scale(${zoom})` : undefined, transformOrigin: `${fx}% ${fy}%`, filter }} />
    inner = <div style={{ position: 'absolute', inset: 0, clipPath: trimClip }}><div style={{ width: '100%', height: '100%', transform: flip || undefined }}>{img}</div></div>
  } else if (src.kind === 'placeholder' || src.kind === 'brand') {
    // No real image yet: a wordmark placeholder sized from the element's own box (never stretched; the content keeps its own proportions).
    const label = src.kind === 'placeholder' ? src.label : 'LOGO'
    const glyph = src.kind === 'placeholder' ? src.glyph : undefined
    const h = typeof el.height === 'number' ? el.height : 0.05
    const isSlot = src.kind === 'placeholder' && (el.role === 'hero_image' || el.role === 'product_image')
    if (isSlot) {
      // A picture slot (not a logo wordmark): a soft panel with a dashed outline and a small centred label, so an empty carousel slide reads as "put an image here".
      css.display = 'flex'; css.alignItems = 'center'; css.justifyContent = 'center'
      if (!el.frameFill) css.background = 'rgba(255,255,255,0.10)'
      css.border = '0.4cqmin dashed rgba(255,255,255,0.55)'
      css.fontSize = '2.6cqmin'; css.fontWeight = 600; css.color = 'rgba(255,255,255,0.85)'; css.lineHeight = 1.2; css.textAlign = 'center'
      return <div key={el.id} {...attrs(el)} role={el.alt ? 'img' : undefined} aria-label={el.alt} style={css}><span>{label}</span>{frame}</div>
    }
    css.display = 'flex'
    css.alignItems = 'center'
    css.justifyContent = 'flex-start'
    css.gap = '0.5em'
    css.fontSize = `${r4(h * 0.76 * 100)}cqh`     // text height follows the element's own box height (cqh = 1% of the canvas height)
    css.fontWeight = 800
    css.letterSpacing = '0.03em'
    css.whiteSpace = 'nowrap'
    css.color = '#FFFFFF'
    css.lineHeight = 1
    inner = (
      <>
        {glyph === 'sparkles' && <Sparkles size="1.25em" aria-hidden />}
        <span>{label}</span>
      </>
    )
  }
  return <div key={el.id} {...attrs(el)} role={el.alt ? 'img' : undefined} aria-label={el.alt} style={css}>{inner}{frame}</div>
}

function renderShape(el: ShapeElement, tokens?: BrandTokens,canvasShort=1000): ReactNode {
  const frame=el.creativeFrame?<CreativeFrameLayer frame={el.creativeFrame} element={el} canvasShort={canvasShort} tokens={tokens}/>:null
  const poly = polygonOf(el.shape)
  const inside = el.text && el.text.content !== '' ? <span style={{ ...textStyleCss(el.text.style, tokens), whiteSpace: 'pre-wrap', overflowWrap: 'break-word', maxWidth: '90%', pointerEvents: 'none', position:'relative' }}>{el.text.content}</span> : null
  if (!poly) {
    const css: CSSProperties = { ...frameStyle(el) }
    if (el.fill) css.background = paintCss(el.fill, tokens)
    if (el.stroke) css.border = `${u(el.stroke.width)} solid ${resolveColor(el.stroke.color, tokens)}`
    if (el.shape === 'ellipse') css.borderRadius = '50%'
    else if (el.cornerRadius) css.borderRadius = u(el.cornerRadius)
    if (inside) { css.display = 'flex'; css.alignItems = 'center'; css.justifyContent = 'center' }
    return <div key={el.id} {...attrs(el)} style={css}>{el.texture&&<TextureLayer texture={el.texture} tokens={tokens} clip={{borderRadius:css.borderRadius}}/>}{el.artisticPattern&&<ArtisticPatternLayer pattern={el.artisticPattern} tokens={tokens} clip={{borderRadius:css.borderRadius}}/>}{inside}{frame}</div>
  }
  // A polygon shape: the fill is clipped to the polygon, the outline is an SVG drawn on top (so the clip cannot cut it in half), and any text sits in the middle.
  return (
    <div key={el.id} {...attrs(el)} style={{ ...frameStyle(el), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'absolute', inset: 0, clipPath: clipPathOf(el.shape), background: el.fill ? paintCss(el.fill, tokens) : undefined }} />
      {el.texture&&<TextureLayer texture={el.texture} tokens={tokens} clip={{clipPath:clipPathOf(el.shape)}}/>}
      {el.artisticPattern&&<ArtisticPatternLayer pattern={el.artisticPattern} tokens={tokens} clip={{clipPath:clipPathOf(el.shape)}}/>}
      {el.stroke && el.stroke.width > 0 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }} aria-hidden>
          <polygon points={svgPoints(poly, 100, 100)} fill="none" stroke={resolveColor(el.stroke.color, tokens)} strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ strokeWidth: u(el.stroke.width) }} />
        </svg>
      )}
      {inside}
      {frame}
    </div>
  )
}

type DepthRender={prefix:string;w:number;h:number;filters:string[]}
function renderElement(el: PostElement, tokens?: BrandTokens, resolve: ResolveUrl = identity, timeMs = 0, depth?:DepthRender, parentRotation=0): ReactNode {
  if(!el.visible)return null
  if(!el.depthEffect||!depth)return renderRawElement(el,tokens,resolve,timeMs,depth,parentRotation)
  const effect=el.depthEffect
  const clean=el.type==='text'?{...el,style:{...el.style,shadow:undefined}}:el.type==='image'?{...el,shadow:undefined}:el
  const node=renderRawElement(clean,tokens,resolve,timeMs,depth,parentRotation)
  if(!isValidElement(node))return node
  const id=depth.prefix+'-'+depth.filters.length
  depth.filters.push(depthFilterMarkup(id,effect,Math.min(depth.w,depth.h),depth.w,depth.h,parentRotation+el.rotation))
  // The filter belongs outside image masks, so their original silhouette casts the shadow.
  // The inner renderer retains all existing styling and layout, while the outer box retains selection geometry.
  const original=node as ReactElement<{style:CSSProperties;[key:string]:unknown}>
  const inner=cloneElement(original,{...Object.fromEntries(Object.keys(attrs(el)).map(k=>[k,undefined])),style:{...original.props.style,position:'relative',left:0,top:0,width:'100%',maxWidth:'none',height:el.height==='auto'?undefined:'100%',opacity:1,transform:undefined}})
  const frame=frameStyle(el)
  if(el.type==='text'&&el.autoSize==='auto-width'){frame.width='fit-content';frame.maxWidth=pct(el.width)}
  return <div key={el.id} {...attrs(el)} style={{...frame,filter:`url(#${id})`}}>{inner}</div>
}

function renderRawElement(el: PostElement, tokens?: BrandTokens, resolve: ResolveUrl = identity, timeMs = 0, depth?:DepthRender, parentRotation=0): ReactNode {
  if (!el.visible) return null        // hidden elements stay in the data (a Layers panel will list them) but are not painted
  switch (el.type) {
    case 'text': return renderText(el, tokens, timeMs)
    case 'image': return renderImage(el, resolve, tokens,depth?Math.min(depth.w,depth.h):1000)
    case 'shape': return renderShape(el, tokens,depth?Math.min(depth.w,depth.h):1000)
    case 'group':
      return (
        <div key={el.id} {...attrs(el)} style={{ ...frameStyle(el), overflow: el.clip ? 'hidden' : undefined }}>
          {el.children.map(c => renderElement(c, tokens, resolve, timeMs, depth, parentRotation+el.rotation))}
        </div>
      )
  }
}

/** Draws one page of the document (by default pages[0]; a carousel passes the slide to show), filling its (positioned, size-container) parent. */
export default function PostRenderer({ document: doc, brandTokens, pageId, resolveUrl, timeMs = 0 }: { document: PostDocument; brandTokens?: BrandTokens; pageId?: string; resolveUrl?: ResolveUrl; timeMs?: number }) {
  const page = (pageId && doc.pages.find(p => p.id === pageId)) || primaryPage(doc)
  const ref=useRef<HTMLDivElement>(null)
  const prefix='sg-depth-'+useId().replace(/[^a-zA-Z0-9_-]/g,'')
  const [size,setSize]=useState({w:doc.format.width,h:doc.format.height})
  useEffect(()=>{
    const node=ref.current
    if(!node)return
    const measure=()=>{const w=node.clientWidth,h=node.clientHeight;if(w&&h)setSize(old=>old.w===w&&old.h===h?old:{w,h})}
    measure()
    if(typeof ResizeObserver==='undefined')return
    const ro=new ResizeObserver(measure);ro.observe(node);return ()=>ro.disconnect()
  },[])
  const depth:DepthRender={prefix,...size,filters:[]}
  const elements=page.elements.map(el=>renderElement(el,brandTokens,resolveUrl,timeMs,depth))
  return (
    <div ref={ref}
      data-testid="pcv2-post-page" data-ui-artwork
      data-document-id={doc.id}
      data-page-id={page.id}
      data-page-count={doc.pages.length}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', isolation:'isolate', ...backgroundStyle(page.background, brandTokens) }}
    >
      {page.background.kind === 'image' && <BackgroundLayer bg={page.background} tokens={brandTokens} resolve={resolveUrl ?? identity} />}
      {page.texture&&<TextureLayer texture={page.texture} tokens={brandTokens}/>}
      {page.artisticPattern&&<ArtisticPatternLayer pattern={page.artisticPattern} tokens={brandTokens}/>}
      {/* Array order IS paint order: later siblings paint on top. */}
      {elements}
      {page.creativeFrame&&<CreativeFrameLayer frame={page.creativeFrame} canvasShort={Math.min(size.w,size.h)} tokens={brandTokens}/>}
      {depth.filters.length>0&&<svg aria-hidden width="0" height="0" style={{position:'absolute',pointerEvents:'none'}}><defs dangerouslySetInnerHTML={{__html:depth.filters.join('')}}/></svg>}
    </div>
  )
}

