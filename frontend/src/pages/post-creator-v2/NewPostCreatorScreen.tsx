import {positioningText} from '../../lib/creative/masterPositioning'
import {browserStorage} from '../../lib/carousel/storage'
import { studioBrandLogo } from '../../components/navigation/StudioBrand'
import {useNavigationGuard,useDepartureGuard,rememberCreatorRoute} from '../../components/navigation/navigationSafety'
import VisualJourney from '../../components/common-design/VisualJourney'
import {postJourney} from '../../components/common-design/visualJourneyModel'
import {documentJourneyPreview} from '../../components/common-design/visualJourneyPreview'
import CommercialIntelligence from '../../components/commercial-intelligence/CommercialIntelligence'
import {COMMERCIAL_INTELLIGENCE_ENABLED,commercialIntelligence} from '../../services/commercialIntelligence'
import { scopedSessionKey, activeWorkspace, selectWorkspace } from '../../api/saasContext'
import ExternalCreativeWorkflow, {type ExternalCreativeSeed} from '../../components/common-design/ExternalCreativeWorkflow'
import { videoStudioDraftsApi } from '../../api/client'
import {independentCopy} from './directorFinalisation'
import { useCallback, useEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { Bell, BookOpen, Check, ChevronDown, Cloud, Copy, Download, FolderOpen, Image, Layers, Play, Plus, Redo2, Star, Undo2, Sparkles, Target, Lightbulb, ListChecks, CalendarDays, Wand2 } from 'lucide-react'
import { authApi, carouselTemplatesApi } from '../../api/client'
import { useAuth } from '../../contexts/AuthContext'
import type { CarouselServer, ServerCarousel, ServerCarouselSummary } from '../../lib/carousel/serverStore'
import type { KeyValueStorage } from '../../lib/carousel/storage'
import { applyBrandKit, type BrandKit } from '../../lib/carousel/brandKit'
import { themeById } from '../../lib/carousel/layouts'
import { type BrandKitStore } from '../../lib/carousel/assetsStore'
import { templateDocumentFrom } from '../../lib/carousel/templates'
import { BrandTokensContext } from '../../lib/carousel/brandContext'
import { discardUnsynced, planRecovery, type UnsyncedRecord } from '../../lib/carousel/syncEngine'
import type { LibraryStore } from '../../lib/carousel/libraryStore'
import { allFormatOptions } from '../../lib/carousel/formats'
import { browserBackend, downloadBytes } from '../../lib/carousel/browserBackend'
import { exportAllSlidesZip, exportSlide, exportPdf } from '../../lib/carousel/exporter'
import { withMediaToken } from '../../api/mediaAccess'
import UniversalLivePreview from '../../components/common-design/UniversalLivePreview'
import ExportPanel from '../carousel-creator/components/ExportPanel'
import { AuthBanner, ConflictBanner, RecoveryPrompt, SaveBadge } from '../carousel-creator/components/SyncStatus'
import { usePostFormat } from './format/PostFormatContext'
import { createPostDocument, createBlankPostDocument, emptyBrief } from './workflow'
import { illustratedPage, illustratedTemplates } from './illustratedTemplates'
import { PostSessionProvider, usePostSession, type OpenedPost } from './session'
import PostWorkspace from './components/PostWorkspace'
import HoverToolRail from './components/HoverToolRail'
import GuidedPostWizard from './components/GuidedPostWizard'
import { clearGuidedDraft, guidedDraftKey, readGuidedDraft, transferableGuidedDraft, writeGuidedDraft } from './guidedDraft'
import { platformDocumentForFormat, releaseTemporaryPlatform, previewPlatforms, previewFormat as strategyPreviewFormat } from './platformPreview'
import BrandKitWorkspace from './components/BrandKitWorkspace'
import { productionLabel, canProduce, isCarouselProject } from '../carousel-creator/carouselProduction'
import StrategyRoom, { type StrategyTab } from './components/StrategyRoom'
import { useStrategyRoom, readStrategy, STRATEGY_ID, dueEntries, dateKey, plannedProjectId, postIdea, type Entry } from './strategyRoom'
import AiPostCreator from './components/AiPostCreator'
import CreativeRefinement from './components/CreativeRefinement'
import FinaliseDesign from './components/FinaliseDesign'
import ArtisticStyleSelection, { type DirectorContext } from './components/ArtisticStyleSelection'
import { emptyDirectorSession, type DirectorSession } from './directorSession'
import { touch } from '../../lib/carousel/ops'
import type { PostDocument } from '../../lib/postDocument'
import './NewPostCreatorScreen.css'

interface Props { server: CarouselServer; storage: KeyValueStorage | null; brandStore: BrandKitStore; libraryStore: LibraryStore }
type Dialog = 'platforms' | 'preview' | 'export' | 'projects' | 'template' | 'notifications' | 'account' | 'ai' | 'social-caption' | 'strategy-reminder'

function PostDialog({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className={`sg-post-dialog ${className}`} ref={dialog} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === dialog.current) onClose() }}>
    <section>
      <button type="button" className="sg-new-post-close" onClick={onClose} aria-label="Close dialog">×</button>
      <h2>{title}</h2>{children}
    </section>
  </dialog>
}

function ProjectList({ server, onCreate, onBlank, onOpen, onDuplicate }: { server: CarouselServer; onCreate: () => Promise<void>; onBlank: () => Promise<void>; onOpen: (id: string) => Promise<void>; onDuplicate: (id:string)=>Promise<void> }) {
  const [projects, setProjects] = useState<ServerCarouselSummary[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    server.list().then(list => { if (active) setProjects(list.filter(p=>!p.id.startsWith('sg_carousel_'))) })
      .catch(() => { if (active) setError('Projects could not be loaded.') })
    return () => { active = false }
  }, [server])
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open project.') }
    finally { setBusy(false) }
  }
  return <div className="sg-new-post-projects">
    <button type="button" disabled={busy} onClick={() => void run(onCreate)}><Plus size={17}/> New / resume post · Guided wizard</button><button type="button" disabled={busy} onClick={() => void run(onBlank)}>Start from blank canvas</button>
    {error && <p role="alert">{error}</p>}
    {projects === null && !error && <p>Loading projects…</p>}
    {projects?.some(p=>/^Untitled Post/i.test(p.title))&&<small>Untitled projects and older platform-specific names may be historical drafts. Inspect each before deleting; no automatic cleanup.</small>}
    {projects?.map(p => <div key={p.id} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:6}}>
      <button type="button" disabled={busy} onClick={() => void run(() => onOpen(p.id))}>{p.title} <small>{p.platformKey} · {p.formatKey} · {p.slideCount} {p.slideCount === 1 ? 'page' : 'pages'} · Modified {new Date(p.updatedAt).toLocaleDateString()}</small></button>
      <button type="button" disabled={busy} aria-label={'Duplicate '+p.title} title="Duplicate project" onClick={()=>void run(()=>onDuplicate(p.id))}><Copy size={17}/></button>
    </div>)}
  </div>
}

function Wordmark() {
  const leave=useDepartureGuard(),{user}=useAuth()
  return <a className="sg-new-post-brand" href="/home" onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(user)rememberCreatorRoute(user.id,window.location.pathname,window.location.search);void leave().then(ok=>{if(ok)window.location.assign('/home')})}}><img src={studioBrandLogo} alt=""/><span><strong>Social Genius</strong><small>The Positioning People</small></span></a>
}

function Editor({ server, brandStore, onCreate, onBlank, onOpen, onCreativeDirector, onExternalCreative }: { brandStore:BrandKitStore;server: CarouselServer; onCreate: () => Promise<void>; onBlank: () => Promise<void>; onOpen: (id: string) => Promise<void>; onCreativeDirector: (context: DirectorContext, linked?: (id:string)=>Promise<void>) => void; onExternalCreative:()=>void }) {
  const s = usePostSession()
  const { user, logout } = useAuth()
  const restricted=user?.role==='post_creator_client'
  const [oldPassword,setOldPassword]=useState(''),[newPassword,setNewPassword]=useState(''),[passwordMessage,setPasswordMessage]=useState(''),[passwordBusy,setPasswordBusy]=useState(false)
  const changePassword=async()=>{setPasswordBusy(true);setPasswordMessage('');try{if(!await s.saveNow()||(strategy.ready&&!await strategy.save()))throw Error('Save your work before changing your password.');await authApi.changePassword(oldPassword,newPassword);logout()}catch(e){const detail=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;setPasswordMessage(typeof detail==='string'?detail:e instanceof Error?e.message:'Password could not be changed.')}finally{setPasswordBusy(false)}}
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [refinementOpen,setRefinementOpen]=useState(false)
  const [refinementInstruction,setRefinementInstruction]=useState<string|undefined>()
  const [finaliseOpen,setFinaliseOpen]=useState(false)
  const [adaptationEditing,setAdaptationEditing]=useState(false)
  const [aiBusy,setAiBusy]=useState(false)
  const strategy=useStrategyRoom(server)
  useNavigationGuard(async()=>{
    if(aiBusy){window.alert('Your current operation is still running. Wait before leaving this project.');return false}
    if(!await s.saveNow()||(strategy.ready&&!await strategy.save())){window.alert('Your project or strategy could not be saved. Resolve the save issue before leaving.');return false}
    return true
  })
  const directorStrategy = strategy.ready && s.kit?.id ? strategy.data.versions.filter(v=>v.brandKitId===s.kit?.id).slice(-1)[0]?.decisions : undefined
  const [strategyTab,setStrategyTab]=useState<StrategyTab|'editor'|'brand'|'intelligence'>(()=>{const tab=new URLSearchParams(window.location.search).get('strategyTab');return tab==='calendar'?'calendar':COMMERCIAL_INTELLIGENCE_ENABLED&&tab==='intelligence'?'intelligence':'editor'})
  const [refreshCount,setRefreshCount]=useState<number|null>(null)
  useEffect(()=>{if(!COMMERCIAL_INTELLIGENCE_ENABLED||user?.role!=='admin')return;let active=true;commercialIntelligence.refreshRequests().then(q=>{if(active)setRefreshCount(q.filter(r=>r.status==='requested').length)}).catch(()=>{if(active)setRefreshCount(null)});return()=>{active=false}},[dialog,user?.role])
  const [activeBrand,setActiveBrand]=useState<BrandKit|null>(null)
  const [brandList,setBrandList]=useState(s.kits)
  useEffect(()=>{setBrandList(s.kits)},[s.kits])
  const [planned,setPlanned]=useState<Entry|null>(null)
  const [plannedKit,setPlannedKit]=useState<BrandKit|null>(null)
  const [launchBusy,setLaunchBusy]=useState(false)
  const launchLock=useRef(false),reminded=useRef(false)
  const due=dueEntries(strategy.data)
  const planVersion=planned?strategy.data.versions.find(v=>v.version===planned.version):undefined
  useEffect(()=>{if(!strategy.loading&&strategy.ready&&due.length&&!reminded.current&&!dialog&&!finaliseOpen&&!refinementOpen){reminded.current=true;setDialog('strategy-reminder')}},[strategy.loading,strategy.ready,due.length,dialog,finaliseOpen,refinementOpen])
  const [captionDraft,setCaptionDraft]=useState('')
  const [hashtagDraft,setHashtagDraft]=useState('')
  const [modeOpen, setModeOpen] = useState(false)
  const mode = useRef<HTMLDivElement>(null)
  const [notice, setNotice] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [templateIndustries, setTemplateIndustries] = useState('')
  const [templateTags, setTemplateTags] = useState('')
  const [shareMaster, setShareMaster] = useState(false)
  const [nameConflict, setNameConflict] = useState<{ id: number; name: string; replaceable: boolean }[]>([])
  const [knownIndustries, setKnownIndustries] = useState<string[]>([])
  const [knownTags, setKnownTags] = useState<string[]>([])
  const openTemplateDialog = async () => {
    setTargets([]); setNameConflict([]); setShareMaster(false); setTemplateName(s.doc.title + ' Template'); setTemplateIndustries(''); setTemplateTags(''); setNotice(''); setDialog('template')
    try {
      const { data } = await carouselTemplatesApi.list({library:"personal"})
      const collect = (label: string) => Array.from(new Set<string>((data as { description: string }[]).flatMap(t => (t.description.split(' | ').find(v => v.startsWith(label + ': '))?.slice(label.length + 2) ?? '').split(',').map(v => v.trim()).filter(Boolean)))).sort()
      setKnownIndustries(collect('Industries')); setKnownTags(collect('Tags'))
    } catch { setNotice('Existing classifications could not be loaded. You can still enter new ones.') }
  }
  const [templateRevision, setTemplateRevision] = useState(0)
  const [selectedTemplate,setSelectedTemplate] = useState<{id:number;name:string}|null>(null)
  const deleteSelectedTemplate = async () => {
    if(!selectedTemplate || busy)return
    if(!window.confirm('Permanently delete template "'+selectedTemplate.name+'"? Existing projects and artwork will remain.'))return
    setBusy(true)
    try {await carouselTemplatesApi.delete(selectedTemplate.id);setSelectedTemplate(null);setTemplateRevision(v=>v+1);setNotice('Template deleted.')}
    catch(e){setNotice(e instanceof Error?e.message:'Template deletion failed.')}
    finally{setBusy(false)}
  }
  const [busy, setBusy] = useState(false)
  const formats = allFormatOptions()
  const recommended = previewPlatforms.flatMap(platform=>{
    const options=formats.filter(f=>f.platformLabel.toLowerCase()===platform.toLowerCase())
    const ratio=platform==='Instagram'?'4:5':platform==='TikTok'?'9:16':platform==='X'||platform==='YouTube'?'16:9':platform==='Pinterest'?'2:3':platform==='Google Business Profile'?'4:3':'1:1'
    const f=options.find(p=>p.ratio===ratio&&/feed|photo|post/i.test(p.label)&&!/story|reel|video|cover|profile/i.test(p.label))??options.find(p=>p.ratio===ratio)??options[0]
    return f?[f]:[]
  })
  const advancedFormats=formats.filter(f=>!recommended.includes(f))
  const [targets,setTargets] = useState<string[]>([])
  const formatKey = (f: {platformKey:string;formatKey:string}) => f.platformKey+'/'+f.formatKey
  const chosen = formats.filter(f=>targets.includes(formatKey(f)))
  const variants = chosen.length ? chosen.map(f=>({label:f.platformLabel+' '+f.label,doc:platformDocumentForFormat(s.doc,f,s.tokens)})) : [{label:'Current format',doc:s.doc}]
  const printDesign = async () => {
    setBusy(true)
    try {
      await document.fonts.ready
      const file=await exportPdf(s.doc,browserBackend(),{tokens:s.tokens,resolveUrl:withMediaToken})
      downloadBytes(file.name,file.mime,file.bytes)
      setNotice('Print-ready PDF downloaded. Open it and choose Print.')
    } catch(e){setNotice(e instanceof Error?e.message:'Print preparation failed.')} finally{setBusy(false)}
  }
  const savingVariants=useRef(false)
  const saveVariants = async (action:'project'|'export'|'saveAs') => {
    if(savingVariants.current)return
    savingVariants.current=true;setBusy(true);setNotice('')
    const completed:string[]=[]
    try {
      if(action==='project'){
        if(!await s.saveNow())throw Error('Master project could not be saved.')
        setNotice('Master saved successfully in its original format. No platform copies created.');return
      }
      if(action==='saveAs'){
        if(variants.length!==1)throw Error('Choose a single format for an independent Save As project.')
        const v=variants[0],name=window.prompt('Name the independent project', (s.doc.title+' – '+v.label).slice(0,80))?.trim()
        if(!name)return
        await server.create(independentCopy(v.doc,name),{themeId:s.state.themeId})
        setNotice('Independent project saved as '+name+'. The original master was not changed.');return
      }
      for(const v of variants){
        const options={tokens:s.tokens,resolveUrl:withMediaToken,fileBase:(s.doc.title+'-'+v.label).replace(/[^a-z0-9_-]/gi,'-')}
        const file=v.doc.pages.length===1?await exportSlide(v.doc,0,'png',browserBackend(),options):await exportAllSlidesZip(v.doc,'png',browserBackend(),options)
        downloadBytes(file.name,file.mime,file.bytes);releaseTemporaryPlatform(s.doc,v.doc.format)
        completed.push(v.label)
      }
      setNotice('Download prepared: '+completed.join(', ')+'. No permanent project copies created.')
    }catch(e){setNotice('Completed: '+(completed.join(', ')||'none')+'. '+(e instanceof Error?e.message:'Operation failed.'))}finally{savingVariants.current=false;setBusy(false)}
  }
  useEffect(() => {
    if (!notice || dialog) return
    const timeout = window.setTimeout(() => setNotice(''), 5000)
    return () => window.clearTimeout(timeout)
  }, [notice, dialog])
  const activeIndex = s.doc.pages.findIndex(page => page.id === s.state.activeSlideId)
  const initials = user?.username.split(/[^a-zA-Z0-9]+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase() || 'SG'

  useEffect(() => {
    const dismiss = (event: PointerEvent) => { if (!mode.current?.contains(event.target as Node)) setModeOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setModeOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape) }
  }, [])

  const saveTemplate = async (replaceId?: number) => {
    if (!templateName.trim() || busy) return
    setBusy(true)
    try {
      const payload = { shared: shareMaster, name: templateName.trim(), description: ['Editable Post Creator template', templateIndustries.trim() && `Industries: ${templateIndustries.trim()}`, templateTags.trim() && `Tags: ${templateTags.trim()}`].filter(Boolean).join(' | '), kind: 'layout', document: templateDocumentFrom(s.doc, [s.state.activeSlideId || s.doc.pages[0].id]) }
      if (replaceId !== undefined) {
        if (shareMaster || !nameConflict.some(m => m.id === replaceId && m.replaceable)) return
        await carouselTemplatesApi.update(replaceId, { name: payload.name, description: payload.description, document: payload.document })
      } else if(chosen.length){
        const completed:string[]=[]
        for(const v of variants){
          const suffix=' – '+v.label
          try{await carouselTemplatesApi.create({...payload,name:payload.name.slice(0,120-suffix.length)+suffix,document:templateDocumentFrom(v.doc,[s.state.activeSlideId || v.doc.pages[0].id])})}
          catch(e){throw new Error('Saved: '+(completed.join(', ')||'none')+'. Could not save '+v.label+'. Check existing names before retrying.')}
          completed.push(v.label)
        }
      } else await carouselTemplatesApi.create(payload)
      setNameConflict([])
      setTemplateRevision(v => v + 1)
      setDialog(null)
      setNotice('Template saved. Find it under Design → Templates.')
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: { code?: string; matches?: typeof nameConflict } | string } } })?.response?.data?.detail
      if (typeof detail === 'object' && detail?.code === 'template_name_exists' && Array.isArray(detail.matches)) {
        setNameConflict(detail.matches); setNotice('')
      } else setNotice(typeof detail === 'string' ? detail : error instanceof Error ? error.message : 'Template could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const ensureSaved = async (action: () => Promise<void>) => {
    if(strategy.ready&&!await strategy.save())throw Error('Save the Strategy Room before opening another project.')
    if (!await s.saveNow()) throw new Error('Save this project before opening another.')
    await action()
    setDialog(null)
  }

  const openStrategyProject=async(id:string)=>{try{await ensureSaved(async()=>{const p=await server.get(id);if(isCarouselProject(p)){if(restricted)throw Error('Your account role is restricted to Post Creator.');window.location.assign('/carousel-creator?doc='+encodeURIComponent(id));return}await onOpen(id)})}catch(e){setNotice(e instanceof Error?e.message:'Could not open linked project.')}}
  const launchPlanned=async(entry:Entry)=>{
    if(launchLock.current)return
    launchLock.current=true;setLaunchBusy(true);setNotice('')
    try{
      const current=strategy.current.current.entries.find(x=>x.id===entry.id)
      if(!current||!canProduce(strategy.current.current,current))throw Error('Approve the topic and activate its calendar first.')
      entry=current
      const v=strategy.current.current.versions.find(x=>x.version===entry.version)
      if(!v||!entry.approved||!strategy.current.current.calendarVersions.includes(entry.version))throw Error('Approve the strategy and activate the calendar before creating.')
      if(!await strategy.save()||!await s.saveNow())throw Error('Save the workspace and current project first.')
      if(entry.format==='Carousel'){
        if(restricted)throw Error('Your account role is restricted to Post Creator. Ask your administrator for Carousel Creator access.')
        window.location.assign('/carousel-creator?topic='+encodeURIComponent(entry.id));return
      }
      if(entry.format==='Reel'){
        if(restricted)throw Error('Your account role is restricted to Post Creator. Ask your administrator for Reel Creator access.')
        // Server reads the approved topic, snapshots its Brand Kit and atomically links one native draft.
        const {data}=await videoStudioDraftsApi.openOrCreateReel({pathway:'calendar',request_key:'calendar:'+entry.id,topic_id:entry.id})
        if(!Number.isSafeInteger(data.id)||data.id<=0)throw Error('The Reel master could not be opened.')
        window.location.assign('/reel-creator?draft='+data.id);return
      }
      const id=entry.projectId??plannedProjectId(entry.id)
      let exists=false
      try{await server.get(id);exists=true}catch(e){if((e as {kind?:string})?.kind!=='not_found')throw e}
      if(exists){strategy.change(d=>({...d,entries:d.entries.map(x=>x.id===entry.id?{...x,projectId:id,status:x.status==='planned'?'created':x.status}:x)}));if(!await strategy.save())throw Error('The project exists but the calendar link could not be saved. Retry without generating again.');await onOpen(id);setDialog(null);return}
      if(entry.projectId)throw Error('The linked project was not found. Recover it before creating another.')
      const kit=v.brandKitId?await brandStore.get(v.brandKitId):null
      setPlannedKit(kit);setPlanned(entry);setDialog('ai')
    }catch(e){setNotice(e instanceof Error?e.message:'Could not open the planned brief.');setDialog(null)}
    finally{launchLock.current=false;setLaunchBusy(false)}
  }

  return <div className="sg-new-post sg-creator-gold">
    <header className="sg-new-post-header">
      <Wordmark/>
      {restricted?<span className="sg-new-post-studio">Post Creator workspace</span>:<a className="sg-new-post-studio" href="/dashboard"><Play size={23}/> Content Studio</a>}
      <div className="sg-post-header-menu" ref={mode}>
        <button type="button" aria-label="Creator mode" aria-expanded={modeOpen} onClick={() => setModeOpen(value => !value)}><Image size={21}/> Post Creator <ChevronDown size={17}/></button>
        {modeOpen && <div className="sg-post-mode-options">
          <button type="button" onClick={() => setModeOpen(false)}><Image size={20}/> <span><strong>Post Creator</strong> (Single Design)</span><Check size={18}/></button>
          {!restricted&&<a href="/carousel-creator"><Layers size={20}/> <span><strong>Carousel Creator</strong> (Multi-Slide Design)</span></a>}
        </div>}
      </div>
      <button type="button" className="sg-new-post-ai" onClick={()=>{setPlanned(null);setPlannedKit(null);setDialog('ai')}}><Sparkles size={18}/> Create with ChatGPT</button>
      <button type="button" onClick={()=>void ensureSaved(async()=>onExternalCreative()).catch(e=>setNotice(e instanceof Error?e.message:String(e)))}>Import External AI Creative</button>
      {s.doc.context.message?.socialCaption!==undefined&&<button type="button" onClick={()=>{setCaptionDraft(s.doc.context.message?.socialCaption??'');setHashtagDraft((s.doc.context.message?.hashtags??[]).join(' '));setDialog('social-caption')}}>Social caption</button>}
      <div className="sg-new-post-spacer"/>
      <button type="button" className="sg-post-header-icon" aria-label="Undo" disabled={!s.state.past.length} onClick={() => s.dispatch({ type: 'undo' })}><Undo2 size={23}/></button>
      <button type="button" className="sg-post-header-icon" aria-label="Redo" disabled={!s.state.future.length} onClick={() => s.dispatch({ type: 'redo' })}><Redo2 size={23}/></button>
      <span className="sg-new-post-status" role="status"><Cloud size={21}/>{['failed', 'conflict', 'auth'].includes(s.sync.status) ? 'Save needs attention' : s.sync.unsaved ? 'Saving…' : 'Autosaved'}</span>
      <button type="button" disabled={busy||!selectedTemplate} title={selectedTemplate?'Delete '+selectedTemplate.name:'Select a saved template first'} onClick={()=>void deleteSelectedTemplate()}>Delete template</button>
      <button type="button" disabled={busy} onClick={() => {setTargets([]);setNotice('');setDialog('platforms')}}><FolderOpen size={19}/> Save Project</button>
      <button type="button" onClick={()=>setDialog('preview')}>Live Preview</button>
      <button type="button" className="sg-new-post-export" onClick={()=>{setStrategyTab('editor');setFinaliseOpen(true)}}><Check size={18}/> Finalise Design</button>
      <button type="button" disabled={busy} onClick={()=>void printDesign()}>Print</button>
      <button type="button" className="sg-post-save-template" aria-label="Save as Template" onClick={() => void openTemplateDialog()}><Star size={19}/> <span>Save as Template</span></button>
      <button type="button" className="sg-new-post-export" onClick={() => setDialog('export')}><Download size={19}/> Export <ChevronDown size={16}/></button>
      <button type="button" className="sg-post-header-icon sg-post-notifications" aria-label="Notifications" onClick={() => setDialog('notifications')}><Bell size={23}/>{COMMERCIAL_INTELLIGENCE_ENABLED&&!!refreshCount&&<small className="sg-rail-count">{refreshCount}</small>}</button>
      {strategyTab==='editor'&&<VisualJourney title="Post Creator" steps={postJourney} active={finaliseOpen?'review':dialog==='preview'?'adapt':dialog==='export'?'export':'design'} previewFor={documentJourneyPreview({doc:s.doc,active:finaliseOpen?'review':dialog==='preview'?'adapt':dialog==='export'?'export':'design',pageId:s.state.activeSlideId,tokens:s.tokens,brief:[s.workflow.brief.audience,s.workflow.brief.goal,s.workflow.brief.keyMessage],brand:s.kit?.name,adaptation:chosen.length?variants[0]?.doc:undefined})}/>}
      <button type="button" className="sg-post-avatar" aria-label="Account" onClick={() => setDialog('account')}>{initials}</button>
    </header>
    {notice && !dialog && <div className="sg-new-post-notice" role="status">{notice}<button type="button" aria-label="Dismiss status" onClick={() => setNotice('')}>×</button></div>}
    {['conflict', 'auth', 'failed'].includes(s.sync.status) && <div className="sg-new-post-conflict">
      <ConflictBanner state={s.sync} busy={busy} onKeepMine={() => { setBusy(true); void s.resolveConflict('keep-mine').finally(() => setBusy(false)) }} onUseServer={() => { setBusy(true); void s.resolveConflict('use-server').finally(() => setBusy(false)) }}/>
      <AuthBanner state={s.sync}/>
      {s.sync.status === 'failed' && <div className="rounded bg-white p-3"><SaveBadge state={s.sync} onRetry={s.retry}/></div>}
    </div>}
    <div className="sg-new-post-main sg-workflow-layout">
    <HoverToolRail className="sg-strategy-nav sg-workflow-rail" label="Content workflow" side="right">
      {COMMERCIAL_INTELLIGENCE_ENABLED&&<button type="button" aria-label="Commercial Intelligence" aria-pressed={strategyTab==='intelligence'} onClick={()=>setStrategyTab('intelligence')}><BookOpen size={20}/></button>}
      {([['brand','Brand Kit',Target],['strategy','Content Strategy',Lightbulb],['plan','Content Plan',ListChecks],['calendar','Content Calendar',CalendarDays],['editor','Post Creator',Image]] as const).map(([key,label,Icon])=><button key={key} type="button" aria-label={label} aria-pressed={strategyTab===key} onClick={()=>setStrategyTab(key)}><Icon size={20}/></button>)}
      <button type="button" aria-label="AI Creative Director" onClick={()=>void ensureSaved(async()=>onCreativeDirector({
        kit:s.kit, brief:s.workflow.brief, references:s.workflow.references, brandName:s.kit?.name, visualDirection:directorStrategy?.visual,
        businessContext:[s.workflow.brief.product,s.workflow.brief.keyMessage].filter(Boolean).join(' · '),
        instructions:s.workflow.brief.instructions, objective:[s.workflow.brief.goal,directorStrategy?.objective].filter(Boolean).join(' · '),
        audience:[s.workflow.brief.audience,s.workflow.insights.audience,directorStrategy?.audience].filter(Boolean).join(' · '),
        contentStrategy:[positioningText(strategy.data,s.kit?.id),directorStrategy?.positioning,directorStrategy?.message,directorStrategy?.pillars].filter(Boolean).join('\n'),
      })).catch(e=>setNotice(e instanceof Error?e.message:'Could not save current project.'))}><Sparkles size={20}/></button>
      {strategyTab==='editor'&&<button type="button" aria-label="Creative Assistant" onClick={()=>{setRefinementInstruction(undefined);setRefinementOpen(true)}}><Wand2 size={20}/></button>}
      {due.length>0&&<button type="button" aria-label={'Due today / overdue · '+due.length} onClick={()=>setDialog('strategy-reminder')}><Bell size={20}/><small className="sg-rail-count">{due.length}</small></button>}
    </HoverToolRail>
    <div className="sg-workflow-content">
      {strategyTab==='intelligence'?<CommercialIntelligence/>:strategyTab==='editor'?(!adaptationEditing&&<PostWorkspace onLivePreview={()=>setDialog('preview')} onProjects={() => setDialog('projects')} templateRevision={templateRevision} onTemplateSelected={setSelectedTemplate} selectedTemplateId={selectedTemplate?.id ?? null}/>):strategyTab==='brand'?<BrandKitWorkspace store={brandStore} selected={strategy.data.brandKitId??s.kit?.id} onSaved={async kit=>{setActiveBrand(kit);setBrandList(await brandStore.list());strategy.change(d=>({...d,brandKitId:kit.id,brand:kit.kit.brand_names[0]?.text||kit.name}));await s.chooseKit(kit.id);if(!await strategy.save())throw Error('Brand Kit saved, but strategy selection could not be saved.');}} onContinue={()=>setStrategyTab('strategy')}/>:<StrategyRoom brandStore={brandStore} store={strategy} tab={strategyTab} onTab={setStrategyTab} kits={brandList} onCreate={entry=>void launchPlanned(entry)} onOpen={id=>void openStrategyProject(id)}/>}
    </div>
    </div>
    <CreativeRefinement open={refinementOpen} initialInstruction={refinementInstruction} onClose={()=>setRefinementOpen(false)}/>
    <FinaliseDesign open={finaliseOpen} onClose={()=>setFinaliseOpen(false)} onEditingChange={setAdaptationEditing} onRefine={instruction=>{setFinaliseOpen(false);setRefinementInstruction(instruction);setRefinementOpen(true)}} server={server} strategy={strategy}/>
    {dialog==='strategy-reminder'&&<PostDialog title={'Your content creation reminders'} onClose={()=>setDialog(null)}>
      <p>{due.length?('You have '+due.length+' approved content task'+(due.length===1?'':'s')+' due today or overdue.'):'No content creation tasks are due.'}</p>
      {due.map(entry=><div className="sg-strategy-reminder" key={entry.id}><div><strong>{entry.title}</strong><p>{entry.createDate} · {entry.platform} · {entry.format}</p><small>{entry.objective}</small></div><button disabled={launchBusy} type="button" onClick={()=>void launchPlanned(entry)}>{productionLabel(entry)}</button><button type="button" disabled={launchBusy} onClick={()=>{strategy.change(d=>({...d,snoozed:{...d.snoozed,[entry.id]:dateKey()}}));void strategy.save()}}>Remind me tomorrow</button></div>)}
      <button type="button" onClick={()=>{setStrategyTab('calendar');setDialog(null)}}>Open calendar / reschedule</button>
    </PostDialog>}
    {dialog === 'ai' && <PostDialog title="Create with ChatGPT" onClose={()=>{if(!aiBusy)setDialog(null)}}>
      {planned&&planVersion&&<p>Approved strategy v{planVersion.version} · {planned.title} · {planned.platform}. Review the prefilled brief and select artwork before generating.</p>}
      {planned&&planVersion&&<button type="button" disabled={aiBusy} onClick={()=>void ensureSaved(async()=>{
        const calendar={entryId:planned.id,strategyVersion:planVersion.version,creationDate:planned.createDate,publicationDate:planned.publishDate,projectId:plannedProjectId(planned.id)}
        onCreativeDirector({kit:plannedKit,brandName:planVersion.brand,audience:planned.audience,objective:planned.objective,visualDirection:planned.visual,businessContext:planVersion.decisions.positioning,instructions:planned.visual,contentStrategy:[positioningText(strategy.data,planVersion.brandKitId),planVersion.decisions.message,planVersion.decisions.pillars,planVersion.decisions.voice,planVersion.decisions.differentiation].join(' · '),brief:{...emptyBrief(),title:planned.title,keyMessage:planned.message,cta:planned.cta,audience:planned.audience,goal:planned.objective,instructions:planned.visual,brandKitId:plannedKit?.id??null},calendar,references:planVersion.references.flatMap(r=>r.assetId?[{id:r.id,assetId:r.assetId,url:r.url,name:r.name,note:r.note}]:[])},async id=>{
          strategy.change(d=>({...d,entries:d.entries.map(e=>e.id===planned.id?{...e,projectId:id,status:'created'}:e)}))
          if(!await strategy.save())throw Error('Post saved, but the calendar link could not be saved. Retry Edit Design.')
        })
      }).catch(e=>setNotice(e instanceof Error?e.message:'Could not open approved brief.'))}><Sparkles size={16}/> Use AI Creative Director</button>}
      <AiPostCreator key={planned?.id??'manual'} format={planned?strategyPreviewFormat(planned.platform):s.doc.format} kit={planned?plannedKit:activeBrand??s.kit} initial={planned&&planVersion?{idea:postIdea(planned,planVersion),brand:planVersion.brand,audience:planned.audience,mode:'placeholder'}:undefined} onBusy={setAiBusy} onCreate={async doc=>{
        if(strategy.ready&&!await strategy.save())throw Error('Save the Strategy Room before opening the new project.')
        if(planned&&planVersion)doc=touch({...doc,id:plannedProjectId(planned.id),context:{...doc.context,workflow:{...doc.context.workflow,strategyLink:{entryId:planned.id,strategyVersion:planVersion.version,creationDate:planned.createDate,publicationDate:planned.publishDate}}}})
        if(!await s.saveNow())throw Error('Your current project could not be saved. Keep this preview and retry saving it after resolving the current project.')
        let id=doc.id
        try {
          id=(await server.create(doc,{themeId:s.state.themeId,activeSlideId:doc.pages[0].id})).id
        } catch (error) {
          // If a previous save reached the server before a connection loss, reopen it rather than charge or create another design.
          try { await server.get(doc.id) } catch { throw error }
        }
        if(planned){strategy.change(d=>({...d,entries:d.entries.map(e=>e.id===planned.id?{...e,projectId:id,status:'created'}:e)}));if(!await strategy.save())throw Error('The new project is saved but the calendar link was not saved. Retry saving this preview; no new AI call is needed.')}
        await onOpen(id)
        setDialog(null)
      }}/>
    </PostDialog>}
    {dialog === 'social-caption' && <PostDialog title="Social caption and hashtags" onClose={()=>setDialog(null)}>
      <label>Caption<textarea rows={6} maxLength={1500} value={captionDraft} onChange={e=>setCaptionDraft(e.target.value)}/></label>
      <label>Hashtags<textarea rows={2} maxLength={440} value={hashtagDraft} onChange={e=>setHashtagDraft(e.target.value)}/></label>
      <button type="button" onClick={()=>{s.dispatch({type:'commitDoc',doc:touch({...s.doc,context:{...s.doc.context,message:{...s.doc.context.message,socialCaption:captionDraft,hashtags:hashtagDraft.split(/\s+/).filter(Boolean).slice(0,8)}}})});setDialog(null)}}>Save caption</button>
      <button type="button" onClick={()=>void navigator.clipboard.writeText(captionDraft+'\n\n'+hashtagDraft).then(()=>setNotice('Social caption copied.')).catch(()=>setNotice('Copy the caption manually.'))}>Copy caption & hashtags</button>
      <small>Saved with this project. Social publishing and scheduling are not connected yet.</small>
    </PostDialog>}
    {dialog === 'preview' && <BrandTokensContext.Provider value={s.tokens}><UniversalLivePreview doc={s.doc} kit={s.kit} server={server} initialPageId={s.state.activeSlideId} initialPage={Math.max(0,activeIndex)} onClose={()=>setDialog(null)}/></BrandTokensContext.Provider>}
    {dialog === 'platforms' && <PostDialog title="Save master or export platform adaptations" onClose={()=>setDialog(null)}>
      <p>Save updates only the master. Select placements for temporary exports. Save As explicitly creates one independent project.</p>
      <div style={{maxHeight:300,overflow:'auto'}}>{recommended.map(f=><label key={formatKey(f)} style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={targets.includes(formatKey(f))} onChange={e=>setTargets(old=>e.target.checked?[...old,formatKey(f)]:old.filter(k=>k!==formatKey(f)))}/>{f.platformLabel} · {f.label} · {f.width} × {f.height}</label>)}<details><summary>Advanced sizes</summary>{advancedFormats.map(f=><label key={formatKey(f)} style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={targets.includes(formatKey(f))} onChange={e=>setTargets(old=>e.target.checked?[...old,formatKey(f)]:old.filter(k=>k!==formatKey(f)))}/>{f.platformLabel} · {f.label} · {f.width} × {f.height}</label>)}</details></div>
      <button type="button" disabled={busy} onClick={()=>void saveVariants('project')}>{busy?'Processing…':'Save master project'}</button>
      <button type="button" disabled={busy} onClick={()=>void saveVariants('export')}>Download ready-to-post adaptations</button><button type="button" disabled={busy||variants.length!==1} onClick={()=>void saveVariants('saveAs')}>Save As independent project</button>
      {notice&&<p role="status">{notice}</p>}
    </PostDialog>}
    {dialog === 'export' && <PostDialog title="Export design" onClose={() => setDialog(null)}><BrandTokensContext.Provider value={s.tokens}><ExportPanel doc={s.doc} activeIndex={activeIndex}/></BrandTokensContext.Provider></PostDialog>}
    {dialog === 'projects' && <PostDialog title="Projects" onClose={() => setDialog(null)}><label className="sg-post-project-name">Current project name<input value={s.doc.title} maxLength={80} onChange={e => s.updateBrief({ title: e.target.value })}/></label><ProjectList server={server} onCreate={() => ensureSaved(onCreate)} onBlank={() => ensureSaved(onBlank)} onOpen={id => ensureSaved(() => onOpen(id))} onDuplicate={id=>ensureSaved(async()=>onOpen((await server.duplicate(id)).id))}/></PostDialog>}
    {dialog === 'template' && <PostDialog title="Save as template" onClose={() => setDialog(null)}><form className="sg-new-post-template-form" onSubmit={e => { e.preventDefault(); void saveTemplate() }}>
      <details><summary>Platform versions (optional)</summary><p>Leave unchecked for current format only.</p><div style={{maxHeight:220,overflow:'auto'}}>{recommended.map(f=><label key={formatKey(f)} style={{display:'flex',gap:8}}><input type="checkbox" checked={targets.includes(formatKey(f))} onChange={e=>setTargets(old=>e.target.checked?[...old,formatKey(f)]:old.filter(k=>k!==formatKey(f)))}/>{f.platformLabel} · {f.label} · {f.width} × {f.height}</label>)}<details><summary>Advanced sizes</summary>{advancedFormats.map(f=><label key={formatKey(f)} style={{display:'flex',gap:8}}><input type="checkbox" checked={targets.includes(formatKey(f))} onChange={e=>setTargets(old=>e.target.checked?[...old,formatKey(f)]:old.filter(k=>k!==formatKey(f)))}/>{f.platformLabel} · {f.label} · {f.width} × {f.height}</label>)}</details></div></details>
      <label>Template name<input autoFocus required maxLength={120} value={templateName} onChange={e => { setTemplateName(e.target.value); setNameConflict([]) }}/></label>
      {notice && <p role="alert">{notice}</p>}
      <label>Industries (optional, comma separated)<input maxLength={180} value={templateIndustries} onChange={e => setTemplateIndustries(e.target.value)} placeholder="Restaurants, Catering, Retail"/></label>
      <label>Add existing industry<select value="" onChange={e => { const v = e.target.value; if (v) setTemplateIndustries(old => Array.from(new Set([...old.split(',').map(x => x.trim()).filter(Boolean), v])).join(', ').slice(0,180)) }}><option value="">Select industry…</option>{Array.from(new Set(['Restaurants','Retail','Beauty','Construction','Automotive','Accommodation', ...knownIndustries])).map(v => <option key={v}>{v}</option>)}</select></label>
      <label>Searchable tags (optional)<input maxLength={240} value={templateTags} onChange={e => setTemplateTags(e.target.value)} placeholder="Desire, sophistication, dramatic lighting"/></label>
      <label>Add existing creative tag<select value="" onChange={e => { const v = e.target.value; if (v) setTemplateTags(old => Array.from(new Set([...old.split(',').map(x => x.trim()).filter(Boolean), v])).join(', ').slice(0,240)) }}><option value="">Select tag…</option>{Array.from(new Set(['Attention','Curiosity','Surprise','Visual attraction','Memorability','Desire','Happiness','Belonging','Aspiration','Empathy','Sophistication','Authority','Authenticity','Approachability','Differentiation','Quality','Affordability','Exclusivity','Trust','Reassurance','Clarity','Simplicity','Education','Problem recognition','Solution confidence','Urgency','Scarcity','Incentive','Engagement','Conversion', ...knownTags])).map(v => <option key={v}>{v}</option>)}</select></label>
      {!restricted&&<label><input type="checkbox" checked={shareMaster} onChange={e => setShareMaster(e.target.checked)}/> Publish to shared staff library</label>}
      {shareMaster && <p>Publishing shares referenced uploaded images with authorised staff. Only use company-approved reusable artwork; remove private client Brand Kits and logos first.</p>}
      <p>Only the currently selected page is saved as a Post Creator template. Use Carousel Creator to save multi-page templates.</p><p>Classification helps discovery only. Templates remain available across industries.</p>
      {nameConflict.length > 0 && <section role="alert" aria-label="Template already exists">
        <strong>Template already exists</strong>
        <p>Choose a different name, cancel, or explicitly replace an editable template below. Shared masters are protected.</p>
        {nameConflict.map(m => <div key={m.id}><span>{m.name} (#{m.id})</span>{m.replaceable && !shareMaster && <button type="button" className="sg-post-dialog-primary" disabled={busy} onClick={() => { if (window.confirm('Replace this existing template? Its previous design will be overwritten.')) void saveTemplate(m.id) }}>Replace existing template</button>}</div>)}
        <button type="button" className="sg-post-dialog-primary" onClick={() => { setNameConflict([]); setTemplateName('') }}>Use a different name</button>
        <button type="button" className="sg-post-dialog-primary" onClick={() => { setNameConflict([]); setDialog(null) }}>Cancel</button>
      </section>}
      <button className="sg-post-dialog-primary" type="submit" disabled={busy || !templateName.trim() || nameConflict.length > 0}>{busy ? 'Saving…' : 'Save template'}</button>
    </form></PostDialog>}
    {dialog === 'account' && <PostDialog title="Account" onClose={() => setDialog(null)}><p>{user?.username}</p>{restricted&&<><p>Post Creator client · private workspace</p><label>Current password<input type="password" autoComplete="current-password" value={oldPassword} onChange={e=>setOldPassword(e.target.value)}/></label><label>New password (at least 12 characters)<input type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label><button type="button" disabled={passwordBusy||!oldPassword||newPassword.length<12} onClick={()=>void changePassword()}>Change password</button>{passwordMessage&&<p role="alert">{passwordMessage}</p>}</>}<button className="sg-post-dialog-primary" type="button" onClick={() => void Promise.all([s.saveNow(),strategy.ready?strategy.save():Promise.resolve(true)]).then(results => {const ok=results.every(Boolean);
      if (ok) logout()
      else { setDialog(null); setNotice('Save this project before signing out.') }
    })}>Sign out</button></PostDialog>}
    {dialog === 'notifications' && <PostDialog title="Notifications" onClose={() => setDialog(null)}><SaveBadge state={s.sync} onRetry={s.retry}/>{COMMERCIAL_INTELLIGENCE_ENABLED&&user?.role==='admin'&&<button type="button" onClick={()=>{setDialog(null);setStrategyTab('intelligence')}}>Commercial Intelligence refresh requests{refreshCount===null?'':' · '+refreshCount+' active'}</button>}</PostDialog>}
  </div>
}

export default function NewPostCreatorScreen({ server, storage, brandStore, libraryStore }: Props) {
  const positioningForKit=useCallback(async(kitId:number)=>{try{return positioningText(readStrategy(await server.get(STRATEGY_ID)),kitId)}catch(e){if((e as {kind?:string})?.kind==='not_found')return '';throw e}},[server])
  const { canvas } = usePostFormat()
  const {user}=useAuth()
  const lastDraftKey=scopedSessionKey('sg-last-post-draft:'+(user?.id??'anonymous'))
  const [workspaceAtMount]=useState(activeWorkspace)
  const depart=useDepartureGuard()
  const wizardDraftKey=guidedDraftKey(user?.id??0,workspaceAtMount)
  const [opened, setOpened] = useState<OpenedPost | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [projects, setProjects] = useState(false)
  const [external,setExternal]=useState(false)
  const [externalSeed,setExternalSeed]=useState<ExternalCreativeSeed|undefined>()
  const closeExternal=()=>{setExternal(false);setExternalSeed(undefined)}
  const [wizardOwner,setWizardOwner]=useState<number|null>(null)
  const startWizard=()=>{if(user){setProjects(false);setWizardOwner(user.id)}}
  const [director, setDirector] = useState<{ owner: number; context: DirectorContext; linked?: (id:string)=>Promise<void> } | null>(null)
  const [directorSession, setDirectorSession] = useState<{ owner: number; value: DirectorSession } | null>(null)
  const [directorPreview, setDirectorPreview] = useState<PostDocument | null>(null)
  useNavigationGuard(()=>!directorPreview||window.confirm('This creative preview has not been saved as a project. Leave without the preview?'))
  useEffect(() => {
    setDirector(null); setDirectorSession(null); setDirectorPreview(null);closeExternal();setWizardOwner(null)
  }, [user?.id])
  const ownerRef=useRef(user?.id);ownerRef.current=user?.id
  const createLock=useRef(false)
  const openDirector = (context: DirectorContext,linked?: (id:string)=>Promise<void>) => {
    if (!user) return
    setProjects(false)
    setDirector({ owner: user.id, context, linked })
    setDirectorSession(previous=>previous?.owner===user.id&&previous.value.context.calendar?.entryId===context.calendar?.entryId?previous:{owner:user.id,value:emptyDirectorSession(context)})
  }
  const updateDirectorSession = useCallback((update: SetStateAction<DirectorSession>) => {
    setDirectorSession(previous => {
      if (!user) return null
      const value = previous && previous.owner === user.id ? previous.value : emptyDirectorSession()
      return { owner: user.id, value: typeof update === 'function' ? update(value) : update }
    })
  }, [user?.id])
  const [recovery, setRecovery] = useState<{ carousel: ServerCarousel; record: UnsyncedRecord; serverNewer: boolean } | null>(null)
  const started = useRef(false)
  const nonce = useRef(0)

  const open = useCallback((c: ServerCarousel, restored?: UnsyncedRecord) => {
    setOpened({ id: c.id, doc: restored?.document ?? c.document, themeId: restored?.themeId ?? c.themeId, activeSlideId: restored?.activeSlideId ?? c.activeSlideId, version: restored?.baseVersion ?? c.version, nonce: ++nonce.current, recovered: !!restored })
    sessionStorage.setItem(lastDraftKey, c.id)
    const url = new URL(window.location.href)
    url.searchParams.set('draft', c.id)
    url.searchParams.delete('fromBrief')
    url.searchParams.delete('template')
    window.history.replaceState(null, '', url)
    setRecovery(null)
    setProjects(false)
  }, [lastDraftKey])

  const load = useCallback(async (id: string) => {
    const carousel = await server.get(id)
    if(carousel.document.context.workflow?.productionFormat==='Carousel'){if(user?.role==='post_creator_client')throw Error('Your account role is restricted to Post Creator.');window.location.assign('/carousel-creator?doc='+encodeURIComponent(id));return}
    const plan = planRecovery(storage, carousel)
    if (plan.kind === 'offer') {
      setRecovery({ carousel, record: plan.record, serverNewer: plan.serverNewer })
      return
    }
    if (plan.kind === 'already-saved') discardUnsynced(storage, id)
    open(carousel)
  }, [server, storage, open, user?.role])

  const create = useCallback(async (fromLaunch = false) => {
    const q = new URLSearchParams(window.location.search)
    const fromBrief = fromLaunch && q.get('fromBrief') === '1'
    const templateName = fromLaunch ? q.get('template') : null
    const template = illustratedTemplates.find(t => t.name.toLowerCase() === templateName?.toLowerCase())
    let brief = emptyBrief()
    const raw = fromBrief ? sessionStorage.getItem(scopedSessionKey('sg-content-brief')) : null
    if (raw) {
      const v = JSON.parse(raw) as Record<string, unknown>
      if (v.contentType === 'post') {
        const str = (key: string) => typeof v[key] === 'string' ? String(v[key]) : ''
        const kit = Number(v.brandKitId)
        brief = { ...brief, title: str('topic'), goal: str('goal') || brief.goal, audience: str('audience'), keyMessage: str('message'), product: str('product'), cta: str('cta'), instructions: str('instructions'), brandKitId: Number.isInteger(kit) && kit > 0 ? kit : null }
      }
    }
    brief.title ||= templateName?.slice(0, 80) || 'Untitled Post'
    let doc = (fromBrief || templateName ? createPostDocument : createBlankPostDocument)(brief, { platformKey: canvas.platformKey, formatKey: canvas.formatKey, width: canvas.width, height: canvas.height, ratio: canvas.ratioLabel })
    if (template) doc = { ...doc, pages: [illustratedPage(template.id, doc.format)] }
    if (brief.brandKitId) doc = applyBrandKit(doc, await brandStore.get(brief.brandKitId), themeById(brief.themeId)).doc
    open(await server.create(doc, { themeId: brief.themeId }))
  }, [canvas, brandStore, server, open])

  useEffect(() => {
    if (started.current) return
    started.current = true
    const q = new URLSearchParams(window.location.search)
    const id = q.get('draft') || (q.get('fromBrief') === '1' || q.has('template') ? null : sessionStorage.getItem(lastDraftKey))
    const explicit=q.get('fromBrief')==='1'||q.has('template')
    if(!explicit&&!q.get('draft')&&user&&readGuidedDraft(storage,wizardDraftKey)){setLoading(false);setWizardOwner(user.id);return}
    if(!id&&!explicit){setLoading(false);if(user)setWizardOwner(user.id);else setProjects(true);return}
    void (id ? load(id) : create(true))
      .catch(e => setError(e instanceof Error ? e.message : 'Could not load project.'))
      .finally(() => setLoading(false))
  }, [load, create])

  return <>
    {opened ? <PostSessionProvider key={opened.id + ':' + opened.nonce} opened={opened} server={server} buffer={storage} brandStore={brandStore} libraryStore={libraryStore} onReload={c => { discardUnsynced(storage, c.id); open(c) }}><Editor server={server} brandStore={brandStore} onCreate={async()=>startWizard()} onBlank={()=>create()} onOpen={load} onCreativeDirector={openDirector} onExternalCreative={()=>setExternal(true)}/></PostSessionProvider>
      : <div className="sg-new-post sg-new-post-start"><header className="sg-new-post-header"><Wordmark/><strong className="sg-new-post-studio">Content Studio</strong><VisualJourney title="Post Creator" steps={postJourney} active="start"/></header>
        <main><h1>{loading ? 'Opening Post Creator' : 'Post Creator'}</h1>{error && <p role="alert">{error}</p>}
          {!loading && <>{COMMERCIAL_INTELLIGENCE_ENABLED&&<button type="button" onClick={()=>window.location.assign('/commercial-intelligence')}><BookOpen size={18}/> Commercial Intelligence</button>}<button type="button" onClick={startWizard}>{user&&readGuidedDraft(storage,wizardDraftKey)?'Resume saved post brief':'New post · Guided wizard'}</button><button type="button" onClick={()=>void create().catch(e=>setError(e.message))}>Blank canvas</button><button type="button" onClick={() => setProjects(true)}>My projects</button><button type="button" onClick={() => openDirector({kit:null})}>AI Creative Director</button><button type="button" onClick={()=>setExternal(true)}>Import External AI Creative</button></>}
        </main>
      </div>}
    {projects && <PostDialog title="Projects" onClose={() => setProjects(false)}><button type="button" className="sg-post-dialog-primary" onClick={() => openDirector({kit:null})}>AI Creative Director</button><button type="button" onClick={()=>{setProjects(false);setExternal(true)}}>Import External AI Creative</button><ProjectList server={server} onCreate={async()=>startWizard()} onBlank={()=>create()} onOpen={load} onDuplicate={async id=>load((await server.duplicate(id)).id)}/></PostDialog>}
    {wizardOwner!==null&&wizardOwner===user?.id&&<GuidedPostWizard key={wizardDraftKey} storage={storage} draftKey={wizardDraftKey} brandStore={brandStore}
      onWorkspaceSwitch={async(w,draft)=>{
        if(!user||activeWorkspace()!==workspaceAtMount)throw Error('Workspace changed. Reload the wizard.')
        if(!await depart())return
        const next=w.personal?null:w.id
        const base=browserStorage(next),target=base&&user.role==='post_creator_client'?{getItem:(k:string)=>base.getItem('sg.client.'+user.id+'.'+k),setItem:(k:string,v:string)=>base.setItem('sg.client.'+user.id+'.'+k,v),removeItem:(k:string)=>base.removeItem('sg.client.'+user.id+'.'+k)}:base,key=guidedDraftKey(user.id,next)
        const existing=readGuidedDraft(target,key)
        if(existing&&!window.confirm('The target workspace already has a saved brief. Resume that brief instead? Your source brief remains saved.'))return
        if(!existing&&!writeGuidedDraft(target,key,transferableGuidedDraft(draft)))throw Error('Unable to preserve the draft in the target workspace.')
        selectWorkspace(next)
        if(activeWorkspace()!==next)throw Error('Could not select workspace.')
        window.location.assign('/post-creator-v2')
      }}
      onClose={()=>setWizardOwner(null)} onProjects={()=>{setWizardOwner(null);setProjects(true)}}
      onBlank={async()=>{await create();setWizardOwner(null)}}
      onMeta={seed=>{if(ownerRef.current!==wizardOwner)return;setExternalSeed(seed);setWizardOwner(null);setExternal(true)}}
      onCreate={async(doc,theme)=>{
        if(createLock.current||ownerRef.current!==wizardOwner||activeWorkspace()!==workspaceAtMount)throw Error('Account or creation state changed.')
        createLock.current=true
        try{
          let created:ServerCarousel
          try{created=await server.create(doc,{themeId:theme,activeSlideId:doc.pages[0].id})}
          catch(e){try{created=await server.get(doc.id)}catch{throw e}}
          if(ownerRef.current!==wizardOwner)throw Error('Account changed. Reopen the project in its original account.')
          clearGuidedDraft(storage,wizardDraftKey);open(created);setWizardOwner(null)
        }finally{createLock.current=false}
      }}/>}
    {external&&<PostDialog title="External creative production" className="sg-external-dialog sg-ui-light" onClose={()=>{closeExternal();if(externalSeed&&user)setWizardOwner(user.id)}}><ExternalCreativeWorkflow target="post" initial={externalSeed} server={server} brandStore={brandStore} onClose={()=>{closeExternal();if(externalSeed&&user)setWizardOwner(user.id)}} onCreated={c=>{if(externalSeed)clearGuidedDraft(storage,wizardDraftKey);open(c);closeExternal()}}/></PostDialog>}
    {director && director.owner === user?.id && <>
      <PostDialog title="AI Creative Director" className="sg-aicd-dialog" onClose={() => { setDirectorPreview(null); setDirector(null) }}>
        <ArtisticStyleSelection positioningForKit={positioningForKit} brandStore={brandStore} session={directorSession?.owner === user.id ? directorSession.value : emptyDirectorSession(director.context)} setSession={updateDirectorSession} onPreview={setDirectorPreview} onCreate={async doc=>{
          if(createLock.current||ownerRef.current!==director.owner)throw Error('Account or creation state changed.')
          createLock.current=true
          try{
            let created:ServerCarousel
            try{created=await server.create(doc,{themeId:directorSession?.value.context.brief?.themeId??emptyBrief().themeId,activeSlideId:doc.pages[0].id})}
            catch(e){try{created=await server.get(doc.id)}catch{throw e}}
            if(ownerRef.current!==director.owner)throw Error('Account changed. Reopen the project in its original account.')
            if(director.linked)await director.linked(created.id)
            open(created);setDirectorPreview(null);setDirector(null);setDirectorSession(null)
          }finally{createLock.current=false}
        }}/>
      </PostDialog>
      {directorPreview && <UniversalLivePreview doc={directorPreview} kit={directorSession?.value.context.kit} onClose={() => setDirectorPreview(null)}/>}
    </>}
    {recovery && <PostDialog title="Recover project" onClose={() => setRecovery(null)}><RecoveryPrompt title={recovery.carousel.title} serverNewer={recovery.serverNewer}
      onRestore={() => open(recovery.carousel, recovery.record)}
      onDiscard={() => { discardUnsynced(storage, recovery.carousel.id); open(recovery.carousel) }}/></PostDialog>}
  </>
}
