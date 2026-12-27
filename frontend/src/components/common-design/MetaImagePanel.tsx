import { useEffect, useState } from 'react'
import api from '../../api/client'

type Target='post'|'carousel'
type Generated={data_url:string;width:number;height:number}
type ProviderCheck={ok:boolean;message:string}
type Status={enabled:boolean;remaining:number;model:string;pilot:boolean;provider?:ProviderCheck}
type Props={target:Target;prompt:string;format:string;share:boolean;busy:boolean;referenceCount:number;loadReferences:()=>Promise<string[]>;run:(fn:()=>Promise<void>,key:string)=>Promise<void>;onImport:(files:File[])=>Promise<void>}
const button='sg-external-action rounded border border-border px-4 py-2 text-sm font-medium'
const primary='sg-external-action sg-external-primary rounded border px-4 py-2 text-sm font-semibold'
export const slidePrompt=(brief:string,copy:string,index:number,total:number,anchor:boolean,count:number)=>
 [brief,'API output: deliver finished raster artwork only, not JSON, captions or mockups. Do not add unsupported copy.',
  total>1?`CAROUSEL: Create only slide ${index+1} of ${total}, not a collage. Render exactly the following slide-specific copy instead of the general brief headline, supporting copy and CTA.\n${copy}\n`+(anchor?'Use @Image1 as the approved cover design-system reference. Preserve its visual identity, logo positioning, typography, palette, margins and graphic language, but create imagery appropriate to this slide. Do not copy the cover text.':'Establish the visual identity for the whole carousel. Make an elegant cover with a compelling visual and visual hierarchy.'):'',
  count===4?'Return four genuinely distinct commercial design alternatives with the same approved copy.':'Return one finished design.'].filter(Boolean).join('\n\n')

export default function MetaImagePanel({target,prompt,format,share,busy,referenceCount,loadReferences,run,onImport}:Props){
 const [status,setStatus]=useState<Status|null>(null),[statusError,setStatusError]=useState(false)
 const [checking,setChecking]=useState(false),[providerCheck,setProviderCheck]=useState<ProviderCheck|null>(null)
 const [count,setCount]=useState<1|4>(1),[plan,setPlan]=useState(['','','','',''])
 const [images,setImages]=useState<Generated[]>([]),[approved,setApproved]=useState(0),[imported,setImported]=useState(false)
 useEffect(()=>{let live=true;api.get<Status>('/generate/meta-images/status').then(r=>{if(live)setStatus(r.data)}).catch(()=>{if(live)setStatusError(true)});return()=>{live=false}},[])
 const carousel=target==='carousel',next=images.length
 const ready=!!status?.enabled&&share&&!!prompt.trim()&&!busy&&!checking&&providerCheck?.ok!==false&&!imported&&referenceCount<=(carousel?2:3)&&
   (carousel?plan.every(s=>s.trim().length>0)&&approved===next&&next<plan.length:!images.length)&&
   (status?.remaining??0)>=(carousel?1:count)
 const refresh=async()=>{try{setStatus((await api.get<Status>('/generate/meta-images/status')).data)}catch{setStatus(null);setStatusError(true)}}
 const checkAccess=async()=>{
   if(checking||busy)return
   setChecking(true);setProviderCheck(null)
   try{
    const {data}=await api.get<Status>('/generate/meta-images/status',{params:{verify:true},timeout:25000})
    setStatus(data)
    setProviderCheck(data.provider??{ok:false,message:'Meta access could not be verified. Check the API deployment and pilot configuration.'})
   }catch{setProviderCheck({ok:false,message:'Could not complete the Meta access check. No image generation was attempted.'})}
   finally{setChecking(false)}
 }
 const generate=()=>run(async()=>{
   if(!ready)throw Error('Review the prompt and remaining pilot allowance first.')
   const refs=await loadReferences()
   if(carousel&&next>0)refs.unshift(images[0].data_url)
   const instruction=slidePrompt(prompt,carousel?plan[next]:'',carousel?next:0,carousel?plan.length:1,carousel&&next>0,carousel?1:count)
   const refNote=refs.length?'\nUse the supplied images only as authorised references. '+(carousel&&next>0?'@Image1 is the approved cover; subsequent images are the selected brand assets.':'The attached images are the selected approved brand assets; preserve the supplied original logo.'):'\nNo reference image is supplied; do not invent a logo.'
   try{
    const response=await api.post<{images:Generated[]}>('/generate/meta-images/generate',{request_id:crypto.randomUUID(),target,prompt:instruction+refNote,size:format,count:carousel?1:count,references:refs,approved:true},{timeout:180000})
    setImages(v=>[...v,...response.data.images])
   }finally{await refresh()}
 },'meta')
 const useImages=()=>run(async()=>{
   const files=await Promise.all(images.map(async(img,i)=>new File([await (await fetch(img.data_url)).blob()],(carousel?'meta-slide-':'meta-alternative-')+String(i+1).padStart(2,'0')+'.png',{type:'image/png'})))
   await onImport(files);setImported(true)
 },'meta')
 return <div className="rounded-xl border border-border p-4 space-y-3">
  <h3 className="font-semibold text-lg">Generate with Meta AI</h3>
  <p className="text-sm">Official Muse Image API · {carousel?'Create an approved cover, then each slide using the same cover as reference.':'Generate finished commercial artwork, then choose your preferred creative.'}</p>
  <p className="text-xs text-muted-foreground">Output is raster artwork, not native editable layers. Review spelling, branding and product details before saving. Existing intelligent import can reconstruct selected components where feasible.</p>
  {statusError?<p role="status">Meta status unavailable. You can still transfer manually.</p>:!status?<p>Checking Meta access…</p>:!status.enabled?<p role="status">Meta API pilot is disabled for this account. An administrator must configure approved access and a finite image allowance. Manual transfer remains available.</p>:<>
   <p className="text-sm">Pilot allowance remaining: <strong>{status.remaining}</strong> images. Every attempted image reserves allowance; failures are not automatically retried.</p>
   <button type="button" className={button} disabled={checking||busy} onClick={()=>void checkAccess()}>{checking?'Checking Meta API…':'Check Meta API access (no image generation)'}</button>
   {providerCheck&&<p className="text-sm" role={providerCheck.ok?'status':'alert'}>{providerCheck.message}</p>}
   {!prompt.trim()?<p className="text-sm">Generate the full creative prompt first.</p>:!share?<p className="text-sm">Review your creative prompt, select Complete creative and approve external sharing to continue.</p>:null}
   {status.remaining<(carousel?1:count)&&<p className="text-sm">Insufficient pilot allowance for this selection.</p>}
   {referenceCount>(carousel?2:3)&&<p role="alert">Select at most {carousel?2:3} approved brand images for this pilot.</p>}
   {carousel?<div className="space-y-3">
    <label className="grid gap-1 text-sm">Number of slides<select className={button} disabled={!!images.length||busy} value={plan.length} onChange={e=>setPlan(v=>Array.from({length:Number(e.target.value)},(_,i)=>v[i]??''))}>{[2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
    {plan.map((s,i)=><label className="grid gap-1 text-sm" key={i}>Slide {i+1}{i===0?' · cover':i===plan.length-1?' · conclusion / CTA':''}<textarea className="rounded border border-border bg-background p-2" rows={2} maxLength={1000} disabled={i<next||imported||busy} value={s} onChange={e=>setPlan(v=>v.map((old,j)=>j===i?e.target.value:old))} placeholder="Exact headline and supporting text for this slide"/></label>)}
   </div>:<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{([1,4] as const).map(n=><button key={n} className='sg-external-choice rounded-xl border p-5 text-left' aria-pressed={count===n} disabled={!!images.length||busy} onClick={()=>setCount(n)}><strong className="block text-lg">{n===1?'One creative':'Four creative alternatives'}</strong><span className="text-sm">{n===1?'Single finished design':'Compare four different design directions'}</span></button>)}</div>}
   <button className={primary} disabled={!ready} onClick={()=>void generate()}>{busy?'Working…':carousel?next===0?'Generate cover':`Generate slide ${next+1} of ${plan.length}`:`Generate ${count===1?'one creative':'four alternatives'}`}</button>
   {!!images.length&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{images.map((img,i)=><div key={i} className="rounded border border-border p-2 space-y-2"><img src={img.data_url} alt={(carousel?'Slide ':'Creative ')+(i+1)} className="w-full max-h-[500px] object-contain"/><p className="text-sm">{carousel?'Slide ':'Alternative '}{i+1} · {img.width} × {img.height}{carousel&&i<approved?' · approved':''}</p>{carousel&&i===approved&&<><button className={primary} disabled={busy||imported} onClick={()=>setApproved(i+1)}>Approve {i===0?'cover':'slide '+(i+1)}</button><button className={button} disabled={busy||imported} onClick={()=>setImages(v=>v.slice(0,i))}>Discard and revise brief</button></>}</div>)}</div>}
   {!!images.length&&(!carousel||approved===plan.length)&&<button className={primary} disabled={busy||imported} onClick={()=>void useImages()}>{imported?'Loaded into import review':carousel?'Review all approved slides in Content Studio':'Review alternatives in Content Studio'}</button>}
   {!!images.length&&!imported&&<button className={button} disabled={busy} onClick={()=>{if(window.confirm('Discard these temporary results? Reserved image attempts will not be refunded.')){setImages([]);setApproved(0)}}}>Discard temporary results</button>}
  </>}
 </div>
}
