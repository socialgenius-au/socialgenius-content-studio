import DirectorCompose from './DirectorCompose'
import { contrastIssues, visualContrast } from '../directorContrast'
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronLeft, Sparkles } from 'lucide-react'
import { carouselTemplatesApi } from '../../../api/client'
import { withMediaToken } from '../../../api/mediaAccess'
import { createHttpTemplateStore } from '../../../lib/carousel/assetsStore'
import { loadKitFonts } from '../../../lib/carousel/brandKit'
import { ensureCreativeFonts } from '../../../lib/carousel/loadCreativeFonts'
import { resolveColor, resolveFont, type PostDocument } from '../../../lib/postDocument'
import { classifyPublishedDesigns, sameDesign, type DesignRef } from '../artisticStyles'
import { finishDirectorSession, type DirectorSession } from '../directorSession'
import { purposeName } from '../communicationPurposes'
import {
  CREATIVE_CATEGORIES, choiceSource, combinationWarnings, completeCombination, creativeOptions, designKey, extractCreativeResource,
  resolveCombination, resolvedSample, recommendCreativeResource, resourceAvailable, selectCreativeChoice, useCompleteDesign,
  type CreativeCategory, type CreativeResource, type CreativeChoices,
} from '../creativeMix'

const templates=createHttpTemplateStore(carouselTemplatesApi)
async function loadResource(ref:DesignRef):Promise<CreativeResource>{
  // The existing authenticated endpoint validates publication and permissions.
  const t=await templates.get(ref.libraryTemplateId)
  const [current]=classifyPublishedDesigns([t],true)
  if(!current||!sameDesign(ref,current.ref))throw Error('Design no longer available')
  return extractCreativeResource(ref,t.name,t.document,t.professional?.thumbnail_url)
}
function Example({resource,category}:{resource:CreativeResource;category:CreativeCategory}){
  const [failed,setFailed]=useState(false)
  useEffect(()=>setFailed(false),[resource.thumbnail])
  const hero=resource.text.find(t=>t.role==='primary_headline')??resource.text[0]
  const supporting=resource.text.find(t=>['supporting_text','body_text','secondary_headline'].includes(t.role)&&t!==hero)??resource.text.find(t=>t!==hero)
  if(category==='layout')return <div className="sg-aicd-thumbnail">{resource.thumbnail&&!failed?<img src={withMediaToken(resource.thumbnail)} alt={resource.name} loading="lazy" onError={()=>setFailed(true)}/>:<span>Preview original artwork</span>}</div>
  if(category==='fonts')return <div className="sg-aicd-mix-font">
    {[hero,supporting].filter(Boolean).map((t,i)=>{const f=t!.typography;return <div key={i} style={{fontFamily:resolveFont(f.fontFamily),fontWeight:f.fontWeight,fontStyle:f.italic?'italic':'normal',fontSize:i?16:26,lineHeight:Math.min(2,f.lineHeight),letterSpacing:(f.letterSpacing??0)*220}}>
      {i?'Your story starts here':'Make an impression'}<small>{resolveFont(f.fontFamily).split(',')[0].replace(/["']/g,'')} · {f.fontWeight}{f.italic?' italic':''}</small>
    </div>})}
  </div>
  if(category==='background'){
    const surface=resource.background.surface
    const gradient=surface?.kind==='gradient'?surface:Object.values(resource.background.paints).find(p=>typeof p==='object'&&'kind' in p)
    const css=gradient&&typeof gradient==='object'&&'kind' in gradient
      ? (gradient.mode==='radial'||gradient.mode==='mesh'?'radial-gradient(circle, ':'linear-gradient('+gradient.angle+'deg, ')+gradient.stops.map(s=>resolveColor(s.color)+' '+(100*s.offset)+'%').join(', ')+')':undefined
    return <div className="sg-aicd-mix-palette">{css&&<div className="sg-aicd-mix-gradient" style={{background:css}} title="Gradient colour sample"/>}
      <div className="sg-aicd-mix-swatches">{resource.background.colors.slice(0,10).map(c=><span key={c} title={c} style={{background:c}}/>)}</div>
      <small>{resource.background.colors.slice(0,5).join(' · ')}</small>
    </div>
  }
  const seen=new Set<string>()
  const roles=resource.text.filter(t=>{if(seen.has(t.role))return false;seen.add(t.role);return true}).slice(0,6)
  return <div className="sg-aicd-mix-textcolors">{roles.map(t=>{
    const c=resolveColor(t.color),label=t.role.replace(/^primary_cta$/,'call to action').replace(/_/g,' ')
    return <div key={t.key}><span className="sg-aicd-mix-colorchip" style={{background:c}}/><span>{label}</span><strong style={{color:c,background:'#888',borderRadius:3,padding:'2px 5px'}}>Aa</strong><small>{c}</small></div>
  })}</div>
}
const choiceLabel=(resources:CreativeResource[],choices:CreativeChoices,id:CreativeCategory)=>{
  const c=choices[id],r=choiceSource(resources,c)
  return r?(c?.mode==='ai'?'AI · ':'')+r.name:c?.ref?'Source unavailable':c?.mode==='ai'?'AI · needs a new source':'Not selected'
}
interface Props {
  session:DirectorSession
  setSession:Dispatch<SetStateAction<DirectorSession>>
  onPreview:(doc:PostDocument)=>void
  onRefresh:()=>void
  onCreate:(doc:PostDocument)=>Promise<void>
}
export default function CreativeMixMatch({session,setSession,onPreview,onRefresh,onCreate}:Props){
  const [category,setCategory]=useState<CreativeCategory>('layout')
  const [hover,setHover]=useState<CreativeResource|null>(null)
  const [retry,setRetry]=useState(0)
  const refsKey=JSON.stringify(session.shortlistedDesignRefs)
  const [loaded,setLoaded]=useState<{key:string;resources:CreativeResource[];failed:DesignRef[]}|null>(null)
  const [previewBusy,setPreviewBusy]=useState(false)
  const [previewMessage,setPreviewMessage]=useState('')
  const [fontLoadWarning,setFontLoadWarning]=useState('')
  const alive=useRef(true), latest=useRef(session)
  latest.current=session
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  useEffect(()=>{
    let active=true
    const kit=session.context.kit
    setFontLoadWarning('')
    if(kit?.kit.fonts.length)void loadKitFonts(kit.kit,withMediaToken).then(families=>{
      if(active&&kit.kit.fonts.some(f=>!families.includes(f.family)))setFontLoadWarning('Some Brand Kit fonts could not be loaded. Their previews may use fallbacks.')
    })
    return()=>{active=false}
  },[session.context.kit])
  useEffect(()=>{
    let active=true
    const refs=session.shortlistedDesignRefs
    setLoaded(null);setHover(null)
    async function load(){
      const resources:CreativeResource[]=[],failed:DesignRef[]=[]
      for(let i=0;i<refs.length&&active;i+=4){
        const batch=refs.slice(i,i+4)
        const results=await Promise.allSettled(batch.map(loadResource))
        results.forEach((r,j)=>r.status==='fulfilled'?resources.push(r.value):failed.push(batch[j]))
      }
      if(active)setLoaded({key:refsKey,resources,failed})
    }
    void load()
    return()=>{active=false}
  },[refsKey,retry])
  const resources=useMemo(()=>loaded?.key===refsKey?loaded.resources:[],[loaded,refsKey])
  const loading=loaded?.key!==refsKey
  const choices=session.creativeChoices
  const options=useMemo(()=>creativeOptions(resources,category,choices[category]),[resources,category,choices])
  const resolved=useMemo(()=>session.stage==='complete'?choices:resolveCombination(choices,resources,session.context),[choices,resources,session.context,session.stage])
  const ready=completeCombination(resolved,resources)
  const warnings=useMemo(()=>combinationWarnings(resolved,resources,session.context),[resolved,resources,session.context])
  const sample=useMemo(()=>ready?resolvedSample(resolved,resources,session.context,session.contrastApproved):null,[ready,resolved,resources,session.context,session.contrastApproved])
  const update=(apply:(previous:CreativeChoices)=>CreativeChoices)=>setSession(previous=>({...previous,creativeChoices:apply(previous.creativeChoices),contrastApproved:false}))
  const allowed=(r:CreativeResource)=>latest.current.shortlistedDesignRefs.some(ref=>sameDesign(ref,r.ref))
  const select=(r:CreativeResource)=>{if(allowed(r))update(prev=>selectCreativeChoice(prev,category,r))}
  const recommend=()=>update(prev=>{
    const chosen=recommendCreativeResource(category,resources.filter(allowed),prev,session.context)
    return chosen?selectCreativeChoice(prev,category,chosen,'ai'):prev
  })
  async function openPreview(original?:CreativeResource){
    if(previewBusy)return
    setPreviewBusy(true);setPreviewMessage('')
    const snapshot=JSON.stringify(latest.current.creativeChoices)
    try{
      let document:PostDocument
      let notes:string[]=[]
      if(original){
        const fresh=await loadResource(original.ref)
        if(!allowed(fresh))throw Error('Source is no longer shortlisted')
        document=fresh.document
      }else{
        const refs=Object.values(resolved).flatMap(c=>c?.ref?[c.ref]:[])
        const unique=[...new Map(refs.map(ref=>[designKey(ref),ref])).values()]
        const fresh=await Promise.all(unique.map(loadResource))
        if(fresh.some(r=>!allowed(r))||snapshot!==JSON.stringify(latest.current.creativeChoices))throw Error('Selection changed; preview again')
        const result=resolvedSample(resolved,fresh,session.context,session.contrastApproved)
        if(!result)throw Error('The combination cannot be rendered safely')
        const visual=await visualContrast(result.document,!!session.contrastApproved||resolved.fontColors?.mode==='ai')
        document=visual.document;notes=[...result.notes,...visual.notes]
      }
      // Use the existing font loading capability before the existing live preview.
      try{await ensureCreativeFonts(document.pages)}catch{notes.push('A bundled font could not be loaded; the preview may fall back.')}
      if(alive.current&&(latest.current.stage==='mix'||latest.current.stage==='complete')&&(original?allowed(original):snapshot===JSON.stringify(latest.current.creativeChoices)&&Object.values(resolved).every(c=>c?.ref&&latest.current.shortlistedDesignRefs.some(ref=>sameDesign(ref,c.ref!))))){
        setPreviewMessage(notes.join(' '));onPreview(document)
      }
    }catch{
      if(alive.current)setPreviewMessage('Preview unavailable. Refresh the published sources or check the selected combination.')
    }finally{if(alive.current)setPreviewBusy(false)}
  }
  const complete=()=>{
    if(!ready||loading)return
    setSession(prev=>finishDirectorSession(prev,resources.filter(allowed)))
  }
  const back=()=>setSession(prev=>({...prev,stage:session.stage==='complete'?'mix':'purpose'}))
  const summary=<div className="sg-aicd-selection-summary"><strong>{session.selectedStyles.join(' · ')}</strong><span> · {session.selectedPurpose?purposeName(session.selectedPurpose):''}</span><span> · {session.shortlistedDesignRefs.length} shortlisted designs</span></div>
  if(session.stage==='complete'&&ready)return <div>{summary}
    <div className="sg-aicd-mix-summary">{CREATIVE_CATEGORIES.map(c=><div key={c.id}><strong>{c.label}</strong><span>{choiceLabel(resources,resolved,c.id)}</span></div>)}</div>
    <DirectorCompose session={session} back={back} saveDraft={draft=>setSession(prev=>({...prev,...draft}))} loadResource={async ref=>{const r=await loadResource(ref);if(!allowed(r))throw Error('Source no longer available');return r}} onPreview={onPreview} onCreate={onCreate}/>
  </div>
  return <div className="sg-aicd-mix">
    <div className="sg-aicd-intro"><div><h3>Create your own creative combination</h3><p>Choose any characteristics you want. AI recommends the remaining choices.</p></div>
      <button type="button" disabled={loading||!resources.length} onClick={()=>update(prev=>resolveCombination(prev,resources.filter(allowed),session.context))}><Sparkles size={17}/> Let AI recommend combination</button></div>
    {summary}
    <div className="sg-aicd-mix-summary" role="group" aria-label="Four creative categories">{CREATIVE_CATEGORIES.map(c=><button type="button" key={c.id} aria-pressed={c.id===category} onClick={()=>{setCategory(c.id);setHover(null)}}><strong>{c.label}</strong><span>{choiceLabel(resources,resolved,c.id)}</span>{resolved[c.id]?.ref&&<Check size={16}/>}</button>)}</div>
    {loading?<p role="status">Loading shortlisted native editable designs…</p>:!session.shortlistedDesignRefs.length?<p role="status">No shortlisted sources are available. Go Back to choose another purpose or explore alternatives.</p>:<>
      {!!loaded?.failed.length&&<div role="status"><p>{loaded.failed.length} shortlisted source(s) could not be opened. Their unavailable resources are not selectable. Your other choices are retained.</p><button type="button" onClick={()=>{onRefresh();setRetry(n=>n+1)}}>Refresh sources</button></div>}
      <div className="sg-aicd-result-heading"><h3>{CREATIVE_CATEGORIES.find(c=>c.id===category)?.label}</h3><button type="button" disabled={!options.length} onClick={recommend}><Sparkles size={16}/> Let AI decide</button></div>
      {hover&&<p role="status" className="sg-aicd-mix-hover">Previewing {hover.name} · click to confirm</p>}
      {!options.length&&<p>No reusable resource is available for this category in the current shortlist.</p>}
      <div className="sg-aicd-design-grid sg-aicd-mix-grid">{options.map(({resource:r,count})=>{
        const isSelected=choices[category]?.ref&&sameDesign(choices[category]!.ref!,r.ref)
        return <div className="sg-aicd-mix-option" key={designKey(r.ref)}>
          <button type="button" className="sg-aicd-design" aria-pressed={!!isSelected} onMouseEnter={()=>setHover(r)} onMouseLeave={()=>setHover(null)} onFocus={()=>setHover(r)} onBlur={()=>setHover(null)} onClick={()=>{select(r);setHover(null)}}>
            <Example resource={r} category={category}/><strong>{r.name}</strong><small>{isSelected?'Selected'+(choices[category]?.mode==='ai'?' · AI recommendation':''):count>1?count+' designs share this resource':'Select this option'}</small></button>
          {category==='layout'&&<div className="sg-aicd-mix-option-actions"><button type="button" disabled={previewBusy} onClick={()=>void openPreview(r)}>Preview original</button>
            <button type="button" disabled={!CREATIVE_CATEGORIES.every(c=>resourceAvailable(r,c.id))} onClick={()=>{if(allowed(r))update(prev=>useCompleteDesign(prev,r))}}>Use all four from this design</button></div>}
        </div>
      })}</div>
    </>}
    {fontLoadWarning&&<p role="status">{fontLoadWarning}</p>}
    {warnings.map(w=><p key={w} role="status">{w}</p>)}
    {ready&&!sample&&<p role="status">A safe combined sample is unavailable. Choose another creative combination before creating your post.</p>}
    {sample&&resolved.fontColors?.mode==='manual'&&contrastIssues(sample.document).length>0&&!session.contrastApproved&&<div role="status"><p>Some selected text colours may be difficult to read. Keep your choice or approve a targeted contrast treatment without changing your source selections.</p><button type="button" onClick={()=>setSession(prev=>({...prev,contrastApproved:true}))}>Approve contrast correction</button></div>}
    {session.contrastApproved&&<p>Contrast correction approved. <button type="button" onClick={()=>setSession(prev=>({...prev,contrastApproved:false}))}>Keep original colours instead</button></p>}
    {sample?.notes.map(n=><p key={n}>{n}</p>)}
    {previewMessage&&<p role="status">{previewMessage}</p>}
    <footer className="sg-aicd-footer"><button type="button" onClick={back}><ChevronLeft size={16}/> Back</button>
      <button type="button" disabled={!ready||!sample||previewBusy||loading} onClick={()=>void openPreview()}>Preview combined sample</button>
      <button type="button" className="sg-aicd-primary" disabled={!ready||!sample||loading||previewBusy} onClick={complete}>Continue</button></footer>
  </div>
}
