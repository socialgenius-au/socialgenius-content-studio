import { validatePostDocument, type BrandTokens, type PostDocument } from '../../lib/postDocument'
import { createCarouselDocument } from '../../lib/carousel/document'
import { buildTimeline, hasMotion } from '../../lib/carousel/animation'
import { prepareFrameContext, drawFrame } from '../../lib/carousel/videoRender'
import { browserBackend } from '../../lib/carousel/browserBackend'
import { withMediaToken } from '../../api/mediaAccess'
import { BRAND, kitTokens, makeBrandLogo, loadKitFonts } from '../../lib/carousel/brandKit'
import { themeById } from '../../lib/carousel/layouts'
import { makeText } from '../../lib/carousel/ops'
import type { ReelMetadata } from './reelMaster'
import { carouselVideoApi } from '../../api/client'
import { packFrames } from '../../lib/carousel/videoSink'

export const REEL_FPS=30
/** Actual transparent native artwork colour, not a UI theme colour. */
export const REEL_TRANSPARENT_BACKGROUND={kind:'solid' as const,color:'#00000000'}
const MAX_FRAME=4*1024*1024
const MAX_BATCH=6*1024*1024
const MAX_FRAMES=20000
export function reelSize(aspect:string){return aspect==='16:9'?{width:1920,height:1080,ratio:'16:9',platformKey:'facebook',formatKey:'landscape'}:aspect==='1:1'?{width:1080,height:1080,ratio:'1:1',platformKey:'instagram',formatKey:'square'}:{width:1080,height:1920,ratio:'9:16',platformKey:'instagram',formatKey:'reel_story'}}
export function reelTokens(meta:ReelMetadata|null):BrandTokens|undefined{return meta?.brand&&meta.brandMode!=='freedom'?kitTokens(meta.brand.kit,themeById('forest')):undefined}
export async function loadReelFonts(meta:ReelMetadata|null){if(meta?.brand&&meta.brandMode!=='freedom')await loadKitFonts(meta.brand.kit,withMediaToken)}

/** Canonical editable PostDocument, held as an optional native V3 snapshot field. */
export function newReelDesign(meta:ReelMetadata|null,width:number,height:number):PostDocument {
 const base=createCarouselDocument({title:'Reel graphics',layouts:['statement']})
 const format=reelSize(width===height?'1:1':width>height?'16:9':'9:16')
 const tokens=reelTokens(meta),brief=meta?.brief??{}
 const text=makeText(format,{content:String(brief.topic||'Your headline'),x:.09,y:.13,width:.82,height:'auto',role:'primary_headline',style:{...makeText(format).style,fontFamily:tokens?.[BRAND.fontHeading]??'Inter',fontSize:.068,color:tokens?.[BRAND.text]??'#FFFFFF',fontWeight:700}})
 const logo=meta?.brand&&meta.brandMode!=='freedom'?meta.brand.kit.logos?.find(l=>l.url):undefined
 return {...base,format,pages:[{...base.pages[0],name:'Opening',durationMs:3000,background:{kind:'solid',color:'#00000000'},elements:[text,...(logo?[makeBrandLogo(logo,{x:.08,y:.84,width:.18,height:.08})]:[])]}]}
}
export function readReelDesign(value:unknown):PostDocument|null {
 if(value==null)return null
 const result=validatePostDocument(value)
 if(!result.ok)throw new Error('The saved editable Reel scene is invalid: '+result.errors[0])
 const doc=value as PostDocument
 if(doc.pages.length>60)throw new Error('Use at most 60 native Reel scenes.')
 return doc
}
export const reelDesignDuration=(doc:PostDocument|null)=>doc?buildTimeline(doc).totalMs/1000:0
export const reelFramesFor=(duration:number)=>Math.max(1,Math.ceil(duration*REEL_FPS-1e-8))
export function sameBytes(a:Uint8Array|null,b:Uint8Array){return !!a&&a.length===b.length&&a.every((v,i)=>v===b[i])}
/** One timed PNG from the same CDE evaluator used by the live canvas. Static pages
 * are reused; consecutive byte-identical frames use the transport's repeat record. */
export async function renderReelJob(opts:{doc:PostDocument|null,adaptation?:string,meta:ReelMetadata,draftId:number,project:Record<string,unknown>,width:number,height:number,duration:number,signal:AbortSignal,onProgress:(s:string)=>void}) {
 const frames=reelFramesFor(opts.duration)
 if(frames>MAX_FRAMES)throw new Error('Reel is too long for the existing render job limit.')
 const doc=opts.doc
 if(doc&&(doc.format.width!==opts.width||doc.format.height!==opts.height))throw new Error('Match the native graphics canvas to the master format before rendering.')
 await loadReelFonts(opts.meta)
 const backend=browserBackend()
 const fc=doc?await prepareFrameContext(doc,backend,{size:{width:opts.width,height:opts.height},tokens:reelTokens(opts.meta),resolveUrl:withMediaToken,alpha:true,strictImages:true}):null
 const empty=backend.createSurface(opts.width,opts.height)
 const emptyBytes=await empty.toBytes('image/png')
 const check=()=>{if(opts.signal.aborted)throw new Error('Reel render cancelled.')}
 check()
 const {data}=await carouselVideoApi.createJob({fps:REEL_FPS,width:opts.width,height:opts.height,frames,format:'mp4',reel:{draft_id:opts.draftId,revision:opts.meta.revision,project:opts.project,...(opts.adaptation?{adaptation:opts.adaptation}:{})}})
 const id=String(data.job_id)
 const cancel=()=>{void carouselVideoApi.delete(id).catch(()=>undefined)}
 opts.signal.addEventListener('abort',cancel,{once:true})
 let last:Uint8Array|null=null,batch:Uint8Array[]=[],bytes=0,start=0,lastKey=''
 const staticDoc=doc&&!hasMotion(doc)&&!JSON.stringify(doc.pages).includes('"dynamic')
 const flush=async()=>{if(!batch.length)return;check();await carouselVideoApi.putFrames(id,start,packFrames(batch));start+=batch.length;batch=[];bytes=0}
 try{
  for(let i=0;i<frames;i++){
   check()
   const ms=i*1000/REEL_FPS
   const page=fc&&staticDoc?fc.timeline.slides.find(s=>ms>=s.start&&ms<s.start+s.duration):null
   const key=!fc||ms>=fc.timeline.totalMs?'empty':page?'page-'+page.index:'frame-'+i
   let png:Uint8Array
   if(key===lastKey&&last)png=last
   else if(key==='empty')png=emptyBytes
   else{await drawFrame(fc!,ms);png=await fc!.main.toBytes('image/png')}
   if(png.length>MAX_FRAME)throw new Error('A native PNG frame exceeds 4 MiB. Reduce image complexity before rendering.')
   const packet=sameBytes(last,png)?new Uint8Array():png
   if(bytes+packet.length+4>MAX_BATCH||batch.length>=180)await flush()
   batch.push(packet);bytes+=packet.length+4;last=png;lastKey=key
   if(i%15===0){opts.onProgress('Preparing native graphics '+(i+1)+' / '+frames);await new Promise<void>(r=>setTimeout(r,0))}
  }
  await flush();check();opts.onProgress('Compositing Reel and independent audio tracks…')
  await carouselVideoApi.render(id);check()
  const result=await carouselVideoApi.download(id);check()
  return new Blob([result.data],{type:'video/mp4'})
 }finally{opts.signal.removeEventListener('abort',cancel);await carouselVideoApi.delete(id).catch(()=>undefined)}
}
