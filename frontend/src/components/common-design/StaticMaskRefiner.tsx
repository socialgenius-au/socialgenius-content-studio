import {useEffect,useRef,useState,type PointerEvent} from 'react'

/** Review the real extracted alpha on the actual source pixels. All brush
 * changes are temporary, reversible until explicitly applied, no uploads. */
export default function StaticMaskRefiner({source,candidate,onApply,onClose}:{source:string;candidate:string;onApply:(blob:Blob)=>Promise<void>|void;onClose:()=>void}){
 const view=useRef<HTMLCanvasElement>(null),mask=useRef<HTMLCanvasElement|null>(null),base=useRef<HTMLCanvasElement|null>(null),initial=useRef<ImageData|null>(null),undo=useRef<ImageData|null>(null),last=useRef<{x:number;y:number}|null>(null)
 const [mode,setMode]=useState<'erase'|'restore'>('erase'),[brush,setBrush]=useState(5),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const render=()=>{
  const canvas=view.current,m=mask.current,b=base.current
  const ctx=canvas?.getContext('2d')
  if(!ctx||!canvas||!m||!b)return
  ctx.clearRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';ctx.drawImage(b,0,0)
  ctx.globalCompositeOperation='destination-in';ctx.drawImage(m,0,0);ctx.globalCompositeOperation='source-over'
 }
 useEffect(()=>{
  let active=true
  const load=async()=>{
   const s=new Image(),c=new Image();s.src=source;c.src=candidate;await Promise.all([s.decode(),c.decode()])
   if(!active||!view.current)return
   if(s.naturalWidth!==c.naturalWidth||s.naturalHeight!==c.naturalHeight)throw Error('The mask and working artwork dimensions differ.')
   const w=s.naturalWidth,h=s.naturalHeight
   const make=()=>{const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas}
   const b=make(),m=make(),ctx=m.getContext('2d',{willReadFrequently:true})
   if(!ctx)throw Error('Canvas unavailable.')
   const bctx=b.getContext('2d',{willReadFrequently:true})!
   bctx.drawImage(s,0,0);ctx.drawImage(c,0,0)
   const sourceAlpha=bctx.getImageData(0,0,w,h).data,maskData=ctx.getImageData(0,0,w,h)
   for(let i=3;i<maskData.data.length;i+=4)maskData.data[i]=sourceAlpha[i]?Math.min(255,Math.round(maskData.data[i]*255/sourceAlpha[i])):0
   ctx.putImageData(maskData,0,0)
   // The candidate's exact alpha is the mask; source RGB remains intact.
   base.current=b;mask.current=m;initial.current=ctx.getImageData(0,0,w,h);undo.current=null
   view.current.width=w;view.current.height=h;render();setReady(true)
  }
  setReady(false);setError('');void load().catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not open mask.')})
  return()=>{active=false;mask.current=null;base.current=null;initial.current=null;undo.current=null;last.current=null}
 },[source,candidate])
 const coord=(e:PointerEvent<HTMLCanvasElement>)=>{const r=e.currentTarget.getBoundingClientRect();return {x:(e.clientX-r.left)*e.currentTarget.width/r.width,y:(e.clientY-r.top)*e.currentTarget.height/r.height}}
 const paint=(e:PointerEvent<HTMLCanvasElement>,start:boolean)=>{
  const m=mask.current,ctx=m?.getContext('2d');if(!m||!ctx||!ready||busy||!start&&!last.current)return
  const p=coord(e)
  if(start){undo.current=ctx.getImageData(0,0,m.width,m.height);last.current=p;e.currentTarget.setPointerCapture(e.pointerId)}
  const prev=last.current??p
  ctx.globalCompositeOperation=mode==='erase'?'destination-out':'source-over';ctx.strokeStyle='white';ctx.fillStyle='white';ctx.lineWidth=Math.min(m.width,m.height)*brush/100;ctx.lineCap='round';ctx.lineJoin='round'
  ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(p.x+.001,p.y);ctx.stroke();ctx.globalCompositeOperation='source-over'
  last.current=p;render()
 }
 const restore=(value:ImageData|null)=>{if(value&&mask.current){mask.current.getContext('2d')!.putImageData(value,0,0);render()}}
 const apply=async()=>{
  if(!view.current||!ready||busy)return
  setBusy(true);setError('')
  try{const blob=await new Promise<Blob>((res,rej)=>view.current!.toBlob(v=>v?res(v):rej(Error('Could not encode the mask.')),'image/png'));await onApply(blob)}
  catch(e){setError(e instanceof Error?e.message:'Mask not applied.')}finally{setBusy(false)}
 }
 return <section className="border rounded p-3 space-y-2" aria-label="Manual foreground mask refinement">
  <p className="font-medium">Refine foreground mask</p>
  <p className="text-xs text-muted-foreground">Paint to erase the background or restore source foreground pixels. This does not recover obscured imagery. Inspect fine edges, shadows and any product lettering before applying.</p>
  <div className="flex flex-wrap gap-2 items-center text-sm"><button type="button" className="border rounded px-3 py-2" aria-pressed={mode==='erase'} onClick={()=>setMode('erase')}>Erase background</button><button type="button" className="border rounded px-3 py-2" aria-pressed={mode==='restore'} onClick={()=>setMode('restore')}>Restore foreground</button><label>Brush <input type="range" min="1" max="14" step="1" value={brush} onChange={e=>setBrush(Number(e.target.value))}/></label><button type="button" className="border rounded p-2" onClick={()=>restore(undo.current)} disabled={!ready||busy}>Undo stroke</button><button type="button" className="border rounded p-2" onClick={()=>restore(initial.current)} disabled={!ready||busy}>Reset mask</button></div>
  {!ready&&!error&&<p role="status">Loading working artwork…</p>}
  <canvas ref={view} aria-label="Brush on the foreground mask" className="max-w-full max-h-[540px] w-auto h-auto bg-muted border border-border touch-none cursor-crosshair" onPointerDown={e=>paint(e,true)} onPointerMove={e=>paint(e,false)} onPointerUp={()=>{last.current=null}} onPointerCancel={()=>{last.current=null}}/>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <div className="flex gap-2"><button type="button" disabled={!ready||busy} className="rounded bg-primary text-primary-foreground px-3 py-2" onClick={()=>void apply()}>{busy?'Applying mask…':'Use reviewed mask'}</button><button type="button" className="border rounded p-2" onClick={onClose}>Cancel</button></div>
 </section>
}
