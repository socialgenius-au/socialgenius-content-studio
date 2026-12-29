import VisualJourney from '../../../components/common-design/VisualJourney'
import {journeyStep} from '../../../components/common-design/visualJourneyModel'
import {documentJourneyPreview} from '../../../components/common-design/visualJourneyPreview'
import {useEffect,useMemo,useRef,useState} from 'react'
import {Check,Download,Sparkles} from 'lucide-react'
import {usePostSession} from '../session'
import type {DocumentFormat,PostDocument} from '../../../lib/postDocument'
import type {CarouselServer} from '../../../lib/carousel/serverStore'
import {BrandTokensContext} from '../../../lib/carousel/brandContext'
import {browserBackend,downloadBytes} from '../../../lib/carousel/browserBackend'
import {defaultId,touch} from '../../../lib/carousel/ops'
import {withMediaToken} from '../../../api/mediaAccess'
import type {ImageKind,ExportFile} from '../../../lib/carousel/exporter'
import UniversalLivePreview from '../../../components/common-design/UniversalLivePreview'
import SlideView from '../../carousel-creator/components/SlideView'
import {ExpandedPreview} from './PostWorkspace'
import type {StrategyStore} from '../strategyRoom'
import {dateKey} from '../strategyRoom'
import {
 artworkKey,digest,approvalFor,isApproved,captionOf,captionDigest,captionKey,captionString,cleanHashtags,finalisationOf,withFinalisation,withApprovedCaption,
 suggestCaption,platformCaption,suggestedName,placementKey,destinationFormats,destinationLabel,independentCopy,assessQuality,adaptApprovedMaster,
 renderApprovedOutput,bundleOutputs,calendarLink,linkFinalisedCalendar,
 type Approval,type ApprovedCaption,type Caption,type QualityFinding,type DeliveryRecord,type CalendarFinalisation,
} from '../directorFinalisation'
import './FinaliseDesign.css'

type Stage='review'|'approve'|'save'|'adapt'|'deliver'
const stages:Stage[]=['review','approve','save','adapt','deliver']
const label=(s:Stage)=>s[0].toUpperCase()+s.slice(1)
type Adaptation={document:PostDocument;method:string;findings:QualityFinding[]|null;approval?:Approval;previewed?:string;delivery?:'exported'|'failed'}
type Destination={document:PostDocument;approval:Approval;key:string}
type PreviewRequest={doc:PostDocument;key:string;artworkKey:string}
const blockers=(issues:QualityFinding[]|null)=>!!issues?.some(i=>i.blocking)
const errorMessage=(e:unknown)=>e instanceof Error?e.message:'The operation failed. Your editable work has been retained.'

function Findings({items,onPreview,onFix,onEdit}:{items:QualityFinding[];onPreview:()=>void;onFix?:(instruction:string)=>void;onEdit?:()=>void}){
 return <div className="sg-final-findings">
  {(['attention','recommendation','ready'] as const).map(category=>{
   const rows=items.filter(i=>i.category===category)
   if(!rows.length)return null
   return <details key={category} open={category==='attention'}><summary>{category==='attention'?'Requires Attention':category==='recommendation'?'Recommended Improvements':'Ready'} · {rows.length}</summary>
    {rows.map(r=><div className={'sg-final-finding '+category} key={r.id}><div><strong>{r.message}</strong><small>{r.blocking?'Blocks delivery · ':''}{r.verified?'Observed check':'Review recommendation'}</small></div>{r.instruction&&onFix&&<button type="button" onClick={()=>onFix(r.instruction!)}><Sparkles size={15}/> Fix with AI</button>}{r.category!=='ready'&&<button type="button" onClick={onPreview}>Preview</button>}{r.category==='attention'&&onEdit&&<button type="button" onClick={onEdit}>Edit</button>}</div>)}
   </details>
  })}
 </div>
}
function CaptionFields({value,onChange,disabled=false}:{value:Caption;onChange:(c:Caption)=>void;disabled?:boolean}){
 const [tags,setTags]=useState(value.hashtags.join(' '))
 // Keep typing spaces possible; the normalized value is used for approval.
 useEffect(()=>{if(cleanHashtags(tags).join(' ')!==value.hashtags.join(' '))setTags(value.hashtags.join(' '))},[value.hashtags])
 return <div className="sg-final-caption"><label>Caption<textarea rows={5} maxLength={5000} disabled={disabled} value={value.text} onChange={e=>onChange({...value,text:e.target.value})}/></label><label>Hashtags<input maxLength={500} disabled={disabled} value={tags} onChange={e=>{setTags(e.target.value);onChange({...value,hashtags:cleanHashtags(e.target.value)})}}/></label></div>
}
export default function FinaliseDesign({open,onClose,onRefine,server,strategy,onEditingChange}:{open:boolean;onClose:()=>void;onRefine:(instruction?:string)=>void;server:CarouselServer;strategy:StrategyStore;onEditingChange:(editing:boolean)=>void}){
 const s=usePostSession()
 const modal=useRef<HTMLDialogElement>(null),alive=useRef(true),lock=useRef(false)
 const current=useRef(s); current.current=s
 const key=useMemo(()=>artworkKey(s.doc,s.tokens),[s.doc,s.tokens])
 const activeKey=useRef(key);activeKey.current=key
 const [stage,setStage]=useState<Stage>('review')
 const [hashState,setHashState]=useState<{key:string;hash:string}|null>(null)
 const hash=hashState?.key===key?hashState.hash:null
 const record=finalisationOf(s.doc)
 const artApproved=isApproved(record.artwork,s.doc,hash)
 const [quality,setQuality]=useState<{key:string;findings:QualityFinding[]}|null>(null)
 const [qualityRetry,setQualityRetry]=useState(0)
 const currentQuality=quality?.key===key?quality.findings:null
 const [preview,setPreview]=useState<PreviewRequest|null>(null)
 const [reviewed,setReviewed]=useState<string|null>(null)
 const [caption,setCaption]=useState(()=>captionOf(s.doc))
 const savedCaptionKey=captionKey(captionOf(s.doc))
 const [coreHash,setCoreHash]=useState<{key:string;hash:string}|null>(null)
 const captionApproved=coreHash?.key===savedCaptionKey&&isApproved(record.caption,s.doc,coreHash.hash)
 const draftCaptionApproved=captionApproved&&captionKey(caption)===savedCaptionKey
 const [name,setName]=useState(()=>/^untitled/i.test(s.doc.title)||!s.doc.title.trim()?suggestedName(s.doc):s.doc.title)
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[problem,setProblem]=useState('')
 const [draftState,setDraftState]=useState<{key:string;items:Record<string,Adaptation>}>(()=>({key,items:{}}))
 const drafts=draftState.key===key?draftState.items:{}
 const [editing,setEditing]=useState<string|null>(null)
 const [selected,setSelected]=useState<string[]>([])
 const [excluded,setExcluded]=useState<string[]>([])
 const [kind,setKind]=useState<ImageKind>('png')
 const [captionDestination,setCaptionDestination]=useState('')
 const [destinationCaption,setDestinationCaption]=useState<Caption>({text:'',hashtags:[]})
 const [calendarChoice,setCalendarChoice]=useState('')
 const [publishDate,setPublishDate]=useState(''),[publishTime,setPublishTime]=useState('')
 const timezone=useMemo(()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'Local browser time',[])
 const [newTopicId,setNewTopicId]=useState<string|null>(null)
 const copyIds=useRef(new Map<string,string>())
 const formats=useMemo(destinationFormats,[])
 const masterSaved=artApproved&&!s.sync.unsaved&&['clean','saved'].includes(s.sync.status)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;onEditingChange(false)}},[])
 useEffect(()=>{if(open&&!editing&&modal.current&&!modal.current.open)modal.current.showModal()},[open,editing])
 useEffect(()=>{
  let active=true
  if(!open)return
  void digest(key).then(hash=>{if(active)setHashState({key,hash})}).catch(()=>{if(active)setProblem('Unable to establish a revision fingerprint. Reopen in a secure browser context.')})
  return()=>{active=false}
 },[key,open])
 useEffect(()=>{
  let active=true
  if(open)void captionDigest(captionOf(s.doc)).then(hash=>{if(active)setCoreHash({key:savedCaptionKey,hash})}).catch(()=>{if(active)setProblem('Could not verify the caption approval.')})
  return()=>{active=false}
 },[savedCaptionKey,open])
 useEffect(()=>{if(!open)return;setCaption(captionOf(s.doc));setName(/^untitled/i.test(s.doc.title)||!s.doc.title.trim()?suggestedName(s.doc):s.doc.title)},[open])
 useEffect(()=>{
  if(draftState.key===key)return
  if(Object.keys(draftState.items).length)setNotice('The master artwork changed. Previous adaptations no longer apply; regenerate them from the revised approved master.')
  setDraftState({key,items:{}});setSelected([]);setExcluded([]);setEditing(null);setReviewed(null)
  if(open)setStage('review')
 },[key,draftState.key,open])
 useEffect(()=>{
  if(!open||editing||s.kitBusy||s.doc.context.brand?.brandKitId&&!s.kit&&!s.missingKit)return
  let active=true
  setQuality(null)
  const snapshot=s.doc,tokens=s.tokens,kit=s.kit
  void assessQuality(snapshot,browserBackend(),withMediaToken,tokens,kit).then(r=>{if(active)setQuality({key,findings:r.findings})}).catch(e=>{if(active)setQuality({key,findings:[{id:'quality-error',category:'attention',message:errorMessage(e),verified:true,blocking:true}]})})
  return()=>{active=false}
 },[open,key,qualityRetry,editing,s.kitBusy,s.missingKit])
 const run=async(fn:()=>Promise<void>)=>{
  if(lock.current)return
  lock.current=true;setBusy(true);setProblem('');setNotice('')
  try{await fn()}catch(e){if(alive.current)setProblem(errorMessage(e))}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const requireCurrent=()=>{if(activeKey.current!==key)throw Error('The master artwork changed. Review and approve the new revision first.')}
 const changeRecord=(patch:Parameters<typeof withFinalisation>[1])=>current.current.updateDoc(d=>{if(artworkKey(d,current.current.tokens)!==key)throw Error('Artwork changed. Review again.');return withFinalisation(d,patch)})
 const save=async()=>{if(!await current.current.saveNow())throw Error('The existing master could not be saved. Resolve the save error and retry.')}
 const setDraft=(id:string,update:(d:Adaptation)=>Adaptation)=>setDraftState(prev=>{
  if(prev.key!==key||!prev.items[id])return prev
  return {...prev,items:{...prev.items,[id]:update(prev.items[id])}}
 })
 const openPreview=(doc:PostDocument,id='master')=>{
  if(lock.current)return
  const approved=record.platformCaptions?.[doc.format.platformKey]
  const message=id!=='master'&&approved&&captionApproved&&approved.coreDigest===coreHash?.hash?{...doc.context.message,socialCaption:approved.caption.text,hashtags:approved.caption.hashtags}:doc.context.message
  setPreview({doc:{...doc,context:{...doc.context,message}},key:id,artworkKey:artworkKey(doc,s.tokens)})
 }
 const onPreviewClose=()=>{
  if(preview?.key==='master')setReviewed(preview.artworkKey)
  else if(preview)setDraft(preview.key,d=>artworkKey(d.document,s.tokens)===preview.artworkKey?{...d,previewed:preview.artworkKey}:d)
  setPreview(null)
 }
 const approveMaster=()=>void run(async()=>{
  if(!hash||reviewed!==key||!currentQuality||blockers(currentQuality))throw Error('Preview the actual artwork and resolve technical blockers first.')
  requireCurrent();changeRecord({artwork:approvalFor(s.doc,hash)});setNotice('Artwork approved for this exact native composition.')
 })
 const approveCaption=()=>void run(async()=>{
  const exact={text:caption.text.trim(),hashtags:caption.hashtags}
  if(exact.text.length>5000)throw Error('The caption exceeds 5,000 characters. Edit it before approval.')
  if(!exact.text&&!exact.hashtags.length)throw Error('Enter a caption or skip caption approval for artwork-only delivery.')
  const value=await captionDigest(exact);requireCurrent()
  current.current.updateDoc(d=>withApprovedCaption(d,exact,value))
  setCaption(exact);setNotice('Core caption approved independently. The artwork approval is unchanged.')
 })
 const saveMaster=()=>void run(async()=>{
  if(!artApproved)throw Error('Approve the original artwork first.')
  const title=name.trim().slice(0,80)||suggestedName(s.doc)
  const projects=await server.list()
  if(projects.some(p=>p.id!==s.doc.id&&p.title.trim().toLowerCase()===title.toLowerCase())&&!window.confirm('Another project has this name. Save the existing master with this name anyway?'))return
  requireCurrent()
  if(title!==s.doc.title)current.current.updateDoc(d=>touch({...d,title,context:{...d.context,workflow:{...d.context.workflow,brief:{...current.current.workflow.brief,title}}}}))
  await save();setName(title);setNotice('Saved the existing editable master. No separate project was created.');setStage('adapt')
 })
 const saveAs=(doc:PostDocument)=>void run(async()=>{
  const title=window.prompt('Name the independent editable project', (name+' – '+destinationLabel(doc.format)).slice(0,80))?.trim().slice(0,80)
  if(!title)return
  const list=await server.list()
  if(list.some(p=>p.title.trim().toLowerCase()===title.toLowerCase())&&!window.confirm('This name already exists. Explicitly create a separate editable project anyway?'))return
  requireCurrent()
  const identity=artworkKey(doc,s.tokens)+'|'+title,id=copyIds.current.get(identity)??defaultId('car')
  copyIds.current.set(identity,id)
  const copy=independentCopy(doc,title,id)
  try{await server.create(copy,{themeId:s.state.themeId,activeSlideId:copy.pages[0].id})}
  catch(error){try{const existing=await server.get(id);if(existing.title!==title||artworkKey(existing.document,s.tokens)!==artworkKey(copy,s.tokens))throw error}catch{throw error}}
  copyIds.current.delete(identity);setNotice('Independent editable project saved as '+title+'. The approved master is unchanged; the copy needs its own approvals.')
 })
 const generate=async(formatsToCreate:DocumentFormat[])=>{
  if(!artApproved)throw Error('Approve the current master before adapting.')
  for(const f of formatsToCreate){
   requireCurrent()
   const id=placementKey(f),next=adaptApprovedMaster(s.doc,f,s.tokens)
   setDraftState(prev=>prev.key!==key?prev:{...prev,items:{...prev.items,[id]:{...next,findings:null}}})
   const result=await assessQuality(next.document,browserBackend(),withMediaToken,s.tokens,s.kit,false)
   requireCurrent();setDraft(id,d=>({...d,findings:result.findings}))
  }
  setNotice('Temporary native adaptations are ready for individual review.')
 }
 const createSelected=()=>void run(()=>generate(formats.filter(f=>selected.includes(placementKey(f))&&placementKey(f)!==placementKey(s.doc.format)&&!drafts[placementKey(f)])))
 const editDraft=(id:string)=>{if(lock.current)return;setEditing(id);onEditingChange(true)}
 const closeEditor=()=>{setEditing(null);onEditingChange(false)}
 const keepEdited=(id:string,doc:PostDocument)=>{
  const old=drafts[id]
  if(!old||placementKey(doc.format)!==id){setProblem('This adaptation must retain its selected destination dimensions.');closeEditor();return}
  const changed=artworkKey(old.document,s.tokens)!==artworkKey(doc,s.tokens)
  closeEditor()
  if(!changed)return
  setDraft(id,()=>({document:doc,method:'Manually or conversationally refined native adaptation.',findings:null}))
  void run(async()=>{const r=await assessQuality(doc,browserBackend(),withMediaToken,s.tokens,s.kit,false);requireCurrent();setDraft(id,d=>({...d,findings:r.findings}));setNotice('Temporary changes retained. Preview and approve this revised adaptation.')})
 }
 const approveAdaptation=(id:string)=>void run(async()=>{
  const d=drafts[id],identity=artworkKey(d.document,s.tokens)
  if(d.previewed!==identity||!d.findings||blockers(d.findings))throw Error('Review the actual destination artwork and resolve blocking issues before approval.')
  const fingerprint=await digest(identity);requireCurrent()
  setDraft(id,latest=>artworkKey(latest.document,s.tokens)===identity?{...latest,approval:approvalFor(latest.document,fingerprint)}:latest)
  setNotice(destinationLabel(d.document.format)+' approved independently.')
 })
 const startPlatformCaption=(p:string)=>{
  setCaptionDestination(p)
  const old=record.platformCaptions?.[p]
  setDestinationCaption(old&&coreHash&&old.coreDigest===coreHash.hash?old.caption:platformCaption(captionOf(s.doc),p))
 }
 const approvePlatformCaption=()=>void run(async()=>{
  if(!captionApproved||!coreHash||!captionDestination)throw Error('Approve the master caption first.')
  const value={text:destinationCaption.text.trim(),hashtags:destinationCaption.hashtags}
  if(value.text.length>5000)throw Error('The caption exceeds 5,000 characters. Edit it before approval.')
  if(!value.text&&!value.hashtags.length)throw Error('Enter a caption first.')
  const approval=approvalFor(s.doc,await captionDigest(value))
  requireCurrent()
  const latest=finalisationOf(current.current.doc)
  if(captionKey(captionOf(current.current.doc))!==savedCaptionKey)throw Error('Core caption changed; review this platform caption again.')
  changeRecord({platformCaptions:{...latest.platformCaptions,[captionDestination]:{caption:value,approval,coreDigest:coreHash.hash}}})
  setDestinationCaption(value);setNotice('Destination caption approved. The master caption remains unchanged.')
 })
 const approvedOutputs:Destination[]=[
  ...(artApproved&&record.artwork?[{document:s.doc,approval:record.artwork,key:'master'}]:[]),
  ...Object.entries(drafts).flatMap(([id,d])=>d.approval?[{document:d.document,approval:d.approval,key:id}]:[]),
 ]
 const chosenOutputs=approvedOutputs.filter(o=>!excluded.includes(o.key))
 const appendDeliveries=(deliveries:DeliveryRecord[])=>{
  const latest=finalisationOf(current.current.doc)
  changeRecord({deliveries:[...(latest.deliveries??[]),...deliveries].slice(-40)})
 }
 const exportOutputs=(outputs:Destination[],zip:boolean)=>void run(async()=>{
  if(!artApproved||!outputs.length)throw Error('Select at least one approved output.')
  requireCurrent();await save();requireCurrent()
  const results:ExportFile[]=[],events:DeliveryRecord[]=[]
  let failed:Destination|undefined
  try{
   for(const item of outputs){
    failed=item
    const file=await renderApprovedOutput({...item.document,title:s.doc.title},item.approval,kind,browserBackend(),withMediaToken,s.tokens,s.kit)
    requireCurrent();results.push(file)
    events.push({formatKey:placementKey(item.document.format),digest:item.approval.digest,revision:item.approval.revision,status:'exported',at:new Date().toISOString(),filename:file.name})
   }
   const file=zip?bundleOutputs(s.doc.title,results):results[0]
   downloadBytes(file.name,file.mime,file.bytes)
   for(const item of outputs)if(item.key!=='master')setDraft(item.key,d=>({...d,delivery:'exported'}))
   appendDeliveries(events)
   try{await save();setNotice(results.length+' approved image output(s) generated. Browser download initiated; no permanent platform projects were created.')}
   catch{setNotice('Artwork generated and download initiated; delivery metadata is pending save. Retry Save Master without exporting again.')}
  }catch(e){
   if(failed&&activeKey.current===key){
    if(failed.key!=='master')setDraft(failed.key,d=>({...d,delivery:'failed'}))
    appendDeliveries([{formatKey:placementKey(failed.document.format),digest:failed.approval.digest,revision:failed.approval.revision,status:'failed',at:new Date().toISOString(),error:errorMessage(e).slice(0,300)}])
   }
   throw Error('Download not completed. Approved artwork and temporary adaptations retained for retry. '+errorMessage(e))
  }
 })
 const copyCaption=async(c:Caption)=>void run(async()=>{
  await navigator.clipboard.writeText(captionString(c));setNotice('Caption and hashtags copied.')
 })
 const approvedCore:ApprovedCaption|undefined=captionApproved&&record.caption?{caption:captionOf(s.doc),approval:record.caption}:undefined
 const activeCalendars=strategy.data.versions.filter(v=>strategy.data.calendarVersions.includes(v.version)&&(!v.brandKitId||String(v.brandKitId)===s.doc.context.brand?.brandKitId))
 const linked=strategy.data.entries.find(e=>e.projectId===s.doc.id||e.id===calendarLink(s.doc))
 const availableTopics=strategy.data.entries.filter(e=>e.format==='Post'&&e.approved&&e.status!=='published'&&(!e.projectId||e.projectId===s.doc.id)&&activeCalendars.some(v=>v.version===e.version))
 const addCalendar=()=>void run(async()=>{
  if(!artApproved||!record.artwork||!strategy.ready)throw Error('Approve and save the artwork, and open an active Content Calendar first.')
  requireCurrent();await save()
  const latest=finalisationOf(current.current.doc)
  const metadata:CalendarFinalisation={masterId:s.doc.id,artwork:record.artwork,caption:approvedCore,reviewedAt:new Date().toISOString(),destinations:approvedOutputs.map(o=>{
   const c=latest.platformCaptions?.[o.document.format.platformKey]
   const file=[...(latest.deliveries??[])].reverse().find(d=>d.formatKey===placementKey(o.document.format)&&d.digest===o.approval.digest&&d.status==='exported')
   return {format:o.document.format,approval:o.approval,caption:captionApproved&&c?.coreDigest===coreHash?.hash?c:approvedCore,filename:file?.filename}
  })}
  const existing=linked?.id||(calendarChoice!=='new'?calendarChoice:undefined)
  if(!existing&&calendarChoice!=='new')throw Error('Choose an existing calendar topic or explicitly add a new one.')
  const id=newTopicId??defaultId('topic')
  if(!existing)setNewTopicId(id)
  const request=existing?{entryId:existing}:{newId:id,newVersion:activeCalendars[activeCalendars.length-1]?.version,date:publishDate,time:publishTime,timezone,platform:destinationLabel(s.doc.format).split(' · ')[0]}
  const result=linkFinalisedCalendar(strategy.current.current,current.current.doc,metadata,request)
  strategy.change(()=>result.data)
  if(!await strategy.save())throw Error('The calendar update could not be saved. Retry the same association; no duplicate topic will be created.')
  requireCurrent()
  current.current.updateDoc(d=>touch({...d,context:{...d.context,workflow:{...d.context.workflow,strategyLink:{...((d.context.workflow?.strategyLink as object|undefined)??{}),entryId:result.entry.id,strategyVersion:result.entry.version,creationDate:result.entry.createDate,publicationDate:result.entry.publishDate,projectId:d.id}}}}))
  await save();setNotice('Associated approved artwork and caption references with “'+result.entry.title+'”. This is a manual calendar plan, not a scheduled social publication.')
 })
 if(!open)return null
 const editingDraft=editing?drafts[editing]:undefined
 if(editing&&editingDraft)return <BrandTokensContext.Provider value={s.tokens}><ExpandedPreview doc={editingDraft.document} master={s.doc} pageId={editingDraft.document.pages[0].id} platform={destinationLabel(editingDraft.document.format).split(' · ')[0]} onClose={closeEditor} onSave={()=>undefined} onApplyMaster={()=>undefined} finalisation={{onKeep:d=>keepEdited(editing,d),onReset:()=>adaptApprovedMaster(s.doc,editingDraft.document.format,s.tokens).document}}/></BrandTokensContext.Provider>
 return <>
 <dialog ref={modal} className="sg-post-dialog sg-aicd-dialog sg-finalise-dialog" aria-label="Finalise Design" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
 <section>
  <button type="button" className="sg-new-post-close" aria-label="Close finalisation" disabled={busy} onClick={onClose}>×</button>
  <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}><h2>Finalise Design</h2><VisualJourney title="Finalise Design" previewFor={documentJourneyPreview({doc:s.doc,active:stage,pageId:s.state.activeSlideId,tokens:s.tokens,reviewed:reviewed===key,approved:artApproved,saved:masterSaved})} steps={stages.map((v,i)=>journeyStep(v,label(v),['Inspect design quality and readability.','Approve the reviewed editable artwork.','Save the approved master.','Fit the master to destination formats.','Deliver approved files.'][i],[7,7,6,8,9][i],v==='deliver'))} active={stage} completed={[...(artApproved||(reviewed===key&&currentQuality&&!blockers(currentQuality))?['review']:[]),...(artApproved?['approve']:[]),...(masterSaved?['save']:[])]} onSelect={id=>setStage(id as Stage)} canSelect={id=>!busy&&(!['save','adapt','deliver'].includes(id)||artApproved)}/></div>
  <p className="sg-final-status"><strong>{artApproved?(masterSaved?'Approved · master saved':'Approved · save pending'):record.artwork?'Reapproval required':'Awaiting approval'}</strong> · {s.doc.title}</p>
  <nav className="sg-final-stages" aria-label="Finalisation stages">{stages.map(v=><button key={v} type="button" aria-pressed={stage===v} disabled={busy||(['save','adapt','deliver'].includes(v)&&!artApproved)} onClick={()=>setStage(v)}>{label(v)}{v==='approve'&&artApproved&&<Check size={15}/>}</button>)}</nav>
  {problem&&<p role="alert" className="sg-final-problem">{problem}</p>}{notice&&<p role="status" className="sg-final-notice">{notice}</p>}
  {stage==='review'&&<>
   <h3>Review your design</h3>
   <div className="sg-final-review-layout"><BrandTokensContext.Provider value={s.tokens}><div className="sg-final-art"><SlideView doc={s.doc} pageId={s.doc.pages[0].id} style={{width:'100%'}}/></div></BrandTokensContext.Provider><div>
    <p>{destinationLabel(s.doc.format)} · {s.doc.format.width} × {s.doc.format.height}</p>
    {!currentQuality?<p role="status">Assessing artwork, assets and readability…</p>:<><div className="sg-final-badges">{(['ready','recommendation','attention'] as const).map(c=><span key={c} data-category={c}>{c==='ready'?'Ready':c==='recommendation'?'Recommendations':'Requires attention'}: {currentQuality.filter(i=>i.category===c).length}</span>)}</div><Findings items={currentQuality} onPreview={()=>openPreview(s.doc)} onFix={busy?undefined:onRefine} onEdit={busy?undefined:onClose}/></>}
    <div className="sg-final-actions"><button type="button" onClick={()=>openPreview(s.doc)}>Live Preview</button><button type="button" onClick={()=>setQualityRetry(n=>n+1)}>Recheck quality</button></div>
   </div></div>
   <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={onClose}>Return to editing</button><button type="button" disabled={busy} onClick={()=>onRefine('Improve this design')}>Refine with AI</button><button type="button" className="sg-aicd-primary" onClick={()=>setStage('approve')}>Continue to approval</button></footer>
  </>}
  {stage==='approve'&&<>
   <h3>Approve artwork and caption</h3>
   <div className="sg-final-approval"><p><strong>Artwork: {artApproved?'Approved':record.artwork?'Modified — reapproval needed':'Not approved'}</strong> · Revision {record.artwork?.revision??s.doc.revision}</p><p>Review the whole artwork, mobile or desktop presentation, full screen and optional safe-area guides.</p><button type="button" onClick={()=>openPreview(s.doc)}>Review in Live Preview</button><button type="button" className="sg-aicd-primary" disabled={busy||artApproved||reviewed!==key||!currentQuality||blockers(currentQuality)||!hash} onClick={approveMaster}>{artApproved?'Artwork approved':'Approve Design'}</button>{blockers(currentQuality)&&<p>Resolve the technical blockers in Review before approving this artwork.</p>}</div>
   <div className="sg-final-approval"><h4>Caption · {draftCaptionApproved?'Approved':captionApproved?'Unsaved edit':'Optional approval'}</h4><CaptionFields value={caption} onChange={setCaption} disabled={busy}/>
    <div className="sg-final-actions">{(['suggest','shorten','expand','professional','conversational'] as const).map(mode=><button key={mode} type="button" disabled={busy} onClick={()=>setCaption(c=>suggestCaption(s.doc,mode,c,s.kit?.kit.identity?.industry))}>{({suggest:'Suggest from post',shorten:'Shorten / tidy',expand:'Expand from brief',professional:'Professional structure',conversational:'Conversational structure'})[mode]}</button>)}</div>
    <p>Uses your actual artwork and saved brief. Check facts, wording and hashtags; no new business claims or trending-tag assertions are generated.</p>
    <button type="button" disabled={busy||draftCaptionApproved||(!caption.text.trim()&&!caption.hashtags.length)} onClick={approveCaption}>Approve caption</button>{draftCaptionApproved&&<button type="button" disabled={busy} onClick={()=>void copyCaption(caption)}>Copy approved caption</button>}
   </div>
   <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={()=>setStage('review')}>Back to review</button><button type="button" disabled={busy} onClick={onClose}>Return to editing</button><button type="button" disabled={!artApproved||busy} className="sg-aicd-primary" onClick={()=>setStage('save')}>Continue to Save{draftCaptionApproved?'':' (caption optional)'}</button></footer>
  </>}
  {stage==='save'&&<>
   <h3>Save your editable master</h3><p>Save updates this existing project in its original format. Save As is the only action that creates a separate permanent editable copy.</p>
   <label>Project name<input maxLength={80} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
   <p>{s.doc.format.width} × {s.doc.format.height} · Native editable artwork · {masterSaved?'Saved':'Save pending'}</p>
   <div className="sg-final-actions"><button type="button" disabled={busy||!artApproved} className="sg-aicd-primary" onClick={saveMaster}>Save Master</button><button type="button" disabled={busy} onClick={()=>saveAs(s.doc)}>Save As independent project</button></div>
   <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={()=>setStage('approve')}>Back</button><button type="button" disabled={busy||!artApproved} onClick={()=>setStage('deliver')}>Deliver original format</button><button type="button" disabled={busy||!artApproved} onClick={()=>setStage('adapt')}>Choose platform formats</button></footer>
  </>}
  {stage==='adapt'&&<>
   <h3>Adapt for your platforms</h3><p>Only image-compatible formats from the existing registry are offered. Your original remains unchanged. Temporary designs are retained while this project remains open, including after failed export.</p>
   <details open><summary>Destination formats</summary><div className="sg-final-format-list">{formats.filter(f=>placementKey(f)!==placementKey(s.doc.format)).map(f=>{const id=placementKey(f);return <label key={id}><input type="checkbox" disabled={busy||!!drafts[id]} checked={selected.includes(id)||!!drafts[id]} onChange={e=>setSelected(old=>e.target.checked?[...old,id]:old.filter(v=>v!==id))}/>{destinationLabel(f)} · {f.width} × {f.height}</label>})}</div><button type="button" disabled={busy||!artApproved||!selected.some(v=>!drafts[v])} onClick={createSelected}>Generate selected adaptations</button></details>
   <div className="sg-final-variants">{Object.entries(drafts).map(([id,d])=><article key={id}>
    <BrandTokensContext.Provider value={s.tokens}><div className="sg-final-variant-art"><SlideView doc={d.document} pageId={d.document.pages[0].id} style={{width:'100%'}}/></div></BrandTokensContext.Provider>
    <h4>{destinationLabel(d.document.format)}</h4><small>{d.document.format.width} × {d.document.format.height} · {d.approval?'Approved':'Awaiting individual approval'}{d.delivery?' · '+d.delivery:''}</small><p>{d.method}</p>
    {d.findings?<Findings items={d.findings.filter(f=>f.category!=='ready')} onPreview={()=>openPreview(d.document,id)} onEdit={()=>editDraft(id)}/>:<p>Checking quality…</p>}
    <div className="sg-final-actions"><button type="button" disabled={busy} onClick={()=>openPreview(d.document,id)}>Preview</button><button type="button" disabled={busy} onClick={()=>editDraft(id)}>Edit / refine</button><button type="button" className="sg-aicd-primary" disabled={busy||!!d.approval||!d.findings||blockers(d.findings)||d.previewed!==artworkKey(d.document,s.tokens)} onClick={()=>approveAdaptation(id)}>Approve</button><button type="button" disabled={busy} onClick={()=>{if(window.confirm('Regenerate this derivative from the master? Its edits and approval will be replaced.'))void run(()=>generate([d.document.format]))}}>Regenerate</button><button type="button" disabled={busy} onClick={()=>{setDraftState(prev=>({...prev,items:Object.fromEntries(Object.entries(prev.items).filter(([k])=>k!==id))}));setSelected(old=>old.filter(k=>k!==id))}}>Remove / reject</button><button type="button" disabled={busy} onClick={()=>saveAs(d.document)}>Save As</button></div>
   </article>)}</div>
   {approvedCore&&<details><summary>Optional platform captions</summary><label>Destination platform<select value={captionDestination} disabled={busy} onChange={e=>{if(e.target.value)startPlatformCaption(e.target.value);else setCaptionDestination('')}}><option value="">Choose platform</option>{[...new Set([s.doc.format.platformKey,...Object.values(drafts).map(d=>d.document.format.platformKey)])].map(p=><option key={p} value={p}>{p}</option>)}</select></label>{captionDestination&&<><CaptionFields value={destinationCaption} onChange={setDestinationCaption} disabled={busy}/><p>Uses the approved core message with platform-appropriate structure and a relevant hashtag subset. Review individually.</p><button type="button" disabled={busy} onClick={approvePlatformCaption}>Approve platform caption</button>{record.platformCaptions?.[captionDestination]?.coreDigest===coreHash?.hash&&captionKey(record.platformCaptions?.[captionDestination]?.caption??{text:'',hashtags:[]})===captionKey(destinationCaption)&&<button type="button" onClick={()=>void copyCaption(destinationCaption)}>Copy approved platform caption</button>}</>}</details>}
   <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={()=>setStage('save')}>Back</button><button type="button" disabled={busy||!artApproved} className="sg-aicd-primary" onClick={()=>setStage('deliver')}>Continue to delivery</button></footer>
  </>}
  {stage==='deliver'&&<>
   <h3>Deliver approved artwork</h3><p>Only individually approved revisions are eligible. The original format is always available; adaptations are optional.</p>
   <label>Download format<select disabled={busy} value={kind} onChange={e=>setKind(e.target.value as ImageKind)}><option value="png">PNG</option><option value="jpeg">JPEG</option></select></label>
   <div className="sg-final-output-list">{approvedOutputs.map(o=><div key={o.key}><label><input type="checkbox" disabled={busy} checked={!excluded.includes(o.key)} onChange={e=>setExcluded(old=>e.target.checked?old.filter(k=>k!==o.key):[...old,o.key])}/>{o.key==='master'?'Original · ':''}{destinationLabel(o.document.format)} · {o.document.format.width} × {o.document.format.height}</label><button type="button" disabled={busy} onClick={()=>exportOutputs([o],false)}><Download size={15}/> Download</button></div>)}</div>
   {Object.values(drafts).some(d=>!d.approval)&&<p>Unapproved adaptations are excluded. Return to Adapt to review them.</p>}
   <button type="button" disabled={busy||!chosenOutputs.length} className="sg-aicd-primary" onClick={()=>exportOutputs(chosenOutputs,chosenOutputs.length>1)}>Download selected {chosenOutputs.length>1?'as ZIP':''}</button>
   {approvedCore&&<div className="sg-final-actions"><button type="button" disabled={busy} onClick={()=>void copyCaption(approvedCore.caption)}>Copy approved core caption</button><button type="button" disabled={busy} onClick={()=>downloadBytes('approved-caption.txt','text/plain',new TextEncoder().encode(captionString(approvedCore.caption)))}>Download caption</button></div>}
   <details open><summary>Add to Content Calendar</summary>
    {!strategy.ready?<p>Content Calendar is unavailable. Open the Strategy Room and retry.</p>:linked?<p>Existing topic: <strong>{linked.title}</strong> · {linked.publishDate}{linked.publicationTime?' '+linked.publicationTime:''} · {linked.platform}. The existing date and platform will be preserved.</p>:<>
      <label>Calendar topic<select disabled={busy} value={calendarChoice} onChange={e=>setCalendarChoice(e.target.value)}><option value="">Select an approved existing topic</option>{availableTopics.map(e=><option key={e.id} value={e.id}>{e.title} · {e.publishDate} · {e.platform}</option>)}{activeCalendars.length>0&&<option value="new">Add an independent post as a new topic</option>}</select></label>
      {calendarChoice==='new'&&<div className="sg-final-date"><label>Publication date<input type="date" min={dateKey()} value={publishDate} onChange={e=>setPublishDate(e.target.value)}/></label><label>Publication time<input type="time" value={publishTime} onChange={e=>setPublishTime(e.target.value)}/></label><small>Local timezone: {timezone}</small></div>}
      {!activeCalendars.length&&<p>Activate an approved matching strategy calendar first.</p>}
    </>}
    <button type="button" disabled={busy||!strategy.ready||(!linked&&!calendarChoice)||calendarChoice==='new'&&(!publishDate||!publishTime)} onClick={addCalendar}>{linked?'Update existing topic':'Add to Content Calendar'}</button>
    <p>Calendar association records the master and reviewed approval references, not uploaded files. Download temporary approved adaptations before closing the project; they are not retained on reload. This does not publish or schedule anything automatically.</p>
   </details>
   <div className="sg-final-publish"><h4>Schedule or publish</h4><p>Connected business account: not available in this workspace. Account-scoped social publishing and automatic scheduling are not connected for these destinations. Download the artwork and copy the approved caption for manual publishing.</p><button type="button" disabled title="No authorised destination integration">Schedule</button><button type="button" disabled title="No authorised destination integration">Publish Now</button></div>
   {!!record.deliveries?.length&&<details><summary>Delivery history</summary>{record.deliveries.slice().reverse().slice(0,10).map((d,i)=><p key={i}>{d.status==='exported'?'Export generated':'Failed'} · {d.filename??d.formatKey} · {new Date(d.at).toLocaleString()}{d.error?' — '+d.error:''}</p>)}</details>}
   <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={()=>setStage('adapt')}>Back to adaptations</button><button type="button" disabled={busy} onClick={onClose}>Return to project</button></footer>
  </>}
 </section>
 </dialog>
 {preview&&<BrandTokensContext.Provider value={s.tokens}><UniversalLivePreview doc={preview.doc} kit={s.kit} onClose={onPreviewClose}/></BrandTokensContext.Provider>}
 </>
}
