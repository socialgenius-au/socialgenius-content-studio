import {useInRouterContext} from 'react-router-dom'
import {JourneyScope} from '../../../components/common-design/JourneyScope'
import {UniversalHeader} from '../../../components/navigation/UniversalHeader'
import {useNavigationGuard} from '../../../components/navigation/navigationSafety'
import VisualJourney from '../../../components/common-design/VisualJourney'
import {journeyStep} from '../../../components/common-design/visualJourneyModel'
import {summaryVisual,artVisual,stageSource} from '../../../components/common-design/visualJourneyPreview'
import {COMMERCIAL_INTELLIGENCE_ENABLED} from '../../../services/commercialIntelligence'
import ResearchReference from '../../../components/commercial-intelligence/ResearchReference'
import { activeWorkspace, selectedWorkspace } from '../../../api/saasContext'
import {brandWorkspaceApi,type BrandWorkspace} from '../../../api/brandWorkspace'
import BrandKitWorkspace from './BrandKitWorkspace'
import BrandWorkspaceAccess from './BrandWorkspaceAccess'
import { saasApi, errorMessage } from '../../../api/saas'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, CircleHelp, Image, LayoutTemplate, Megaphone, Monitor, ShoppingBag, Smartphone, Sparkles, Save, Plus, Target, TrendingUp, Users, X } from 'lucide-react'
import type { BrandKitStore } from '../../../lib/carousel/assetsStore'
import { kitTokens, loadKitFonts, type BrandKit, type BrandKitSummary } from '../../../lib/carousel/brandKit'
import { themeById } from '../../../lib/carousel/layouts'
import { BrandTokensContext } from '../../../lib/carousel/brandContext'
import { withMediaToken } from '../../../api/mediaAccess'
import type { PostDocument } from '../../../lib/postDocument'
import { defaultFormatKeyFor } from '../../../lib/platformFormats'
import SlideView from '../../carousel-creator/components/SlideView'
import { GUIDED_STYLES, WIZARD_FORMATS, WIZARD_GOALS, guidedDocument, type GuidedInput } from '../guidedPost'
import './GuidedPostWizard.css'
import type { KeyValueStorage } from '../../../lib/carousel/storage'
import { clearGuidedDraft, GUIDED_TONES, initialGuidedDraft, readGuidedDraft, writeGuidedDraft, type GuidedDraftState } from '../guidedDraft'
import type { ExternalCreativeSeed } from '../../../components/common-design/ExternalCreativeWorkflow'
const STEPS=['Format','Business goal','Audience','Content','Brand & style','Review']
const GOAL_ICONS=[Target,CalendarDays,ShoppingBag,TrendingUp,BookOpen,Megaphone]
const GOAL_DESC=['Capture qualified enquiries.','Invite appointments or consultations.','Encourage product or service purchases.','Build recognition, trust and loyalty.','Share knowledge and useful insights.','Highlight a launch or a special offer.']
const TONES=GUIDED_TONES
function Card({selected,children,onClick,disabled=false}:{selected:boolean;children:ReactNode;onClick:()=>void;disabled?:boolean}){
  return <button type="button" className="sg-wizard-card" aria-pressed={selected} disabled={disabled} onClick={onClick}><span className="sg-wizard-check">{selected&&<Check size={17}/>}</span>{children}</button>
}
interface Props {storage:KeyValueStorage|null;draftKey:string;brandStore:BrandKitStore;onClose:()=>void;onBlank:()=>Promise<void>;onProjects:()=>void;onCreate:(doc:PostDocument,theme:string)=>Promise<void>;onMeta?:(seed:ExternalCreativeSeed)=>void;onWorkspaceSwitch?:(workspace:BrandWorkspace,draft:GuidedDraftState)=>Promise<void>}
export default function GuidedPostWizard({storage,draftKey,brandStore,onClose,onBlank,onProjects,onCreate,onMeta,onWorkspaceSwitch}:Props){
  const inRouter=useInRouterContext()
  const dialog=useRef<HTMLDialogElement>(null)
  const main=useRef<HTMLDivElement>(null)
  const [restored]=useState(()=>readGuidedDraft(storage,draftKey))
  const initial=useMemo(()=>restored??initialGuidedDraft(),[restored])
  const [step,setStep]=useState(initial.step)
  const [input,setInput]=useState(initial.input)
  const [platform,setPlatform]=useState(initial.platform)
  const [formatKey,setFormatKey]=useState(initial.formatKey)
  const [kitId,setKitId]=useState(initial.kitId)
  const [savedAt,setSavedAt]=useState(restored?.savedAt??'')
  const [saveError,setSaveError]=useState('')
  const [kits,setKits]=useState<BrandKitSummary[]|null>(null)
  const [kit,setKit]=useState<BrandKit|null>(null)
  const [kitError,setKitError]=useState('')
  const [kitBusy,setKitBusy]=useState(!!initial.kitId)
  const [styleId,setStyleId]=useState(initial.styleId)
  const [error,setError]=useState('')
  const workspace=selectedWorkspace()
  const [scope]=useState(activeWorkspace)
  const [catalogue,setCatalogue]=useState<Awaited<ReturnType<typeof brandWorkspaceApi.list>>|null>(null)
  const [workspaceError,setWorkspaceError]=useState('')
  const [switching,setSwitching]=useState(false)
  const [creating,setCreating]=useState(false)
  const [access,setAccess]=useState(false)
  const [audienceFromResearch,setAudienceFromResearch]=useState(!!initial.audienceFromResearch)
  const currentWorkspace=catalogue?.workspaces.find(w=>scope?w.id===scope:w.personal)
  const workspaceCanEdit=!onWorkspaceSwitch||!!currentWorkspace?.edit_projects
  const workspaceCanManage=!onWorkspaceSwitch||!!currentWorkspace?.manage_brand
  useEffect(()=>{if(!onWorkspaceSwitch)return;let live=true;brandWorkspaceApi.list().then(c=>{if(live)setCatalogue(c)}).catch(e=>{if(live)setWorkspaceError(errorMessage(e))});return()=>{live=false}},[scope])
  useEffect(()=>{if(catalogue&&!currentWorkspace&&catalogue.workspaces.length===1&&onWorkspaceSwitch){void onWorkspaceSwitch(catalogue.workspaces[0],initial).catch(e=>setWorkspaceError(errorMessage(e))) }},[catalogue,currentWorkspace])
  useEffect(()=>{if(step===5&&!kitId)setStep(4)},[step,kitId])
  const [allowedAlternatives,setAllowedAlternatives]=useState<number|null>(workspace?null:GUIDED_STYLES.length)
  const [entitlementError,setEntitlementError]=useState('')
  useEffect(()=>{if(!workspace)return;let live=true;saasApi.workspace(workspace).then(e=>{if(!live)return;setAllowedAlternatives(e.generation_active&&e.plan.config.features.post_creator&&e.remaining.posts!==null&&(e.remaining.posts??0)>0?Math.min(GUIDED_STYLES.length,e.plan.config.alternatives):0);if(e.remaining.posts===null)setEntitlementError('Monthly post allowance is not configured.');else if(!e.generation_active||!e.plan.config.features.post_creator||e.remaining.posts===0)setEntitlementError('New post generation is unavailable on this subscription. Existing projects remain accessible.')}).catch(e=>{if(live){setAllowedAlternatives(0);setEntitlementError(errorMessage(e))}});return()=>{live=false}},[workspace])
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const kitRequest=useRef(0)
  const change=(name:keyof GuidedInput,value:string)=>{if(name==='audience')setAudienceFromResearch(false);setInput(v=>({...v,[name]:value}))}
  const formats=WIZARD_FORMATS.filter(f=>f.platformKey===platform)
  const format=formats.find(f=>f.formatKey===formatKey)??formats.find(f=>f.formatKey===defaultFormatKeyFor(platform,'image'))??formats[0]??WIZARD_FORMATS[0]
  const platforms=Array.from(new Map(WIZARD_FORMATS.map(f=>[f.platformKey,f.platformLabel])))
  useEffect(()=>{dialog.current?.showModal();return()=>{dialog.current?.close()}},[])
  useEffect(()=>{main.current?.focus({preventScroll:true});main.current?.scrollTo({top:0,behavior:"auto"})},[step])
  useEffect(()=>{
    let active=true
    brandStore.list().then(list=>{if(active)setKits(list)}).catch(()=>{if(active)setKitError('Brand Kits could not be loaded. Reopen the wizard to retry.')})
    return()=>{active=false;kitRequest.current++}
  },[brandStore])
  async function pickKit(id:number|null,restoreLogo?:string){
    const request=++kitRequest.current
    setKitId(id);setKit(null);if(restoreLogo===undefined)change('logoId','');setKitError('');setKitBusy(!!id)
    if(!id)return
    try{const k=await brandStore.get(id);await loadKitFonts(k.kit,withMediaToken);if(request===kitRequest.current){
      setKit(k)
      if(restoreLogo===undefined)change('logoId',k.kit.logos[0]?.id??'')
      else if(restoreLogo&&!k.kit.logos.some(l=>l.id===restoreLogo)){change('logoId','');setKitError('The saved logo is no longer available. Choose an approved logo.');setStep(s=>Math.min(s,4))}
    }}
    catch{if(request===kitRequest.current){setKitError('Unable to load the selected brand. Choose an authorised Brand Kit.');setStep(s=>Math.min(s,4))}}
    finally{if(request===kitRequest.current)setKitBusy(false)}
  }
  useEffect(()=>{if(initial.kitId)void pickKit(initial.kitId,initial.input.logoId)},[brandStore])
  const draftState=useMemo<GuidedDraftState>(()=>({step,input,platform,formatKey:format.formatKey,kitId,styleId,audienceFromResearch}),[step,input,platform,format.formatKey,kitId,styleId,audienceFromResearch])
  const lastSnapshot=useRef(JSON.stringify(draftState))
  function persistDraft(){
    const saved=writeGuidedDraft(storage,draftKey,draftState)
    if(!saved){setSaveError('Draft could not be saved. Browser storage is unavailable or full.');return false}
    lastSnapshot.current=JSON.stringify(draftState);setSavedAt(saved.savedAt);setSaveError('');return true
  }
  useNavigationGuard(()=>{if(creating||busy){window.alert("Finish or cancel the current Brand Kit / guided creation operation.");return false}return lastSnapshot.current===JSON.stringify(draftState)&&!saveError||persistDraft()||window.confirm("The brief could not be saved. Leave without saving these changes?")})
  // Persist every changed field and step so refresh or closing the tab does not
  // require recreating the brief. The explicit Save button also verifies storage.
  useEffect(()=>{if(lastSnapshot.current!==JSON.stringify(draftState))persistDraft()},[draftState,storage,draftKey])
  function startOver(){
    if(!window.confirm('Start a new brief? This replaces your saved wizard draft.'))return
    if(storage&&!clearGuidedDraft(storage,draftKey)){setSaveError('Could not clear the saved draft. Try again.');return}
    ++kitRequest.current
    const fresh=initialGuidedDraft()
    lastSnapshot.current=JSON.stringify(fresh)
    setAudienceFromResearch(false);setStep(fresh.step);setInput(fresh.input);setPlatform(fresh.platform);setFormatKey(fresh.formatKey);setKitId(null);setKit(null);setKitBusy(false);setKitError('');setStyleId(fresh.styleId);setSavedAt('');setSaveError('');setError('')
  }
  const designs=useMemo(()=>step>=4&&(!onWorkspaceSwitch||currentWorkspace)?GUIDED_STYLES.slice(0,allowedAlternatives??0).map(s=>({style:s,doc:guidedDocument(input,format,s,kit)})):[],[step>=4,input,format,kit,allowedAlternatives,currentWorkspace])
  const chosen=designs.find(d=>d.style.id===styleId)
  const canContinue=[!!format,!!input.goal,!!input.audience.trim(),!!input.topic.trim()&&!!input.headline.trim(),!kitBusy&&!!kitId&&kit?.id===kitId&&!!chosen&&workspaceCanEdit&&!creating,!kitBusy&&!!kitId&&kit?.id===kitId&&!!chosen&&workspaceCanEdit&&!creating][step]
  const metaFormat=format.width+'x'+format.height
  const metaSupported=['1080x1080','1080x1350','1080x1920','1920x1080'].includes(metaFormat)
  function openMeta(){
    if(!kit||!onMeta||!metaSupported||scope)return
    if(!persistDraft()&&!window.confirm('Your brief could not be saved. Continue without a saved draft?'))return
    onMeta({kitId:kit.id,caption:input.caption,logoAssetId:kit.kit.logos.find(l=>l.id===input.logoId)?.asset_id??null,brief:{
      topic:input.topic,objective:input.goal,audience:input.audience,psychology:input.painPoint,
      headline:input.headline,copy:input.supporting,cta:input.cta,platform:format.platformLabel,
      format:metaFormat,style:chosen?.style.label??'',instructions:'Tone: '+input.tone,
    }})
  }
  async function finish(blank=false){
    if(lock.current||(!blank&&(!canContinue||!kit))||!workspaceCanEdit)return
    lock.current=true;setBusy(true);setError('')
    try{if(blank)await onBlank();else if(chosen)await onCreate(chosen.doc,chosen.style.theme)}
    catch(e){setError(e instanceof Error?e.message:'Could not create the post. Please try again.')}
    finally{lock.current=false;setBusy(false)}
  }
  function leave(action:()=>void){if(creating){window.alert('Finish or cancel Brand Kit creation first.');return}if((savedAt||lastSnapshot.current!==JSON.stringify(draftState)||saveError)&&!persistDraft()&&!window.confirm('Your brief could not be saved. Leave without a saved draft?'))return;action()}
  function preview(d:NonNullable<typeof chosen>){
    return <BrandTokensContext.Provider value={kit?kitTokens(kit.kit,themeById(d.style.theme)):undefined}><SlideView doc={d.doc} pageId={d.doc.pages[0].id}/></BrandTokensContext.Provider>
  }
  const contents=<>
    {inRouter&&<UniversalHeader/>}
    <header className="sg-wizard-header"><div className="sg-wizard-brand"><strong>Guided Post Creator</strong></div><div className="sg-wizard-header-actions"><VisualJourney title="Guided Post" previewFor={(_,i)=>{const src=stageSource(i,step);if(i===0)return summaryVisual(src,format.platformLabel,[format.label,format.width+' × '+format.height]);if(i===1)return summaryVisual(input.goal?src:'projected',input.goal||input.topic,[input.goal?input.topic:'Define the desired outcome']);if(i===2)return summaryVisual(input.audience?src:'projected',input.audience||input.topic,[input.painPoint]);if(i===3)return summaryVisual(input.headline?src:'projected',input.headline||input.topic||(input.audience?'For '+input.audience:input.goal),[input.supporting||input.painPoint,input.cta]);if(i>=4){const design=chosen??designs[0]??((input.headline||input.topic||input.audience||input.goal)&&(allowedAlternatives??0)>0?{style:GUIDED_STYLES[0],doc:guidedDocument({...input,topic:input.topic||input.goal,headline:input.headline||input.topic||(input.audience?'For '+input.audience.slice(0,70):input.goal),supporting:input.supporting||input.painPoint},format,GUIDED_STYLES[0],kit)}:undefined);if(design)return artVisual(i<=step&&chosen?'live':'projected',design.doc,i===4?'Style · '+design.style.label:'Editable design preview',undefined,kit?kitTokens(kit.kit,themeById(design.style.theme)):undefined);return summaryVisual('projected',input.headline||input.topic||input.audience||input.goal,[kit?.name,input.supporting||input.painPoint,input.cta],{colors:kit?Object.values(kit.kit.colors).filter((v):v is string=>typeof v==='string'):undefined})}}} steps={STEPS.map((label,i)=>journeyStep(String(i),label,['Choose the destination and canvas size.','Choose the outcome for this post.','Define who you want to reach.','Enter your headline and supporting copy.','Choose the brand and visual style.','Review before opening the editable design.'][i],[8,2,14,15,1,7][i]))} active={String(step)} completed={STEPS.slice(0,step).map((_,i)=>String(i))} onSelect={id=>setStep(Number(id))} canSelect={id=>!busy&&!creating&&Number(id)<=step}/>{!inRouter&&COMMERCIAL_INTELLIGENCE_ENABLED&&<button type="button" disabled={busy} onClick={()=>leave(()=>window.location.assign('/commercial-intelligence'))}>Commercial Intelligence</button>}<button type="button" disabled={busy||creating||kitBusy} onClick={startOver}>Start new brief</button><button type="button" disabled={busy} onClick={()=>leave(onProjects)}>My projects</button><button type="button" disabled={busy||creating||!workspaceCanEdit||!!workspace&&(!allowedAlternatives)} onClick={()=>leave(()=>void finish(true))}>Blank canvas</button><button type="button" aria-label="Close wizard" disabled={busy} onClick={()=>leave(onClose)}><X size={22}/></button></div></header>
    <nav className="sg-wizard-progress" aria-label="Creation progress">{STEPS.map((s,i)=><button type="button" key={s} disabled={busy||creating||i>step} aria-current={i===step?'step':undefined} onClick={()=>setStep(i)}><span>{i<step?<Check size={20}/>:i+1}</span><strong>{s}</strong></button>)}</nav>
    <div className="sg-wizard-content" ref={main} tabIndex={-1}>
      {step===0&&<><h1>Where will your post appear?</h1><p>Choose the platform and the size of your original design.</p><div className="sg-wizard-grid">{platforms.map(([key,label])=><Card key={key} selected={key===platform} onClick={()=>{setPlatform(key);setFormatKey('')}}><div className="sg-wizard-symbol">{key==='instagram'||key==='tiktok'?<Smartphone/>:<Monitor/>}</div><h2>{label}</h2><p>{WIZARD_FORMATS.filter(f=>f.platformKey===key).length} supported image formats</p></Card>)}</div><h2>Choose canvas size</h2><div className="sg-wizard-grid">{formats.map(f=><Card key={f.formatKey} selected={f.formatKey===format.formatKey} onClick={()=>setFormatKey(f.formatKey)}><div className="sg-wizard-symbol"><Image/></div><h2>{f.label}</h2><p>{f.width} × {f.height} · {f.ratio}</p></Card>)}</div></>}
      {step===1&&<><h1>What is your business goal?</h1><p>Choose the main outcome you want from this post.</p><div className="sg-wizard-grid">{WIZARD_GOALS.map((goal,i)=>{const Icon=GOAL_ICONS[i];return <Card key={goal} selected={input.goal===goal} onClick={()=>change('goal',goal)}><div className="sg-wizard-symbol"><Icon/></div><h2>{goal}</h2><p>{GOAL_DESC[i]}</p></Card>})}</div></>}
      {step===2&&<><h1>Who is this for?</h1><p>A clear audience and desired action make the creative more purposeful.</p><ResearchReference onAudience={(finding)=>{if(!input.audience||window.confirm('Replace your draft audience with this research reference?')){change('audience',finding.value.slice(0,500));setAudienceFromResearch(true)}}}/><div className="sg-wizard-fields"><label>Target audience<input value={input.audience} maxLength={500} placeholder="e.g. Restaurant owners and café owners" onChange={e=>change('audience',e.target.value)}/></label><div className="sg-wizard-grid">{['Business owners','Existing customers','Local community','New prospects','Industry professionals','General audience'].map(v=><Card key={v} selected={input.audience===v} onClick={()=>change('audience',v)}><div className="sg-wizard-symbol"><Users/></div><h2>{v}</h2></Card>)}</div><label>Audience need or pain point (optional)<textarea value={input.painPoint} onChange={e=>change('painPoint',e.target.value)} rows={2} maxLength={500}/></label><label>Desired action / CTA (optional)<input value={input.cta} placeholder="e.g. Contact us today" onChange={e=>change('cta',e.target.value)} maxLength={32}/></label><div className="sg-wizard-inline">{['Contact us','Learn more','Book a call','Shop now','Save this post'].map(v=><button type="button" aria-pressed={input.cta===v} key={v} onClick={()=>change('cta',v)}>{v}</button>)}</div></div></>}
      {step===3&&<><h1>What do you want to say?</h1><p>Enter the exact copy you want on your post. You can edit it later.</p><div className="sg-wizard-fields"><label>Topic / project name<input value={input.topic} maxLength={80} onChange={e=>change('topic',e.target.value)} placeholder="e.g. Turn packaging into brand power"/></label><label>Headline<input value={input.headline} onChange={e=>change('headline',e.target.value)} maxLength={80}/></label><label>Supporting copy (optional)<textarea rows={3} value={input.supporting} maxLength={145} onChange={e=>change('supporting',e.target.value)}/></label><h2>Tone of voice</h2><div className="sg-wizard-grid">{TONES.map(t=><Card selected={input.tone===t} key={t} onClick={()=>change('tone',t)}><div className="sg-wizard-symbol"><Megaphone/></div><h2>{t}</h2></Card>)}</div><label>Social caption (optional)<textarea rows={3} value={input.caption} maxLength={2200} onChange={e=>change('caption',e.target.value)}/></label></div></>}
      {step===4&&<><h1>Choose your brand and style</h1><p>Use an existing Brand Kit or create one in the active workspace.</p>
      {onWorkspaceSwitch&&<section className="sg-wizard-workspace"><div><strong>Active client workspace</strong><p>{currentWorkspace?.name??(catalogue?'Select an authorised workspace':'Checking workspace access…')}</p></div>
      {catalogue&&catalogue.workspaces.length>1&&<label>Switch workspace<select aria-label="Client workspace" value={currentWorkspace?.id??''} disabled={switching||busy||creating} onChange={e=>{const next=catalogue.workspaces.find(w=>w.id===e.target.value);if(!next||next.id===currentWorkspace?.id)return;if(!window.confirm('Switch client workspace? Your current brief is preserved. Selected branding and any research-derived audience will be cleared. Confirm the remaining brief text is appropriate for the new client.'))return;if(!persistDraft())return;setSwitching(true);setWorkspaceError('');void onWorkspaceSwitch(next,draftState).catch(e=>setWorkspaceError(errorMessage(e))).finally(()=>setSwitching(false))}}><option value="" disabled>Choose workspace</option>{catalogue.workspaces.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
      {catalogue?.platform_owner&&<button type="button" disabled={creating||switching} onClick={()=>setAccess(v=>!v)}>Manage workspace access</button>}
      {workspaceError&&<p role="alert">{workspaceError}</p>}{!workspaceCanEdit&&currentWorkspace&&<p role="status">Project creation is not permitted in this workspace.</p>}
      </section>}
      {access&&catalogue&&<BrandWorkspaceAccess workspaces={catalogue.workspaces} onClose={()=>setAccess(false)}/>}
      <div className="sg-wizard-brand-options">
       <Card selected={!creating} disabled={creating||switching||!currentWorkspace&&!!onWorkspaceSwitch} onClick={()=>setCreating(false)}><div className="sg-wizard-symbol"><LayoutTemplate/></div><h2>01 — Use Existing Brand Kit</h2><p>Choose approved branding for this workspace.</p>{kits?.length===0&&<p>No Brand Kits in this workspace. Create your first Brand Kit.</p>}</Card>
       <Card selected={creating} disabled={creating||switching||!workspaceCanManage} onClick={()=>{setCreating(true);setAccess(false)}}><div className="sg-wizard-symbol"><Plus/></div><h2>02 — Create New Brand Kit</h2><p>Save a new kit centrally without leaving your brief.</p>{!workspaceCanManage&&<p>Brand Kit creation is not authorised.</p>}</Card>
      </div>
      {creating?<BrandKitWorkspace store={brandStore} creationOnly onContinue={()=>setCreating(false)} onCancel={()=>setCreating(false)} onSaved={async k=>{setKitId(k.id);setKit(k);change('logoId',k.kit.logos[0]?.id??'');setKitError('');setKits(v=>[...(v??[]).filter(x=>x.id!==k.id),{id:k.id,name:k.name,primary:k.kit.colors.primary??null,logoCount:k.kit.logos.length,fontCount:k.kit.fonts.length,updatedAt:new Date().toISOString()}]);setCreating(false);void loadKitFonts(k.kit,withMediaToken).catch(()=>{});await brandStore.list().then(setKits).catch(()=>{})}}/>:
      <>{(currentWorkspace||!onWorkspaceSwitch)&&<div className="sg-wizard-grid">{kits?.map(k=><Card key={k.id} selected={kitId===k.id} onClick={()=>void pickKit(k.id)}><div className="sg-wizard-symbol" style={{background:k.primary??undefined}}><Image/></div><h2>{k.name}</h2><p>{k.logoCount} logos · {k.fontCount} fonts</p></Card>)}</div>}{kits===null&&!kitError&&<p>Loading Brand Kits…</p>}{kitBusy&&<p>Loading selected kit…</p>}{kitError&&<p role="alert">{kitError}</p>}{kit&&workspaceCanEdit&&<>{kit&&<div className="sg-wizard-fields"><div className="sg-wizard-swatches">{Object.entries(kit.kit.colors).filter(([,v])=>typeof v==='string').map(([k,v])=><div key={k}><span style={{background:String(v)}}/>{k}</div>)}</div><label>Approved logo<select value={input.logoId} onChange={e=>change('logoId',e.target.value)}><option value="">No logo</option>{kit.kit.logos.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</select></label></div>}<h2>Choose how to create</h2>{onMeta&&<div className="sg-wizard-grid"><button type="button" className="sg-wizard-card" disabled={!!scope||!kit||kitBusy||!metaSupported} onClick={openMeta}><div className="sg-wizard-symbol"><Sparkles/></div><h2>Generate with Meta AI</h2><p>Commercial artwork from your brief and Brand Kit, then review in Content Studio.</p>{scope?<p>Selected workspace Meta generation is not yet enabled.</p>:!kit?<p>Select a Brand Kit first.</p>:!metaSupported?<p>Choose a supported Meta pilot format.</p>:null}</button></div>}<h2>Native editable design alternatives</h2>{workspace&&allowedAlternatives===null&&<p>Checking subscription allowance…</p>}{entitlementError&&<p role="alert">{entitlementError}</p>}<div className="sg-wizard-grid sg-wizard-style-grid">{designs.map(d=><Card key={d.style.id} selected={styleId===d.style.id} onClick={()=>setStyleId(d.style.id)}><div className="sg-wizard-artwork">{preview(d)}</div><h2>{d.style.label}</h2><p>{d.style.description}</p></Card>)}</div></>}</>}
      </>}
      {step===5&&chosen&&!kitBusy&&!!kitId&&kit?.id===kitId&&workspaceCanEdit&&<><h1>Review your post</h1><p>Your selected design will become one editable master. The other alternatives are not saved.</p><div className="sg-wizard-review"><div className="sg-wizard-review-art" style={{maxWidth:Math.min(680,Math.round(590*format.width/format.height))}}>{preview(chosen)}</div><div className="sg-wizard-summary"><h2>Creative brief</h2>{[['Format',format.platformLabel+' · '+format.width+' × '+format.height],['Goal',input.goal],['Audience',input.audience],['CTA',input.cta||'None'],['Brand',kit?.name??'Select Brand Kit'],['Style',chosen.style.label],['Tone',input.tone]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}{input.caption&&<div><small>Caption</small><p>{input.caption}</p></div>}<p><CircleHelp size={17}/> Text, colours, shapes and approved logo can be edited in the existing design engine.</p></div></div></>}
      {step===5&&kitBusy&&<p>Restoring your Brand Kit…</p>}
      {step===5&&!chosen&&!kitBusy&&<p role="status">{allowedAlternatives===null?"Checking subscription allowance…":entitlementError||"Your saved style is not available on this plan. Go back and choose an available style."}</p>}
      {error&&<p role="alert" className="sg-wizard-error">{error}</p>}
    </div>
    <footer className="sg-wizard-footer"><button type="button" className="sg-wizard-secondary" disabled={busy||creating} onClick={()=>step===0?leave(onClose):setStep(s=>s-1)}><ArrowLeft size={20}/> {step===0?'Exit':'Back'}</button><div className="sg-wizard-save"><button type="button" className="sg-wizard-secondary" disabled={busy} onClick={persistDraft}><Save size={18}/> Save draft</button><span role="status" className={saveError?"sg-wizard-save-error":""}>{saveError||(savedAt?(workspace?"Saved in this session · ":"Saved on this browser · ")+new Date(savedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):"Step "+(step+1)+" of "+STEPS.length)}</span></div>{step===5&&onMeta&&<button type="button" className="sg-wizard-secondary" disabled={!!scope||!kit||kitBusy||busy||!metaSupported} onClick={openMeta}><Sparkles size={20}/> Generate with Meta AI</button>}<button type="button" className="sg-wizard-next" disabled={busy||creating||switching||!canContinue} onClick={()=>step===5?void finish():setStep(s=>s+1)}>{busy?'Creating…':step===5?'Open editable post':'Continue'} <ArrowRight size={20}/></button></footer>
  </>
  return <dialog ref={dialog} className="sg-wizard" aria-label="Guided Post Creator" onCancel={e=>{e.preventDefault();if(!busy)leave(onClose)}}>{inRouter?<JourneyScope>{contents}</JourneyScope>:contents}</dialog>
}
