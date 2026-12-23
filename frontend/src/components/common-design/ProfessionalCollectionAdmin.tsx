import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {creativeCollectionsApi} from '../../api/client'
import {withMediaToken} from '../../api/mediaAccess'
import {validatePostDocument,type PostDocument} from '../../lib/postDocument'
import {exportSlide} from '../../lib/carousel/exporter'
import {browserBackend} from '../../lib/carousel/browserBackend'
import type {ProfessionalMetadata} from '../../lib/carousel/templates'
import {BrandTokensContext} from '../../lib/carousel/brandContext'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import {COMMUNICATION_PURPOSES,purposeLabel} from './ProfessionalLibrary'

type Entry={id:string;name:string;description:string;thumbnail?:string|null;classification:{primary_purpose:string;creative_style:string}}
type Version={version:number;status:string}
type FontIssue={key:string;family:string;weight:number;style:string;templates:string[];choices:string[]}
type Check={
 manifest:{collection_id:string;name:string;version:number;industry:string;professions:string[];templates:Entry[]}
 documents:Record<string,unknown>;asset_previews:Record<string,string>;missing_fonts:FontIssue[]
 asset_count:number;template_count:number;missing_thumbnails:string[];package_digest:string
 existing_versions:Version[];duplicate_version:boolean;name_conflicts:string[]
}
type ManagedTemplate={id:number;name:string;description:string;professional:ProfessionalMetadata;slide_count:number}
type Collection={id:number;collection_id:string;version:number;name:string;description:string;industry:string;professions:string[];status:string;asset_count:number;template_count:number;templates:ManagedTemplate[]}
type Preview={url:string;blob:Blob}
const input='w-full rounded-md border border-border bg-background p-2 text-sm'
const btn='rounded-md border border-border bg-card px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50'
const primary='rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50'
function messageOf(e:unknown){
 const detail=(e as {response?:{data?:{detail?:any}}})?.response?.data?.detail
 if(typeof detail==='string')return detail
 if(Array.isArray(detail?.errors))return detail.errors.join('; ')
 if(Array.isArray(detail))return detail.map(x=>x.msg??String(x)).join('; ')
 return e instanceof Error?e.message:'Collection operation failed.'
}
const comma=(s:string)=>s.split(',').map(v=>v.trim()).filter(Boolean)
function ClassificationEditor({collection,onDone}:{collection:Collection;onDone:()=>void}){
 const [id,setId]=useState(collection.templates[0]?.id??0)
 const template=collection.templates.find(t=>t.id===id)
 const [p,setP]=useState<ProfessionalMetadata|undefined>(template?.professional)
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 useEffect(()=>{setP(template?.professional)},[template])
 if(!p||!template)return null
 const field=(key:'industry'|'creative_style'|'layout_family'|'artistic_finish'|'typography_treatment'|'image_placement_mode',label:string)=><label className="space-y-1 text-xs">{label}<input className={input} value={p[key]} onChange={e=>setP({...p,[key]:e.target.value})}/></label>
 return <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">Edit design classifications</summary>
  <select className={input} aria-label="Design to classify" value={id} onChange={e=>setId(Number(e.target.value))}>{collection.templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
  <label className="block text-xs">Primary communication purpose<select className={input} value={p.primary_purpose} onChange={e=>setP({...p,primary_purpose:e.target.value,supporting_purposes:p.supporting_purposes.filter(x=>x!==e.target.value)})}>{COMMUNICATION_PURPOSES.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <fieldset className="grid gap-1 text-xs"><legend>Supporting purposes</legend>{COMMUNICATION_PURPOSES.filter(([k])=>k!==p.primary_purpose).map(([k,v])=><label key={k}><input type="checkbox" checked={p.supporting_purposes.includes(k)} onChange={e=>setP({...p,supporting_purposes:e.target.checked?[...p.supporting_purposes,k]:p.supporting_purposes.filter(x=>x!==k)})}/> {v}</label>)}</fieldset>
  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
    {field('industry','Industry')}{field('creative_style','Creative style')}{field('layout_family','Layout family')}{field('artistic_finish','Artistic finish')}{field('typography_treatment','Typography treatment')}{field('image_placement_mode','Image placement')}
    <label className="text-xs">Professions (comma separated)<input className={input} value={p.professions.join(',')} onChange={e=>setP({...p,professions:e.target.value.split(',')})}/></label>
    <label className="text-xs">Tags (comma separated)<input className={input} value={p.tags.join(',')} onChange={e=>setP({...p,tags:e.target.value.split(',')})}/></label>
  </div>
  {error&&<p role="alert" className="text-destructive text-xs">{error}</p>}
  <button type="button" className={btn} disabled={busy} onClick={async()=>{
   if(!window.confirm('Save these classifications without changing the editable master?'))return
   setBusy(true);setError('')
   try{
    const {primary_purpose,supporting_purposes,industry,professions,creative_style,layout_family,artistic_finish,typography_treatment,image_placement_mode,tags,creative_fingerprint}=p
    await creativeCollectionsApi.edit(collection.id,{template_id:p.template_id,classification:{primary_purpose,supporting_purposes,industry,professions:professions.map(x=>x.trim()).filter(Boolean),creative_style,layout_family,artistic_finish,typography_treatment,image_placement_mode,tags:tags.map(x=>x.trim()).filter(Boolean),creative_fingerprint}})
    onDone()
   }catch(e){setError(messageOf(e))}finally{setBusy(false)}
  }}>Save classifications</button>
 </details>
}
function CollectionCard({c,onDone,onPreview}:{c:Collection;onDone:()=>void;onPreview:(id:number,t:ManagedTemplate)=>void}){
 const [name,setName]=useState(c.name),[description,setDescription]=useState(c.description),[industry,setIndustry]=useState(c.industry),[professions,setProfessions]=useState(c.professions.join(', '))
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const act=async(fn:()=>Promise<unknown>)=>{setBusy(true);setError('');try{await fn();onDone()}catch(e){setError(messageOf(e))}finally{setBusy(false)}}
 return <details className="space-y-3 rounded-md border border-border p-3">
  <summary className="cursor-pointer text-sm font-semibold">{c.name} · v{c.version} · {c.status} · {c.template_count} design(s)</summary>
  <p className="text-xs text-muted-foreground">{c.collection_id} · {c.industry} · {c.professions.join(', ')} · {c.asset_count} asset(s)</p>
  <div className="flex flex-wrap gap-2">
   {c.status==='draft'&&<button type="button" className={primary} disabled={busy} onClick={()=>{if(window.confirm('Publish this complete version for customers? Any earlier published version of this collection will be archived; existing projects and media remain.'))void act(()=>creativeCollectionsApi.status(c.id,'publish'))}}>Publish approved collection</button>}
   {c.status!=='archived'&&<button type="button" className={btn} disabled={busy} onClick={()=>{if(window.confirm('Archive this version? Existing working copies and previously published media stay available.'))void act(()=>creativeCollectionsApi.status(c.id,'archive'))}}>Archive version</button>}
   <button type="button" className={btn} disabled={busy} onClick={()=>void act(async()=>{const r=await creativeCollectionsApi.export(c.id);const url=URL.createObjectURL(r.data);const a=document.createElement('a');a.href=url;a.download=c.collection_id+'-v'+c.version+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)})}>Export collection ZIP</button>
  </div>
  {c.status!=='archived'&&<details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">Rename / edit collection metadata</summary>
   <label className="block text-xs">Name<input className={input} value={name} onChange={e=>setName(e.target.value)}/></label>
   <label className="block text-xs">Description<textarea className={input} value={description} onChange={e=>setDescription(e.target.value)}/></label>
   <label className="block text-xs">Industry<input className={input} value={industry} onChange={e=>setIndustry(e.target.value)}/></label>
   <label className="block text-xs">Professions (comma separated)<input className={input} value={professions} onChange={e=>setProfessions(e.target.value)}/></label>
   <button type="button" className={btn} disabled={busy||!name.trim()||!industry.trim()||!comma(professions).length} onClick={()=>{if(window.confirm('Save collection metadata without overwriting the designs?'))void act(()=>creativeCollectionsApi.edit(c.id,{name,description,industry,professions:comma(professions)}))}}>Save metadata</button>
  </details>}
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{c.templates.map(t=><button type="button" key={t.id} className="overflow-hidden rounded border border-border text-left text-xs" onClick={()=>onPreview(c.id,t)}><img className="h-32 w-full bg-muted object-contain" src={withMediaToken(t.professional.thumbnail_url)} alt={t.name} loading="lazy"/><span className="block p-1">{t.name}</span></button>)}</div>
  {c.status!=='archived'&&<ClassificationEditor collection={c} onDone={onDone}/>}
  {error&&<p role="alert" className="text-destructive text-xs">{error}</p>}
 </details>
}
export default function ProfessionalCollectionAdmin({onClose,onChanged}:{onClose:()=>void;onChanged:()=>void}){
 const [file,setFile]=useState<File|null>(null),[check,setCheck]=useState<Check|null>(null),[replacements,setReplacements]=useState<Record<string,string>>({})
 const [previews,setPreviews]=useState<Record<string,Preview>>({}),previewRef=useRef<Record<string,Preview>>({})
 const [busy,setBusy]=useState<'validate'|'render'|'import'|null>(null),[progress,setProgress]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [confirmVersion,setConfirmVersion]=useState(false),[versionMode,setVersionMode]=useState<'replace'|'append'>('replace')
 const [collections,setCollections]=useState<Collection[]>([]),[query,setQuery]=useState(''),[status,setStatus]=useState('')
 const [collectionError,setCollectionError]=useState(''),[previewDoc,setPreviewDoc]=useState<PostDocument|null>(null),[previewPage,setPreviewPage]=useState(0)
 const current=useRef<AbortController|null>(null),generation=useRef(0),alive=useRef(true)
 const clearPreviews=()=>{Object.values(previewRef.current).forEach(x=>URL.revokeObjectURL(x.url));previewRef.current={};setPreviews({})}
 const refresh=()=>{creativeCollectionsApi.list().then(r=>{if(alive.current){setCollections(r.data);setCollectionError('')}}).catch(e=>{if(alive.current)setCollectionError(messageOf(e))})}
 useEffect(()=>{alive.current=true;refresh();return()=>{alive.current=false;current.current?.abort();generation.current++;Object.values(previewRef.current).forEach(x=>URL.revokeObjectURL(x.url))}},[])
 const clear=()=>{generation.current++;current.current?.abort();clearPreviews();setFile(null);setCheck(null);setReplacements({});setBusy(null);setProgress('');setError('');setConfirmVersion(false);setVersionMode('replace')}
 const select=(f:File|null)=>{clear();setNotice('');if(!f)return;if(!/\.zip$/i.test(f.name)||f.size>100*1024*1024){setError('Select a ZIP of at most 100 MB.');return}setFile(f)}
 const validate=async()=>{
  if(!file)return
  const run=++generation.current,controller=new AbortController();current.current?.abort();current.current=controller
  setCheck(null);clearPreviews();setError('');setBusy('validate');setProgress('Validating package structure, editable documents, assets and fonts…')
  const form=new FormData();form.append('file',file);form.append('font_replacements',JSON.stringify(replacements))
  try{
   const {data}=await creativeCollectionsApi.validate(form,controller.signal)
   if(run!==generation.current)return
   const c=data as Check;setCheck(c)
   const docs=Object.entries(c.documents).map(([id,value])=>{
    const validation=validatePostDocument(value)
    if(!validation.ok)throw new Error(id+': '+validation.errors.slice(0,6).join('; '))
    return [id,value as PostDocument] as const
   })
   if(c.missing_fonts.length||c.duplicate_version||c.name_conflicts.length)return
   setBusy('render')
   const imageUrls=Object.fromEntries(Object.entries(c.asset_previews).map(([id,data])=>['/pcl-assets/'+id,'data:image/webp;base64,'+data]))
   for(let i=0;i<docs.length;i++){
    if(run!==generation.current)return
    const [id,doc]=docs[i];setProgress('Rendering editable design previews '+(i+1)+' / '+docs.length)
    const result=await exportSlide(doc,0,'jpeg',browserBackend(),{scale:Math.min(1,480/Math.max(doc.format.width,doc.format.height)),quality:.86,resolveUrl:url=>imageUrls[url]??url})
    if(run!==generation.current)return
    const blob=new Blob([result.bytes as BlobPart],{type:'image/jpeg'}),url=URL.createObjectURL(blob)
    previewRef.current={...previewRef.current,[id]:{blob,url}}
    setPreviews(previewRef.current)
   }
   setProgress('Validation complete. Review the previews and confirm to save a draft.')
  }catch(e){if(run===generation.current){setError(messageOf(e));setProgress('')}}finally{if(run===generation.current)setBusy(null)}
 }
 const valid=!!check&&!check.missing_fonts.length&&!check.duplicate_version&&!check.name_conflicts.length&&Object.keys(previews).length===check.template_count&&!error&&(!check.existing_versions.length||confirmVersion&&check.manifest.version>Math.max(...check.existing_versions.map(v=>v.version)))
 const confirmImport=async()=>{
  if(!file||!check||!valid)return
  setBusy('import');setProgress('Uploading validated package…');setError('')
  const form=new FormData();form.append('file',file);form.append('font_replacements',JSON.stringify(replacements));form.append('package_digest',check.package_digest)
  form.append('confirm_update',String(confirmVersion));form.append('mode',versionMode)
  check.missing_thumbnails.forEach(id=>form.append('thumb_'+id,previews[id].blob,id+'.jpg'))
  try{
   const {data}=await creativeCollectionsApi.import(form,p=>setProgress(p<100?'Uploading collection '+p+'%':'Committing the complete draft…'))
   clear();setNotice(data.name+' v'+data.version+' imported as a draft. Review and publish when approved.');refresh();onChanged()
  }catch(e){setError(messageOf(e));setProgress('');setBusy(null)}
 }
 const show=async(id:number,t:ManagedTemplate)=>{
  try{const r=await creativeCollectionsApi.template(id,t.id);const d=r.data.document;if(!validatePostDocument(d).ok)throw new Error('Native design is invalid.');setPreviewPage(0);setPreviewDoc(d as PostDocument)}catch(e){setCollectionError(messageOf(e))}
 }
 const changed=()=>{refresh();onChanged()}
 return createPortal(<div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Professional collection administration">
  <section className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-xl border border-border bg-background p-4 text-foreground shadow-xl">
   <header className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Professional Creative Library</h2><button type="button" className={btn} disabled={busy==='import'} onClick={onClose}>Close</button></header>
   <section className="space-y-3 rounded-lg border border-border p-4">
    <h3 className="font-semibold">Import Creative Collection</h3>
    <div className="rounded-lg border-2 border-dashed border-border p-4" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)select(e.dataTransfer.files[0]??null)}}>
     <label className="block text-sm">Select or drop a collection ZIP<input className="mt-2 block w-full text-sm" type="file" accept=".zip,application/zip" disabled={!!busy} onChange={e=>select(e.target.files?.[0]??null)}/></label>
     {file&&<small>{file.name} · {(file.size/1024/1024).toFixed(2)} MB</small>}
    </div>
    <div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={!file||!!busy} onClick={()=>void validate()}>Validate ZIP</button><button className={btn} type="button" disabled={busy==='import'} onClick={clear}>Cancel import</button></div>
    {progress&&<p role="status" className="text-sm">{progress}</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {check&&<div className="space-y-3">
     <div className="rounded border border-border p-3"><strong>{check.manifest.name} · v{check.manifest.version}</strong><p className="text-sm">{check.manifest.industry} · {check.manifest.professions.join(', ')}</p><p className="text-sm">{check.template_count} editable designs · {check.asset_count} assets · {check.missing_thumbnails.length} thumbnails to generate</p></div>
     {check.duplicate_version&&<p role="alert" className="text-destructive">This collection ID and version already exist. Prepare a higher version.</p>}
     {!!check.name_conflicts.length&&<p role="alert" className="text-destructive">Duplicate template names: {check.name_conflicts.join(', ')}</p>}
     {!!check.existing_versions.length&&<div className="space-y-2 text-sm"><p>Existing versions: {check.existing_versions.map(v=>'v'+v.version+' ('+v.status+')').join(', ')}</p>
      <label className="block">Version operation<select className={input} value={versionMode} onChange={e=>setVersionMode(e.target.value as typeof versionMode)}><option value="replace">New complete version (retain older masters)</option><option value="append">Append new designs to the latest version</option></select></label>
      <label><input type="checkbox" checked={confirmVersion} onChange={e=>setConfirmVersion(e.target.checked)}/> Confirm new version. Existing masters and projects will not be overwritten.</label>
     </div>}
     {!!check.missing_fonts.length&&<section className="space-y-2"><strong>Unavailable font faces — choose an explicit replacement</strong>
      {check.missing_fonts.map(f=><label className="block text-xs" key={f.key}>{f.family} · {f.weight} · {f.style} ({f.templates.join(', ')})<select className={input} value={replacements[f.key]??''} onChange={e=>setReplacements(old=>({...old,[f.key]:e.target.value}))}><option value="">Select a bundled replacement</option>{f.choices.map(name=><option key={name}>{name}</option>)}</select></label>)}
      <button className={btn} type="button" disabled={!!busy||check.missing_fonts.some(f=>!replacements[f.key])} onClick={()=>void validate()}>Revalidate with selected fonts</button>
     </section>}
     <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">{check.manifest.templates.map(t=><div key={t.id} className="overflow-hidden rounded border border-border">
      {previews[t.id]?<img src={previews[t.id].url} alt={t.name} className="h-40 w-full bg-muted object-contain"/>:<div className="grid h-40 place-items-center bg-muted text-xs">Preview pending</div>}
      <div className="p-2 text-xs"><strong>{t.name}</strong><p>{purposeLabel(t.classification.primary_purpose)}</p></div>
     </div>)}</div>
     <button type="button" className={primary} disabled={!valid||!!busy} onClick={()=>void confirmImport()}>Confirm Import · Save as draft</button>
    </div>}
   </section>
   <section className="mt-4 space-y-3"><h3 className="font-semibold">Imported collections</h3>
    <div className="flex gap-2"><input className={input} placeholder="Search collections or profession" aria-label="Filter imported collections" value={query} onChange={e=>setQuery(e.target.value)}/><select className={input} aria-label="Publication status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{['draft','published','archived'].map(v=><option key={v}>{v}</option>)}</select></div>
    {collectionError&&<p role="alert" className="text-destructive">{collectionError} <button className={btn} onClick={refresh}>Retry</button></p>}
    {collections.filter(c=>(!status||c.status===status)&&[c.name,c.industry,...c.professions,c.collection_id].join(' ').toLowerCase().includes(query.toLowerCase())).map(c=><CollectionCard key={c.id+':'+c.name+':'+c.status} c={c} onDone={changed} onPreview={(id,t)=>void show(id,t)}/>)}
    {!collections.length&&!collectionError&&<p className="text-sm text-muted-foreground">No imported collections yet.</p>}
   </section>
   {previewDoc&&<section className="mt-4 space-y-2 rounded border border-border p-3"><div className="flex justify-between"><strong>{previewDoc.title} · native design</strong><button className={btn} type="button" onClick={()=>setPreviewDoc(null)}>Close preview</button></div>
    <div className="mx-auto max-w-sm"><BrandTokensContext.Provider value={{}}><SlideView doc={previewDoc} pageId={previewDoc.pages[previewPage].id}/></BrandTokensContext.Provider></div>
    <div className="flex items-center justify-center gap-2"><button className={btn} type="button" disabled={!previewPage} onClick={()=>setPreviewPage(i=>i-1)}>Previous</button><span className="text-xs">{previewPage+1} / {previewDoc.pages.length}</span><button className={btn} type="button" disabled={previewPage===previewDoc.pages.length-1} onClick={()=>setPreviewPage(i=>i+1)}>Next</button></div>
   </section>}
  </section>
 </div>,document.body)
}
