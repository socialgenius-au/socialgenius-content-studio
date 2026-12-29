import { studioBrandLogo } from '../../components/navigation/StudioBrand'
import {useNavigationGuard} from '../../components/navigation/navigationSafety'
import VisualJourney from '../../components/common-design/VisualJourney'
import {carouselJourney} from '../../components/common-design/visualJourneyModel'
import {documentJourneyPreview} from '../../components/common-design/visualJourneyPreview'
import {applyMatchingLogo} from '../../lib/carousel/logoVariants'
import { illustratedTemplates, illustratedPage } from '../post-creator-v2/illustratedTemplates'
import '../../components/editor/resizableEditor.css'
import '../post-creator-v2/NewPostCreatorScreen.css'
import '../post-creator-v2/components/PostWorkspace.css'
import {CommonDesignToolbar,COMMON_STAGE_SETTINGS} from '../../components/common-design/capabilities'
import {imageReplacement} from '../../components/common-design/imageReplacement'
import {defaultSnapOptions,type Box} from '../../lib/carousel/geometry'
import {findElementDeep,hasDimensionLock,insertSlide,touch} from '../../lib/carousel/ops'
import PostImageProperties,{type ImagePanel} from '../post-creator-v2/components/PostImageProperties'
import {FontCombinationPicker,TextRoleEditor} from '../post-creator-v2/components/TextRoleEditor'
import SlideView from './components/SlideView'
import LivePreview from './components/LivePreview'
import DesignScopePanel from './components/DesignScopePanel'
import {limitsFor} from '../../lib/carousel/platformLimits'
import { useResizableEditorPanels } from '../../components/editor/useResizableEditorPanels'
import { createCarouselDocument } from '../../lib/carousel/document'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Eye, Redo2, Undo2 } from 'lucide-react'
import { brandKitsApi, carouselTemplatesApi, carouselsApi, libraryItemsApi } from '../../api/client'
import { withMediaToken } from '../../api/mediaAccess'
import type { PostDocument,PostElement,ImageElement,PostPage } from '../../lib/postDocument'
import { browserStorage, type KeyValueStorage } from '../../lib/carousel/storage'
import { CarouselServerError, createHttpCarouselServer, type CarouselServer, type ServerCarousel, type ServerCarouselSummary } from '../../lib/carousel/serverStore'
import { SyncEngine, discardUnsynced, planRecovery, type SyncState, type UnsyncedRecord } from '../../lib/carousel/syncEngine'
import { importAllLocal, importLocalCarousel, localCarousels, removeLocalCopy, type ImportOutcome, type LocalEntry } from '../../lib/carousel/migration'
import { applyBrandKit, detachBrandKit, kitFontFamilies, kitIdOf, kitSwatches, kitTokens, loadKitFonts, makeBrandLogo, makeBrandName, type ApplyReport, type BrandKit, type BrandKitSummary } from '../../lib/carousel/brandKit'
import { BrandTokensContext } from '../../lib/carousel/brandContext'
import { createHttpBrandKitStore, createHttpTemplateStore, type BrandKitStore, type TemplateStore } from '../../lib/carousel/assetsStore'
import { applyTemplateSlides, carouselFromTemplate, templateDocumentFrom, type InsertMode, type TemplateSummary } from '../../lib/carousel/templates'
import { themeById } from '../../lib/carousel/layouts'
import { asNewDocument } from '../../lib/carousel/projectFile'
import type { VideoSink } from '../../lib/carousel/videoRender'
import { createHttpLibraryStore, type LibraryStore } from '../../lib/carousel/libraryStore'
import { cn } from '@/lib/utils'
import { editorReducer, initialState, type EditorAction } from './editorState'
import StartScreen from './components/StartScreen'
import CarouselWizard from './components/CarouselWizard'
import { readWizard, type SourceKind } from './carouselWizard'
import ReviseStoryboardSlide from './components/ReviseStoryboardSlide'
import PlannedCarousel from './components/PlannedCarousel'
import Filmstrip from './components/Filmstrip'
import StageCanvas from './components/StageCanvas'
import Inspector from './components/Inspector'
import LayersPanel from './components/LayersPanel'
import ExportPanel from './components/ExportPanel'
import BrandPanel from './components/BrandPanel'
import TemplatesPanel from './components/TemplatesPanel'
import BrandKitManager from './components/BrandKitManager'
import AnimatePanel from './components/AnimatePanel'
import DesignPanel from './components/DesignPanel'
import FormatPanel from './components/FormatPanel'
import ProjectPanel from './components/ProjectPanel'
import { AuthBanner, ConflictBanner, RecoveryPrompt, SaveBadge } from './components/SyncStatus'

type PanelTab = 'edit' | 'design' | 'format' | 'layers' | 'brand' | 'templates' | 'animate' | 'export' | 'file'

/** A carousel handed to the editor. `nonce` changes when the editor must start over from a different base (e.g. after loading the saved version). */
interface Opened { id: string; doc: PostDocument; themeId: string; activeSlideId?: string; version: number; startDirty?: boolean; nonce: number }

const messageOf = (e: unknown) => (e instanceof CarouselServerError ? e.message : e instanceof Error ? e.message : String(e))

function Editor({ opened, server, buffer, brandStore, templateStore, libraryStore, videoSink, onExit, onReload, onManageKits, kitsRefresh, notices, onDismissNotices, onCreateFrom, onWizard }: { opened: Opened; notices: string[]; onDismissNotices: () => void; onCreateFrom: (doc: PostDocument, themeId: string, notices: string[]) => Promise<string | null>; server: CarouselServer; buffer: KeyValueStorage | null; brandStore: BrandKitStore; templateStore: TemplateStore; libraryStore: LibraryStore; videoSink?: VideoSink; onExit: () => void; onWizard: (id:string)=>void; onReload: (c: ServerCarousel) => void; onManageKits: () => void; kitsRefresh: number }) {
  const [state, rawDispatch] = useReducer((s: ReturnType<typeof initialState>, a: Parameters<typeof editorReducer>[1]) => editorReducer(s, a), undefined, () => initialState(opened.doc, opened.themeId, opened.activeSlideId))
  const [tab, setTab] = useState<PanelTab>('edit')
  const [previewOpen, setPreviewOpen] = useState(false)
  const measured=useRef<Record<string,Box>>({})
  const [bounds,setBounds]=useState<Box|undefined>()
  const dispatch=useCallback((a:EditorAction)=>rawDispatch(a.type==='align'||a.type==='distribute'||a.type==='group'?{...a,measured:measured.current}:a),[])
  const [creative,setCreative]=useState<string|null>(null)
  const [slideSelected,setSlideSelected]=useState(false)
  const [snapOptions,setSnapOptions]=useState({...defaultSnapOptions,smartSpacing:true})
  const [imagePanel,setImagePanel]=useState<ImagePanel>('image')
  const [textRoles,setTextRoles]=useState(false)

  const [assistantOpen, setAssistantOpen] = useState(false)
  const [reviseSlide,setReviseSlide]=useState<string|null>(null)
  const [assistantPrompt, setAssistantPrompt] = useState('')
  const [engine, setEngine] = useState<SyncEngine | null>(null)
  useNavigationGuard(async()=>{
    if(!engine)return true
    engine.persistNow();await engine.flush()
    if(engine.getState().unsaved){window.alert('This carousel still has unsaved changes. Resolve the save error before leaving.');return false}
    return true
  })
  const [sync, setSync] = useState<SyncState>({ status: 'clean', version: opened.version, unsaved: false, attempts: 0 })
  const [resolving, setResolving] = useState(false)
  const [snap, setSnap] = useState(true)
  const panels = useResizableEditorPanels('sg-carousel-editor-panel-widths')
  const [kit, setKit] = useState<BrandKit | null>(null)
  const [kits, setKits] = useState<BrandKitSummary[] | null>(null)
  const [kitError, setKitError] = useState<string | null>(null)
  const [kitBusy, setKitBusy] = useState(false)
  const [report, setReport] = useState<ApplyReport | null>(null)
  const [missingKit, setMissingKit] = useState<number | null>(null)
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null)
  const [tplError, setTplError] = useState<string | null>(null)
  const [tplMessage, setTplMessage] = useState<string | null>(null)
  const [tplBusy, setTplBusy] = useState(false)
  const linkedKit = kitIdOf(state.doc)
  const reloadRef = useRef(onReload)
  reloadRef.current = onReload

  // One sync engine per open carousel. Cleanup sends anything still waiting (leaving the page by any route) and keeps a local safety copy if that does not finish.
  useEffect(() => {
    const e = new SyncEngine({ server, docId: opened.id, initialVersion: opened.version, buffer, onServerDocument: c => reloadRef.current(c) })
    const unsubscribe = e.subscribe(setSync)
    setEngine(e)
    return () => { unsubscribe(); e.persistNow(); void e.flush(); e.dispose() }
  }, [server, opened.id, opened.version, buffer])

  // Every change (and the open slide) goes to the engine, which saves it after a short pause, one request at a time.
  const sent = useRef<{ doc: PostDocument; themeId: string; active: string } | null>(opened.startDirty ? null : { doc: state.doc, themeId: state.themeId, active: state.activeSlideId })
  useEffect(() => {
    if (!engine) return
    const last = sent.current
    if (last && last.doc === state.doc && last.themeId === state.themeId && last.active === state.activeSlideId) return
    sent.current = { doc: state.doc, themeId: state.themeId, active: state.activeSlideId }
    engine.notifyChange({ doc: state.doc, themeId: state.themeId, activeSlideId: state.activeSlideId })
  }, [engine, state.doc, state.themeId, state.activeSlideId])

  useEffect(() => { if (sync.status === 'saved' && !sync.unsaved) dispatch({ type: 'saved' }) }, [sync.status, sync.unsaved])

  // Closing or hiding the tab: keep the local safety copy current, and warn if the server does not have everything.
  useEffect(() => {
    if (!engine) return
    const hide = () => { if (document.visibilityState === 'hidden') { engine.persistNow(); void engine.flush() } }
    const warn = (e: BeforeUnloadEvent) => { if (engine.getState().unsaved) { engine.persistNow(); e.preventDefault() } }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('beforeunload', warn)
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('beforeunload', warn) }
  }, [engine])

  // Brand Kit: list the account's kits once, and load the kit this carousel is linked to (a missing or unreachable kit leaves the saved colours and fonts exactly as they are).
  useEffect(() => {
    let live = true
    brandStore.list().then(l => { if (live) setKits(l) }).catch(e => { if (live) { setKits([]); setKitError(messageOf(e)) } })
    return () => { live = false }
  }, [brandStore, kitsRefresh])
  useEffect(() => {
    if (linkedKit === null) { setKit(null); setMissingKit(null); return }
    let live = true
    brandStore.get(linkedKit).then(k => { if (live) { setKit(k); setMissingKit(null); setKitError(null) } })
      .catch(e => { if (live) { setKit(null); if (e instanceof CarouselServerError && e.kind === 'not_found') setMissingKit(linkedKit); else setKitError(messageOf(e)) } })
    return () => { live = false }
  }, [linkedKit, brandStore, kitsRefresh])
  useEffect(() => { if (kit) void loadKitFonts(kit.kit, withMediaToken) }, [kit])
  const tokens = useMemo(() => (kit ? kitTokens(kit.kit, themeById(state.themeId)) : undefined), [kit, state.themeId])

  const chooseKit = async (id: number | null) => {
    setReport(null); setKitError(null)
    if (id === null) { dispatch({ type: 'commitDoc', doc: detachBrandKit(state.doc) }); setKit(null); return }
    setKitBusy(true)
    try {
      const k = await brandStore.get(id)
      setKit(k)
      dispatch({ type: 'commitDoc', doc: { ...state.doc, revision: state.doc.revision + 1, updatedAt: new Date().toISOString(), context: { ...state.doc.context, brand: { ...state.doc.context.brand, brandKitId: String(k.id) } } } })
    } catch (e) { setKitError(messageOf(e)) } finally { setKitBusy(false) }
  }
  const applyKit = () => { if (!kit) return; const r = applyBrandKit(state.doc, kit, themeById(state.themeId)); setReport(r.report); dispatch({ type: 'commitDoc', doc: r.doc }) }

  const loadTemplates = useCallback(async () => { try { setTemplates(await templateStore.list()); setTplError(null) } catch (e) { setTemplates([]); setTplError(messageOf(e)) } }, [templateStore])
  useEffect(() => { if (tab === 'templates' && templates === null) void loadTemplates() }, [tab, templates, loadTemplates])
  const tplRun = async (fn: () => Promise<string | void>) => { setTplBusy(true); setTplError(null); setTplMessage(null); try { const m = await fn(); if (m) setTplMessage(m) } catch (e) { setTplError(messageOf(e)) } finally { setTplBusy(false) } }
  const scopeDoc = (scope: 'carousel' | 'slide') => templateDocumentFrom(state.doc, scope === 'slide' ? [state.activeSlideId] : undefined)

  const leave = async () => {
    if (engine) {
      await engine.flush()
      if (engine.getState().unsaved && !window.confirm('Some changes have not been saved to your account yet. They stay in this browser and you will be offered them back next time you open this carousel. Leave anyway?')) return
    }
    onExit()
  }
  const saveNow = async (): Promise<boolean> => { if (!engine) return false; await engine.flush(); return !engine.getState().unsaved }
  const resolve = async (choice: 'keep-mine' | 'use-server') => { if (!engine) return; setResolving(true); try { await engine.resolveConflict(choice) } finally { setResolving(false) } }

  const page = state.doc.pages.find(p => p.id === state.activeSlideId) ?? state.doc.pages[0]
  const activeIndex = state.doc.pages.findIndex(p => p.id === page.id)
  const builtinPreviews=useMemo(()=>illustratedTemplates.map(t=>({...t,page:illustratedPage(t.id,state.doc.format)})),[state.doc.format])
  const selection=state.selectedIds.map(id=>findElementDeep(page.elements,id)).filter((e):e is PostElement=>!!e)
  const selected=selection.length===1?selection[0]:undefined
  const picture=selected?.type==='image'?selected:undefined
  const aspectLocked=selection.length>0&&selection.every(e=>!!e.maintainAspectRatio||e.type==='group')
  const dimensionsLocked=selection.some(hasDimensionLock)
  const selectSlide=()=>{dispatch({type:'selectElement',id:null});setSlideSelected(true);setTab('edit');setCreative(null)}
  useEffect(()=>{setCreative(null);setSlideSelected(false);setImagePanel('image');setBounds(undefined)},[page.id])
  useEffect(()=>{if(state.selectedIds.length){setSlideSelected(false);setTab('edit');setImagePanel('image')}},[state.selectedIds.join(',')])
  const patchImage=(patch:Partial<ImageElement>)=>{if(picture)dispatch({type:'updateElement',id:picture.id,patch})}
  const applyPage=(next:PostPage)=>dispatch({type:'commitDoc',doc:touch({...state.doc,pages:state.doc.pages.map(p=>p.id===page.id?{...next,id:page.id}:p)}),activeSlideId:page.id,selectIds:state.selectedIds})
  const inspector=<Inspector professional editableBounds={bounds} themeId={state.themeId} slideSelected={slideSelected&&!selection.length} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} onBackgroundTool={setCreative} doc={state.doc} page={page} selected={selected} selectedIds={state.selectedIds} swatches={kit?kitSwatches(kit.kit):[]} kitFonts={kit?kitFontFamilies(kit.kit):[]} dispatch={dispatch}/>


  const tabBtn = (id: PanelTab, label: string) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn('flex-1 shrink-0 rounded px-2 py-1.5 text-sm font-medium', tab === id ? 'bg-card shadow-sm' : 'text-muted-foreground')} data-testid={`tab-${id}`}>{label}</button>
  )

  return (
    <div className="sg-carousel-gold flex flex-col gap-3 xl:h-[calc(100dvh-7rem)] xl:min-h-[480px]" data-testid="carousel-editor" data-document-id={state.doc.id}>
      <header className="flex flex-wrap items-center gap-2 rounded-xl border border-border/20 bg-gradient-to-r from-[#241034] via-[#3b1659] to-[#241034] p-3 text-white" data-testid="editor-header">
        <span className="sg-carousel-wordmark mr-2"><img src={studioBrandLogo} alt="" />Social Genius · Content Studio</span>
        <label className="sr-only" htmlFor="sg-creator-mode">Creator mode</label>
        <select id="sg-creator-mode" aria-label="Creator mode" value="carousel" onChange={e => { if(e.target.value === 'post' && window.confirm('Switch to Post Creator? Your carousel remains saved separately.')) window.location.assign('/post-creator-v2') }} className="h-9 rounded-md border border-border bg-card px-3 text-sm font-semibold text-foreground"><option value="post">Post Creator</option><option value="carousel">Carousel Creator</option></select>
        <button type="button" className="h-9 rounded-md bg-primary px-3 text-sm font-semibold text-white hover:bg-primary" onClick={()=>setAssistantOpen(v=>!v)} aria-expanded={assistantOpen}>✦ AI Assistant</button>
        <button type="button" className="h-9 rounded-md border border-border px-3 text-sm" onClick={()=>{setAssistantOpen(false);setTab('edit')}}>Manual editor</button>
        <button type="button" className="h-9 rounded-md border border-border px-3 text-sm" onClick={()=>void saveNow()}>Save project</button>
        <button type="button" className="h-9 rounded-md border border-border px-3 text-sm" onClick={()=>setTab('templates')}>Save as template</button>
        <button type="button" className="h-9 rounded-md bg-primary px-3 text-sm font-bold text-primary-foreground" onClick={()=>setTab('export')}>Export</button>
        <button type="button" onClick={() => void leave()} className="inline-flex h-9 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-sm hover:bg-muted" data-testid="back-to-list"><ArrowLeft className="h-4 w-4" />All carousels</button>
        <input aria-label="Carousel name" className="order-last h-9 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-lg font-semibold hover:border-border focus:border-border focus:bg-background md:order-none md:w-auto md:flex-1" value={state.doc.title} onChange={e => dispatch({ type: 'setTitle', title: e.target.value })} data-testid="doc-title" />
        <div className="flex items-center gap-1">
          <button type="button" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card hover:bg-muted disabled:opacity-40" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={state.past.length === 0} onClick={() => dispatch({ type: 'undo' })} data-testid="undo"><Undo2 className="h-4 w-4" /></button>
          <button type="button" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card hover:bg-muted disabled:opacity-40" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={state.future.length === 0} onClick={() => dispatch({ type: 'redo' })} data-testid="redo"><Redo2 className="h-4 w-4" /></button>
        </div>
        <label className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} data-testid="snap-toggle" />Snap</label>
        <SaveBadge state={sync} onRetry={engine ? () => engine.retryNow() : undefined} /><VisualJourney title="Carousel Creator" steps={carouselJourney} active={previewOpen?'preview':tab==='export'?'export':'design'} previewFor={documentJourneyPreview({doc:state.doc,active:previewOpen?'preview':tab==='export'?'export':'design',pageId:state.activeSlideId,tokens,brand:kit?.name})}/>
      </header>

      {readWizard(state.doc)?<button className="rounded border border-border px-3 py-2 text-sm" onClick={()=>void saveNow().then(ok=>{if(ok)onWizard(state.doc.id)})}>Resume Intelligent Carousel Wizard / Import Creative</button>:<a className="rounded border border-border px-3 py-2 text-sm" href="/create-brief?external=carousel" target="_blank" rel="noopener">Import External AI Creative</a>}
      {state.doc.context.workflow?.productionFormat==='Carousel'&&<div className="flex gap-2"><a className="rounded border border-border px-3 py-2 text-sm" href="/post-creator-v2?strategyTab=calendar" onClick={e=>{e.preventDefault();void saveNow().then(ok=>{if(ok)window.location.assign('/post-creator-v2?strategyTab=calendar')})}}>Content Calendar</a>{!!state.doc.context.workflow?.storyboard&&<button className="rounded border border-border px-3 py-2 text-sm" disabled={!!linkedKit&&!kit} onClick={()=>setReviseSlide(state.activeSlideId)}>Revise selected storyboard slide</button>}</div>}
      {reviseSlide&&<ReviseStoryboardSlide key={reviseSlide} doc={state.doc} pageId={reviseSlide} kit={kit} onApply={doc=>dispatch({type:'commitDoc',doc,activeSlideId:reviseSlide})} onClose={()=>setReviseSlide(null)}/>}
      {assistantOpen && <section aria-label="AI Assistant" className="rounded-xl border border-border bg-accent p-4 text-slate-900 dark:bg-[#2a1740] dark:text-white">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><strong>✦ AI Assistant</strong><button type="button" onClick={()=>setAssistantOpen(false)} aria-label="Close assistant">Close ×</button></div>
        <label htmlFor="sg-ai-prompt" className="mb-2 block text-sm">Describe the post or carousel you want to create or improve</label>
        <textarea id="sg-ai-prompt" rows={3} value={assistantPrompt} onChange={e=>setAssistantPrompt(e.target.value)} placeholder="e.g. Create five slides about business automation with our brand colours" className="w-full rounded-lg border border-border bg-white p-3 text-slate-900" />
        <p className="mt-2 text-xs text-primary dark:text-primary">AI prompt-to-design is not connected yet. Use the existing manual tools below; your prompt stays in this session.</p>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>setTab('design')} className="rounded-lg bg-primary px-3 py-2 text-sm text-white">Design tools</button><button type="button" onClick={()=>setTab('brand')} className="rounded-lg border border-border px-3 py-2 text-sm">Brand Kit</button><button type="button" onClick={()=>setTab('animate')} className="rounded-lg border border-border px-3 py-2 text-sm">Transitions & animation</button></div>
      </section>}
      <BrandTokensContext.Provider value={tokens}>
      <ConflictBanner state={sync} busy={resolving} onKeepMine={() => void resolve('keep-mine')} onUseServer={() => void resolve('use-server')} />
      <AuthBanner state={sync} />
      {notices.length > 0 && (
        <div role="status" className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100" data-testid="open-notices">
          <ul className="list-disc space-y-0.5 pl-4">{notices.map((n, i) => <li key={i}>{n}</li>)}</ul>
          <button type="button" className="mt-1 text-xs underline" onClick={onDismissNotices}>Dismiss</button>
        </div>
      )}
      {state.notice && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-testid="notice">{state.notice} <button type="button" className="ml-2 underline" onClick={() => dispatch({ type: 'clearNotice' })}>Dismiss</button></p>}

      <div className="sg-carousel-resizable-layout xl:min-h-0 xl:flex-1" style={panels.style}>
        <div className="order-2 min-h-0 xl:order-none xl:flex xl:flex-col"><Filmstrip doc={state.doc} activeId={page.id} onSelect={id => dispatch({ type: 'selectSlide', id })} onAdd={layout => dispatch({ type: 'addSlide', layout })} onDuplicate={id => dispatch({ type: 'duplicateSlide', id })} onPaste={(afterId, source) => dispatch({ type: 'pasteSlide', afterId, source })} onUndo={() => dispatch({ type: 'undo' })} onRedo={() => dispatch({ type: 'redo' })} canUndo={state.past.length > 0} canRedo={state.future.length > 0} onDelete={id => dispatch({ type: 'deleteSlide', id })} onMove={(id, to) => dispatch({ type: 'moveSlide', id, to })} /></div>
        <div {...panels.separator('left')} />
        <div className="order-1 flex min-h-0 flex-col xl:order-none">
          <div className="sg-post-toolbar !m-0 mb-1 flex-wrap" aria-label="Canvas tools"><CommonDesignToolbar active={creative} onChange={setCreative}/><button type="button" onClick={selectSlide}>Slide properties</button><button type="button" onClick={()=>{setTextRoles(v=>!v);setTab('edit')}}>Change text</button><button type="button" aria-expanded={previewOpen} onClick={()=>setPreviewOpen(true)}><Eye size={17}/> Live Preview</button>{(['text','image','shape'] as const).map(kind=><button key={kind} type="button" onClick={()=>dispatch({type:'addElement',kind})}>Add {kind}</button>)}</div>
          {textRoles&&<TextRoleEditor doc={state.doc} page={page} onClose={()=>setTextRoles(false)} onApply={p=>{applyPage(p);setTextRoles(false)}}/>}
          <StageCanvas {...COMMON_STAGE_SETTINGS} doc={state.doc} pageId={page.id} selectedId={state.selectedElementId} selectedIds={state.selectedIds} snap={snap} snapOptions={snapOptions} slideSelected={slideSelected&&!selection.length} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} onSelectSlide={selectSlide} onSelectObject={()=>{setSlideSelected(false);setTab('edit')}} onMeasure={v=>{measured.current=v;const b=state.selectedElementId?v[state.selectedElementId]:undefined;setBounds(old=>JSON.stringify(old)===JSON.stringify(b)?old:b)}} activeDesignTool={creative} onOpenDesignTool={setCreative} defaultColorMode="element" onCloseDesignTool={()=>setCreative(null)} dispatch={dispatch}/>
        </div>
        <div {...panels.separator('right')} />
        <aside className="order-3 min-h-0 rounded-lg border border-border bg-card p-3 xl:h-full xl:overflow-y-auto" aria-label="Editor panels">
          <div role="tablist" aria-label="Panels" className="mb-3 flex gap-1 overflow-x-auto rounded-md bg-muted p-1">{tabBtn('edit', 'Edit')}{tabBtn('design', 'Design')}{tabBtn('format', 'Format')}{tabBtn('layers', 'Layers')}{tabBtn('brand', 'Brand')}{tabBtn('templates', 'Templates')}{tabBtn('animate', 'Animate')}{tabBtn('export', 'Export')}{tabBtn('file', 'File')}</div>
          {tab==='edit'&&<div className="space-y-3">
            <details className="rounded border border-border p-2 text-xs"><summary>Selection Pane</summary><LayersPanel professional slideSelected={slideSelected&&!selection.length} onSelectSlide={selectSlide} page={page} selectedId={state.selectedElementId} selectedIds={state.selectedIds} dispatch={dispatch}/></details>
            <details className="rounded border border-border p-2 text-xs"><summary>Snapping</summary>{([['edges','Slide edges'],['centre','Slide centre'],['objects','Other objects'],['grid','Grid (5%)']] as const).map(([k,label])=><label key={k} className="block"><input type="checkbox" checked={snapOptions[k]} onChange={e=>setSnapOptions(v=>({...v,[k]:e.target.checked}))}/> {label}</label>)}<small>Hold Alt to bypass</small></details>
            {selection.length>0&&<div className="flex flex-wrap gap-2 text-xs"><label><input type="checkbox" checked={aspectLocked} disabled={selection.some(e=>e.type==='group')} onChange={e=>dispatch({type:'updateSelected',patch:{maintainAspectRatio:e.target.checked}})}/> Maintain aspect ratio</label><label><input type="checkbox" checked={selection.every(e=>!!e.dimensionsLocked)} onChange={e=>dispatch({type:'updateSelected',patch:{dimensionsLocked:e.target.checked}})}/> Lock dimensions</label></div>}
            {picture?<><div className="sg-post-property-actions">{(['image','crop','position','effects'] as const).map(p=><button key={p} type="button" aria-pressed={imagePanel===p} onClick={()=>setImagePanel(p)}>{p==='image'?'Image':p==='crop'?'Crop & flip':p==='position'?'Position':'Effects'}</button>)}</div><PostImageProperties brandKitId={kitIdOf(state.doc)} applyAllLogos={logo=>dispatch({type:'commitDoc',doc:touch(applyMatchingLogo(state.doc,picture,logo)),activeSlideId:page.id,selectIds:state.selectedIds})} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} key={picture.id} image={picture} panel={imagePanel} update={patchImage} replace={img=>patchImage(imageReplacement(img))} addText={()=>dispatch({type:'addElement',kind:'text'})} remove={()=>dispatch({type:'deleteSelected'})} order={move=>dispatch({type:'layer',id:picture.id,move})}/><details><summary>Advanced image properties</summary>{inspector}</details></>:inspector}
            {selected?.type==='text'&&<details><summary>Typography combinations</summary><FontCombinationPicker doc={state.doc} page={page} onApply={applyPage}/></details>}
            {selection.length<2&&<DesignScopePanel key={page.id+':'+(selected?.id??'background')} doc={state.doc} pageId={page.id} element={selected} tokens={tokens} onApply={doc=>dispatch({type:'commitDoc',doc,activeSlideId:page.id,selectIds:state.selectedIds})}/>}
          </div>}
          {tab === 'design' && <DesignPanel doc={state.doc} page={page} theme={themeById(state.themeId)} selectedIds={state.selectedIds} dispatch={dispatch} libraryStore={libraryStore} />}
          {tab === 'format' && <FormatPanel key={`${state.doc.format.width}x${state.doc.format.height}`} doc={state.doc} dispatch={dispatch} />}
          {tab === 'layers' && <LayersPanel professional slideSelected={slideSelected&&!selection.length} onSelectSlide={selectSlide} page={page} selectedId={state.selectedElementId} selectedIds={state.selectedIds} dispatch={dispatch} />}
          {tab === 'brand' && (
            <BrandPanel kit={kit} missingKitId={missingKit} kits={kits} error={kitError} busy={kitBusy} report={report} onChooseKit={id => void chooseKit(id)} onApply={applyKit} onDetach={() => void chooseKit(null)} onManage={onManageKits}
              onAddLogo={l => dispatch({ type: 'addPrepared', element: makeBrandLogo(l) })} onAddName={n => dispatch({ type: 'addPrepared', element: makeBrandName(n, state.doc.format, themeById(state.themeId)) })} />
          )}
          {tab === 'templates' && (
            <><details className="mb-3 rounded border border-border p-2"><summary className="text-sm font-semibold">Post Creator design templates</summary><div className="grid grid-cols-2 gap-2 pt-2">{builtinPreviews.map(t=><div key={t.id} className="rounded border border-border p-1 text-xs"><SlideView doc={{...state.doc,pages:[t.page]}} pageId={t.page.id}/><strong className="block">{t.name}</strong><button type="button" className="block underline" disabled={state.doc.pages.length>=(limitsFor(state.doc.format.platformKey,state.doc.format.formatKey).maxSlides??300)} onClick={()=>{const newPage=illustratedPage(t.id,state.doc.format);dispatch({type:'commitDoc',doc:insertSlide(state.doc,newPage,activeIndex+1),activeSlideId:newPage.id})}}>Insert as new slide</button><button type="button" className="block underline" onClick={()=>{if(window.confirm('Replace the active slide design and its content with this editable template? This keeps the slide ID and can be undone.'))applyPage(illustratedPage(t.id,state.doc.format))}}>Replace this slide</button></div>)}</div></details><TemplatesPanel templates={templates} preferredProfession={kit?.kit.identity?.industry} error={tplError} message={tplMessage} busy={tplBusy}
              onSave={(scope, name, description) => void tplRun(async () => { await templateStore.create({ name, description, kind: scope === 'slide' ? 'layout' : 'carousel', document: scopeDoc(scope), brandKitId: linkedKit }); await loadTemplates(); return `Saved the template "${name}".` })}
              onApply={(id, mode: InsertMode) => void tplRun(async () => { const t = await templateStore.get(id); const r = applyTemplateSlides(state.doc, t, mode, state.activeSlideId); dispatch({ type: 'commitDoc', doc: r.doc, activeSlideId: r.slideIds[0] }); return r.formatDiffers ? `Added ${r.slideIds.length} slide${r.slideIds.length === 1 ? '' : 's'}. The template was made for a different shape, so check the layout.` : `Added ${r.slideIds.length} slide${r.slideIds.length === 1 ? '' : 's'} from "${t.name}".` })}
              onDuplicate={id => void tplRun(async () => { await templateStore.duplicate(id); await loadTemplates(); return 'Duplicated.' })}
              onRename={(id, name) => void tplRun(async () => { await templateStore.update(id, { name }); await loadTemplates(); return 'Renamed.' })}
              onUpdateFrom={(id, scope) => void tplRun(async () => { await templateStore.update(id, { document: scopeDoc(scope) }); await loadTemplates(); return 'Template updated.' })}
              onDelete={id => void tplRun(async () => { await templateStore.remove(id); await loadTemplates(); return 'Deleted.' })} /></>
          )}
          {tab === 'animate' && <AnimatePanel doc={state.doc} page={page} pageIndex={activeIndex} selected={state.selectedIds.length === 1 ? selected : undefined} dispatch={dispatch} videoSink={videoSink} />}
          {tab === 'export' && <ExportPanel doc={state.doc} activeIndex={activeIndex} />}
          {tab === 'file' && <ProjectPanel doc={state.doc} themeId={state.themeId} dispatch={dispatch} onSaveNow={saveNow} onCreateFrom={onCreateFrom} onGoTemplates={() => setTab('templates')} />}
        </aside>
      </div>
      {previewOpen&&<LivePreview doc={state.doc} kit={kit} server={server} initialPageId={page.id} initialPage={activeIndex} onClose={()=>setPreviewOpen(false)}/>}
      </BrandTokensContext.Provider>
    </div>
  )
}

export interface CarouselCreatorPageProps {
  /** Brand Kit and template storage (account-owned, server-backed). Defaults to the real APIs; tests pass in-memory stores. */
  brandStore?: BrandKitStore
  templateStore?: TemplateStore
  libraryStore?: LibraryStore
  /** Where animated-video frames are encoded. Defaults to the server; tests pass a fake. */
  videoSink?: VideoSink
  /** Where carousels are stored. Defaults to the signed-in account's server storage; tests pass an in-memory server. */
  server?: CarouselServer
  /** Browser storage used ONLY for (a) carousels saved before accounts stored them and (b) the unsynced-edits safety copy. `null` = unavailable. */
  storage?: KeyValueStorage | null
}

export default function CarouselCreatorPage({ server: serverProp, storage: storageProp, brandStore: brandProp, templateStore: templateProp, libraryStore: libraryProp, videoSink }: CarouselCreatorPageProps = {}) {
  const [params, setParams] = useSearchParams()
  const server = useMemo(() => serverProp ?? createHttpCarouselServer(carouselsApi), [serverProp])
  const storage = useMemo(() => (storageProp === undefined ? browserStorage() : storageProp), [storageProp])
  const brandStore = useMemo(() => brandProp ?? createHttpBrandKitStore(brandKitsApi), [brandProp])
  const templateStore = useMemo(() => templateProp ?? createHttpTemplateStore(carouselTemplatesApi), [templateProp])
  const libraryStore = useMemo(() => libraryProp ?? createHttpLibraryStore(libraryItemsApi), [libraryProp])
  const [managing, setManaging] = useState(false)
  const [showClassicStart, setShowClassicStart] = useState(false)
  const [kitsRefresh, setKitsRefresh] = useState(0)
  const [startKits, setStartKits] = useState<BrandKitSummary[] | null>(null)
  const [startTemplates, setStartTemplates] = useState<TemplateSummary[] | null>(null)

  const [items, setItems] = useState<ServerCarouselSummary[]>([])
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listError, setListError] = useState<string | undefined>()
  const [open, setOpen] = useState<Opened | null>(null)
  const [recovery, setRecovery] = useState<{ carousel: ServerCarousel; record: UnsyncedRecord; serverNewer: boolean } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [local, setLocal] = useState<LocalEntry[]>(() => (storage ? localCarousels(storage) : []))
  const [importResults, setImportResults] = useState<Record<string, ImportOutcome>>({})
  const [importing, setImporting] = useState(false)
  const nonce = useRef(0)
  const [notices, setNotices] = useState<string[]>([])

  const loadList = useCallback(async () => {
    setListState('loading')
    try { setItems(await server.list()); setListState('ready'); setListError(undefined) }
    catch (e) { setListState('error'); setListError(messageOf(e)) }
  }, [server])
  useEffect(() => { void loadList() }, [loadList])
  useEffect(() => {
    let live = true
    brandStore.list().then(l => { if (live) setStartKits(l) }).catch(() => { if (live) setStartKits([]) })
    templateStore.list().then(l => { if (live) setStartTemplates(l) }).catch(() => { if (live) setStartTemplates([]) })
    return () => { live = false }
  }, [brandStore, templateStore, kitsRefresh, open])
  const refreshLocal = useCallback(() => { if (storage) setLocal(localCarousels(storage)) }, [storage])

  const openCarousel = useCallback((c: ServerCarousel, base?: Partial<Opened>) => {
    nonce.current += 1
    setOpen({ id: c.id, doc: c.document, themeId: c.themeId, activeSlideId: c.activeSlideId, version: c.version, nonce: nonce.current, ...base })
    setRecovery(null); setActionError(null); setParams({ doc: c.id }, { replace: true })
  }, [setParams])

  const openById = useCallback(async (id: string) => {
    setBusy(true); setActionError(null)
    try {
      const c = await server.get(id)
      const plan = planRecovery(storage, c)
      if (plan.kind === 'already-saved') discardUnsynced(storage, id)
      if (plan.kind === 'offer') { setRecovery({ carousel: c, record: plan.record, serverNewer: plan.serverNewer }); setParams({ doc: id }, { replace: true }); return }
      openCarousel(c)
    } catch (e) { setActionError(messageOf(e)); setParams({}, { replace: true }) }
    finally { setBusy(false) }
  }, [server, storage, openCarousel, setParams])

  // Reopen the carousel named in the address (a refresh or a shared link) once.
  const initial = useRef(params.get('doc'))
  useEffect(() => { if (initial.current) { void openById(initial.current); initial.current = null } }, [openById])

  const create = async (doc: PostDocument, themeId: string, kitId?: number | null) => {
    setBusy(true); setActionError(null)
    try {
      let toCreate = doc
      if (kitId) { const k = await brandStore.get(kitId); toCreate = applyBrandKit(doc, k, themeById(themeId)).doc }       // the new carousel starts in the chosen kit's colours and fonts
      openCarousel(await server.create(toCreate, { themeId }))
    }
    catch (e) { setActionError(`Could not create the carousel: ${messageOf(e)}`) }
    finally { setBusy(false) }
  }
  /** Saves a document as a NEW carousel and opens it (Save As, opening a project file). Resolves with an error message, or null on success. */
  const createFrom = async (doc: PostDocument, themeId: string, openNotices: string[]): Promise<string | null> => {
    try { const made = await server.create(asNewDocument(doc), { themeId }); setNotices(openNotices); openCarousel(made); void loadList(); return null }
    catch (e) { return `Could not create the new carousel: ${messageOf(e)}` }
  }
  const duplicate = async (id: string) => {
    setBusy(true); setActionError(null)
    try { await server.duplicate(id); await loadList() } catch (e) { setActionError(`Could not duplicate: ${messageOf(e)}`) } finally { setBusy(false) }
  }
  const remove = async (id: string) => {
    setBusy(true); setActionError(null)
    try { await server.remove(id); discardUnsynced(storage, id); await loadList() } catch (e) { setActionError(`Could not delete: ${messageOf(e)}`) } finally { setBusy(false) }
  }
  const useTemplate = async (id: number) => {
    setBusy(true); setActionError(null)
    try { const t = await templateStore.get(id); openCarousel(await server.create(carouselFromTemplate(t), { themeId: 'forest' })) }
    catch (e) { setActionError(`Could not start from the template: ${messageOf(e)}`) } finally { setBusy(false) }
  }
  // A server-backed saved template can be opened directly from the marketplace.
  const initialTemplateId = useRef(params.get('templateId'))
  useEffect(() => {
    const id = Number(initialTemplateId.current)
    if (!Number.isSafeInteger(id) || id <= 0) return
    initialTemplateId.current = null
    void useTemplate(id)
  // Run once for a deep link; useTemplate creates a fresh document from the template.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const exit = () => { setOpen(null); setParams({}, { replace: true }); void loadList() }

  const importOne = async (id: string, asCopy: boolean) => {
    if (!storage) return
    setImporting(true)
    const r = await importLocalCarousel(storage, server, id, { asCopy })
    setImportResults(prev => ({ ...prev, [id]: r })); refreshLocal(); setImporting(false); void loadList()
  }
  const importAll = async () => {
    if (!storage) return
    setImporting(true)
    const out = await importAllLocal(storage, server)
    setImportResults(prev => ({ ...prev, ...Object.fromEntries(out.map(o => [o.id, o])) })); refreshLocal(); setImporting(false); void loadList()
  }
  const removeLocal = async (id: string) => {
    if (!storage) return
    const r = await removeLocalCopy(storage, server, id)
    if (!r.ok) setActionError(r.error)
    refreshLocal()
  }

  const manager = managing ? <BrandKitManager store={brandStore} onClose={() => setManaging(false)} onChanged={() => setKitsRefresh(n => n + 1)} /> : null
  if (open) {
    return (
      <div className="space-y-3">
        {manager}
        <div hidden={managing}>
          <Editor key={`${open.id}:${open.nonce}`} opened={open} notices={notices} onDismissNotices={() => setNotices([])} onCreateFrom={createFrom} server={server} buffer={storage} brandStore={brandStore} templateStore={templateStore} libraryStore={libraryStore} videoSink={videoSink} onExit={exit} kitsRefresh={kitsRefresh} onManageKits={() => setManaging(true)}
            onWizard={id=>{setOpen(null);setParams({wizardDoc:id})}} onReload={c => { discardUnsynced(storage, c.id); openCarousel(c) }} />
        </div>
      </div>
    )
  }
  if (params.get('topic') && params.get('legacy')==='1' && !recovery) return <PlannedCarousel key={params.get('topic')} topicId={params.get('topic')!} server={server} brandStore={brandStore} onOpen={openById}/>
  if (!recovery&&(params.has('wizard')||params.has('wizardDoc')||params.has('topic'))) return <CarouselWizard server={server} brandStore={brandStore} templateStore={templateStore} topicId={params.get('topic')??undefined} masterId={params.get('wizardDoc')??undefined} initialSource={(params.get('source')??'manual') as SourceKind} onOpen={id=>void openById(id)} onExit={()=>setParams({})} onSaved={id=>setParams({wizardDoc:id},{replace:true})}/>
  if (managing) return <div className="space-y-3">{manager}</div>
  if (recovery) {
    return (
      <div className="space-y-3">
        <RecoveryPrompt title={recovery.carousel.title} serverNewer={recovery.serverNewer}
          onRestore={() => openCarousel(recovery.carousel, { doc: recovery.record.document, themeId: recovery.record.themeId, activeSlideId: recovery.record.activeSlideId, version: recovery.record.baseVersion, startDirty: true })}
          onDiscard={() => { discardUnsynced(storage, recovery.carousel.id); openCarousel(recovery.carousel) }} />
      </div>
    )
  }
  return (
    <div className="sg-carousel-gold space-y-3">
      <section className="rounded-2xl border border-border/20 bg-gradient-to-r from-[#241034] to-[#4c176d] p-5 text-white" aria-label="Unified Carousel Creator start">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="sg-carousel-wordmark"><img src={studioBrandLogo} alt="" />Social Genius · Content Studio</div><h1 className="mt-1 text-2xl font-bold">Create a carousel</h1><p className="mt-1 text-sm text-primary">One editable workspace for templates, designs, slides and export.</p></div><VisualJourney title="Carousel Creator" steps={carouselJourney} active="start"/><select aria-label="Creator mode" value="carousel" onChange={e=>{if(e.target.value==='post')window.location.assign('/post-creator-v2')}} className="rounded-lg border border-border bg-card px-4 py-2 text-foreground"><option value="post">Post Creator</option><option value="carousel">Carousel Creator</option></select></div>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <button type="button" onClick={()=>setParams({wizard:"1"})} className="rounded-xl bg-primary p-4 text-left font-bold text-primary-foreground border border-[var(--ui-gold)]">Intelligent Carousel Wizard <span className="mt-1 block text-xs font-normal">Create a strategically planned, visually consistent and fully editable multi-slide carousel.</span></button>
          <button type="button" className="rounded-xl border border-border p-4 text-left" onClick={()=>setParams({wizard:"1",source:"calendar"})}>From Content Calendar</button><button type="button" className="rounded-xl border border-border p-4 text-left" onClick={()=>setParams({wizard:"1",source:"blueprint"})}>From a blueprint</button>
          <button type="button" onClick={()=>void create(createCarouselDocument({title:'Untitled carousel',themeId:'forest'}), 'forest')} disabled={busy} className="rounded-xl border border-border p-4 text-left font-bold disabled:opacity-50">＋ New blank carousel <span className="mt-1 block text-xs font-normal">Open the editable slide canvas</span></button>
          <button type="button" onClick={()=>setShowClassicStart(true)} className="rounded-xl border border-border bg-accent p-4 text-left font-semibold">Browse my templates <span className="mt-1 block text-xs font-normal">Reuse an existing editable design</span></button>
          <button type="button" onClick={()=>setShowClassicStart(true)} className="rounded-xl border border-border bg-accent p-4 text-left font-semibold">Advanced setup <span className="mt-1 block text-xs font-normal">Formats, brand kits and blueprints</span></button>
        </div>
      </section>
      <a className="inline-flex rounded border border-border bg-card px-4 py-3 font-semibold" href="/create-brief?external=carousel">Import External AI Creative</a>
      <section aria-label="Recent carousel projects" className="rounded-xl border border-border bg-card p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Continue editing</h2><button type="button" className="text-sm underline" onClick={()=>setShowClassicStart(v=>!v)}>{showClassicStart?'Hide advanced options':'Show all options'}</button></div>{listState==='loading'&&<p>Loading saved designs…</p>}{listState==='error'&&<p role="alert">{listError}</p>}<div className="flex flex-wrap gap-2">{items.slice(0,8).map(item=><button key={item.id} type="button" onClick={()=>void openById(item.id)} className="rounded-lg border border-border px-4 py-3 text-left hover:bg-muted"><strong className="block">{item.title}</strong><span className="text-xs text-muted-foreground">{item.slideCount} slides</span></button>)}</div>{listState==='ready'&&items.length===0&&<p className="text-sm text-muted-foreground">No saved carousels yet. Start a new design above.</p>}</section>
      {showClassicStart&&<StartScreen items={items} listState={listState} listError={listError} onRetryList={() => void loadList()} busy={busy} actionError={actionError}
        onOpen={id => void openById(id)} onDuplicate={id => void duplicate(id)} onDelete={id => void remove(id)} onCreate={(d, t, k) => void create(d, t, k)}
        kits={startKits} templates={startTemplates} onUseTemplate={id => void useTemplate(id)} onOpenBrandKits={() => setManaging(true)}
        local={local} importResults={importResults} importing={importing} onImportAll={() => void importAll()} onImportOne={(id, asCopy) => void importOne(id, asCopy)} onRemoveLocal={id => void removeLocal(id)} />}
    </div>
  )
}
