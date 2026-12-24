import {drawCreativeFrame} from './creativeFrameRaster'
import {frameSurface,type FrameArtwork} from './creativeFramePaint'
import {drawArtisticPattern} from './artisticPatternRaster'
import type {PatternPaint} from './artisticPatternPaint'
import {depthFilterMarkup} from './depthEffects'
import type {DepthEffect} from '../postDocument'
import {drawTexture} from './textureRaster'
import {textureUrl} from './textureCatalog'
// Carousel Creator — draws one slide of a PostDocument onto a 2D canvas (for PNG / JPEG / PDF export).
//
// It follows the SAME rules as PostRenderer (the on-screen renderer): geometry is canvas-relative (a group's children are relative to the group's box), typography, strokes and
// radii are fractions of the CANVAS's shorter side, paint order is array order, hidden elements are skipped, rotation is about the element's centre. It is written against a
// minimal 2D-context interface so it runs unchanged on a real <canvas> in the browser and on a recording stub in tests.
import {gradientLayers,gradientLine,radialGeometry,rgba} from './gradientPaint'
export {gradientLine} from './gradientPaint'
import { MASK_POLYGONS } from './masks'
import {softContrastGeometry, depthGlyphOpacity, depthRevealStops, effectiveTextBox, fittedTextFont, projectedSubject, subjectForText, activeSubjectLayers, hasSubjectLayerModel, subjectLayerIndex, imageMode } from './composition'
import { elementBox } from './geometry'
import { polygonOf } from './shapes'
import { PATTERN_BY_ID, tilePx } from './patterns'
import { canvasFilter, hasAdjust } from './adjust'
import { displayText } from './dynamicText'
import { qrFor, QrError } from './qr'
import type { MotionState } from './animation'
import {
  resolveColor, resolveFont, type Background, type BrandTokens, type ImageElement, type Paint, type PostDocument, type PostElement, type Point, type ShapeElement, type TextElement, type PostPage, type SubjectLayer,
} from '../postDocument'

export interface GradientLike { addColorStop(offset: number, color: string): void }

/** The subset of CanvasRenderingContext2D this module uses. A real context satisfies it. */
export interface Ctx2D {
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  globalAlpha: number
  globalCompositeOperation?: GlobalCompositeOperation
  compositeSubject?(points:Point[],width:number,height:number,layer:SubjectLayer,paint:(ctx:Ctx2D)=>void,erase:(ctx:Ctx2D)=>void):void
  beginDepthEffect?(effect:DepthEffect,shortSide:number,width:number,height:number):void
  drawCreativeFrame?(art:FrameArtwork):void
  drawArtisticPattern?(paint:PatternPaint,w:number,h:number,x:number,y:number,extent:number):void
  drawTexturePattern?(img:DrawableImage,tint:string,intensity:number,blend:string,size:number,x:number,y:number,extent:number):void
  font: string
  textBaseline: string
  textAlign: string
  letterSpacing?: string
  save(): void
  restore(): void
  translate(x: number, y: number): void
  scale(x: number, y: number): void
  rotate(rad: number): void
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void
  closePath(): void
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void
  rect(x: number, y: number, w: number, h: number): void
  fill(): void
  stroke(): void
  clip(rule?: CanvasFillRule): void
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  strokeText(text: string, x: number, y: number): void
  lineJoin?: string
  lineCap?: string
  shadowColor?: string
  shadowBlur?: number
  shadowOffsetX?: number
  shadowOffsetY?: number
  /** CSS filter string (brightness, blur ...). Not supported by every browser; where it is missing the picture is drawn unadjusted. */
  filter?: string
  measureText(text: string): { width: number; fontBoundingBoxAscent?: number; fontBoundingBoxDescent?: number }
  drawImage(img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): GradientLike
  createRadialGradient(x0:number,y0:number,r0:number,x1:number,y1:number,r1:number):GradientLike
}

export interface DrawableImage { width: number; height: number }

export interface RasterOptions {
  width: number
  height: number
  tokens?: BrandTokens
  /** Resolves a stored URL to a loadable one (applies the current media token). */
  resolveUrl?: (url: string) => string
  /** Loads an image; null if it cannot be loaded. Provided by the caller so tests need no network. */
  loadImage: (url: string) => Promise<DrawableImage | null>
  /** Images already loaded (keyed by stored URL). When given, nothing is loaded again: animated video draws hundreds of frames from one set of pictures. */
  images?: Map<string, DrawableImage | null>
  /** Motion applied on top of an element's static look at this moment (animated video only). Static exports never set it. */
  motion?: (el: PostElement) => MotionState | null
  /** Milliseconds into the slide, for timers and countdowns (animated video). */
  timeMs?: number
  /** When the export started: countdowns run from it. */
  now?: Date
}

// ── geometry helpers (pure; exported for tests) ──────────────────────────────────────────────

export {wrapText} from './textWrap'
import {wrapText} from './textWrap'

/** Source and destination rectangles for drawing an image of srcW x srcH into dstW x dstH. cover = fill and crop (focal point decides which part survives); contain = fit and centre. */
export function fitRects(srcW: number, srcH: number, dstW: number, dstH: number, fit: 'cover' | 'contain', focal: Point = { x: 0.5, y: 0.5 }) {
  if (srcW <= 0 || srcH <= 0) return { sx: 0, sy: 0, sw: 0, sh: 0, dx: 0, dy: 0, dw: 0, dh: 0 }
  const scale = fit === 'cover' ? Math.max(dstW / srcW, dstH / srcH) : Math.min(dstW / srcW, dstH / srcH)
  if (fit === 'cover') {
    const sw = dstW / scale
    const sh = dstH / scale
    return { sx: (srcW - sw) * focal.x, sy: (srcH - sh) * focal.y, sw, sh, dx: 0, dy: 0, dw: dstW, dh: dstH }
  }
  const dw = srcW * scale
  const dh = srcH * scale
  return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: (dstW - dw) * focal.x, dy: (dstH - dh) * focal.y, dw, dh }
}

function drawPaint(ctx:Ctx2D,paint:Paint,x:number,y:number,w:number,h:number,draw:()=>void,tokens?:BrandTokens){
  if(typeof paint==='object'&&'kind' in paint){
    for(const layer of gradientLayers(paint,tokens)){
      if(layer.type==='solid')ctx.fillStyle=layer.color
      else{
        let grad:GradientLike
        if(layer.type==='linear'){const l=gradientLine(layer.angle,w,h);grad=ctx.createLinearGradient(x+l.x0,y+l.y0,x+l.x1,y+l.y1)}
        else{const c=radialGeometry(layer.center,w,h);grad=ctx.createRadialGradient(x+c.x,y+c.y,0,x+c.x,y+c.y,c.r)}
        for(const stop of layer.stops)grad.addColorStop(stop.offset,stop.color)
        ctx.fillStyle=grad
      }
      draw()
    }
  }else{ctx.fillStyle=resolveColor(paint,tokens);draw()}
}

function roundedRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  ctx.beginPath()
  if (r === 0) { ctx.rect(x, y, w, h); return }
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// ── drawing ──────────────────────────────────────────────────────────────────────────────────

interface Box { x: number; y: number; w: number; h: number }

/** Every image URL a slide needs (backgrounds, image elements, group children), so they can be loaded before the synchronous draw. */
export function collectImageUrls(doc: PostDocument, pageIndex: number): string[] {
  const urls = new Set<string>()
  const page = doc.pages[pageIndex]
  const addTexture=(id:string|undefined)=>{const url=id&&textureUrl(id);if(url)urls.add(url)}
  addTexture(page.texture?.id)
  if (page.background.kind === 'image' && page.background.source.kind === 'asset' && page.background.source.url) urls.add(page.background.source.url)
  const walk = (els: PostElement[]) => {
    for (const e of els) {
      if (!e.visible) continue
      if (e.type === 'image' && e.source.kind === 'asset' && e.source.url) urls.add(e.source.url)
      if (e.type === 'shape')addTexture(e.texture?.id)
      if(e.type==='image'&&e.composition?.mode==='shape')addTexture(e.composition.container?.texture?.id)
      if (e.type === 'group') walk(e.children)
    }
  }
  walk(page.elements)
  return [...urls]
}

/** Draws slide `pageIndex` of `doc` at opts.width x opts.height. The caller supplies the canvas context; nothing here creates DOM. */
export async function drawSlide(ctx: Ctx2D, doc: PostDocument, pageIndex: number, opts: RasterOptions): Promise<void> {
  const page = doc.pages[pageIndex]
  if (!page) throw new Error(`Slide ${pageIndex + 1} does not exist`)
  const W = opts.width
  const H = opts.height
  const S = Math.min(W, H)
  const images = opts.images ?? new Map<string, DrawableImage | null>()
  if (!opts.images) await Promise.all(collectImageUrls(doc, pageIndex).map(async u => { images.set(u, await opts.loadImage(opts.resolveUrl ? opts.resolveUrl(u) : u).catch(() => null)) }))

  // background
  ctx.save()
  const bg = page.background
  if (bg.kind === 'solid') { ctx.fillStyle = resolveColor(bg.color, opts.tokens); ctx.fillRect(0, 0, W, H) }
  else if (bg.kind === 'gradient') { drawPaint(ctx,bg,0,0,W,H,()=>ctx.fillRect(0,0,W,H),opts.tokens) }
  else if (bg.kind === 'pattern') drawPattern(ctx, bg, W, H, S, opts.tokens)
  else {
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H)
    const img = bg.source.kind === 'asset' && bg.source.url ? images.get(bg.source.url) : null
    if (img) {
      const r = fitRects(img.width, img.height, W, H, bg.fit, bg.focal)
      if (hasAdjust(bg.adjust)) ctx.filter = canvasFilter(bg.adjust, S)
      ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh)
      if (hasAdjust(bg.adjust)) ctx.filter = 'none'
    }
    if (bg.overlay && bg.overlay.opacity > 0) { ctx.globalAlpha = bg.overlay.opacity; ctx.fillStyle = resolveColor(bg.overlay.color, opts.tokens); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1 }
  }
  if(page.artisticPattern){ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip()}
  if(page.texture){ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();drawTexture(ctx,page.texture,{x:0,y:0,w:W,h:H},S,images,opts.tokens)}
  if(page.artisticPattern)drawArtisticPattern(ctx,page.artisticPattern,{x:0,y:0,w:W,h:H},S,opts.tokens)
  ctx.restore()

  const subjects=activeSubjectLayers(page)
  const subject=hasSubjectLayerModel(page)?null:projectedSubject(page,W,H)
  const drawEl = async (el: PostElement, parent: Box, motion: MotionState | null = null, target:Ctx2D=ctx, skipDepth=false):Promise<void> => {
    const ctx=target
    if(el.depthEffect&&!skipDepth&&el.visible&&!ctx.beginDepthEffect){
      // Rasterise each affected layer in isolation, then apply the same SVG alpha-mask filter
      // used by the live canvas. The SVG contains ONLY an embedded PNG, never external resources.
      const native=ctx as CanvasRenderingContext2D
      if(typeof native.getTransform!=='function'||typeof document==='undefined')throw new Error('This export backend does not support intelligent shadows.')
      const layer=document.createElement('canvas');layer.width=W;layer.height=H
      const lc=layer.getContext('2d')
      if(!lc)throw new Error('Could not allocate a shadow layer.')
      lc.setTransform(native.getTransform())
      const clean=el.type==='text'?{...el,style:{...el.style,shadow:undefined}}:el.type==='image'?{...el,shadow:undefined}:el
      await drawEl({...clean,opacity:1},parent,motion?{...motion,opacity:1}:null,lc,true)
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${depthFilterMarkup('depth',el.depthEffect,S,W,H)}</defs><image width="${W}" height="${H}" href="${layer.toDataURL('image/png')}" filter="url(#depth)"/></svg>`
      const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
      try{
        const picture=new Image()
        await new Promise<void>((resolve,reject)=>{picture.onload=()=>resolve();picture.onerror=()=>reject(new Error('Could not render shadow effect.'));picture.src=url})
        native.save()
        native.resetTransform()
        native.globalAlpha*=el.opacity*(motion?Math.max(0,Math.min(1,motion.opacity)):1)
        native.drawImage(picture,0,0)
        native.restore()
      }finally{URL.revokeObjectURL(url);layer.width=layer.height=0}
      return
    }
    if (!el.visible) return
    const x = parent.x + el.x * parent.w
    const y = parent.y + el.y * parent.h
    const w = el.width * parent.w
    ctx.save()
    if(el.depthEffect&&!skipDepth&&ctx.beginDepthEffect){
      ctx.beginDepthEffect(el.depthEffect,S,W,H)
      if(el.type==='text')el={...el,style:{...el.style,shadow:undefined}}
      else if(el.type==='image')el={...el,shadow:undefined}
    }
    ctx.globalAlpha = ctx.globalAlpha * el.opacity * (motion ? Math.max(0, Math.min(1, motion.opacity)) : 1)
    const heightPx = el.height === 'auto' ? 0 : el.height * parent.h
    if (motion && (motion.dx || motion.dy || motion.scale !== 1 || motion.rotation)) {
      const ebox = elementBox(el, doc.format)                    // an automatic-height text box has no stored height: use its estimated one to find the centre
      const mcx = x + w / 2, mcy = y + (el.height === 'auto' ? ebox.h * parent.h : heightPx) / 2
      ctx.translate(motion.dx * W, motion.dy * H)
      ctx.translate(mcx, mcy)
      if (motion.rotation) ctx.rotate((motion.rotation * Math.PI) / 180)
      if (motion.scale !== 1) ctx.scale(motion.scale, motion.scale)
      ctx.translate(-mcx, -mcy)
    }
    if (el.rotation) {
      const cx = x + w / 2
      const cy = y + (el.height === 'auto' ? 0 : heightPx / 2)
      ctx.translate(cx, cy); ctx.rotate((el.rotation * Math.PI) / 180); ctx.translate(-cx, -cy)
    }
    switch (el.type) {
      case 'text': {
        const outline=subject&&parent.w===W&&parent.h===H&&el.composition?.depthReveal&&typeof el.height==='number'&&!motion?.rotation&&!motion?.dx&&!motion?.dy&&(!motion||motion.scale===1)?subjectForText(subject,x,y,w,heightPx,el.rotation).map(p=>({x:p.x+x,y:p.y+y})):null
        drawText(ctx,el,x,y,w,heightPx,S,opts.tokens,motion?.reveal??null,displayText(el,opts.timeMs??0,opts.now),false,outline); break
      }
      case 'shape': drawShape(ctx, el, { x, y, w, h: heightPx }, S, images, opts.tokens); break
      case 'image': drawImageEl(ctx, el, { x, y, w, h: heightPx }, S, images, opts.tokens); break
      case 'group': {
        const box: Box = { x, y, w, h: heightPx }
        if (el.clip) { ctx.beginPath(); ctx.rect(x, y, w, heightPx); ctx.clip() }
        for (const c of el.children) await drawEl(c, box,c.keyframes?.length?opts.motion?.(c)??null:null,ctx)
        break
      }
    }
    if((el.type==='shape'||(el.type==='image'&&el.source.kind!=='qr'))&&el.creativeFrame)drawCreativeFrame(ctx,el.creativeFrame,{x,y,w,h:heightPx},frameSurface(el,S),opts.tokens)
    ctx.restore()
  }
  const foreground=(index:number)=>subjects.filter(m=>subjectLayerIndex(page,m)===index).forEach(m=>drawForeground(ctx,page,m,W,H,images,opts.tokens,opts.timeMs??0))
  foreground(-1)
  for (let i=0;i<page.elements.length;i++){const el=page.elements[i];await drawEl(el, { x: 0, y: 0, w: W, h: H }, opts.motion?.(el) ?? null);foreground(i)}
  if(page.creativeFrame)drawCreativeFrame(ctx,page.creativeFrame,{x:0,y:0,w:W,h:H},undefined,opts.tokens)
}

function drawText(ctx: Ctx2D, el: Pick<TextElement, 'style' | 'box' | 'autoSize' | 'height' | 'maxLines' | 'composition'> & { content: string }, x: number, y: number, boxW: number, boxH: number, S: number, tokens?: BrandTokens, reveal: number | null = null, text?: string, vMiddle = false, subject:Point[]|null=null, maskReveal=false) {
  const st = el.style
  const px = fittedTextFont(el,boxW,boxH,S,(candidate,txt)=>{
    ctx.font=`${st.italic?'italic ':''}${st.fontWeight} ${candidate}px ${resolveFont(st.fontFamily,tokens)}`
    if('letterSpacing' in ctx)ctx.letterSpacing=`${(st.letterSpacing??0)*S}px`
    return ctx.measureText(txt).width
  }) * S
  const lh = px * st.lineHeight
  const box=effectiveTextBox(el)
  const padX = (box?.paddingX ?? 0) * S
  const padY = (box?.paddingY ?? 0) * S
  ctx.font = `${st.italic ? 'italic ' : ''}${st.fontWeight} ${px}px ${resolveFont(st.fontFamily, tokens)}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  if (st.letterSpacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${st.letterSpacing * S}px`
  const measure = (s: string) => ctx.measureText(s).width
  const maxLines = el.maxLines
  const lines = wrapText(text ?? el.content, Math.max(1, boxW - 2 * padX), measure, maxLines)
  const widest = Math.max(0, ...lines.map(measure))
  const w = el.autoSize === 'auto-width' ? Math.min(boxW, widest + 2 * padX) : boxW
  const h = el.autoSize === 'fixed' || el.height !== 'auto' ? boxH : lines.length * lh + 2 * padY
  const c=el.composition
  // The CSS line box uses the font's ascent/descent, not the canvas middle-baseline
  // heuristic. Apply the same measured alphabetic baseline for new composition text.
  if(c)ctx.textBaseline='alphabetic'
  const metrics=ctx.measureText('Mg')
  const hasMetrics=!!c&&Number.isFinite(metrics.fontBoundingBoxAscent)&&Number.isFinite(metrics.fontBoundingBoxDescent)
  const baselineShift=hasMetrics?(metrics.fontBoundingBoxAscent!-metrics.fontBoundingBoxDescent!)/2:0
  if(!hasMetrics)ctx.textBaseline='middle'
  if(!maskReveal&&c?.readability&&c.readability.opacity>0){
    ctx.save()
    if(c.readability.kind==='soft'){
      const g=softContrastGeometry(c.readability),color=resolveColor(c.readability.color,tokens)
      ctx.translate(x+w/2,y+h/2);ctx.scale(Math.max(1,w*g.rx),Math.max(1,h*g.ry))
      const grad=ctx.createRadialGradient(0,0,0,0,0,1)
      grad.addColorStop(0,color);grad.addColorStop(g.stop,color);grad.addColorStop(1,'rgba(0,0,0,0)')
      ctx.fillStyle=grad;ctx.globalAlpha*=c.readability.opacity;ctx.fillRect(-1,-1,2,2);ctx.restore()
    }else{
    const a=(c.readability.direction??90)*Math.PI/180,dx=Math.sin(a),dy=-Math.cos(a),len=Math.abs(w*dx)+Math.abs(h*dy)
    const grad=c.readability.kind==='linear'?ctx.createLinearGradient(x+w/2-dx*len/2,y+h/2-dy*len/2,x+w/2+dx*len*(c.readability.spread-.5),y+h/2+dy*len*(c.readability.spread-.5)):ctx.createRadialGradient(x+w/2,y+h/2,0,x+w/2,y+h/2,Math.max(1,Math.hypot(w,h)/2*c.readability.spread))
    const color=resolveColor(c.readability.color,tokens)
    grad.addColorStop(0,color);grad.addColorStop(1-(c.readability.feather??1),color);grad.addColorStop(1,'rgba(0,0,0,0)')
    ctx.fillStyle=grad;ctx.globalAlpha*=c.readability.opacity;ctx.fillRect(x,y,w,h);ctx.restore()
    }
  }
  if (!maskReveal&&box && (box.fill || box.stroke)) {
    roundedRectPath(ctx, x, y, w, h, (box.radius ?? 0) * S)
    if (box.fill) { ctx.save();ctx.globalAlpha*=c?.boxOpacity??1;drawPaint(ctx,box.fill,x,y,w,h,()=>ctx.fill(),tokens);ctx.restore() }
    if (box.stroke && box.stroke.width > 0) { ctx.save();ctx.globalAlpha*=c?.boxBorderOpacity??1;ctx.strokeStyle = resolveColor(box.stroke.color, tokens); ctx.lineWidth = box.stroke.width * S; ctx.stroke();ctx.restore() }
  }
  ctx.globalAlpha*=c?.textOpacity??1
  ctx.fillStyle = resolveColor(st.color, tokens)
  // Typewriter: the text is laid out in full (so lines never jump as it grows) and only the first `reveal` fraction of its characters is drawn.
  const glyphPass=(inside=false)=>{
  const depth=inside?c?.depthReveal:undefined
  const outline=depth?.variant==='outline'
  const paint=(color:string)=>{
    if(depth?.variant!=='gradient')return color
    const line=gradientLine(depth.direction??90,w,h)
    const grad=ctx.createLinearGradient(x+line.x0,y+line.y0,x+line.x1,y+line.y1)
    const rgb=rgba(color)
    for(const [pos,alpha] of depthRevealStops(depth))grad.addColorStop(pos,`rgba(${rgb[0]},${rgb[1]},${rgb[2]},${rgb[3]*alpha})`)
    return grad
  }
  ctx.fillStyle=paint(resolveColor(st.color,tokens))

  let remaining = reveal === null ? Infinity : Math.ceil(Math.max(0, Math.min(1, reveal)) * lines.reduce((n, l) => n + l.length, 0))
  const top = vMiddle ? y + (boxH - lines.length * lh) / 2 : y + padY
  lines.forEach((line, i) => {
    const lineW = measure(line)
    const lx = st.align === 'center' ? x + (w - lineW) / 2 : st.align === 'right' ? x + w - padX - lineW : x + padX
    const shown = remaining >= line.length ? line : line.slice(0, Math.max(0, remaining))
    remaining -= line.length
    if (!shown) return
    const ty = top + lh * (i + 0.5) + baselineShift
    if (st.shadow) { ctx.shadowColor = resolveColor(st.shadow.color, tokens); ctx.shadowBlur = st.shadow.blur * S; ctx.shadowOffsetX = st.shadow.offsetX * S; ctx.shadowOffsetY = st.shadow.offsetY * S }
    if (outline||st.stroke && st.stroke.width > 0) {          // outline first, so the fill sits on top (matches the screen: paint-order stroke fill)
      ctx.strokeStyle = paint(resolveColor(st.stroke?.color??st.color, tokens)); ctx.lineWidth = (st.stroke?.width??.003) * S; ctx.lineJoin = 'round'
      ctx.strokeText(shown, lx, ty)
      ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0
      if (st.shadow) { ctx.shadowColor = resolveColor(st.shadow.color, tokens); ctx.shadowBlur = st.shadow.blur * S; ctx.shadowOffsetX = st.shadow.offsetX * S; ctx.shadowOffsetY = st.shadow.offsetY * S }
    }
    if(!outline)ctx.fillText(shown, lx, ty)
    if (st.shadow) { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0 }
  })
  }
  if(maskReveal&&c?.depthReveal){ctx.globalAlpha*=depthGlyphOpacity(c.depthReveal.subjectOpacity);glyphPass(true)}
  else if(subject&&c?.depthReveal){
    const mask=()=>{subject.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath()}
    const extent=Math.max(boxW,boxH,S)*20
    ctx.save();ctx.beginPath();ctx.rect(-extent,-extent,extent*2,extent*2);mask();ctx.clip('evenodd');glyphPass();ctx.restore()
    ctx.save();ctx.beginPath();mask();ctx.clip();ctx.globalAlpha*=depthGlyphOpacity(c.depthReveal.subjectOpacity);glyphPass(true);ctx.restore()
  }else glyphPass()

}

function polygonPath(ctx: Ctx2D, pts: [number, number][], b: Box) {
  ctx.beginPath()
  pts.forEach(([px, py], k) => (k === 0 ? ctx.moveTo(b.x + px * b.w, b.y + py * b.h) : ctx.lineTo(b.x + px * b.w, b.y + py * b.h)))
  ctx.closePath()
}

function drawShape(ctx: Ctx2D, el: ShapeElement, b: Box, S: number, images:Map<string,DrawableImage|null>, tokens?: BrandTokens) {
  const poly = polygonOf(el.shape)
  const path=()=>{if (poly) polygonPath(ctx, poly, b)
  else if (el.shape === 'ellipse') { ctx.beginPath(); ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2) }
  else roundedRectPath(ctx, b.x, b.y, b.w, b.h, (el.cornerRadius ?? 0) * S)}
  path()
  if (el.fill) { drawPaint(ctx,el.fill,b.x,b.y,b.w,b.h,()=>ctx.fill(),tokens) }
  if(el.texture){ctx.save();ctx.clip();drawTexture(ctx,el.texture,b,S,images,tokens);ctx.restore();path()}
  if(el.artisticPattern){ctx.save();ctx.clip();drawArtisticPattern(ctx,el.artisticPattern,b,S,tokens);ctx.restore();path()}
  if (el.stroke && el.stroke.width > 0) { ctx.strokeStyle = resolveColor(el.stroke.color, tokens); ctx.lineWidth = el.stroke.width * S; ctx.lineJoin = 'round'; ctx.stroke() }
  if (el.text && el.text.content !== '') {
    const box = { style: { ...el.text.style, align: el.text.style.align }, box: undefined, autoSize: 'fixed' as const, height: 1, maxLines: undefined, content: el.text.content }
    drawText(ctx, box, b.x + b.w * 0.05, b.y, b.w * 0.9, b.h, S, tokens, null, el.text.content, true)
  }
}

function drawPattern(ctx: Ctx2D, bg: Extract<Background, { kind: 'pattern' }>, W: number, H: number, S: number, tokens?: BrandTokens) {
  const def = PATTERN_BY_ID[bg.pattern]
  const back = resolveColor(bg.background, tokens), fg = resolveColor(bg.color, tokens)
  ctx.fillStyle = back; ctx.fillRect(0, 0, W, H)
  if (!def) return
  const size = tilePx(def, bg.scale, S)
  const k = size / def.tile.w
  ctx.fillStyle = fg; ctx.strokeStyle = fg
  for (let ty = 0; ty * size < H + size; ty++) for (let tx = 0; tx * size < W + size; tx++) {
    const ox = tx * size, oy = ty * size
    for (const it of def.tile.items) {
      if (it.t === 'rect') ctx.fillRect(ox + it.x * k, oy + it.y * k, it.w * k, it.h * k)
      else if (it.t === 'circle') { ctx.beginPath(); ctx.ellipse(ox + it.cx * k, oy + it.cy * k, it.r * k, it.r * k, 0, 0, Math.PI * 2); ctx.fill() }
      else { ctx.lineWidth = it.w * k; ctx.beginPath(); ctx.moveTo(ox + it.x1 * k, oy + it.y1 * k); ctx.lineTo(ox + it.x2 * k, oy + it.y2 * k); ctx.stroke() }
    }
  }
}

function drawImageEl(ctx: Ctx2D, el: ImageElement, b: Box, S: number, images: Map<string, DrawableImage | null>, tokens?: BrandTokens) {
  const container=el.composition?.mode==='shape'?el.composition.container:undefined
  const maskPath = () => {
    const poly = el.mask ? MASK_POLYGONS[el.mask] : undefined
    if (poly) polygonPath(ctx, poly, b)
    else if (el.mask === 'circle') { ctx.beginPath(); ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2) }
    else roundedRectPath(ctx, b.x, b.y, b.w, b.h, (el.mask === 'rounded' && !el.cornerRadius ? 0.04 : el.cornerRadius ?? 0) * S)
  }
  const clipToMask=()=>{maskPath();ctx.clip()}
  const renderContainer=(placement:'under'|'overlay')=>{
    if(!container||container.placement!==placement)return
    ctx.save();clipToMask()
    if(container.fillOpacity>0){ctx.save();ctx.globalAlpha*=container.fillOpacity;drawPaint(ctx,container.fill,b.x,b.y,b.w,b.h,()=>ctx.fillRect(b.x,b.y,b.w,b.h),tokens);ctx.restore()}
    if(container.texture)drawTexture(ctx,container.texture,b,S,images,tokens)
    if(container.artisticPattern)drawArtisticPattern(ctx,container.artisticPattern,b,S,tokens)
    ctx.restore()
  }
  const renderBorder=()=>{if(!container?.border||container.border.width<=0)return;ctx.save();clipToMask();maskPath();ctx.globalAlpha*=container.borderOpacity;ctx.strokeStyle=resolveColor(container.border.color,tokens);ctx.lineWidth=container.border.width*S*2;ctx.stroke();ctx.restore()}
  if (el.source.kind === 'qr') {                                   // a QR code is generated, never loaded
    const q = qrFor(el.source.data)
    if (q instanceof QrError) return
    ctx.save(); clipToMask()
    const n = q.size + 4
    const cell = Math.min(b.w, b.h) / n
    const ox = b.x + (b.w - cell * n) / 2, oy = b.y + (b.h - cell * n) / 2
    ctx.fillStyle = el.source.bg ?? '#FFFFFF'; ctx.fillRect(ox, oy, cell * n, cell * n)
    ctx.fillStyle = el.source.fg ?? '#000000'
    q.modules.forEach((row, y) => { let x = 0; while (x < q.size) { if (row[x]) { let end = x; while (end < q.size && row[end]) end++; ctx.fillRect(ox + (x + 2) * cell, oy + (y + 2) * cell, (end - x) * cell, cell); x = end } else x++ } })
    ctx.restore()
    return
  }
  // The frame's colour is clipped to its own shape, even with a transparent or empty photograph.
  // Placeholder hints are not exported; an explicitly coloured frame is still real artwork.
  if (el.frameFill) {
    ctx.save(); clipToMask()
    ctx.fillStyle = resolveColor(el.frameFill, tokens); ctx.fillRect(b.x, b.y, b.w, b.h)
    ctx.restore()
  }
  renderContainer('under')
  const url = el.source.kind === 'asset' ? el.source.url : undefined
  const img = url ? images.get(url) : null
  if (!img) {renderContainer('overlay');renderBorder();return}
  ctx.save()
  clipToMask()
  ctx.globalAlpha*=el.composition?.imageOpacity??1
  const t = el.trim
  if (t && (t.top || t.right || t.bottom || t.left)) { ctx.beginPath(); ctx.rect(b.x + t.left * b.w, b.y + t.top * b.h, b.w * (1 - t.left - t.right), b.h * (1 - t.top - t.bottom)); ctx.clip() }
  if (el.flipX || el.flipY) { const cx = b.x + b.w / 2, cy = b.y + b.h / 2; ctx.translate(cx, cy); ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1); ctx.translate(-cx, -cy) }
  if(el.composition?.imageRotation){const cx=b.x+b.w/2,cy=b.y+b.h/2;ctx.translate(cx,cy);ctx.rotate(el.composition.imageRotation*Math.PI/180);ctx.translate(-cx,-cy)}
  const r = fitRects(img.width, img.height, b.w, b.h, el.fit, el.focal)
  const zoom = el.fit === 'cover' && el.zoom && el.zoom > 1 ? el.zoom : 1
  if (zoom > 1) {            // zoom about the focal point of the frame, exactly like the on-screen transform-origin
    const ox = b.x + (el.focal?.x ?? 0.5) * b.w
    const oy = b.y + (el.focal?.y ?? 0.5) * b.h
    ctx.translate(ox, oy); ctx.scale(zoom, zoom); ctx.translate(-ox, -oy)
  }
  if (hasAdjust(el.adjust)) ctx.filter = canvasFilter(el.adjust, S)
  if (el.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.6)'
    ctx.shadowBlur = el.shadow * S
    ctx.shadowOffsetY = el.shadow * .32 * S
  }
  ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, b.x + r.dx, b.y + r.dy, r.dw, r.dh)
  if (hasAdjust(el.adjust)) ctx.filter = 'none'
  ctx.restore()
  renderContainer('overlay');renderBorder()
}


/** Render actual source pixels on an independent alpha matte; text cuts holes only
 * in the foreground, revealing the existing artwork below it, not a redrawn glyph. */
export function drawForeground(ctx:Ctx2D,page:PostPage,layer:SubjectLayer,W:number,H:number,images:Map<string,DrawableImage|null>,tokens?:BrandTokens,timeMs=0){
 const points=projectedSubject(page,W,H,layer),img=images.get(layer.sourceUrl)
 if(!points||!img||layer.opacity<=0)return
 const S=Math.min(W,H)
 const source=[...page.elements].reverse().find((e):e is ImageElement=>e.type==='image'&&e.visible&&imageMode(e)==='background'&&e.source.kind==='asset'&&e.source.url===layer.sourceUrl)
 const paint=(target:Ctx2D)=>{
  if(source){drawImageEl(target,{...source,opacity:1,frameFill:undefined,shadow:undefined,composition:{...source.composition!,mode:'background',imageOpacity:1,container:undefined}}, {x:0,y:0,w:W,h:H},S,images,tokens)}
  else if(page.background.kind==='image'){
   const bg=page.background,r=fitRects(img.width,img.height,W,H,bg.fit,bg.focal)
   target.save();if(hasAdjust(bg.adjust))target.filter=canvasFilter(bg.adjust,S)
   target.drawImage(img,r.sx,r.sy,r.sw,r.sh,r.dx,r.dy,r.dw,r.dh);target.restore()
  }
 }
 const erase=(target:Ctx2D)=>{
   const draw=(el:PostElement,parent:Box)=>{
    if(!el.visible||el.opacity===0)return
    const x=parent.x+el.x*parent.w,y=parent.y+el.y*parent.h,w=el.width*parent.w,h=typeof el.height==='number'?el.height*parent.h:0
    target.save();target.globalAlpha*=el.opacity
    if(el.rotation){target.translate(x+w/2,y+h/2);target.rotate(el.rotation*Math.PI/180);target.translate(-x-w/2,-y-h/2)}
    if(el.type==='group'){if(el.clip){target.beginPath();target.rect(x,y,w,h);target.clip()}el.children.forEach(e=>draw(e,{x,y,w,h}))}
    else if(el.type==='text'&&el.composition?.depthReveal){
      const clean={...el,style:{...el.style,color:'#000000',shadow:undefined,stroke:el.style.stroke?{...el.style.stroke,color:'#000000'}:undefined}}
      drawText(target,clean,x,y,w,h,S,tokens,null,displayText(el,timeMs),false,null,true)
    }
    target.restore()
   }
   page.elements.slice(0,subjectLayerIndex(page,layer)+1).forEach(e=>draw(e,{x:0,y:0,w:W,h:H}))
 }
 if(ctx.compositeSubject){ctx.compositeSubject(points,W,H,layer,paint,erase);return}
 if(typeof document==='undefined')throw new Error('Foreground alpha masks require a browser canvas or SVG export.')
 const canvas=document.createElement('canvas'),matte=document.createElement('canvas');canvas.width=matte.width=W;canvas.height=matte.height=H
 const lc=canvas.getContext('2d'),mc=matte.getContext('2d');if(!lc||!mc)throw Error('Could not allocate foreground matte')
 paint(lc)
 mc.fillStyle='#fff';if(layer.feather>0)mc.filter=`blur(${layer.feather*S*.03}px)`
 mc.beginPath();points.forEach((p,i)=>i?mc.lineTo(p.x,p.y):mc.moveTo(p.x,p.y));mc.closePath();mc.fill();mc.filter='none'
 lc.globalCompositeOperation='destination-in';lc.drawImage(matte,0,0)
 lc.globalCompositeOperation='destination-out';erase(lc)
 const dest=ctx as CanvasRenderingContext2D
 dest.save();dest.globalAlpha*=layer.opacity;dest.globalCompositeOperation=layer.blend==='normal'?'source-over':layer.blend
 dest.drawImage(canvas,0,0);dest.restore()
 canvas.width=canvas.height=matte.width=matte.height=0
}
