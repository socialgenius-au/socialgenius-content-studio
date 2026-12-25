import type { Background, DocumentFormat, ImageSource, PostPage } from '../postDocument'
import { compositionQuality, proportionalCompositionAlternatives, type VisualSamples } from '../carousel/composition'
import { makeImage } from '../carousel/ops'
import type { CreativeBrief, Detection, LayoutText, Rect } from './externalCreative'
import { ocrLayout } from './externalCreative'

export type RasterPlacement = 'fit'|'crop'|'extend'
export type SeparatedLayer = {source:ImageSource;rect:Rect;name:string}
export type ArtworkMatch = {aspectMatches:boolean;similarity:number;likelyMatch:boolean;sampleCount:number}
export type BackgroundChoice = {kind:'solid'|'gradient'|'pattern'|'image';color:string;second:string;opacity:number;image?:ImageSource}
const clamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n))
const validHex=(v:string)=>/^#[0-9a-f]{6}$/i.test(v)
export const canvasWhite='#FFFFFF'
export function hexOrWhite(v:string){return validHex(v)?v:canvasWhite}
export function nativeBackground(choice:BackgroundChoice):Background {
 const a=hexOrWhite(choice.color),b=hexOrWhite(choice.second),alpha=Math.round(clamp(choice.opacity)*255).toString(16).padStart(2,'0')
 const c=choice.opacity>=1?a:a+alpha,d=choice.opacity>=1?b:b+alpha
 if(choice.kind==='gradient')return {kind:'gradient',angle:145,stops:[{offset:0,color:c},{offset:1,color:d}]}
 if(choice.kind==='pattern')return {kind:'pattern',pattern:'grain',color:d,background:c,scale:1.2}
 return {kind:'solid',color:choice.kind==='image'?'#00000000':c}
}
export function nativeBackgroundPhoto(choice:BackgroundChoice){
 return choice.kind==='image'&&choice.image?makeImage({source:choice.image,name:'Independent background photograph',x:0,y:0,width:1,height:1,role:'background_graphic',composition:{mode:'background'},fit:'cover',opacity:choice.opacity,lockAspect:true,origin:'imported'}):undefined
}

/** Compare small samples outside known copy rectangles; never claim exact
 * correspondence. Low-detail/rearranged sources need explicit operator review. */
export function compareArtworkPixels(a:Uint8ClampedArray,b:Uint8ClampedArray,w:number,h:number,aspectA:number,aspectB:number,exclude:Rect[]):ArtworkMatch {
 const aspectMatches=Math.abs(aspectA/aspectB-1)<=.025
 let n=0,error=0,edgeError=0,edgeEnergy=0
 if(a.length!==w*h*4||b.length!==a.length)return {aspectMatches,similarity:0,likelyMatch:false,sampleCount:0}
 for(let y=1;y<h;y++)for(let x=1;x<w;x++){
  if(exclude.some(r=>x/w>=r.x-.015&&x/w<=r.x+r.width+.015&&y/h>=r.y-.015&&y/h<=r.y+r.height+.015))continue
  const i=(y*w+x)*4,j=i-4,k=i-w*4
  if(a[i+3]<200||b[i+3]<200)continue
  for(let c=0;c<3;c++){
   error+=Math.abs(a[i+c]-b[i+c])/255
   const da=Math.abs(a[i+c]-a[j+c])+Math.abs(a[i+c]-a[k+c]),db=Math.abs(b[i+c]-b[j+c])+Math.abs(b[i+c]-b[k+c])
   edgeError+=Math.abs(da-db)/510;edgeEnergy+=(da+db)/1020
  }
  n++
 }
 const similarity=n?clamp(1-error/(3*n)-edgeError/(3*n)*1.8):0
 return {aspectMatches,similarity,sampleCount:n,likelyMatch:aspectMatches&&n>w*h*.25&&edgeEnergy/(Math.max(1,n)*3)>.007&&similarity>=.89}
}
export async function compareArtworkUrls(original:{url:string;width:number;height:number},clean:{url:string;width:number;height:number},exclude:Rect[]):Promise<ArtworkMatch>{
 const size=64
 async function sample(url:string){
  const im=new Image();im.src=url;await im.decode()
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Cannot compare the artwork in this browser.')
  ctx.drawImage(im,0,0,size,size);return ctx.getImageData(0,0,size,size).data
 }
 return compareArtworkPixels(await sample(original.url),await sample(clean.url),size,size,original.width/original.height,clean.width/clean.height,exclude)
}
export function recommendedText(d:Detection){return !d.suspect&&d.confidence>=.8&&(d.restoration==='flat'||d.restoration==='smooth'||!!d.flatFill)}
/** The text lines keep the measured geometry and manually reviewed wording.
 * Merge adjacent compatible lines only when requested; font family is an
 * approved visual approximation, not an identified typeface. */
export function reviewedTextLayouts(lines:Detection[],selected:number[],corrections:Record<number,string>,format:DocumentFormat,brief:CreativeBrief,fonts:{heading?:string;body?:string},merge:boolean):LayoutText[]{
 const normalized=(v:string)=>v.trim().toLocaleLowerCase().replace(/\s+/g,' ')
 const ordered=selected.filter(i=>lines[i]&&((corrections[i]??lines[i].text).trim())).map(i=>({...lines[i],text:(corrections[i]??lines[i].text).trim()})).sort((a,b)=>a.y-b.y||a.x-b.x)
 const groups:Detection[][]=[]
 for(const line of ordered){
  const group=groups[groups.length-1],last=group?.[group.length-1]
  const sameCTA=brief.cta.trim()&&[line,last].some(l=>l&&normalized(l.text)===normalized(brief.cta))
  const aligned=last&&(Math.abs(last.x-line.x)<.035||Math.abs(last.x+last.width/2-line.x-line.width/2)<.028||Math.abs(last.x+last.width-line.x-line.width)<.026)
  const gap=last?line.y-last.y-last.height:0
  if(merge&&last&&!sameCTA&&aligned&&gap>=-.003&&gap<=Math.max(.014,last.height*.68)&&line.height/last.height>=.72&&line.height/last.height<=1.38&&last.color.toLowerCase()===line.color.toLowerCase())group.push(line)
  else groups.push([line])
 }
 const biggest=Math.max(0,...ordered.map(d=>d.height))
 return groups.map((group,index)=>{
  const first=group[0],x=Math.min(...group.map(l=>l.x)),y=first.y,right=Math.max(...group.map(l=>l.x+l.width)),end=Math.max(...group.map(l=>l.y+l.height))
  const text=group.map(l=>l.text).join('\n')
  const primary=normalized(text)===normalized(brief.headline)&&!!brief.headline.trim()||first.height>=biggest*.82&&index===groups.findIndex(g=>g[0].height>=biggest*.82)
  const role=brief.cta.trim()&&normalized(text)===normalized(brief.cta)?'primary_cta':primary?'primary_headline':'supporting_text'
  const align=Math.abs(x+(right-x)/2-.5)<.055?'center':right>.87&&x>.35?'right':'left'
  const layout=ocrLayout({...first,text,x,y,width:right-x,height:first.height},format,index)
  const averageGap=group.length>1?(end-y-first.height)/(group.length-1):first.height*1.18
  const desired=Math.min(.22,Math.max(.012,layout.fontSize))
  const lineHeight=clamp(averageGap*format.height/(desired*Math.min(format.width,format.height)),.9,1.6)
  const width=Math.min(1-x,Math.max(layout.width,(right-x)*1.12+.018))
  return {...layout,text,role,width,height:Math.min(1-y,Math.max(end-y,layout.height)),align,fontSize:desired,fontWeight:primary?700:first.estimatedWeight??500,fontFamily:(primary?fonts.heading:fonts.body)||'Arial, sans-serif',lineHeight}
 })
}
export function approvedBriefLayouts(brief:CreativeBrief,format:DocumentFormat,fonts:{heading?:string;body?:string},color:string):LayoutText[]{
 const values=[['primary_headline',brief.headline,.066],['supporting_text',brief.copy,.034],['primary_cta',brief.cta,.034]] as const
 let y=.08
 return values.flatMap(([role,text,size])=>{
  if(!text.trim())return []
  const height=Math.min(.22,Math.max(.07,Math.ceil(text.length/34)*size*1.2*Math.min(format.width,format.height)/format.height))
  const layer:LayoutText={text:text.trim(),role,x:.08,y,width:.84,height,fontSize:size,fontWeight:role==='primary_headline'?700:500,fontFamily:(role==='primary_headline'?fonts.heading:fonts.body)||'Arial, sans-serif',color,align:'left',lineHeight:1.18}
  y=Math.min(.85,y+height+.024)
  return [layer]
 })
}
export function alphaRegions(data:Uint8ClampedArray,w:number,h:number,split:boolean):{x:number;y:number;w:number;h:number}[]{
 if(data.length!==w*h*4||w<1||h<1)throw Error('Invalid mask data.')
 let x0=w,y0=h,x1=0,y1=0,transparent=0,opaque=0
 const step=Math.max(1,Math.ceil(Math.max(w,h)/384)),sw=Math.ceil(w/step),sh=Math.ceil(h/step),cells=new Uint8Array(sw*sh)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const a=data[(y*w+x)*4+3];if(a<18)transparent++;if(a>180)opaque++
  if(a>=18){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+1);y1=Math.max(y1,y+1);cells[Math.floor(y/step)*sw+Math.floor(x/step)]=1}
 }
 if(transparent<w*h*.02||opaque<w*h*.01||x1<=x0||y1<=y0)throw Error('The reviewed artwork needs both transparent background and visible foreground. Refine the mask or keep it raster.')
 const grouped={x:x0,y:y0,w:x1-x0,h:y1-y0}
 if(!split)return [grouped]
 const regions:{x:number;y:number;w:number;h:number;n:number}[]=[]
 const queue=new Int32Array(cells.length)
 for(let i=0;i<cells.length;i++){
  if(!cells[i])continue
  let head=0,tail=1,minx=sw,miny=sh,maxx=0,maxy=0
  queue[0]=i;cells[i]=0
  while(head<tail){
   const v=queue[head++],x=v%sw,y=Math.floor(v/sw)
   minx=Math.min(minx,x);miny=Math.min(miny,y);maxx=Math.max(maxx,x+1);maxy=Math.max(maxy,y+1)
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const nx=x+dx,ny=y+dy,j=ny*sw+nx
    if(nx>=0&&nx<sw&&ny>=0&&ny<sh&&cells[j]){cells[j]=0;queue[tail++]=j}
   }
  }
  regions.push({x:minx*step,y:miny*step,w:Math.min(w,maxx*step)-minx*step,h:Math.min(h,maxy*step)-miny*step,n:tail})
  if(regions.length>6)return [grouped]
 }
 if(regions.length<2||regions.some(r=>r.n<sw*sh*.009)||regions.some((r,i)=>regions.some((q,j)=>i!==j&&r.x<q.x+q.w&&r.x+r.w>q.x&&r.y<q.y+q.h&&r.y+r.h>q.y)))return [grouped]
 return regions.map(({x,y,w,h})=>({x,y,w,h}))
}
export async function cropForeground(url:string,split:boolean):Promise<{blob:Blob;rect:Rect}[]>{
 const im=new Image();im.src=url;await im.decode()
 const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight
 const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas unavailable.')
 ctx.drawImage(im,0,0)
 const rects=alphaRegions(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,split)
 const results=[]
 for(const r of rects){
  const out=document.createElement('canvas');out.width=r.w;out.height=r.h
  out.getContext('2d')!.drawImage(c,r.x,r.y,r.w,r.h,0,0,r.w,r.h)
  const blob=await new Promise<Blob>((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error('Cannot prepare foreground PNG.')),'image/png'))
  results.push({blob,rect:{x:r.x/c.width,y:r.y/c.height,width:r.w/c.width,height:r.h/c.height}})
 }
 return results
}
/** Existing CIQE allocation: only independently separated single foreground
 * can be recomposed without stretching or cropping the artwork. */
export const blockingCompositionIssues=(page:PostPage,format:DocumentFormat)=>compositionQuality(page,format).filter(issue=>!issue.includes('check small mobile readability (320px)'))
export function recomposeSeparated(page:PostPage,format:DocumentFormat):{name:string;page:PostPage}[]{
 const media=page.elements.filter(e=>e.visible&&e.type==='image'&&e.role!=='brand_logo'&&e.composition?.mode!=='background')
 if(media.length!==1||!page.elements.some(e=>e.visible&&e.type==='text'))return []
 const m=media[0]
 if(typeof m.height!=='number')return []
 const samples=[] as VisualSamples;samples.imageAspect=m.width*format.width/(m.height*format.height)
 // A native replacement photo is a full-canvas backdrop, not the product
 // whose geometry CIQE should allocate. Temporarily exclude it and restore
 // at its original stack index after the existing allocation.
 const backgrounds=page.elements.filter(e=>e.visible&&e.type==='image'&&e.composition?.mode==='background')
 const working=backgrounds.length?{...page,elements:page.elements.filter(e=>!backgrounds.some(bg=>bg.id===e.id))}:page
 return proportionalCompositionAlternatives(working,format,samples).filter(v=>/proportion-(split|top-image|bottom-image)/.test(v.id)&&!blockingCompositionIssues(v.page,format).length).sort((a,b)=>compositionQuality(a.page,format).length-compositionQuality(b.page,format).length||a.score-b.score).map(v=>({name:v.label,page:backgrounds.length?{...v.page,elements:[...backgrounds,...v.page.elements]}:v.page}))
}
export function rasterFrame(source:DocumentFormat,target:DocumentFormat,mode:RasterPlacement):Rect{
 if(mode==='crop')return {x:0,y:0,width:1,height:1}
 const s=Math.min(target.width/source.width,target.height/source.height),width=source.width*s/target.width,height=source.height*s/target.height
 return {x:(1-width)/2,y:(1-height)/2,width,height}
}
