import {useEffect,useRef,useState} from 'react'
import {focusedCreative} from '../../../api/focusedCreative'
import {generateApi} from '../../../api/client'
import type {PostDocument} from '../../../lib/postDocument'
import type {BrandKit} from '../../../lib/carousel/brandKit'
import {touch} from '../../../lib/carousel/ops'
import {replaceProductionPage,slideLimit,ARTWORK_SOURCES,PRODUCTION_LAYOUTS, type Storyboard,type StorySlide,type ProductionBrief} from '../carouselProduction'
import {ArtworkPicker,SlideFields} from './PlannedCarousel'
import {storedUrlFor} from './ImagePicker'
const btn='rounded-md border border-border bg-card px-3 py-2 text-sm disabled:opacity-40'
type Status={openai_configured?:boolean;gemini_configured:boolean;image_enabled:boolean;gemini_quota:Record<string,{used:number;limit:number}>;image_quota:Record<string,{used:number;limit:number}>}
const left=(q:Status['image_quota']|undefined,k:string)=>q?.[k]?Math.max(0,q[k].limit-q[k].used):0
export default function ReviseStoryboardSlide({doc,pageId,kit,onApply,onClose}:{doc:PostDocument;pageId:string;kit:BrandKit|null;onApply:(doc:PostDocument)=>void;onClose:()=>void}) {
  const story=doc.context.workflow?.storyboard as Storyboard|undefined
  const brief=doc.context.workflow?.approvedBrief as ProductionBrief|undefined
  const original=story?.slides.find(s=>s.id===pageId)
  const [draft,setDraft]=useState<StorySlide|null>(original??null)
  const [quota,setQuota]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const lock=useRef(false)
  const refresh=()=>generateApi.carouselProductionStatus().then(r=>setQuota(r.data)).catch(()=>setQuota(null))
  useEffect(()=>{void refresh()},[])
  if(!draft||!story||!brief)return <div className="p-3"><p>Slide is not linked to an approved storyboard. Edit it using the existing canvas controls.</p><button className={btn} onClick={onClose}>Close</button></div>
  const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn()}catch(e){const d=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;setError(typeof d==='string'?d:e instanceof Error?e.message:'Request failed; existing slide unchanged.')}finally{await refresh();lock.current=false;setBusy(false)}}
  const regenerate=(provider:"Gemini"|"OpenAI"="Gemini")=>run(async()=>{
    const context=JSON.stringify({brief,storyboard:story,selectedSlide:draft})
    if(context.length>200000)throw Error('Full brief exceeds Gemini request limit. Nothing was truncated; revise manually.')
    const s=(provider==='OpenAI'
      ?(await focusedCreative<{proposal:StorySlide}>({task:'carousel_slide',project_id:doc.id,slide_id:pageId,brand_kit_id:kit?.id,max_slides:slideLimit(brief.topic.platform)})).proposal
      :(await generateApi.carouselStoryboard({context,max_slides:slideLimit(brief.topic.platform),selected_slide:story.slides.findIndex(s=>s.id===pageId)+1})).data.storyboard) as StorySlide
    if(!s||!['purpose','headline','supporting','visual','keywords','verification','cta'].every(k=>typeof (s as unknown as Record<string,unknown>)[k]==='string')||!s.headline.trim()||!ARTWORK_SOURCES.includes(s.source)||!PRODUCTION_LAYOUTS.includes(s.layout))throw Error('Invalid AI suggestion. Existing slide unchanged.')
    setDraft({...s,id:pageId,artwork:draft.artwork})
  })
  const generateArt=()=>run(async()=>{
    if(!quota?.image_enabled||!left(quota.image_quota,'image_day')||!left(quota.image_quota,'image_month'))throw Error('No image allowance remains.')
    if(draft.visual.trim().length<3)throw Error('Enter a visual description.')
    if(!window.confirm('Generate one paid image for the selected slide only? Existing slide stays unchanged until you apply. Remaining today '+left(quota.image_quota,'image_day')+', monthly '+left(quota.image_quota,'image_month')+'. A separate USD quote will be shown.'))return
    const a=(await generateApi.carouselArtwork({approved:true,prompt:draft.visual,brand_kit_id:kit?.id,topic_id:brief.topic.id,aspect:doc.format.width===doc.format.height?'square':doc.format.width>doc.format.height?'landscape':'portrait'})).data.asset
    setDraft({...draft,source:'Generate AI Artwork',artwork:{assetId:a.id,url:storedUrlFor(a),name:'Generated artwork',provider:'OpenAI'}})
  })
  const apply=()=>{
    if(!draft.headline.trim()||!draft.purpose.trim())return
    if(!window.confirm('Rebuild only this selected slide from the revised storyboard? Manual changes to this slide may be replaced. Other slides, ordering and project identity are unchanged. Undo is available.'))return
    const changed=replaceProductionPage(doc,draft,kit)
    onApply(touch({...changed,context:{...changed.context,workflow:{...changed.context.workflow,storyboard:{...story,slides:story.slides.map(s=>s.id===pageId?draft:s)}}}}))
    onClose()
  }
  return <section className="rounded border border-border bg-card p-4 space-y-3"><h2 className="font-semibold">Revise selected storyboard slide · {doc.pages.findIndex(p=>p.id===pageId)+1}</h2><p className="text-xs">Changes are suggestions until you explicitly apply them. Other slides stay intact. Gemini uses one free-tier request.</p>{error&&<p role="alert">{error}</p>}
    <div className="flex gap-2"><button className={btn} disabled={busy||!quota?.gemini_configured||!left(quota.gemini_quota,'gemini_day')||!left(quota.gemini_quota,'gemini_month')} onClick={()=>void regenerate()}>Regenerate with Gemini</button><button className={btn} disabled={busy||!quota?.openai_configured} onClick={()=>void regenerate('OpenAI')}>Revise with OpenAI · review quote</button><button className={btn} disabled={busy} onClick={onClose}>Cancel</button></div>
    <SlideFields slide={draft} disabled={busy} onChange={patch=>setDraft({...draft,...patch})}/>
    <ArtworkPicker slide={draft} disabled={busy} assets={story.slides.flatMap(s=>s.artwork?[s.artwork]:[])} onPick={artwork=>setDraft({...draft,artwork,source:artwork?'My Media Library':draft.source})}/>
    <button className={btn} disabled={busy||!quota?.image_enabled||!left(quota.image_quota,'image_day')||!left(quota.image_quota,'image_month')} onClick={()=>void generateArt()}>Review paid image regeneration</button>
    <button className={btn} disabled={busy||!draft.headline.trim()||!draft.purpose.trim()} onClick={apply}>Apply to selected slide only</button>
  </section>
}
