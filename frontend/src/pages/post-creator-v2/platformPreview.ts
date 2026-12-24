import { resolveFont, type BrandTokens, type DocumentFormat, type PostDocument, type PostElement, type PostPage, type TextStyle, type TextureOverlay, type ArtisticPatternOverlay } from '../../lib/postDocument'
import { allFormatOptions, customFormat } from '../../lib/carousel/formats'
import { findPlacement } from '../../lib/platformFormats'
import { displayText } from '../../lib/carousel/dynamicText'

export const previewPlatforms=['Instagram','Facebook','TikTok','LinkedIn','X','YouTube','Pinterest','Google Business Profile'] as const

/** Conservative design margins; placement overlays are estimates, not platform guarantees. */
export function platformSafeArea(format:DocumentFormat) {
  const area=findPlacement(format.platformKey,format.formatKey)?.safeArea
  return {
    left:Math.max(.05,(area?.left??0)/100),
    right:Math.max(.05,(area?.right??0)/100,format.platformKey==='tiktok'?.16:0),
    top:Math.max(.04,(area?.top??0)/100),
    bottom:Math.max(.04,(area?.bottom??0)/100),
  }
}

export function previewFormat(platform:string):DocumentFormat {
  const target:Record<string,string>={Instagram:'4:5',Facebook:'1:1',TikTok:'9:16',LinkedIn:'1:1',X:'16:9',YouTube:'16:9',Pinterest:'2:3','Google Business Profile':'4:3'}
  const option=allFormatOptions().find(o=>o.platformLabel.toLowerCase()===platform.toLowerCase()&&o.ratio===target[platform])
  return option?{platformKey:option.platformKey,formatKey:option.formatKey,width:option.width,height:option.height,ratio:option.ratio}:customFormat(1080,1080)
}

type Bounds={left:number;top:number;right:number;bottom:number}
const rect=(w:number,h:number):Bounds=>({left:0,top:0,right:w,bottom:h})
const union=(a:Bounds,b:Bounds):Bounds=>({left:Math.min(a.left,b.left),top:Math.min(a.top,b.top),right:Math.max(a.right,b.right),bottom:Math.max(a.bottom,b.bottom)})
const expand=(b:Bounds,p:number):Bounds=>({left:b.left-p,top:b.top-p,right:b.right+p,bottom:b.bottom+p})
const offset=(b:Bounds,x:number,y:number):Bounds=>({left:b.left+x,top:b.top+y,right:b.right+x,bottom:b.bottom+y})
function rotated(b:Bounds,w:number,h:number,degrees:number):Bounds {
  if(!degrees)return b
  const c=Math.cos(degrees*Math.PI/180),s=Math.sin(degrees*Math.PI/180)
  const points=[b.left,b.right].flatMap(x=>[b.top,b.bottom].map(y=>({x:w/2+(x-w/2)*c-(y-h/2)*s,y:h/2+(x-w/2)*s+(y-h/2)*c})))
  return {left:Math.min(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),right:Math.max(...points.map(p=>p.x)),bottom:Math.max(...points.map(p=>p.y))}
}

/** Measure the same editable words and font at master size. Canvas is available in the
 * browser; a conservative estimate keeps headless adaptation deterministic. */
function textBounds(content:string,style:TextStyle,short:number,width:number,padX=0,padY=0,nowrap=false,ctx?:CanvasRenderingContext2D|null,tokens?:BrandTokens) {
  const fs=style.fontSize*short,spacing=(style.letterSpacing??0)*short
  if(ctx)ctx.font=(style.italic?'italic ':'')+style.fontWeight+' '+fs+'px '+resolveFont(style.fontFamily,tokens)
  const measure=(s:string)=>Math.max(0,(ctx?ctx.measureText(s).width:Array.from(s).reduce((n,ch)=>n+(/\p{Script=Han}|\p{Extended_Pictographic}/u.test(ch)?1:/[MW@]/.test(ch)?.9:/[ilI.,' ]/.test(ch)?.3:.57),0)*fs)+Array.from(s).length*spacing)
  const available=Math.max(1,width-2*padX)
  let lines=0,maxWidth=0
  const add=(s:string)=>{lines++;maxWidth=Math.max(maxWidth,measure(s))}
  if(nowrap)add(content.replace(/\n/g,' '))
  else for(const para of content.split('\n')){
    let line=''
    for(const word of para.match(/\S+\s*|\s+/g)??[]){
      if(line&&measure(line+word.trimEnd())>available){add(line.trimEnd());line=''}
      if(measure(word.trimEnd())>available){
        for(const ch of Array.from(word)){if(line&&measure(line+ch)>available){add(line);line=''}line+=ch}
      }else line+=word
    }
    add(line.trimEnd())
  }
  return {width:maxWidth+2*padX,height:Math.max(1,lines)*fs*style.lineHeight+2*padY}
}
function textExtra(s:TextStyle,short:number){
  return Math.max((s.stroke?.width??0)*short,(s.shadow?Math.max(Math.abs(s.shadow.offsetX),Math.abs(s.shadow.offsetY))+s.shadow.blur*2:0)*short)
}

/** Painted bounds in source pixels, including rotated layers, unclipped groups,
 * text extending beyond its frame, and the approximate extent of shadows. */
function layerBounds(e:PostElement,parentW:number,parentH:number,short:number,ctx?:CanvasRenderingContext2D|null,tokens?:BrandTokens):Bounds {
  const w=e.width*parentW
  let h=typeof e.height==='number'?e.height*parentH:0
  let b=rect(w,h),pivotW=w
  if(e.type==='text'){
    const px=((e.box?.paddingX??0)+(e.box?.stroke?.width??0))*short,py=((e.box?.paddingY??0)+(e.box?.stroke?.width??0))*short
    const measured=textBounds(displayText(e),e.style,short,w,px,py,e.maxLines===1,ctx,tokens)
    if(e.height==='auto')h=measured.height
    const actualW=e.autoSize==='auto-width'?Math.min(w,measured.width):w
    pivotW=actualW
    const excess=Math.max(0,measured.width-actualW)
    const left=e.style.align==='right'?-excess:e.style.align==='center'?-excess/2:0
    b=union(rect(w,h),expand({left,top:0,right:left+Math.max(actualW,measured.width),bottom:Math.max(h,measured.height)},textExtra(e.style,short)))
  }else if(e.type==='shape'){
    if(e.stroke)b=expand(b,e.stroke.width*short/2)
    if(e.text){
      const m=textBounds(e.text.content,e.text.style,short,w*.9,0,0,false,ctx,tokens)
      b=union(b,expand(offset(rect(m.width,m.height),(w-m.width)/2,(h-m.height)/2),textExtra(e.text.style,short)))
    }
  }else if(e.type==='group'&&!e.clip){
    for(const child of e.children)if(child.visible&&child.opacity>0)b=union(b,layerBounds(child,w,h,short,ctx,tokens))
  }
  const d=e.depthEffect
  if(d&&d.style!=='inner'&&d.opacity>0)b=expand(b,short*(d.distance*(d.style==='layered'?1.6:1)+d.blur*(d.style==='layered'?2.7:1.5)+d.spread))
  return offset(rotated(b,pivotW,h,e.rotation),e.x*parentW,e.y*parentH)
}
export function compositionBounds(page:PostPage,format:DocumentFormat,ctx?:CanvasRenderingContext2D|null,tokens?:BrandTokens):Bounds|null {
  const {width:w,height:h}=format
  return page.elements.filter(e=>e.visible&&e.opacity>0).reduce<Bounds|null>((b,e)=>{
    const layer=layerBounds(e,w,h,Math.min(w,h),ctx,tokens)
    return b?union(b,layer):layer
  },null)
}
const mul=(n:number|undefined,f:number)=>n===undefined?undefined:n*f
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
function scaleText(style:TextStyle,f:number):TextStyle {
  return {...style,fontSize:style.fontSize*f,letterSpacing:mul(style.letterSpacing,f),
    stroke:style.stroke?{...style.stroke,width:style.stroke.width*f}:undefined,
    shadow:style.shadow?{...style.shadow,blur:style.shadow.blur*f,offsetX:style.shadow.offsetX*f,offsetY:style.shadow.offsetY*f}:undefined}
}
function scaleTexture(t:TextureOverlay|undefined,f:number):TextureOverlay|undefined {
  return t?{...t,scale:clamp(t.scale*f,.2,2.5),position:{x:t.position.x*f,y:t.position.y*f}}:undefined
}
function scalePattern(p:ArtisticPatternOverlay|undefined,f:number):ArtisticPatternOverlay|undefined {
  return p?{...p,scale:clamp(p.scale*f,.05,1.5),position:{x:p.position.x*f,y:p.position.y*f}}:undefined
}
function scaleLayer(e:PostElement,f:number):PostElement {
  if(Math.abs(f-1)<1e-10)return e
  const base={...e,depthEffect:e.depthEffect?{...e.depthEffect,distance:e.depthEffect.distance*f,blur:e.depthEffect.blur*f,spread:e.depthEffect.spread*f}:undefined}
  // Geometry inside groups is expressed as a fraction of the group; only canvas-based units scale.
  switch(base.type){
    case 'group':return {...base,children:base.children.map(c=>scaleLayer(c,f))}
    case 'text':return {...base,style:scaleText(base.style,f),box:base.box?{...base.box,radius:mul(base.box.radius,f),paddingX:mul(base.box.paddingX,f),paddingY:mul(base.box.paddingY,f),stroke:base.box.stroke?{...base.box.stroke,width:base.box.stroke.width*f}:undefined}:undefined}
    case 'image':return {...base,cornerRadius:base.mask==='rounded'&&!base.cornerRadius? .04*f:mul(base.cornerRadius,f),shadow:mul(base.shadow,f),adjust:base.adjust?{...base.adjust,blur:mul(base.adjust.blur,f)}:undefined}
    case 'shape':return {...base,cornerRadius:mul(base.cornerRadius,f),stroke:base.stroke?{...base.stroke,width:base.stroke.width*f}:undefined,text:base.text?{...base.text,style:scaleText(base.text.style,f)}:undefined,texture:scaleTexture(base.texture,f),artisticPattern:scalePattern(base.artisticPattern,f)}
  }
}

/** Largest uniform scale for which the full canvas and all painted objects fit.
 * Keep the master centered whenever possible; shift only as a single composition.
 * This is deliberately not a per-layer clamping/reflow algorithm. */
export function fitPlatformDocument(doc:PostDocument,format:DocumentFormat,tokens?:BrandTokens,safeOverride?:ReturnType<typeof platformSafeArea>):PostDocument {
  const {width:w,height:h}=doc.format,{width:tw,height:th}=format
  const safe=safeOverride??platformSafeArea(format)
  const sx=safe.left*tw,ex=(1-safe.right)*tw,sy=safe.top*th,ey=(1-safe.bottom)*th
  let ctx:CanvasRenderingContext2D|null=null
  if(typeof document!=='undefined'&&typeof CanvasRenderingContext2D!=='undefined')ctx=document.createElement('canvas').getContext('2d')
  const pages=doc.pages.map(page=>{
    if(!page.elements.length)return page
    const c=compositionBounds(page,doc.format,ctx,tokens)??rect(w,h)
    // Keep hidden layer coordinates valid too, without making them participate in the safe area.
    const outer=page.elements.reduce((b,e)=>union(b,{left:e.x*w,top:e.y*h,right:(e.x+e.width)*w,bottom:(e.y+(typeof e.height==='number'?e.height:0))*h}),union(rect(w,h),c))
    const span=(available:number,distance:number)=>distance>0?available/distance:Infinity
    const k=Math.min(
      span(tw,outer.right-outer.left),span(th,outer.bottom-outer.top),
      span(ex-sx,c.right-c.left),span(ey-sy,c.bottom-c.top),
      span(ex,c.right-outer.left),span(tw-sx,outer.right-c.left),
      span(ey,c.bottom-outer.top),span(th-sy,outer.bottom-c.top),
    )
    const ox=clamp((tw-w*k)/2,Math.max(-outer.left*k,sx-c.left*k),Math.min(tw-outer.right*k,ex-c.right*k))
    const oy=clamp((th-h*k)/2,Math.max(-outer.top*k,sy-c.top*k),Math.min(th-outer.bottom*k,ey-c.bottom*k))
    const f=Math.min(w,h)*k/Math.min(tw,th)
    if(Math.abs(k*w/tw-1)<1e-10&&Math.abs(k*h/th-1)<1e-10&&Math.abs(ox)<1e-8&&Math.abs(oy)<1e-8)return page
    const elements=page.elements.map(e=>({
      ...scaleLayer(e,f),x:clamp((ox+e.x*w*k)/tw,0,1),y:clamp((oy+e.y*h*k)/th,0,1),
      width:Math.min(1,e.width*w*k/tw),height:typeof e.height==='number'?Math.min(1,e.height*h*k/th):'auto' as const,
    }) as PostElement)
    // Extend the existing background rather than cropping or stretching the artwork.
    // A genuine full-bleed image remains a native, replaceable element on top.
    const hero=page.elements.find(e=>e.type==='image'&&e.visible&&e.x<=.025&&e.y<=.025&&e.width>=.95&&typeof e.height==='number'&&e.height>=.95)
    const differentAspect=w*th!==h*tw
    const background=hero?.type==='image'&&hero.source.kind==='asset'&&differentAspect?
      {kind:'image' as const,source:hero.source,fit:'cover' as const,focal:hero.focal,adjust:{...hero.adjust,blur:.035,brightness:48},overlay:{color:'#17110C',opacity:.48}}:page.background
    return {...page,elements,background,texture:scaleTexture(page.texture,f),artisticPattern:scalePattern(page.artisticPattern,f)}
  })
  return {...doc,format,pages}
}
export function adaptPreview(doc:PostDocument,platform:string,tokens?:BrandTokens):PostDocument {
  return fitPlatformDocument(doc,previewFormat(platform),tokens)
}

/** Platform-only editing lives in a bounded in-memory session, keyed by the
 * immutable master revision object. No server project or document snapshot is written.
 * Existing legacy snapshots remain in old documents; new adaptations never reuse stale artwork. */
type Snapshot=Pick<PostDocument,'format'|'pages'>
type Entry={snapshot:Snapshot;timer:ReturnType<typeof setTimeout>}
const sessions=new WeakMap<PostDocument,Map<string,Entry>>()
const placementKey=(f:DocumentFormat)=>[f.platformKey,f.formatKey,f.width,f.height].join('/')
const retention=20*60*1000
export function keepTemporaryPlatform(master:PostDocument,snapshot:Snapshot){
 const key=placementKey(snapshot.format),entries=sessions.get(master)??new Map<string,Entry>(),existing=entries.get(key)
 if(existing)clearTimeout(existing.timer)
 const timer=setTimeout(()=>entries.delete(key),retention)
 // Node-based targeted tests should not wait for a browser retention timer.
 if(typeof timer==='object'&&'unref' in timer)(timer as unknown as {unref:()=>void}).unref()
 entries.set(key,{snapshot:structuredClone(snapshot),timer});sessions.set(master,entries)
}
export function hasTemporaryPlatform(master:PostDocument,format:DocumentFormat){return !!sessions.get(master)?.has(placementKey(format))}
export function releaseTemporaryPlatform(master:PostDocument,format?:DocumentFormat){
 const entries=sessions.get(master);if(!entries)return
 if(format){const key=placementKey(format),entry=entries.get(key);if(entry)clearTimeout(entry.timer);entries.delete(key)}
 else {entries.forEach(e=>clearTimeout(e.timer));entries.clear();sessions.delete(master)}
}
export function platformDocumentForFormat(doc:PostDocument,format:DocumentFormat,tokens?:BrandTokens):PostDocument {
 const saved=sessions.get(doc)?.get(placementKey(format))?.snapshot
 // The original master stays exact if the requested placement is its original format.
 if(!saved&&placementKey(doc.format)===placementKey(format))return doc
 return fitPlatformDocument(saved?{...doc,format:saved.format,pages:structuredClone(saved.pages)}:doc,format,tokens)
}
