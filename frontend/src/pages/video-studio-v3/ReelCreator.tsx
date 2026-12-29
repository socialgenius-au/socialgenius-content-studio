import VisualJourney from '../../components/common-design/VisualJourney'
import {videoJourney} from '../../components/common-design/visualJourneyModel'
import {summaryVisual} from '../../components/common-design/visualJourneyPreview'
import ResearchReference from '../../components/commercial-intelligence/ResearchReference'
import { useEffect, useRef, useState } from 'react'
import { brandKitsApi, videoStudioDraftsApi } from '../../api/client'
import type { BrandKitSummary } from '../../lib/carousel/brandKit'
import VideoStudioV3 from './VideoStudioV3'
import { creationRequestId, positiveId, readManagedReel, reelApiError, REEL_BRIEF_FIELDS, REEL_PURPOSES, type BrandMode, type ReelMetadata } from './reelMaster'

type ReelSummary = { id:number; name:string; status:string; pathway:string; brand?:string; updated_at:string }
const platforms=['Instagram Reels','Facebook Reels','TikTok','YouTube Shorts','LinkedIn video']
export default function ReelCreator(){
 const params=new URLSearchParams(window.location.search)
 const draftId=positiveId(params.get('draft'))
 const referenceId=positiveId(params.get('reference')),handoffId=positiveId(params.get('handoff'))
 const reference=referenceId!==null&&handoffId!==null
 const key=useRef(creationRequestId(params,()=>crypto.randomUUID()))
 const [calendarOptions,setCalendarOptions]=useState<{id:string;title:string;brand_kit_id:number;date:string}[]>([])
 const [calendarTopic,setCalendarTopic]=useState('')
 const [calendarError,setCalendarError]=useState(false)
 const [kits,setKits]=useState<BrandKitSummary[]>([])
 const [reels,setReels]=useState<ReelSummary[]>([])
 const [meta,setMeta]=useState<ReelMetadata|null>(null)
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [kitId,setKitId]=useState(''),[mode,setMode]=useState<BrandMode>('respect')
 const [brief,setBrief]=useState<Record<string,string>>({topic:'',purpose:REEL_PURPOSES[0],platform:platforms[0]})
 const [aspect,setAspect]=useState('9:16')
 const lock=useRef(false)
 useEffect(()=>{
  let active=true
  if(draftId===null){const url=new URL(window.location.href);url.searchParams.set('request',key.current);window.history.replaceState(null,'',url)}
  const load=async()=>{
   try{
    if(draftId!==null){const {data}=await videoStudioDraftsApi.get(draftId);if(active)setMeta(readManagedReel(data.project_json))}
    else {
     const [brands,drafts]=await Promise.all([brandKitsApi.list(),videoStudioDraftsApi.listReels()])
     if(active){setKits(Array.isArray(brands.data)?brands.data:[]);setReels(Array.isArray(drafts.data)?drafts.data:[])}
     if(!reference){try{const {data}=await videoStudioDraftsApi.reelCalendarOptions();if(active)setCalendarOptions(Array.isArray(data)?data:[])}catch{if(active)setCalendarError(true)}}
    }
   }catch(e){if(active)setError(reelApiError(e,'Could not load Reel Creator.'))}
   finally{if(active)setLoading(false)}
  }
  void load();return()=>{active=false}
 },[draftId])
 const create=async()=>{
  if(lock.current||!positiveId(kitId)||!brief.topic?.trim())return
  lock.current=true;setBusy(true);setError('')
  try{
   const {data}=await videoStudioDraftsApi.openOrCreateReel({pathway:reference?'reference':'independent',request_key:key.current,
    brand_kit_id:Number(kitId),brand_mode:mode,aspect,brief,...(reference?{reference_id:referenceId,handoff_id:handoffId}:calendarTopic?{topic_id:calendarTopic}:{})})
   const id=positiveId(data.id);if(!id)throw Error('Invalid master ID')
   window.location.assign('/reel-creator?draft='+id)
  }catch(e){setError(reelApiError(e,'Could not create the master. Retry the same request.'))}
  finally{setBusy(false);lock.current=false}
 }
 if(loading)return <main className="p-8" role="status">Loading Reel Creator…</main>
 if(draftId!==null){
  if(!meta)return <main className="p-8"><h1 className="text-xl font-semibold">Reel Creator</h1><p role="alert">{error||'Master unavailable.'}</p><a href="/reel-creator">My Reels</a></main>
  return <main className="bg-background text-foreground">
   <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b">
    <strong>Reel Creator</strong><span className="text-sm">Master #{draftId} · {meta.status} · r{meta.revision}</span>
    <span className="text-sm">{meta.brand?.name||String(meta.brief.brandName||'Brand Kit not linked')} · {meta.brandMode}</span>
    <span className="text-sm">{meta.pathway==='calendar'?'Approved Calendar topic':meta.pathway==='reference'?'Reference-led':'Independent'} · {String(meta.brief.platform||'')}</span>
    <details className="ml-auto"><summary className="cursor-pointer">Creative brief &amp; brand snapshot</summary><div className="absolute right-4 z-50 bg-background border rounded-lg shadow-lg p-4 max-w-lg max-h-[65vh] overflow-auto">
     <h2 className="font-semibold">{String(meta.brief.topic||'Reel')}</h2>
     <dl>{Object.entries(meta.brief).filter(([,v])=>v!==''&&v!==null).map(([k,v])=><div className="py-1" key={k}><dt className="font-semibold text-xs">{k}</dt><dd className="whitespace-pre-wrap text-sm">{typeof v==='object'?Object.entries(v).map(([label,value])=>label+': '+value).join('\n'):String(v)}</dd></div>)}</dl>
     {meta.brand&&<><h3 className="font-semibold">Frozen Brand Kit · {meta.brand.updatedAt.slice(0,10)}</h3><div className="flex gap-2 flex-wrap">{Object.entries(meta.brand.kit.colors||{}).filter(([,v])=>typeof v==='string').map(([k,v])=><span title={k} key={k} className="rounded border px-2 py-1 text-xs"><span style={{display:'inline-block',background:String(v),width:14,height:14,verticalAlign:'middle',marginRight:5}}/>{k} {String(v)}</span>)}</div><p className="text-sm">Fonts: {meta.brand.kit.font_roles?.heading||'Default'} / {meta.brand.kit.font_roles?.body||'Default'} · {meta.brand.kit.logos?.length||0} logos</p>{Object.entries(meta.brand.kit.identity||{}).map(([k,v])=><p key={k} className="text-sm"><b>{k}: </b>{v}</p>)}</>}
     {meta.reference&&!meta.reference.allowOriginal&&<p className="text-sm">Original reference footage is not authorised for reuse. Import reviewed replacement assets only.</p>}
    </div></details>
    {meta.topicId&&<a className="text-sm underline" href="/post-creator-v2?strategyTab=calendar" onClick={e=>{if(!confirm('Return to Calendar? Cloud-save any changes you want to retain first.'))e.preventDefault()}}>Return to Content Calendar</a>}
    <a className="text-sm underline" href="/reel-creator" onClick={e=>{if(!confirm('Leave this master? Cloud-save any changes you want to retain first.'))e.preventDefault()}}>My Reels</a>
   </div>
   <VideoStudioV3 key={draftId} managedReelId={draftId} onManagedReel={setMeta}/>
  </main>
 }
 return <main className="max-w-5xl mx-auto p-6 space-y-6">
  <header className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-2xl font-semibold">AI Reel Creator</h1><div className="flex items-center gap-3"><VisualJourney title="Reel Creator" previewFor={(v,i)=>summaryVisual(i===0?'live':'projected',meta?.brief.topic||brief.topic,[meta?.brief.platform||brief.platform,meta?.brief.purpose||brief.purpose,meta?.brand?.name],{colors:meta?.brand?Object.values(meta.brand.kit.colors).filter((c):c is string=>typeof c==='string'):undefined})} steps={videoJourney} active="brief"/><a className="underline" href="/dashboard">Content Studio</a></div></header>
  <div className="grid gap-3 md:grid-cols-3">
   <div className="border rounded-lg p-4"><h2 className="font-semibold">Independent creation</h2><p className="text-sm">Choose a brand and create your own brief below. Plan cinematic footage, transfer a Meta or Gemini prompt, and import the generated video into the editable master.</p></div>
   <a className="border rounded-lg p-4 hover:bg-muted" href="/post-creator-v2?strategyTab=calendar"><h2 className="font-semibold">Strategy-led</h2><p className="text-sm">Open an approved Reel topic in the Content Calendar.</p></a>
   <a className="border rounded-lg p-4 hover:bg-muted" href="/deconstructor-v3"><h2 className="font-semibold">Reference-led</h2><p className="text-sm">Analyse a reference and use the reviewed reconstruction.</p></a>
  </div>
  <a className="inline-flex rounded border border-border px-4 py-3 font-semibold" href="/create-brief?external=reel">Import External AI Creative · cover / static scene artwork</a>
  <section className="border rounded-lg p-5 space-y-4">
   <h2 className="text-lg font-semibold">{reference?'Create master from reviewed reconstruction':'Define your Reel brief'}</h2>
   <ResearchReference onAudience={calendarTopic?undefined:(finding)=>{if(!brief.audience||window.confirm('Replace your draft audience?'))setBrief(v=>({...v,audience:finding.value.slice(0,5000)}))}}/>
   {reference&&<p className="text-sm">Reference #{referenceId} · saved handoff #{handoffId}. Use only licensed or owned source footage and reviewed assets; original footage is excluded unless the saved rights status permits reuse.</p>}
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm">Brand Kit<select className="block w-full border rounded p-2 bg-background" value={kitId} onChange={e=>{setKitId(e.target.value);setCalendarTopic('')}}><option value="">Select Brand Kit</option>{kits.map(k=><option value={k.id} key={k.id}>{k.name}</option>)}</select></label>
    <label className="text-sm">Brand direction<select className="block w-full border rounded p-2 bg-background" value={mode} onChange={e=>setMode(e.target.value as BrandMode)}><option value="respect">Brand Respect</option><option value="inspired">Brand Inspired</option><option value="freedom">Creative Freedom</option></select></label>
    {!reference&&kitId&&<label className="text-sm">Content Calendar (optional)<select className="block w-full border rounded p-2 bg-background" value={calendarTopic} onChange={e=>setCalendarTopic(e.target.value)}><option value="">No calendar association</option>{calendarOptions.filter(o=>Number(o.brand_kit_id)===Number(kitId)).map(o=><option key={o.id} value={o.id}>{o.title} · {o.date}</option>)}</select>{calendarError&&<span>Calendar options unavailable; independent creation remains available.</span>}</label>}
    {!kits.length&&<a className="underline text-sm" href="/brands">Create a Brand Kit first</a>}
    {REEL_BRIEF_FIELDS.map(([field,label])=><label key={field} className="text-sm">{label}{field==='platform'||field==='purpose'?<select className="block w-full border rounded p-2 bg-background" value={brief[field]} onChange={e=>setBrief(v=>({...v,[field]:e.target.value}))}>{(field==='platform'?platforms:REEL_PURPOSES).map(p=><option key={p}>{p}</option>)}</select>:<textarea rows={field==='topic'?1:2} maxLength={5000} className="block w-full border rounded p-2 bg-background" value={brief[field]||''} onChange={e=>setBrief(v=>({...v,[field]:e.target.value}))}/>}</label>)}
    <label className="text-sm">Master format<select className="block w-full border rounded p-2 bg-background" value={aspect} onChange={e=>setAspect(e.target.value)}><option value="9:16">Vertical 9:16</option><option value="1:1">Square</option><option value="16:9">Landscape</option></select></label>
   </div>
   <p className="text-sm">The selected Brand Kit is captured at creation. Creative Freedom does not apply brand styling; other modes retain the snapshot and initial title/background defaults. You can edit styling in the timeline.</p>
   <button className="rounded bg-primary text-primary-foreground px-4 py-2 disabled:opacity-50" disabled={busy||!kitId||!brief.topic?.trim()} onClick={()=>void create()}>{busy?'Opening master…':'Create editable Reel master'}</button>
   {error&&<p role="alert" className="text-destructive">{error}</p>}
  </section>
  <section><h2 className="text-lg font-semibold mb-2">My Reel masters</h2>{!reels.length?<p>No managed Reel masters yet.</p>:<div className="grid gap-2">{reels.map(r=><a key={r.id} className="flex flex-wrap gap-4 border rounded p-3 hover:bg-muted" href={'/reel-creator?draft='+r.id}><strong>{r.name.replace(/^V3 · /,'')}</strong><span>{r.brand||'No Brand Kit'}</span><span className="text-sm ml-auto">{r.pathway} · {r.status} · #{r.id}</span></a>)}</div>}</section>
 </main>
}
