import {useEffect,useRef,useState} from 'react'
import type {PostDocument} from '../../lib/postDocument'
import {prepareFrameContext,drawFrame} from '../../lib/carousel/videoRender'
import {browserBackend} from '../../lib/carousel/browserBackend'
import {withMediaToken} from '../../api/mediaAccess'
import {loadReelFonts,reelTokens} from './reelScenes'
import type {ReelMetadata} from './reelMaster'

/** A disposable surface of the shared frame evaluator, never a render job or a master mutation. */
export function ReelMotionPreview({original,candidate,meta,onApply,onCancel,label}:{original:PostDocument;candidate:PostDocument;meta:ReelMetadata;onApply:()=>void;onCancel:()=>void;label:string}){
 const host=useRef<HTMLDivElement>(null)
 const [compare,setCompare]=useState(false),[playing,setPlaying]=useState(true),[error,setError]=useState(''),[ready,setReady]=useState(false)
 const clock=useRef(0)
 const player=useRef(playing);player.current=playing
 const source=compare?original:candidate
 useEffect(()=>{
  let disposed=false,request=0,previous=0,c:HTMLCanvasElement|undefined
  setError('');setReady(false);clock.current=0
  const run=async()=>{
   try{
    await loadReelFonts(meta)
    if(disposed)return
    const k=Math.min(1,720/Math.max(source.format.width,source.format.height))
    const fc=await prepareFrameContext(source,browserBackend(),{size:{width:Math.round(source.format.width*k),height:Math.round(source.format.height*k)},alpha:true,tokens:reelTokens(meta),resolveUrl:withMediaToken,strictImages:true})
    if(disposed)return
    c=fc.main.image as HTMLCanvasElement
    c.style.cssText='width:100%;height:100%;object-fit:contain;display:block'
    host.current?.replaceChildren(c)
    let last=-1
    const paint=async(now:number)=>{
     if(disposed)return
     if(player.current && previous)clock.current=(clock.current+Math.min(100,now-previous))%Math.max(1,fc.timeline.totalMs)
     previous=now
     const t=Math.floor(clock.current/33.333)*33.333
     try{if(t!==last){await drawFrame(fc,t);last=t;if(last>=0&&!disposed)setReady(true)}}catch(e){setError(String(e));return}
     if(!disposed)request=requestAnimationFrame(paint)
    }
    request=requestAnimationFrame(paint)
   }catch(e){if(!disposed)setError(String(e))}
  }
  void run()
  return()=>{disposed=true;cancelAnimationFrame(request);c?.remove()}
 },[source,meta])
 return <div className="fixed inset-0 z-[120] bg-foreground/70 grid place-items-center p-5" role="dialog" aria-modal="true" aria-label={label}>
  <div className="bg-background text-foreground p-4 rounded-lg shadow-lg max-w-2xl w-full space-y-3">
   <h2 className="font-semibold text-lg">{label}</h2>
   <p className="text-sm">Temporary graphics preview from the export evaluator. Underlying footage is not changed or included in this comparison.</p>
   <div ref={host} style={{height:'min(55vh,480px)',background:'var(--panel-surface)'}}/>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   <div className="flex flex-wrap gap-2"><button className="border rounded px-3 py-2" onClick={()=>setCompare(v=>!v)}>{compare?'Show proposed':'Show original'}</button><button className="border rounded px-3 py-2" onClick={()=>setPlaying(v=>!v)}>{playing?'Pause':'Play'}</button><button className="border rounded px-3 py-2" onClick={()=>{clock.current=0}}>Restart</button><button className="bg-primary text-primary-foreground rounded px-3 py-2 ml-auto" disabled={!!error||!ready} onClick={onApply}>Apply</button><button className="border rounded px-3 py-2" onClick={onCancel}>Cancel</button></div>
  </div>
 </div>
}
