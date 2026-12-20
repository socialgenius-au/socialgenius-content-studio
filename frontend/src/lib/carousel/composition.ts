// COMMON: pure non-destructive operations on the existing PostDocument.
// No separate project format and no provider requests.
import type { DocumentFormat, ImageElement, ImageMode, PostElement, PostPage, TextElement, TextMode, TextFitMode, TextComposition, Point } from '../postDocument'
import {wrapText} from './textWrap'
import { elementBox, type Box } from './geometry'
import { normalizeGeometry } from './ops'
import { buildLayout, type LayoutId, type CarouselTheme } from './layouts'

export const ARTWORK_WHITE='#FFFFFF'
export const ARTWORK_BLACK='#000000'
const clamp=(n:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n))
export function imageMode(el:ImageElement):ImageMode{return el.composition?.mode??(el.mask&&el.mask!=='none'?'shape':'independent')}
export function convertImageMode(page:PostPage,id:string,mode:ImageMode):PostPage{
 const el=page.elements.find(e=>e.id===id)
 if(el?.type!=='image'||el.locked||el.source.kind==='qr')return page
 const previous=imageMode(el)
 if(previous===mode&&el.composition)return page
 const c=el.composition??{mode:previous}
 let next:ImageElement={...el,composition:{...c,mode}}
 if(mode==='background'){
  next={...next,x:0,y:0,width:1,height:1,rotation:0,mask:'none',cornerRadius:undefined,dimensionsLocked:true,maintainAspectRatio:false,
   composition:{...c,mode,returnFrame:{layerIndex:page.elements.findIndex(e=>e.id===id),x:el.x,y:el.y,width:el.width,height:typeof el.height==='number'?el.height:.4,rotation:el.rotation,mask:el.mask,cornerRadius:el.cornerRadius,dimensionsLocked:el.dimensionsLocked,maintainAspectRatio:el.maintainAspectRatio}}}
 }else if(previous==='background'&&c.returnFrame){
  const {layerIndex:_,...frame}=c.returnFrame
  next={...next,...frame,composition:{...c,mode,returnFrame:undefined}}
 }
 if(mode==='shape'){
  next={...next,cornerRadius:next.cornerRadius??c.savedRadius,mask:next.mask==='none'||!next.mask?(c.savedMask??'rounded'):next.mask,composition:{...next.composition!,mode,container:{fill:'#FFFFFF',fillOpacity:0,placement:'under',borderOpacity:1,...c.container}}}
 }else if(mode==='independent'){
  next={...next,mask:'none',cornerRadius:undefined,composition:{...next.composition!,mode,savedMask:next.mask&&next.mask!=='none'?next.mask:c.savedMask,savedRadius:next.cornerRadius??c.savedRadius}}
 }
 const elements=page.elements.map(e=>e.id===id?next:e)
 // Keep the original page paint and original media asset; a full-bleed image is its own editable back layer.
 if(mode==='background'){const rest=elements.filter(e=>e.id!==id);const first=rest.findIndex(e=>e.type!=='image'||imageMode(e)!=='background');rest.splice(first<0?rest.length:first,0,next);return {...page,elements:rest}}
 if(previous==='background'&&c.returnFrame?.layerIndex!==undefined){const rest=elements.filter(e=>e.id!==id);rest.splice(c.returnFrame.layerIndex,0,next);return {...page,elements:rest}}
 return {...page,elements}
}
export function insertImageMode(page:PostPage,element:ImageElement,mode:ImageMode):PostPage{
 return convertImageMode({...page,elements:[...page.elements,element]},element.id,mode)
}
export function convertTextMode(el:TextElement,mode:TextMode):TextElement{
 if(el.locked)return el
 const c=el.composition??{mode:'independent' as const}
 return {...el,composition:{...c,mode,...(mode!=='background'?{depthReveal:undefined}:{}),...(mode==='shape'?{boxOpacity:c.boxOpacity??(el.box?.fill?1:0),textOpacity:c.textOpacity??1}:{} )},
  ...(mode==='shape'?{box:{fill:'#FFFFFF',radius:.02,paddingX:.02,paddingY:.015,...el.box}}:{})}
}
/** A text chip retains its saved box when converted to another mode; only the shape mode paints it. Legacy decorative boxes without explicit boxOpacity still render unchanged. */
export function effectiveTextBox(el:Pick<TextElement,'box'|'composition'>){
 return el.composition&&el.composition.mode!=='shape'&&el.composition.boxOpacity!==undefined?undefined:el.box
}
export const DEFAULT_SUBJECT_OPACITY=.30
export function setTextFit(el:TextElement,mode:TextFitMode,format:DocumentFormat):TextElement{
 const h=elementBox(el,format).h
 return {...el,composition:{...(el.composition??{mode:'independent'}),fit:mode},
  ...(mode==='auto-expand'||mode==='reflow'?{height:'auto',autoSize:'auto-height'}:mode==='auto-fit'?{height:el.height==='auto'?h:el.height,autoSize:'shrink-to-fit'}:mode==='fixed'?{height:el.height==='auto'?h:el.height,autoSize:'fixed'}:{})}
}
/** Deterministic binary search using the same measurement/wrapping contract as the renderer. */
export function fittedSize(original:number,width:number,height:number,lineHeight:number,measureLines:(size:number,width:number)=>number):number{
 if(height<=0||width<=0)return original
 const fits=(size:number)=>measureLines(size,width)*size*lineHeight<=height+1e-6
 if(fits(original))return original
 let lo=0,hi=original
 for(let i=0;i<18;i++){const mid=(lo+hi)/2;if(fits(mid))lo=mid;else hi=mid}
 return Math.max(.0001,lo)
}
export function scaleTextStyle(el:TextElement,factor:number):Partial<TextElement>{
 const st=el.style
 return {style:{...st,fontSize:clamp(st.fontSize*factor,.0001,1),...(st.letterSpacing!==undefined?{letterSpacing:st.letterSpacing*factor}:{}),
  ...(st.stroke?{stroke:{...st.stroke,width:clamp(st.stroke.width*factor,0,.1)}}:{}),
  ...(st.shadow?{shadow:{...st.shadow,blur:clamp(st.shadow.blur*factor,0,.2),offsetX:clamp(st.shadow.offsetX*factor,-.2,.2),offsetY:clamp(st.shadow.offsetY*factor,-.2,.2)}}:{})},
 ...(el.box?{box:{...el.box,paddingX:(el.box.paddingX??0)*factor,paddingY:(el.box.paddingY??0)*factor,radius:(el.box.radius??0)*factor}}:{})}
}
/** Change Layout is geometry only. Template application remains a separate action.
 * Match existing content by role/type; do not invent sample text, discard unmatched objects or restyle anything.
 */
export function rearrangeLayout(page:PostPage,format:DocumentFormat,layout:LayoutId,theme:CarouselTheme):PostPage{
 const slots=buildLayout(layout,format,theme).elements
 const used=new Set<string>()
 const elements=page.elements.map(el=>{
  if(el.locked||el.dimensionsLocked||el.role==='brand_logo'||el.type==='group'||(el.type==='image'&&imageMode(el)==='background'))return el
  const slot=slots.find(s=>s.type===el.type&&s.role===el.role&&!used.has(s.id))??slots.find(s=>s.type===el.type&&!used.has(s.id)&&s.type!=='shape')
  if(!slot)return el
  used.add(slot.id)
  return normalizeGeometry({...el,x:slot.x,y:slot.y,width:slot.width,
   ...(el.type==='text'?{height:el.height,autoSize:el.autoSize}:el.maintainAspectRatio&&typeof el.height==='number'?{height:Math.min(1,el.height*slot.width/el.width)}:{height:slot.height})} as PostElement)
 })
 return {...page,elements}
}
export interface DetailSample {x:number;y:number;detail:number;luminance:number}
export interface CompositionAlternative {id:string;label:string;page:PostPage;score:number}
function overlap(a:Box,b:Box){return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))}
export function compositionAlternatives(page:PostPage,format:DocumentFormat,owner:string|null,samples:DetailSample[]=[]):CompositionAlternative[]{
 const background=page.elements.find((e):e is ImageElement=>e.id===owner&&e.type==='image'&&!e.locked&&imageMode(e)==='background')
 if(background){
  const manual=page.subjectMask?.points??[]
  const focal=manual.length?{x:manual.reduce((n,p)=>n+p.x,0)/manual.length,y:manual.reduce((n,p)=>n+p.y,0)/manual.length}: {x:.5,y:.5}
  const choices=[['protect','Preserve subject',focal.x,focal.y,1],['left','Frame left',.15,.5,1.2],['right','Frame right',.85,.5,1.2],['center','Closer crop',.5,.5,1.35]] as const
  return choices.map(([id,label,x,y,zoom])=>{
    const next={...page,elements:page.elements.map(e=>e.id===background.id?{...background,fit:'cover' as const,focal:{x,y},zoom}:e)}
    const projected=projectedSubject(next,format.width,format.height)??[]
    const lost=projected.filter(p=>p.x<0||p.x>format.width||p.y<0||p.y>format.height).length
    return {id,label,page:next,score:lost*5+zoom}
  }).sort((a,b)=>a.score-b.score)
 }
 const target=page.elements.find(e=>e.id===owner&&!e.locked&&!e.dimensionsLocked&&(e.type==='text'||e.type==='image'&&imageMode(e)!=='background'||e.type==='group'||e.type==='shape'))
  ??(!owner?page.elements.find(e=>e.type==='text'&&!e.locked&&!e.dimensionsLocked):undefined)
 if(!target)return []
 const b=elementBox(target,format),w=Math.min(1,b.w),h=Math.min(1,b.h)
 const obstacles=page.elements.filter(e=>e.id!==target.id&&e.visible&&!(e.type==='image'&&imageMode(e)==='background')).map(e=>elementBox(e,format))
 const places=[['top-left','Upper left',.06,.06],['top-right','Upper right',.94-w,.06],['bottom-left','Lower left',.06,.94-h],['bottom-right','Lower right',.94-w,.94-h]] as const
 return places.map(([id,label,x,y])=>{
  const rect={x:clamp(x,0,1-w),y:clamp(y,0,1-h),w,h}
  const local=samples.filter(s=>s.x>=rect.x&&s.x<=rect.x+w&&s.y>=rect.y&&s.y<=rect.y+h)
  const busy=local.reduce((n,s)=>n+s.detail,0)/Math.max(1,local.length)
  const subject=projectedSubject(page,format.width,format.height)?.map(p=>({x:p.x/format.width,y:p.y/format.height}))
  const inSubject=(p:DetailSample)=>{let hit=false;if(subject)for(let i=0,j=subject.length-1;i<subject.length;j=i++){const a=subject[i],b=subject[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit}return hit}
  const protectedHits=target.type==='text'&&target.composition?.depthReveal?0:local.filter(inSubject).length/Math.max(1,local.length)
  const score=obstacles.reduce((n,o)=>n+overlap(o,rect)*10,0)+busy+protectedHits*2
  const next=normalizeGeometry({...target,x:rect.x,y:rect.y,width:w})
  return {id,label,page:{...page,elements:page.elements.map(e=>e.id===target.id?next:e)},score}
 }).sort((a,b)=>a.score-b.score)
}
/** Local detail/brightness grid: saliency proxy, NOT person/object segmentation. */
export function analysePixels(data:Uint8ClampedArray,width:number,height:number,grid=12):DetailSample[]{
 const l=(x:number,y:number)=>{const i=(y*width+x)*4;return (.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])/255}
 const cells:DetailSample[]=[]
 for(let gy=0;gy<grid;gy++)for(let gx=0;gx<grid;gx++){
  let sum=0,d=0,n=0
  for(let y=Math.floor(gy*height/grid);y<Math.floor((gy+1)*height/grid);y++)for(let x=Math.floor(gx*width/grid);x<Math.floor((gx+1)*width/grid);x++){
   const v=l(x,y);sum+=v;d+=Math.abs(v-l(Math.min(width-1,x+1),y))+Math.abs(v-l(x,Math.min(height-1,y+1)));n++
  }
  if(n)cells.push({x:(gx+.5)/grid,y:(gy+.5)/grid,detail:d/n,luminance:sum/n})
 }
 return cells
}
export function validSubjectPolygon(points:Point[]):boolean{return points.length>=3&&points.length<=128&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1)}
/** A conservative shared size calculation for fixed auto-fit boxes. Explicit line
 * breaks, padding, line height, weight and letter spacing all participate. */
export function fittedTextFont(el:Pick<TextElement,'style'|'box'|'content'|'composition'|'autoSize'>,width:number,height:number,shortSide:number,measure?:(fontPx:number,text:string)=>number):number{
 const original=el.style.fontSize*shortSide
 if(el.composition?.fit!=='auto-fit'||height<=0)return el.style.fontSize
 const box=effectiveTextBox(el)
 const availableW=Math.max(1,width-2*(box?.paddingX??0)*shortSide)
 const availableH=Math.max(1,height-2*(box?.paddingY??0)*shortSide)
 const em=el.style.fontWeight>=700?.65:.59
 const spacing=(el.style.letterSpacing??0)*shortSide
 return fittedSize(original,availableW,availableH,el.style.lineHeight,(size,w)=>{
  if(measure)return wrapText(el.content,w,s=>measure(size,s)).length
  const per=Math.max(1,Math.floor(w/Math.max(.001,size*em+spacing)))
  return el.content.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(Array.from(line).length/per)),0)
 })/shortSide
}

/** The active still background. Using the source URL rather than a transient element
 * id keeps masks compatible with slide duplication and source-preserving imports. */
export function subjectPhoto(page:PostPage){
 const image=[...page.elements].reverse().find((e):e is ImageElement=>e.type==='image'&&e.visible&&imageMode(e)==='background'&&e.source.kind==='asset'&&!!e.source.url)
 if(image?.source.kind==='asset')return {url:image.source.url!,fit:image.fit,focal:image.focal??{x:.5,y:.5},zoom:image.fit==='cover'?image.zoom??1:1,flipX:!!image.flipX,flipY:!!image.flipY,rotation:image.composition?.imageRotation??0}
 const b=page.background
 if(b.kind==='image'&&b.source.kind==='asset'&&b.source.url)return {url:b.source.url,fit:b.fit,focal:b.focal??{x:.5,y:.5},zoom:1,flipX:false,flipY:false,rotation:0}
 return null
}
/** Project the editable source outline into current page pixels, without modifying the photo.
 * Recomputed for every preview and export, including after a crop, zoom or flip. */
export function projectedSubject(page:PostPage,W:number,H:number):Point[]|null{
 const mask=page.subjectMask,photo=subjectPhoto(page)
 if(!mask||!photo||photo.url!==mask.sourceUrl||!validSubjectPolygon(mask.points))return null
 const scale=photo.fit==='cover'?Math.max(W/mask.sourceWidth,H/mask.sourceHeight):Math.min(W/mask.sourceWidth,H/mask.sourceHeight)
 const w=mask.sourceWidth*scale,h=mask.sourceHeight*scale,fx=photo.focal.x,fy=photo.focal.y
 const a=photo.rotation*Math.PI/180
 return mask.points.map(p=>{
  let x=(p.x*w+(W-w)*fx-W*fx)*photo.zoom+W*fx,y=(p.y*h+(H-h)*fy-H*fy)*photo.zoom+H*fy
  const dx=x-W/2,dy=y-H/2
  x=dx*Math.cos(a)-dy*Math.sin(a)+W/2;y=dx*Math.sin(a)+dy*Math.cos(a)+H/2
  return {x:photo.flipX?W-x:x,y:photo.flipY?H-y:y}
 })
}
/** Map the page-pixel polygon into an unrotated local text frame. */
export function subjectForText(points:Point[],x:number,y:number,w:number,h:number,rotation:number):Point[]{
 const t=-rotation*Math.PI/180,cx=x+w/2,cy=y+h/2
 return points.map(p=>{const dx=p.x-cx,dy=p.y-cy;return {x:dx*Math.cos(t)-dy*Math.sin(t)+w/2,y:dx*Math.sin(t)+dy*Math.cos(t)+h/2}})
}
export const depthGlyphOpacity=(subjectOpacity:number)=>1-clamp(subjectOpacity)
export function polygonPathData(points:Point[]):string{return points.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join(' ')+' Z'}

/** Readability recommendation from rendered pixels beneath the text, rather than the whole image. */
export function recommendReadability(el:TextElement,format:DocumentFormat,samples:DetailSample[],textColor:string){
 const b=elementBox(el,format),local=samples.filter(s=>s.x>=b.x&&s.x<=b.x+b.w&&s.y>=b.y&&s.y<=b.y+b.h)
 if(!local.length)return null
 const match=/^#([0-9a-f]{6})$/i.exec(textColor)
 const rgb=match?[0,2,4].map(k=>parseInt(match[1].slice(k,k+2),16)/255):[1,1,1]
 const t=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]
 const sorted=local.map(s=>s.luminance).sort((a,b)=>a-b)
 const bright=t>=.5
 const bg=sorted[Math.floor((sorted.length-1)*(bright?.85:.15))]
 // This is a local readability heuristic, not a formal WCAG certificate for artwork.
 const separation=Math.abs(t-bg),busy=local.reduce((n,s)=>n+s.detail,0)/local.length
 if(separation>.65&&busy<.07)return null
 return {color:bright?ARTWORK_BLACK:ARTWORK_WHITE,opacity:clamp(.30+(.7-separation)*.6+busy,.25,.9),spread:1,kind:'radial' as const,feather:.85}
}

/** Relative glyph contribution across a directional reveal within the masked subject. */
export function depthRevealStops(reveal:NonNullable<TextComposition['depthReveal']>):[number,number][] {
 const feather=clamp(reveal.feather??1),intensity=clamp(reveal.intensity??1)
 return [[0,1-intensity],[.5*(1-feather),1-intensity],[.5+.5*feather,1],[1,1]]
}
