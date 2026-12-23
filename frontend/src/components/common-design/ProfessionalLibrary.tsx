import {useEffect,useState} from 'react'
import {carouselTemplatesApi,creativeCollectionsApi} from '../../api/client'
import {withMediaToken} from '../../api/mediaAccess'
import {summaryFrom,type WireTemplate} from '../../lib/carousel/assetsStore'
import type {TemplateSummary} from '../../lib/carousel/templates'
import ProfessionalCollectionAdmin from './ProfessionalCollectionAdmin'

export const COMMUNICATION_PURPOSES = [
 ['identity_credibility','Identity & Credibility — Who Am I? / Who Are We?'],
 ['pain_points','Customer Pain Points'], ['solution_spotlight','Solution Spotlight'],
 ['education','Educational Content'], ['services_products','Services & Products'],
 ['value_benefits','Value & Benefits'], ['expertise_workmanship','Expertise & Workmanship'],
 ['faq','Frequently Asked Questions'], ['call_to_action','Call to Action'],
] as const
export const purposeLabel=(key:string)=>COMMUNICATION_PURPOSES.find(p=>p[0]===key)?.[1]??key
const field='w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm'
const button='rounded-md border border-border bg-card px-2 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50'

/** Shared discovery for both editors. The API remains reusable by future
 * production workflows; only authorised, published masters are returned. */
export default function ProfessionalLibrary({onUse,preferred,singlePage=false,disabled=false,initialOpen=false}:{
 onUse:(id:number)=>void;preferred?:string;singlePage?:boolean;disabled?:boolean;initialOpen?:boolean
}){
 const [open,setOpen]=useState(initialOpen),[admin,setAdmin]=useState(false),[canManage,setCanManage]=useState(false)
 const [q,setQ]=useState(''),[profession,setProfession]=useState(''),[industry,setIndustry]=useState(''),[purpose,setPurpose]=useState(''),[style,setStyle]=useState(''),[collection,setCollection]=useState('')
 const [items,setItems]=useState<TemplateSummary[]>([]),[offset,setOffset]=useState(0),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0)
 const pageSize=24,key=JSON.stringify([q,profession,industry,purpose,style,collection,preferred,singlePage,revision])
 const [loaded,setLoaded]=useState('')
 useEffect(()=>{if(open){let active=true;creativeCollectionsApi.capabilities().then(r=>{if(active)setCanManage(!!r.data.can_manage)}).catch(()=>{});return()=>{active=false}}},[open])
 useEffect(()=>{setOffset(0);setItems([]);setLoaded(key)},[key])
 useEffect(()=>{
  if(!open||loaded!==key)return
  let active=true;setBusy(true);setError('')
  const timeout=window.setTimeout(()=>{
   carouselTemplatesApi.list({library:'professional',offset,limit:pageSize,q:q.trim()||undefined,profession:profession.trim()||undefined,industry:industry.trim()||undefined,purpose:purpose||undefined,style:style.trim()||undefined,collection:collection.trim()||undefined,prefer:preferred?.slice(0,120),single_page:singlePage})
    .then(({data})=>{if(active){const rows=(data as WireTemplate[]).map(summaryFrom);setItems(old=>offset?[...old,...rows.filter(r=>!old.some(t=>t.id===r.id))]:rows);setMore(rows.length===pageSize)}})
    .catch(()=>{if(active)setError('Professional designs could not be loaded. Try again.')})
    .finally(()=>{if(active)setBusy(false)})
  },180)
  return()=>{active=false;window.clearTimeout(timeout)}
 },[open,loaded,key,offset])
 return <section className="space-y-2 rounded-md border border-border p-2" aria-label="Professional Creative Library">
  <button type="button" className="w-full text-left text-sm font-semibold" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Professional Creative Library {open?'▾':'▸'}</button>
  {open&&<>
   {canManage&&<button type="button" className={button} onClick={()=>setAdmin(true)}>Import Creative Collection / Manage</button>}
   {preferred&&<small className="block text-muted-foreground">Prioritised for {preferred}. Other professions remain available.</small>}
   <input className={field} aria-label="Search professional designs" placeholder="Search designs or tags…" value={q} onChange={e=>setQ(e.target.value)}/>
   <div className="grid grid-cols-2 gap-2">
    <input className={field} aria-label="Profession" placeholder="Profession" value={profession} onChange={e=>setProfession(e.target.value)}/>
    <input className={field} aria-label="Industry" placeholder="Industry" value={industry} onChange={e=>setIndustry(e.target.value)}/>
    <input className={field} aria-label="Creative style" placeholder="Creative style" value={style} onChange={e=>setStyle(e.target.value)}/>
    <input className={field} aria-label="Collection" placeholder="Collection" value={collection} onChange={e=>setCollection(e.target.value)}/>
   </div>
   <select className={field} aria-label="Communication purpose" value={purpose} onChange={e=>setPurpose(e.target.value)}><option value="">All communication purposes</option>{COMMUNICATION_PURPOSES.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
   {(q||profession||industry||purpose||style||collection)&&<button className={button} type="button" onClick={()=>{setQ('');setProfession('');setIndustry('');setPurpose('');setStyle('');setCollection('')}}>Clear filters</button>}
   <div className="grid grid-cols-2 gap-2">{items.map(t=><button type="button" key={t.id} className="overflow-hidden rounded-md border border-border bg-card text-left text-xs hover:border-primary disabled:opacity-50" disabled={disabled} onClick={()=>onUse(t.id)} aria-label={'Use '+t.name}>
    <div className="flex min-h-20 items-center justify-center bg-muted"><img src={withMediaToken(t.professional?.thumbnail_url??'')} alt={t.name} loading="lazy" className="max-h-44 w-full object-contain"/></div>
    <div className="space-y-1 p-2"><strong className="block">{t.name}</strong><span className="block text-muted-foreground">{purposeLabel(t.professional?.primary_purpose??'')}</span><span className="block text-muted-foreground">{t.professional?.collection_name} · {t.slideCount===1?'Post':t.slideCount+' slides'}</span></div>
   </button>)}</div>
   {busy&&<small role="status">Loading professional designs…</small>}
   {error&&<small role="alert">{error} <button className="underline" onClick={()=>setRevision(v=>v+1)}>Retry</button></small>}
   {!busy&&!error&&!items.length&&<small>No published professional designs match these filters.</small>}
   {more&&!busy&&<button type="button" className={button} onClick={()=>setOffset(v=>v+pageSize)}>Load more</button>}
  </>}
  {admin&&<ProfessionalCollectionAdmin onClose={()=>setAdmin(false)} onChanged={()=>setRevision(v=>v+1)}/>}
 </section>
}
