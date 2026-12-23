// Composition compatibility uses the existing paint sampler and Smart Contrast renderer.
import { resolveColor, type BrandTokens, type PostDocument, type PostElement, type TextStyle, type Paint } from '../../lib/postDocument'
import { contrastRatio } from '../../lib/carousel/brandKit'
import { composite, rgbHex, rgba, samplePaint, type RGBA } from '../../lib/carousel/gradientPaint'
import { compositionTextHeight, recommendAdaptiveContrast } from '../../lib/carousel/composition'
import { analyseComposition } from '../../lib/carousel/compositionAnalysis'

const textStyle=(e:PostElement):TextStyle|undefined=>e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined
const alpha=(c:RGBA,a:number):RGBA=>[c[0],c[1],c[2],c[3]*a]
export interface ContrastIssue {id:string;name:string;ratio:number|null;minimum:number;surfaces:string[]}
export function contrastIssues(doc:PostDocument,tokens?:BrandTokens):ContrastIssue[]{
 const issues:ContrastIssue[]=[]
 const {width:W,height:H}=doc.format
 for(const page of doc.pages){
  const under:PostElement[]=[]
  for(const e of page.elements){
   const style=textStyle(e)
   if(e.visible&&style){
    const h=e.height==='auto'&&e.type==='text'?compositionTextHeight(e,e.width,doc.format,tokens):Number(e.height)||.15
    const minimum=style.fontSize*Math.min(W,H)>=(style.fontWeight>=700?18.67:24)?3:4.5
    const surfaces:string[]=[];let unknown=false
    for(const fx of [.15,.5,.85])for(const fy of [.15,.5,.85]){
     const x=e.x+e.width*fx,y=e.y+h*fy
     let bg:RGBA=[255,255,255,1], uncertain=false
     const apply=(p:Paint,px:number,py:number,w:number,h:number,opacity=1)=>{
      const c=alpha(samplePaint(p,px,py,w,h,tokens),opacity)
      if(c[3]>=.999)uncertain=false
      bg=composite(c,bg)
     }
     const b=page.background
     if(b.kind==='image'){uncertain=true;if(b.overlay)apply(b.overlay.color,x*W,y*H,W,H,b.overlay.opacity)}
     else if(b.kind==='solid')apply(b.color,x*W,y*H,W,H)
     else if(b.kind==='pattern'){apply(b.background,x*W,y*H,W,H);uncertain=true}
     else apply(b,x*W,y*H,W,H)
     if(page.artisticPattern||page.texture)uncertain=true
     for(const a of under){
      if(!a.visible||a.height==='auto'||x<a.x||x>a.x+a.width||y<a.y||y>a.y+a.height)continue
      if(a.type==='image'||a.type==='group'){uncertain=true;continue}
      if(a.type==='shape'&&a.fill&&a.shape==='rect'&&!a.rotation&&!a.cornerRadius)apply(a.fill,(x-a.x)*W,(y-a.y)*H,a.width*W,a.height*H,a.opacity)
      else if(a.type==='shape'&&a.fill)uncertain=true
     }
     const own=e.type==='text'?e.box?.fill:e.type==='shape'?e.fill:undefined
     if(own)apply(own,fx*e.width*W,fy*h*H,e.width*W,h*H,e.opacity*(e.type==='text'?(e.composition?.boxOpacity??1):1))
     if(uncertain)unknown=true
     else surfaces.push(rgbHex(bg))
    }
    const color=rgba(resolveColor(style.color,tokens))
    const distinct=[...new Set(surfaces)]
    const ratio=distinct.length?Math.min(...distinct.map(b=>contrastRatio(rgbHex(composite(alpha(color,e.opacity*(e.type==='text'?(e.composition?.textOpacity??1):1)),rgba(b))),b))):null
    if(unknown||ratio===null||ratio<minimum)issues.push({id:e.id,name:e.name,ratio:ratio!==null&&ratio<minimum?ratio:null,minimum,surfaces:distinct})
   }else if(e.visible&&e.type==='group'&&e.children.some(c=>!!textStyle(c)))issues.push({id:e.id,name:e.name,ratio:null,minimum:4.5,surfaces:[]})
   under.push(e)
  }
 }
 return issues
}
export function contrastPenalty(doc:PostDocument,tokens?:BrandTokens):number{
 return contrastIssues(doc,tokens).reduce((n,i)=>n+(i.ratio===null?.15:1+(i.minimum-i.ratio)/i.minimum),0)
}
/** Use actual palette/brand colours first, then a darker/lighter shade of the original hue. */
export function repairContrast(doc:PostDocument,palette:string[],tokens?:BrandTokens):{document:PostDocument;notes:string[]}{
 const next=structuredClone(doc),notes:string[]=[]
 for(const issue of contrastIssues(next,tokens)){
  if(issue.ratio===null||!issue.surfaces.length)continue
  const e=next.pages.flatMap(p=>p.elements).find(e=>e.id===issue.id)
  if(!e||e.locked)continue
  const t=textStyle(e);if(!t)continue
  const original=rgba(resolveColor(t.color,tokens))
  const shades=Array.from({length:9},(_,i)=>i/10+.1).flatMap(f=>[rgbHex([original[0]*f,original[1]*f,original[2]*f,1]),rgbHex([255-(255-original[0])*f,255-(255-original[1])*f,255-(255-original[2])*f,1])])
  const candidates=[...palette,...shades].filter(c=>/^#[0-9a-f]{6}$/i.test(c))
  const good=candidates.find(c=>issue.surfaces.every(b=>contrastRatio(c,b)>=issue.minimum))
  if(good){t.color=good;notes.push(e.name+': contrast colour adjusted to '+good+'.')}
 }
 return {document:next,notes}
}
/** Actual photo/gradient pixels, using the existing Smart Contrast treatment; never edits locked text. */
export async function visualContrast(doc:PostDocument,allow:boolean,tokens?:BrandTokens):Promise<{document:PostDocument;notes:string[]}>{
 const next=structuredClone(doc),notes:string[]=[]
 for(const page of next.pages){
  for(const issue of contrastIssues({...next,pages:[page]},tokens).filter(i=>i.ratio===null)){
   const e=page.elements.find(e=>e.id===issue.id)
   if(e?.type!=='text'||e.locked){notes.push(issue.name+': check complex artwork contrast visually.');continue}
   try{
    const samples=await analyseComposition(page,next.format,tokens,e.id)
    const r=recommendAdaptiveContrast(e,next.format,samples,resolveColor(e.style.color,tokens))
    if(r&&allow){e.composition={mode:'independent',...e.composition,readability:r};notes.push(e.name+': Smart Contrast treatment added.')}
    else if(r)notes.push(e.name+': photographic contrast may need attention.')
   }catch{notes.push(issue.name+': photographic contrast could not be verified.')}
  }
 }
 return {document:next,notes}
}
