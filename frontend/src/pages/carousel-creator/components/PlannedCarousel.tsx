import VisualJourney from '../../../components/common-design/VisualJourney'
import {carouselJourney} from '../../../components/common-design/visualJourneyModel'
import {summaryVisual} from '../../../components/common-design/visualJourneyPreview'
import {reviewNewComposition} from '../../../lib/carousel/compositionAnalysis'
import {kitTokens} from '../../../lib/carousel/brandKit'
import {themeById} from '../../../lib/carousel/layouts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStrategyRoom, uid } from '../../post-creator-v2/strategyRoom'
import { focusedCreative } from '../../../api/focusedCreative'
import { generateApi } from '../../../api/client'
import { withMediaToken } from '../../../api/mediaAccess'
import type { BrandKitStore } from '../../../lib/carousel/assetsStore'
import type { BrandKit } from '../../../lib/carousel/brandKit'
import type { CarouselServer, ServerCarousel } from '../../../lib/carousel/serverStore'
import ImagePicker, { storedUrlFor } from './ImagePicker'
import { ARTWORK_SOURCES, PRODUCTION_LAYOUTS, assembleCarousel, blankSlide, blankStoryboard, canProduce, coverArtwork, existingProduction, fromProvider, linkCarousel, productionBrief, productionFormat, slideLimit, validStoryboard, type Artwork, type Storyboard, type StorySlide, type ArtworkSource, type ProductionLayout } from '../carouselProduction'

const button='rounded-md border border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-40'
const primary='rounded-md bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40'
const input='w-full rounded border border-border bg-background px-2 py-1.5 text-sm'
const errorText=(e:unknown)=>{const detail=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;return typeof detail==='string'?detail:e instanceof Error?e.message:'The request failed. Your storyboard has not been discarded.'}
type Bucket={used:number;limit:number}
type Quota={openai_configured?:boolean;gemini_configured:boolean;image_enabled:boolean;gemini_quota:Record<string,Bucket>;image_quota:Record<string,Bucket>}
const remaining=(q:Record<string,Bucket>|undefined,k:string)=>q?.[k]?Math.max(0,q[k].limit-q[k].used):0
const sourceProvider=(s:ArtworkSource)=>s==='Pexels'?'pexels':s==='Pixabay'?'pixabay':s==='Unsplash'?'unsplash':undefined
const sourceSearch=(source:string,q:string)=>source==='Pexels'?'https://www.pexels.com/search/'+encodeURIComponent(q)+'/':source==='Pixabay'?'https://pixabay.com/images/search/'+encodeURIComponent(q)+'/':'https://unsplash.com/s/photos/'+encodeURIComponent(q.trim().replace(/\s+/g,'-'))

export function SlideFields({slide,onChange,disabled=false}:{slide:StorySlide;onChange:(patch:Partial<StorySlide>)=>void;disabled?:boolean}) {
  const field=(label:string,k:'purpose'|'headline'|'supporting'|'visual'|'keywords'|'verification'|'cta',max:number,rows=1)=><label className="block text-sm">{label}{rows>1?<textarea className={input} rows={rows} maxLength={max} value={slide[k]} onChange={e=>onChange({[k]:e.target.value})} disabled={disabled}/>:<input className={input} maxLength={max} value={slide[k]} onChange={e=>onChange({[k]:e.target.value})} disabled={disabled}/>}</label>
  return <div className="grid gap-3 md:grid-cols-2">
    {field('Slide purpose','purpose',100)}{field('Headline / hook','headline',160)}
    {field('Supporting text','supporting',300,3)}{field('Visual recommendation','visual',1400,3)}
    <label className="block text-sm">Artwork source<select className={input} disabled={disabled} value={slide.source} onChange={e=>onChange({source:e.target.value as ArtworkSource})}>{ARTWORK_SOURCES.map(x=><option key={x}>{x}</option>)}</select></label>
    {field('Media search keywords','keywords',100)}
    <label className="block text-sm">Layout<select className={input} disabled={disabled} value={slide.layout} onChange={e=>onChange({layout:e.target.value as ProductionLayout})}>{PRODUCTION_LAYOUTS.map(x=><option key={x}>{x}</option>)}</select></label>
    {field('CTA (optional)','cta',100)}
    <div className="md:col-span-2">{field('Research / verification required','verification',1000,2)}</div>
  </div>
}

export function ArtworkPicker({slide,assets,onPick,disabled}:{slide:StorySlide;assets:Artwork[];onPick:(image:Artwork|undefined)=>void;disabled:boolean}) {
  const [show,setShow]=useState(false)
  const [external,setExternal]=useState(''),[creator,setCreator]=useState(''),[licence,setLicence]=useState('')
  const pick=(image:Artwork)=>{onPick({...image,source:image.source||external||undefined,creator:image.creator||creator||undefined,licence:image.licence||licence||undefined});setShow(false)}
  return <div className="space-y-2">
    {slide.artwork&&<div className="flex items-center gap-3"><img className="h-20 w-20 rounded object-contain" src={withMediaToken(slide.artwork.url)} alt={slide.artwork.name}/><div className="min-w-0"><strong className="text-sm">{slide.artwork.name}</strong><p className="text-xs">{slide.artwork.provider} {slide.artwork.creator} {slide.artwork.licence}</p>{slide.artwork.source&&/^https?:\/\//i.test(slide.artwork.source)&&<a className="text-xs underline" href={slide.artwork.source} target="_blank" rel="noreferrer">Source</a>}</div></div>}
    <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={disabled} onClick={()=>setShow(v=>!v)}>{show?'Hide media picker':slide.artwork?'Replace artwork':'Choose artwork / upload'}</button>{slide.artwork&&<button type="button" className={button} disabled={disabled} onClick={()=>onPick(undefined)}>Remove image</button>}
      {assets.length>0&&<select aria-label="Reuse artwork" disabled={disabled} className={button} value="" onChange={e=>{const a=assets.find(x=>String(x.assetId)===e.target.value);if(a)pick(a)}}><option value="">Reuse saved / cover artwork</option>{assets.map(a=><option key={a.assetId} value={a.assetId}>{a.name}</option>)}</select>}
    </div>
    {show&&<div className="rounded border border-border p-3 space-y-3">
      <p className="text-xs text-muted-foreground">Search the shared stock library using the recommended keywords. Unsplash is reference-only in the existing library; open its site and manually upload a licensed image. Stock photos do not depict the actual client's premises unless independently verified.</p>
      <div className="flex flex-wrap gap-2">{['Pexels','Pixabay','Unsplash'].map(s=><a key={s} className={button} href={sourceSearch(s,slide.keywords||slide.headline)} target="_blank" rel="noreferrer">External {s} search</a>)}</div>
      <label className="block text-sm">For manual imports: source URL<input type="url" className={input} value={external} onChange={e=>setExternal(e.target.value)}/></label>
      <label className="block text-sm">Creator / attribution<input className={input} value={creator} onChange={e=>setCreator(e.target.value)}/></label>
      <label className="block text-sm">Licence / permissions<input className={input} value={licence} onChange={e=>setLicence(e.target.value)}/></label>
      <ImagePicker key={slide.source+':'+slide.keywords} initialQuery={slide.keywords||slide.headline} initialProvider={sourceProvider(slide.source)} onPick={pick}/>
    </div>}
  </div>
}

export default function PlannedCarousel({topicId,server,brandStore,onOpen}:{topicId:string;server:CarouselServer;brandStore:BrandKitStore;onOpen:(id:string)=>Promise<void>}) {
  const store=useStrategyRoom(server)
  const entry=store.data.entries.find(e=>e.id===topicId),version=store.data.versions.find(v=>v.version===entry?.version)
  const allowed=!!entry&&canProduce(store.data,entry)&&entry.format==='Carousel'
  const [kit,setKit]=useState<BrandKit|null>(null),[legacy,setLegacy]=useState<ServerCarousel|null>(null)
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[quota,setQuota]=useState<Quota|null>(null)
  const [checked,setChecked]=useState<string[]>([])
  const lock=useRef(false)
  const board=entry?.storyboard
  const brief=useMemo(()=>entry&&version?productionBrief(entry,version,kit):null,[entry,version,kit])
  const limit=slideLimit(entry?.platform??'Instagram')
  const refreshQuota=()=>generateApi.carouselProductionStatus().then(r=>setQuota(r.data as Quota)).catch(()=>setQuota(null))
  useEffect(()=>{void refreshQuota()},[])
  useEffect(()=>{
    if(!store.ready||!allowed||!entry||!version)return
    let alive=true
    const run=async()=>{
      try {
        const existing=await existingProduction(server,entry!)
        if(!alive)return
        if(existing.carousel){
          const id=existing.carousel.id
          store.change(d=>linkCarousel(d,topicId,id,existing.legacy?.id))
          if(!await store.save())throw Error('Existing carousel found, but its calendar link could not be saved. Reload to retry.')
          await onOpen(id);return
        }
        const k=version!.brandKitId?await brandStore.get(version!.brandKitId):null
        if(!alive)return
        setKit(k);setLegacy(existing.legacy);setReady(true)
      }catch(e){if(alive)setMessage(errorText(e))}
    }
    void run()
    return ()=>{alive=false}
    // Load the handoff only on initial entry, not every storyboard edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[store.ready,allowed,topicId,server,brandStore,version?.brandKitId])
  const run=async(task:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await task()}catch(e){setMessage(errorText(e))}finally{lock.current=false;setBusy(false)}}
  const setBoard=(next:Storyboard,approvalChanged=true)=>store.change(d=>({...d,entries:d.entries.map(e=>e.id===topicId?{...e,storyboard:{...next,approved:approvalChanged?false:next.approved}}:e)}))
  const saveBoard=async()=>{if(!await store.save())throw Error('Storyboard not saved. Retry Save storyboard before leaving.')}
  const slidePatch=(id:string,patch:Partial<StorySlide>,artOnly=false)=>{
    const current=store.current.current.entries.find(e=>e.id===topicId)?.storyboard
    if(current)setBoard({...current,slides:current.slides.map(s=>s.id===id?{...s,...patch}:s)},!artOnly)
  }
  const changeSlideOrder=(i:number,to:number)=>{if(!board||to<0||to>=board.slides.length)return;const next=[...board.slides];const [s]=next.splice(i,1);next.splice(to,0,s);setBoard({...board,slides:next})}
  const generate=(provider:"Gemini"|"OpenAI"="Gemini")=>run(async()=>{
    if(!brief)return
    if(board&&!window.confirm('Replace this storyboard with a new '+provider+' suggestion? Your saved carousel projects are not changed.'))return
    const preference=board?.preference??'Free resources first'
    const context=JSON.stringify({...brief,artworkPreference:preference})
    if(context.length>200000)throw Error('The approved brief exceeds Gemini request limits. It has not been truncated; use the manual storyboard with the full brief below.')
    await saveBoard()
    try {
      const proposed=provider==='OpenAI'
        ? await focusedCreative<{proposal:unknown;provenance:unknown}>({task:'carousel',topic_id:topicId,brand_kit_id:kit?.id,max_slides:limit})
        : {proposal:(await generateApi.carouselStoryboard({context,max_slides:limit})).data.storyboard,provenance:undefined}
      setBoard({...fromProvider(proposed.proposal,limit),preference,focusedCreative:proposed.provenance})
      await saveBoard();setMessage('Review and edit the generated storyboard before approving.')
    }finally{await refreshQuota()}
  })
  const selected=board?.slides.filter(s=>checked.includes(s.id))??[]
  const paid=()=>run(async()=>{
    if(!board?.approved||!quota?.image_enabled||!selected.length)return
    const daily=remaining(quota.image_quota,'image_day'),monthly=remaining(quota.image_quota,'image_month')
    if(selected.length>Math.min(daily,monthly))throw Error('Selected artwork requests exceed the remaining allowance.')
    if(selected.some(s=>s.visual.trim().length<3))throw Error('Enter an artwork description for each selected slide.')
    if(!window.confirm('Generate paid artwork for slides '+selected.map(s=>board.slides.indexOf(s)+1).join(', ')+'? '+selected.length+' image requests. Daily remaining '+daily+'; monthly remaining '+monthly+'. Each selected image requires its own USD quote and confirmation. Existing images on these slides will be replaced only on success.'))return
    await saveBoard()
    const f=productionFormat(entry!.platform),aspect=f.width===f.height?'square':f.width>f.height?'landscape':'portrait'
    const errors:string[]=[]
    for(const slide of selected){
      try{const res=await generateApi.carouselArtwork({approved:true,prompt:slide.visual,aspect,topic_id:topicId,brand_kit_id:kit?.id});const a=res.data.asset;slidePatch(slide.id,{source:'Generate AI Artwork',artwork:{assetId:a.id,url:storedUrlFor(a),name:'Generated artwork',provider:'OpenAI'}},true);await saveBoard()}
      catch(e){errors.push('Slide '+(board.slides.indexOf(slide)+1)+': '+errorText(e))}
    }
    setChecked([]);await refreshQuota();setMessage(errors.length?errors.join(' • '):'Selected artwork saved. No other slides were generated.')
  })
  const create=()=>run(async()=>{
    if(!brief||!board?.approved||!validStoryboard(board,limit))throw Error('Approve the complete storyboard before assembly.')
    await saveBoard()
    const latest=store.current.current.entries.find(e=>e.id===topicId)
    if(!latest||!canProduce(store.current.current,latest)||latest.format!=='Carousel')throw Error('The topic is no longer approved.')
    const existing=await existingProduction(server,latest)
    let made=existing.carousel
    if(!made){
      setMessage('Reviewing typography, proportions and contrast locally…')
      const doc=await reviewNewComposition(assembleCarousel(brief,board,legacy),kit?kitTokens(kit.kit,themeById('forest')):undefined)
      try{made=await server.create(doc,{themeId:'forest',activeSlideId:doc.pages[0].id})}
      catch(e){made=(await existingProduction(server,latest)).carousel;if(!made)throw e}
    }
    store.change(d=>linkCarousel(d,topicId,made!.id,legacy?.id))
    await saveBoard();await onOpen(made.id)
  })
  if(store.loading)return <p className="p-5">Loading approved carousel brief…</p>
  if(!allowed||!entry||!version)return <p role="alert" className="p-5">This topic is not an approved, activated Carousel in your account. <a href="/post-creator-v2?strategyTab=calendar">Return to Content Calendar</a>.</p>
  const assets=Array.from(new Map([...coverArtwork(legacy),...(board?.slides.flatMap(s=>s.artwork?[s.artwork]:[])??[])].map(a=>[a.assetId,a])).values())
  return <section className="mx-auto max-w-6xl space-y-4 p-4">
    <header className="rounded-xl bg-card border border-border p-5"><div className="flex justify-end"><VisualJourney title="Planned Carousel" previewFor={(v,i)=>summaryVisual(v.id==='brief'||v.id==='story'&&board?'live':'projected',entry?.title,[kit?.name,...(board?.slides?.slice(0,3).map(s=>s.headline)??[])])} steps={carouselJourney} active={board?.approved?'design':'story'} completed={board?.approved?['story']:[]}/></div><a href="/post-creator-v2?strategyTab=calendar" className="text-sm underline">← Content Calendar / Post Creator</a><h1 className="text-2xl font-bold mt-2">{entry.title}</h1><p className="text-sm">{entry.platform} · Carousel · Strategy v{entry.version} · {kit?.name??version.brand} · Create {entry.createDate} · Publish {entry.publishDate}</p><p className="text-sm">Storyboard → review and approval → editable carousel. Free media first; no automatic paid artwork.</p>{legacy&&<p className="text-sm">Previous cover preserved. <a className="underline" href={'/post-creator-v2?draft='+encodeURIComponent(legacy.id)}>Open previous cover</a>. Its artwork is available for reuse.</p>}</header>
    {message&&<p role="status" className="rounded border border-border p-3">{message}</p>}{store.error&&<p role="alert">{store.error}</p>}
    {!ready?<p>Loading project and saved Brand Kit…</p>:<>
      <details className="rounded border border-border p-3"><summary>Complete approved strategic brief and Brand Kit</summary><pre className="max-h-96 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(brief,null,2)}</pre></details>
      <div className="rounded border border-border p-4 space-y-2"><h2 className="font-semibold">Generate Storyboard</h2><p className="text-sm">{quota?.gemini_configured?'Gemini free-tier · 1 request per storyboard · daily remaining '+remaining(quota.gemini_quota,'gemini_day')+' · monthly remaining '+remaining(quota.gemini_quota,'gemini_month'):'Gemini availability not confirmed. Manual storyboard remains available.'}</p>
        <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||!quota?.gemini_configured||remaining(quota.gemini_quota,'gemini_day')<1||remaining(quota.gemini_quota,'gemini_month')<1} onClick={()=>void generate()}>Generate with Gemini</button><button className={button} disabled={busy||!quota?.openai_configured} onClick={()=>void generate('OpenAI')}>Generate with OpenAI · review quote</button><button className={button} disabled={busy||!!board} onClick={()=>{setBoard(blankStoryboard());void store.save()}}>Create manually</button><button className={button} disabled={busy} onClick={()=>void run(saveBoard)}>Save storyboard ({store.status})</button></div>
      </div>
      {board&&<div className="space-y-4"><div className="rounded border border-border p-4 space-y-3"><h2 className="font-semibold">Review & Edit Storyboard · {board.slides.length} slides</h2>
        {[['Narrative','narrative'],['Knowledge reward','knowledgeReward'],['Creative direction','creativeDirection']].map(([label,key])=><label className="block text-sm" key={key}>{label}<textarea className={input} rows={2} maxLength={2000} disabled={busy} value={board[key as 'narrative'|'knowledgeReward'|'creativeDirection']} onChange={e=>setBoard({...board,[key]:e.target.value})}/></label>)}
        <label className="block text-sm">Artwork preference<select className={input} disabled={busy} value={board.preference} onChange={e=>setBoard({...board,preference:e.target.value as Storyboard['preference']},false)}>{['Free resources first','Intelligent mix','Original AI artwork','Manual selection'].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
        {board.slides.map((slide,i)=><article key={slide.id} className="rounded border border-border bg-card p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Slide {i+1}</h3><div className="flex flex-wrap gap-1"><button className={button} disabled={busy||i===0} onClick={()=>changeSlideOrder(i,i-1)}>Move up</button><button className={button} disabled={busy||i===board.slides.length-1} onClick={()=>changeSlideOrder(i,i+1)}>Move down</button><button className={button} disabled={busy||board.slides.length>=limit} onClick={()=>setBoard({...board,slides:[...board.slides.slice(0,i+1),{...slide,id:uid()},...board.slides.slice(i+1)]})}>Duplicate</button><button className={button} disabled={busy||board.slides.length<=2} onClick={()=>setBoard({...board,slides:board.slides.filter(s=>s.id!==slide.id)})}>Remove</button></div></div>
          <SlideFields slide={slide} onChange={patch=>slidePatch(slide.id,patch)} disabled={busy}/>
          <ArtworkPicker slide={slide} assets={assets} disabled={busy} onPick={artwork=>slidePatch(slide.id,{artwork,...(artwork&&(slide.source==='Text Only'||slide.source==='Native Editable Graphics')?{source:'My Media Library' as const}:{})},true)}/>
          <label className="block text-sm"><input type="checkbox" disabled={busy||!board.approved||!quota?.image_enabled} checked={checked.includes(slide.id)} onChange={e=>setChecked(v=>e.target.checked?[...v,slide.id]:v.filter(id=>id!==slide.id))}/> Select for explicitly approved paid AI artwork</label>
        </article>)}
        <div className="flex flex-wrap gap-2"><button className={button} disabled={busy||board.slides.length>=limit} onClick={()=>setBoard({...board,slides:[...board.slides,blankSlide()]})}>Add slide (max {limit})</button><button className={primary} disabled={busy||board.approved||!validStoryboard(board,limit)} onClick={()=>void run(async()=>{setBoard({...board,approved:true},false);await saveBoard();setMessage('Storyboard approved. Select artwork or proceed without paid imagery.')})}>{board.approved?'Storyboard approved':'Approve Storyboard'}</button></div>
        <div className="rounded border border-border p-3 space-y-2"><h3 className="font-semibold">Paid artwork (optional)</h3><p className="text-sm">{selected.length} selected · {selected.length} proposed requests · daily remaining {remaining(quota?.image_quota,'image_day')} · monthly remaining {remaining(quota?.image_quota,'image_month')}. Each artwork request has a separate quote.</p><button className={button} disabled={busy||!board.approved||!quota?.image_enabled||!selected.length||selected.length>Math.min(remaining(quota?.image_quota,'image_day'),remaining(quota?.image_quota,'image_month'))} onClick={()=>void paid()}>Review & confirm selected paid artwork</button></div>
        <p className="text-xs text-muted-foreground">Research / verification requirements are not verified evidence. Confirm facts and media rights before publication. Slides without artwork remain editable text and native design elements.</p>
        <button className={primary} disabled={busy||!board.approved||!validStoryboard(board,limit)} onClick={()=>void create()}>Create Editable Carousel</button>
      </div>}
    </>}
  </section>
}
