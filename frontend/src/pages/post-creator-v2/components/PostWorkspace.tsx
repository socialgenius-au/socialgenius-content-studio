import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, CirclePlay, Crop, FolderOpen, Grid2X2, Image, Layers, LayoutTemplate, Lock, Maximize, Menu, MoreHorizontal, Plus, Search, Shapes, SlidersHorizontal, Sparkles, StickyNote, Target, Type, Unlock, UploadCloud, X } from 'lucide-react'
import { assetsApi, carouselTemplatesApi, uploadApi } from '../../../api/client'
import { BrandTokensContext } from '../../../lib/carousel/brandContext'
import { makeBrandLogo, makeBrandName } from '../../../lib/carousel/brandKit'
import { CAROUSEL_THEMES, LAYOUTS, themeById } from '../../../lib/carousel/layouts'
import { createHttpTemplateStore } from '../../../lib/carousel/assetsStore'
import { applyTemplateSlides, templateDocumentFrom, type TemplateSummary, type Template } from '../../../lib/carousel/templates'
import { insertSlide, makeImage, makeText, newSlide, touch } from '../../../lib/carousel/ops'
import type { ImageElement } from '../../../lib/postDocument'
import type { Asset } from '../../../types'
import StageCanvas from '../../carousel-creator/components/StageCanvas'
import SlideView from '../../carousel-creator/components/SlideView'
import Inspector from '../../carousel-creator/components/Inspector'
import DesignPanel from '../../carousel-creator/components/DesignPanel'
import FormatPanel from '../../carousel-creator/components/FormatPanel'
import LayersPanel from '../../carousel-creator/components/LayersPanel'
import BrandPanel from '../../carousel-creator/components/BrandPanel'
import AnimatePanel from '../../carousel-creator/components/AnimatePanel'
import ImagePicker, { storedUrlFor, type PickedImage } from '../../carousel-creator/components/ImagePicker'
import { illustratedPage, illustratedTemplates, starterFormat } from '../illustratedTemplates'
import { usePostSession } from '../session'
import PostImageProperties, { type ImagePanel } from './PostImageProperties'
import './PostWorkspace.css'

const tools = [
  { label: 'Design', Icon: LayoutTemplate }, { label: 'Elements', Icon: Shapes }, { label: 'Text', Icon: Type },
  { label: 'Media', Icon: Image }, { label: 'Brand Kit', Icon: Target }, { label: 'Uploads', Icon: UploadCloud },
  { label: 'AI Tools', Icon: Sparkles }, { label: 'Apps', Icon: Grid2X2 }, { label: 'Projects', Icon: FolderOpen },
] as const

type Tool = typeof tools[number]['label']
const TEMPLATE_BATCH = 30

function SavedTemplateThumbnail({ summary, store, revision }: { summary: TemplateSummary; store: ReturnType<typeof createHttpTemplateStore>; revision: number }) {
  const [template,setTemplate] = useState<Template|null>(null)
  const [error,setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const [visible,setVisible] = useState(false)
  useEffect(()=>{
    const node=ref.current
    if(!node || typeof IntersectionObserver==='undefined'){setVisible(true);return}
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect()}},{rootMargin:'120px'})
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(!visible)return
    let active=true
    setError('');setTemplate(null)
    store.get(summary.id).then(t=>{if(active)setTemplate(t)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Preview unavailable')})
    return ()=>{active=false}
  },[visible,store,summary.id,summary.updatedAt,revision])
  return <div ref={ref} style={{width:'100%',height:'100%',display:'flex',flexDirection:'column',overflow:'hidden'}}>
    <div style={{flex:1,minHeight:0,overflow:'hidden',display:'grid',placeItems:'center'}}>
      {template?.document.pages[0] ? <BrandTokensContext.Provider value={{}}><SlideView doc={template.document} pageId={template.document.pages[0].id} style={{width:'100%',maxHeight:'100%'}}/></BrandTokensContext.Provider> : <small title={error}>{error?'Preview unavailable':'Loading preview…'}</small>}
    </div>
    <span style={{fontSize:11,padding:4,background:'#211d17',color:'#fff5e5',width:'100%'}}>{summary.name}</span>
  </div>
}
const designTabs = ['Templates', 'Layouts', 'Styles'] as const
const propertyTabs = ['Edit', 'Effects', 'Animate'] as const


const creativeObjectives = ['Attention','Curiosity','Surprise','Visual attraction','Memorability','Desire','Happiness','Belonging','Aspiration','Empathy','Sophistication','Authority','Authenticity','Approachability','Differentiation','Quality','Affordability','Exclusivity','Trust','Reassurance','Clarity','Simplicity','Education','Problem recognition','Solution confidence','Urgency','Scarcity','Incentive','Engagement','Conversion']
const creativeTechniques = ['Typography','Colour','Shapes','Composition','Scale','Perspective','Lighting','Focus','Texture','Atmosphere','Depth','Space','Movement','Information graphics','Storytelling']

function CreativeStudio({ onImport, ratio }: { onImport: (file: File, layout: string, prompt: string) => Promise<void>; ratio: string }) {
  const [industry,setIndustry] = useState('Restaurants')
  const [product,setProduct] = useState('Biryani')
  const [audience,setAudience] = useState('')
  const [goal,setGoal] = useState('Generate enquiries')
  const [objective,setObjective] = useState('Desire')
  const [character,setCharacter] = useState('Premium and authentic')
  const [techniques,setTechniques] = useState<string[]>(['Lighting','Perspective','Atmosphere'])
  const [layout,setLayout] = useState('')
  const [file,setFile] = useState<File|null>(null)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const prompt = 'Act as a senior art director. Create an exceptional social media post concept. Industry: '+industry+'; product: '+product+'; audience: '+(audience || 'relevant local customers')+'; business goal: '+goal+'; communication objective: '+objective+'; brand character: '+character+'; visual techniques: '+techniques.join(', ')+'; aspect ratio: '+ratio+'. Generate a text-free artwork image, no logos or lettering, with intentional negative space for editable typography. Separately provide only a JSON object in a code block with a layers array (maximum 12). Each layer has text, x, y, width, fontSize, fontWeight, color (hex), align (left/center/right), fontFamily. Geometry is normalized 0 to 1; fontSize is a fraction of the shorter canvas side, 0.015 to 0.2. Use compelling concise headline, supporting copy and CTA; avoid invented prices or claims. Make the layout fit the artwork and leave room for the brand logo.'
  return <div className="sg-creative-studio" style={{display:'grid',gap:10,padding:8}}>
    <strong>AI Creative Studio</strong><small>ChatGPT hybrid workflow · no API calls</small>
    {([{label:'Industry',value:industry,set:setIndustry},{label:'Product / service',value:product,set:setProduct},{label:'Audience',value:audience,set:setAudience},{label:'Business objective',value:goal,set:setGoal},{label:'Brand character',value:character,set:setCharacter}]).map(f=><label key={f.label}>{f.label}<input style={{width:'100%',padding:8}} value={f.value} onChange={e=>f.set(e.target.value)}/></label>)}
    <label>Communication objective<select style={{width:'100%',padding:8}} value={objective} onChange={e=>setObjective(e.target.value)}>{creativeObjectives.map(o=><option key={o}>{o}</option>)}</select></label>
    <details><summary>Visual techniques ({techniques.length})</summary>{creativeTechniques.map(t=><label key={t} style={{display:'flex',gap:8}}><input type="checkbox" checked={techniques.includes(t)} onChange={e=>setTechniques(old=>e.target.checked?[...old,t]:old.filter(v=>v!==t))}/>{t}</label>)}</details>
    <label>Creative prompt<textarea readOnly rows={7} style={{width:'100%',padding:8}} value={prompt}/></label>
    <button type="button" onClick={()=>void navigator.clipboard.writeText(prompt).then(()=>setMessage('Prompt copied. Paste it into ChatGPT.')).catch(()=>setMessage('Select and copy the prompt manually.'))}>Copy creative prompt</button>
    <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT ↗</a>
    <strong>Import creative result</strong><small>Save the generated artwork and paste the JSON layout below. Import creates a new editable page.</small>
    <label>Artwork<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
    <label>Layout JSON<textarea rows={6} style={{width:'100%',padding:8}} value={layout} onChange={e=>setLayout(e.target.value)}/></label>
    <button type="button" disabled={!file||!layout.trim()||busy} onClick={()=>{if(!file)return;setBusy(true);setMessage('');void onImport(file,layout,prompt).then(()=>setMessage('Editable design added. Apply Brand Kit and save as template.')).catch(e=>setMessage(e instanceof Error?e.message:'Import failed')).finally(()=>setBusy(false))}}>{busy?'Importing…':'Create editable post'}</button>
    {message&&<p role="status">{message}</p>}
  </div>
}

export default function PostWorkspace({ onProjects, templateRevision = 0, onTemplateSelected, selectedTemplateId }: { onProjects?: () => void; templateRevision?: number; onTemplateSelected?: (value:{id:number;name:string}|null)=>void; selectedTemplateId?:number|null }) {
  const s = usePostSession()
  const { state, dispatch, doc } = s
  const pageIndex = doc.pages.findIndex(p => p.id === state.activeSlideId)
  const page = doc.pages[pageIndex]
  const selected = state.selectedIds.length === 1 ? page.elements.find(e => e.id === state.selectedElementId) : undefined
  const picture = selected?.type === 'image' ? selected : undefined
  const theme = themeById(state.themeId)
  const latest = useRef(state)
  latest.current = state

  const [tool, setTool] = useState<Tool>('Design')
  const [designTab, setDesignTab] = useState<typeof designTabs[number]>('Templates')
  const [filter, setFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [filterOpen, setFilterOpen] = useState(true)
  const [pageMenu, setPageMenu] = useState(false)
  const [mobilePanel, setMobilePanel] = useState<'library' | 'properties' | null>(null)
  const [focus, setFocus] = useState(false)
  const [notes, setNotes] = useState(false)
  const [filmstrip, setFilmstrip] = useState(true)
  const [zoom, setZoom] = useState(62)
  const [inspectorTab, setInspectorTab] = useState<typeof propertyTabs[number]>('Edit')
  const [panel, setPanel] = useState<ImagePanel>('image')
  const [backgroundMenu, setBackgroundMenu] = useState(false)
  const [backgroundBusy, setBackgroundBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [templates, setTemplates] = useState<TemplateSummary[]>([])
  const [templateError, setTemplateError] = useState('')
  const [templateBusy, setTemplateBusy] = useState(false)
  const [editingTemplate,setEditingTemplate] = useState<{id:number;name:string;pageId:string}|null>(null)
  useEffect(()=>{if(selectedTemplateId===null)setEditingTemplate(null)},[selectedTemplateId])
  const [libraryRevision,setLibraryRevision] = useState(0)
  const [templateActionError,setTemplateActionError] = useState('')
  async function manageTemplate(action:'save'|'delete', id:number, name:string) {
    if(templateBusy)return
    if(action==='delete'&&!window.confirm('Permanently delete template "'+name+'"? Existing projects and artwork will remain.'))return
    if(action==='save'&&(!editingTemplate||editingTemplate.id!==id||latest.current.activeSlideId!==editingTemplate.pageId)){setTemplateActionError('Select the template design page before saving.');return}
    setTemplateBusy(true);setTemplateActionError('')
    try {
      if(action==='delete'){
        await store.remove(id)
        if(editingTemplate?.id===id){setEditingTemplate(null);onTemplateSelected?.(null)}
        setNotice('Template deleted.')
      }else{
        await store.update(id,{name,document:templateDocumentFrom(latest.current.doc,[editingTemplate!.pageId])})
        setNotice('Template changes saved.')
      }
      setLibraryRevision(v=>v+1)
    }catch(e){setTemplateActionError(e instanceof Error?e.message:'Template operation failed.')}
    finally{setTemplateBusy(false)}
  }
  const [pageLoading, setPageLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const sentinel = useRef<HTMLButtonElement>(null)
  const [templateMode, setTemplateMode] = useState<'all' | 'industry' | 'related'>('all')
  const [industryQuery, setIndustryQuery] = useState('')
  const [relatedQuery, setRelatedQuery] = useState('')
  const searchKey = search.trim()
  const relatedKey = templateMode === 'related' ? relatedQuery.trim() : ''
  const industryKey = templateMode === 'industry' ? industryQuery.trim() : ''
  const [loadedKey, setLoadedKey] = useState('')
  const requestKey = JSON.stringify([searchKey, templateRevision, libraryRevision, templateMode, relatedKey, industryKey])
  const store = useMemo(() => createHttpTemplateStore(carouselTemplatesApi), [])
  const previews = useMemo(() => illustratedTemplates.map(template => ({ ...template, page: illustratedPage(template.id, starterFormat) })), [])
  const film = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const active = film.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (active && film.current) {
      const strip = film.current.getBoundingClientRect()
      const card = active.getBoundingClientRect()
      if (card.right > strip.right) film.current.scrollLeft += card.right - strip.right
      if (card.left < strip.left) film.current.scrollLeft -= strip.left - card.left
    }
  }, [page.id, filmstrip])
  useEffect(() => {
    setOffset(0)
    setTemplates([])
    setHasMore(false)
    setLoadedKey(requestKey)
  }, [requestKey])
  useEffect(() => {
    if (loadedKey !== requestKey) return
    let active = true
    setPageLoading(true)
    setTemplateError('')
    carouselTemplatesApi.list({ offset, limit: TEMPLATE_BATCH, q: industryKey || searchKey, related: relatedKey || undefined })
      .then(({ data }) => {
        if (!active) return
        const list = (data as { id: number; name: string; description: string; kind: 'carousel' | 'layout'; slide_count: number; platform_key: string; format_key: string; brand_kit_id: number | null; updated_at: string }[]).map(t => ({
          id: t.id, name: t.name, description: t.description, kind: t.kind, slideCount: t.slide_count,
          platformKey: t.platform_key, formatKey: t.format_key, brandKitId: t.brand_kit_id, updatedAt: t.updated_at,
        }))
        setTemplates(prev => offset === 0 ? list : [...prev, ...list.filter(t => !prev.some(p => p.id === t.id))])
        setHasMore(list.length === TEMPLATE_BATCH)
      })
      .catch(() => { if (active) setTemplateError('Saved templates could not be loaded.') })
      .finally(() => { if (active) setPageLoading(false) })
    return () => { active = false }
  }, [loadedKey, requestKey, offset, searchKey, relatedKey, industryKey, retry])
  useEffect(() => {
    if (!hasMore || pageLoading || templateError || loadedKey !== requestKey || tool !== 'Design' || designTab !== 'Templates' || filter !== 'All' || !sentinel.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        observer.disconnect()
        setOffset(v => v + TEMPLATE_BATCH)
      }
    })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [hasMore, pageLoading, templateError, loadedKey, requestKey, tool, designTab, filter])

  function applyExample(id: typeof illustratedTemplates[number]['id']) {
    const next = { ...illustratedPage(id, doc.format), id: page.id }
    const hero = next.elements.find(e => e.name === 'Business portrait')
    dispatch({ type: 'commitDoc', doc: touch({ ...doc, pages: doc.pages.map(p => p.id === page.id ? next : p) }), selectIds: hero ? [hero.id] : [] })
    setMobilePanel(null)
  }

  async function applyTemplate(id: number) {
    setTemplateBusy(true)
    setTemplateError('')
    try {
      const template = await store.get(id)
      const current = latest.current
      if (!current.doc.pages.some(p => p.id === page.id)) return
      const single = { ...template, document: { ...template.document, pages: [template.document.pages[0]] } }
      if (!single.document.pages[0]) throw new Error('Template has no saved design.')
      const result = applyTemplateSlides(current.doc, single, 'replace', page.id)
      dispatch({ type: 'commitDoc', doc: result.doc, activeSlideId: result.slideIds[0] })
      setEditingTemplate({id:template.id,name:template.name,pageId:result.slideIds[0]})
      onTemplateSelected?.({id:template.id,name:template.name})
      setTemplateActionError('')
      setMobilePanel(null)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not apply the template.'
      setTemplateError(message)
      setNotice(message)
    } finally {
      setTemplateBusy(false)
    }
  }

  function patchImage(patch: Partial<ImageElement>) {
    if (picture) dispatch({ type: 'updateElement', id: picture.id, patch })
  }

  function replacePicture(asset: PickedImage) {
    patchImage({ source: { kind: 'asset', url: asset.url, assetId: asset.assetId }, alt: asset.name, zoom: 1, focal: { x: .5, y: .5 }, trim: undefined })
  }

  async function removeBackground(mode: 'complex' | 'flat') {
    if (!picture || picture.locked || picture.source.kind !== 'asset') return
    setBackgroundMenu(false)
    if (!picture.source.assetId) {
      setNotice(picture.source.url?.endsWith('/portrait.webp') ? 'This portrait already has a transparent background.' : 'Background removal is available for images from Uploads or Media.')
      return
    }
    setNotice('')
    setBackgroundBusy(true)
    try {
      const response = mode === 'flat' ? await assetsApi.removeFlatBackground(picture.source.assetId) : await assetsApi.removeComplexBackground(picture.source.assetId)
      const current = latest.current
      const currentPicture = current.doc.pages.find(p => p.id === page.id)?.elements.find(e => e.id === picture.id)
      if (currentPicture?.type !== 'image' || currentPicture.locked || currentPicture.source !== picture.source) return
      const name = picture.name.replace(/\.[^.]+$/, '') + '-cutout.png'
      const result = await uploadApi.upload(new File([response.data], name, { type: 'image/png' }))
      const asset = result.data as Asset
      const now = latest.current
      const currentPage = now.doc.pages.find(p => p.id === page.id)
      const target = currentPage?.elements.find(e => e.id === picture.id)
      if (target?.type !== 'image' || target.locked || target.source !== picture.source) {
        setNotice('The cutout is available in Uploads.')
        return
      }
      const cutout: ImageElement = { ...target, source: { kind: 'asset', assetId: asset.id, url: storedUrlFor(asset) } }
      const pages = now.doc.pages.map(p => p.id === page.id ? { ...p, elements: p.elements.map(e => e.id === target.id ? cutout : e) } : p)
      dispatch({ type: 'commitDoc', doc: touch({ ...now.doc, pages }), selectIds: now.selectedIds })
      setNotice('Background removed. The original image is available in Media.')
    } catch (error) {
      const response = (error as { response?: { data?: Blob } }).response?.data
      const detail = response instanceof Blob ? await response.text().then(value => JSON.parse(value).detail).catch(() => '') : ''
      setNotice(typeof detail === 'string' && detail ? detail : 'Background removal failed. Try the flat-colour mode for a plain backdrop.')
    } finally {
      setBackgroundBusy(false)
    }
  }

  function showProperties(tab: typeof propertyTabs[number], nextPanel: ImagePanel = 'image') {
    setInspectorTab(tab)
    setPanel(nextPanel)
    setMobilePanel('properties')
  }

  function addPage() {
    const next = newSlide({ kind: 'solid', color: '#ffffff' }, [], 'Untitled page')
    dispatch({ type: 'commitDoc', doc: insertSlide(doc, next, undefined), activeSlideId: next.id })
  }

  const query = search.trim().toLowerCase()
  const matches = (templateMode === 'all' ? previews : []).filter(t => (filter === 'All' || t.category === filter) && t.name.toLowerCase().includes(query))
  const saved = filter === 'All' && loadedKey === requestKey && (templateMode === 'all' || !!relatedKey || !!industryKey) ? templates : []

  return <BrandTokensContext.Provider value={s.tokens}>
    <div className={'sg-post-workspace' + (focus ? ' sg-post-focus' : '')} data-mobile-panel={mobilePanel ?? ''} data-testid="pcv2-workspace">
      <nav className="sg-post-rail" aria-label="Design tools">
        {tools.map(({ label, Icon }) => <button key={label} type="button" aria-pressed={tool === label} onClick={() => {
          if (label === 'Projects' && onProjects) { onProjects(); return }
          setTool(label)
          setMobilePanel(mobilePanel === 'library' && tool === label ? null : 'library')
        }}><Icon size={24}/><span>{label}</span></button>)}
      </nav>
      <aside className="sg-post-library" aria-label="Design library">
        <div className="sg-post-library-tabs">
          {tool === 'Design' ? designTabs.map(tab => <button type="button" key={tab} aria-pressed={designTab === tab} onClick={() => setDesignTab(tab)}>{tab}</button>) : <strong>{tool}</strong>}
        </div>
        {tool === 'Design' && designTab === 'Templates' ? <>
          <div className="sg-post-search"><Search size={20}/><input aria-label="Search templates" placeholder="Search templates…" value={search} onChange={e => setSearch(e.target.value)}/><button type="button" aria-label="Template categories" aria-expanded={filterOpen} onClick={() => setFilterOpen(v => !v)}><SlidersHorizontal size={19}/></button></div>
          <div className="sg-post-filters">{(['all','industry','related'] as const).map(mode => <button type="button" key={mode} aria-pressed={templateMode === mode} onClick={() => { setTemplateMode(mode); setFilter('All') }}>{mode === 'all' ? 'All Templates' : mode === 'industry' ? 'Industry Templates' : 'Related Templates'}</button>)}</div>
          {templateMode === 'industry' && <div className="sg-post-search"><input aria-label="Industry classification" placeholder="Enter industry" value={industryQuery} onChange={e => setIndustryQuery(e.target.value)}/></div>}
          {templateMode === 'related' && <div className="sg-post-search"><input aria-label="Related creative objectives" placeholder="Desire, sophistication, lighting…" value={relatedQuery} onChange={e => setRelatedQuery(e.target.value)}/></div>}
          {filterOpen && templateMode === 'all' && <div className="sg-post-filters">{['All', 'Business', 'Marketing', 'Education', 'Real Estate'].map(category => <button type="button" key={category} aria-pressed={filter === category} onClick={() => setFilter(category)}>{category}</button>)}</div>}
          {templateError && <p role="alert">{templateError}</p>}
          {templateActionError && <p role="alert">{templateActionError}</p>}
          {editingTemplate && <section style={{padding:8,border:'1px solid #98743c',borderRadius:8,display:'grid',gap:6}}><strong>Editing template</strong><input aria-label="Template name" value={editingTemplate.name} onChange={e=>setEditingTemplate({...editingTemplate,name:e.target.value})}/><button type="button" disabled={templateBusy||!editingTemplate.name.trim()||page.id!==editingTemplate.pageId} onClick={()=>void manageTemplate('save',editingTemplate.id,editingTemplate.name)}>Save changes</button><small>Use Save as Template in the top toolbar to create a separate copy.</small><button type="button" disabled={templateBusy} onClick={()=>void manageTemplate('delete',editingTemplate.id,editingTemplate.name)}>Delete template</button><button type="button" onClick={()=>{setEditingTemplate(null);onTemplateSelected?.(null)}}>Exit template editing</button></section>}
          <div className="sg-post-templates">
            {matches.map(t => <button type="button" key={t.id} aria-label={t.name} aria-pressed={page.name === t.name} onClick={() => applyExample(t.id)}>
              <SlideView doc={{ ...doc, format: starterFormat, pages: [t.page] }} pageId={t.page.id} style={{ height: '100%', aspectRatio: 'auto' }}/>
            </button>)}
            {saved.map(t => <div key={t.id} style={{display:"grid",gap:4}}><button type="button" disabled={templateBusy} onClick={() => void applyTemplate(t.id)} className="sg-post-saved-template" aria-label={t.name} title={t.name}><SavedTemplateThumbnail summary={t} store={store} revision={templateRevision+libraryRevision}/></button><button type="button" disabled={templateBusy} aria-label={"Delete "+t.name} onClick={()=>void manageTemplate("delete",t.id,t.name)}>Delete</button></div>)}
          </div>
          {pageLoading && filter === 'All' && <p role="status">Loading templates…</p>}
          {templateError && <button type="button" onClick={() => setRetry(v => v + 1)}>Retry loading</button>}
          {hasMore && !pageLoading && !templateError && filter === 'All' && <button ref={sentinel} type="button" className="sg-post-more" onClick={() => setOffset(v => v + TEMPLATE_BATCH)}>Load more templates</button>}
          {!pageLoading && !templateError && !matches.length && !saved.length && <p>No matching templates.</p>}
          <a className="sg-post-more" href="/templates">See more templates <ArrowRight size={18}/></a>
        </> : <div className="sg-post-library-content">
          {tool === 'Design' && designTab === 'Layouts' ? <div className="sg-post-layout-options">{LAYOUTS.map(layout => <button key={layout.id} type="button" onClick={() => dispatch({ type: 'applyLayout', layout: layout.id })}><LayoutTemplate size={18}/>{layout.label}</button>)}</div>
            : tool === 'Design' && designTab === 'Styles' ? <div className="sg-post-layout-options">{CAROUSEL_THEMES.map(style => <button type="button" key={style.id} onClick={() => {
              dispatch({ type: 'setTheme', themeId: style.id })
              dispatch({ type: 'setBackground', background: { kind: 'solid', color: style.background } })
            }}><span style={{ background: style.background, borderColor: style.accent }}/>{style.label}</button>)}</div>
            : tool === 'Brand Kit' ? <BrandPanel kit={s.kit} missingKitId={s.missingKit} kits={s.kits} error={s.kitError} busy={s.kitBusy} report={s.kitReport} onChooseKit={id => void s.chooseKit(id)} onApply={s.applyKit} onDetach={() => void s.chooseKit(null)} onManage={() => window.open('/create-brief','_blank','noopener')} onAddLogo={logo => dispatch({ type: 'addPrepared', element: makeBrandLogo(logo) })} onAddName={name => dispatch({ type: 'addPrepared', element: makeBrandName(name, doc.format, theme) })}/>
            : tool === 'Apps' ? <FormatPanel key={doc.format.width + 'x' + doc.format.height} doc={doc} dispatch={dispatch}/>
            : tool === 'AI Tools' ? <CreativeStudio ratio={doc.format.width+':'+doc.format.height} onImport={async (file,layout)=>{
              const parsed = JSON.parse(layout.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))
              if (!Array.isArray(parsed.layers) || parsed.layers.length<1 || parsed.layers.length>12) throw new Error('Layout must contain 1–12 text layers.')
              const layers = parsed.layers.map((v: Record<string,unknown>)=>{
                if (!v || typeof v.text!=='string' || !v.text.trim() || v.text.length>500) throw new Error('Invalid layer text.')
                const num=(k:string,min:number,max:number)=>{const n=v[k];if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw new Error('Invalid layer '+k);return n}
                const x=num('x',0,.98), y=num('y',0,.98), width=num('width',.02,1), fontSize=num('fontSize',.015,.2)
                if(x+width>1.001)throw new Error('Text layer exceeds canvas width.')
                if(typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color))throw new Error('Invalid text colour.')
                return makeText(doc.format,{name:'AI text',content:v.text,x,y,width,origin:'ai_generated',style:{fontFamily:typeof v.fontFamily==='string'&&v.fontFamily.length<100?v.fontFamily:'Arial',fontSize,fontWeight:num('fontWeight',100,900),lineHeight:1.15,align:v.align==='center'||v.align==='right'?v.align:'left',color:v.color}})
              })
              if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new Error('Choose a PNG, JPEG or WebP image under 20 MB.')
              const asset=(await uploadApi.upload(file)).data as Asset
              const current=latest.current.doc
              const next=newSlide({kind:'solid',color:'#ffffff'}, [], 'AI creative post')
              const artwork=makeImage({name:'AI artwork',source:{kind:'asset',assetId:asset.id,url:storedUrlFor(asset)},x:0,y:0,width:1,height:1,origin:'ai_generated'})
              const composed={...next,elements:[artwork,...layers]}
              dispatch({type:'commitDoc',doc:insertSlide(current,composed,undefined),activeSlideId:composed.id})
              setNotice('AI artwork and editable text imported.')
            }}/>
            : tool === 'Media' || tool === 'Uploads' ? <ImagePicker onPick={asset => {
              dispatch({ type: 'addPrepared', element: makeImage({ name: asset.name, alt: asset.name, source: { kind: 'asset', assetId: asset.assetId, url: asset.url } }) })
              setMobilePanel(null)
            }}/>
            : tool === 'Text' ? <button type="button" onClick={() => { dispatch({ type: 'addElement', kind: 'text' }); showProperties('Edit') }}>Add text</button>
            : <DesignPanel doc={doc} page={page} theme={theme} selectedIds={state.selectedIds} dispatch={dispatch} libraryStore={s.libraryStore}/>}
        </div>}
      </aside>
      <main className="sg-post-centre" aria-label="Editable design canvas">
        <div className="sg-post-toolbar" aria-label="Canvas tools">
          <button type="button" aria-label="Open media" onClick={() => { setTool('Media'); setMobilePanel('library') }}><Image size={20}/></button>
          <button type="button" disabled={!picture} onClick={() => showProperties('Edit')}>Edit image</button>
          <div className="sg-post-bg-action">
            <button type="button" disabled={!picture || picture.locked || backgroundBusy || picture.source.kind !== 'asset'} aria-expanded={backgroundMenu} onClick={() => setBackgroundMenu(v => !v)}>{backgroundBusy ? 'Removing…' : 'Remove BG'}</button>
            {backgroundMenu && picture && <div className="sg-post-bg-menu">
              <button type="button" onClick={() => void removeBackground('complex')}>Remove complex background</button>
              <button type="button" onClick={() => void removeBackground('flat')}>Remove flat-colour background</button>
            </div>}
          </div>
          <button type="button" disabled={!picture || picture.locked} onClick={() => showProperties('Edit', 'crop')}><Crop size={15}/> Crop</button>
          <button type="button" disabled={!picture || picture.locked} onClick={() => picture && patchImage({ flipX: !picture.flipX })}>Flip</button>
          <button type="button" onClick={() => showProperties('Animate')}><CirclePlay size={18}/> Animate</button>
          <button type="button" className="sg-post-position" onClick={() => showProperties('Edit', 'position')}>Position</button>
          <button type="button" disabled={!selected} aria-label={selected?.locked ? 'Unlock selected' : 'Lock selected'} onClick={() => selected && dispatch({ type: 'updateElement', id: selected.id, patch: { locked: !selected.locked } })}>{selected?.locked ? <Unlock size={19}/> : <Lock size={19}/>}</button>
          <div className="sg-post-bg-action">
            <button type="button" aria-label="Page actions" aria-expanded={pageMenu} onClick={() => setPageMenu(v => !v)}><MoreHorizontal size={19}/></button>
            {pageMenu && <div className="sg-post-bg-menu sg-post-page-menu">
              <button type="button" onClick={() => { dispatch({ type: 'duplicateSlide', id: page.id }); setPageMenu(false) }}>Duplicate page</button>
              <button type="button" onClick={() => { dispatch({ type: 'renameSlide', id: page.id, name: window.prompt('Page name', page.name ?? '')?.trim() || page.name || 'Untitled page' }); setPageMenu(false) }}>Rename page</button>
              <button type="button" disabled={doc.pages.length === 1} onClick={() => { dispatch({ type: 'deleteSlide', id: page.id }); setPageMenu(false) }}>Delete page</button>
            </div>}
          </div>
        </div>
        {(notice || state.notice) && <div className="sg-post-canvas-message" role="status">{notice || state.notice}<button type="button" aria-label="Dismiss message" onClick={() => { setNotice(''); dispatch({ type: 'clearNotice' }) }}>×</button></div>}
        <div className="sg-post-stage"><StageCanvas doc={doc} pageId={page.id} selectedId={state.selectedElementId} selectedIds={state.selectedIds} zoomFactor={zoom / 62} fitHeight cornerHandles dispatch={dispatch}/></div>
        {filmstrip && <div className="sg-post-pages">
          <button type="button" className="sg-post-page-nav" aria-label="Previous page" disabled={pageIndex === 0} onClick={() => dispatch({ type: 'selectSlide', id: doc.pages[pageIndex - 1].id })}><ChevronLeft size={18}/></button>
          <div className="sg-post-filmstrip" ref={film}>
            {doc.pages.map((p, index) => <button type="button" key={p.id} className="sg-post-page" aria-label={'Page ' + (index + 1) + (p.name ? ' · ' + p.name : '')} aria-current={p.id === page.id ? 'page' : undefined} onClick={() => {
              dispatch({ type: 'selectSlide', id: p.id })
              setInspectorTab('Edit'); setPanel('image')
            }}><SlideView doc={doc} pageId={p.id} style={{ height: '100%', aspectRatio: 'auto' }}/><span>{index + 1}</span></button>)}
            <button type="button" className="sg-post-add" onClick={addPage}><Plus size={23}/> Add Page</button>
          </div>
          <button type="button" className="sg-post-page-nav" aria-label="Next page" disabled={pageIndex === doc.pages.length - 1} onClick={() => dispatch({ type: 'selectSlide', id: doc.pages[pageIndex + 1].id })}><ChevronRight size={18}/></button>
        </div>}
        {notes && <label className="sg-post-notes">Project notes<textarea aria-label="Project notes" value={s.workflow.insights.notes} onChange={e => {
          const value = e.target.value
          s.setWorkflow(current => ({ ...current, insights: { ...current.insights, notes: value } }))
        }}/></label>}
        <footer className="sg-post-footer">
          <button type="button" aria-expanded={notes} onClick={() => setNotes(v => !v)}><StickyNote size={17}/> Notes</button>
          <span>Page {pageIndex + 1} of {doc.pages.length}</span>
          {doc.pages.length > 5 && <button type="button" title="Keep the first five pages; saved library templates are unaffected" onClick={()=>{
            const current=latest.current.doc
            if(current.pages.length<=5)return
            if(!window.confirm('Keep the first five pages and remove the remaining '+(current.pages.length-5)+' pages from this project? Saved library templates will not be deleted.'))return
            const pages=current.pages.slice(0,5)
            dispatch({type:'commitDoc',doc:touch({...current,pages}),activeSlideId:pages[0].id,selectIds:[]})
            setNotice('Project reduced to five pages. Save Project to persist the cleanup.')
          }}>Keep first 5 pages</button>}
          <label className="sg-post-zoom"><input aria-label="Canvas zoom" type="range" min="25" max="125" value={zoom} onChange={e => setZoom(Number(e.target.value))}/><span>{zoom}%</span></label>
          <button type="button" aria-label="Toggle page thumbnails" aria-pressed={filmstrip} onClick={() => setFilmstrip(v => !v)}><Grid2X2 size={17}/></button>
          <button type="button" aria-label="Toggle properties" className="sg-post-mobile-properties" onClick={() => setMobilePanel(v => v === 'properties' ? null : 'properties')}><Menu size={17}/></button>
          <button type="button" aria-label="Toggle focus mode" aria-pressed={focus} onClick={() => setFocus(v => !v)}><Maximize size={18}/></button>
        </footer>
      </main>
      <aside className="sg-post-properties" aria-label="Properties">
        <div className="sg-post-property-tabs">{propertyTabs.map(tab => <button type="button" key={tab} aria-pressed={inspectorTab === tab} onClick={() => showProperties(tab, tab === 'Effects' ? 'effects' : 'image')}>{tab}</button>)}<button type="button" className="sg-post-close-properties" aria-label="Close properties" onClick={() => setMobilePanel(null)}><X size={18}/></button></div>
        <div className="sg-post-properties-content">
          {inspectorTab === 'Animate' ? <AnimatePanel doc={doc} page={page} pageIndex={pageIndex} selected={selected} dispatch={dispatch}/>
            : picture ? <PostImageProperties key={picture.id} image={picture} panel={panel} update={patchImage} replace={replacePicture} addText={() => dispatch({ type: 'addElement', kind: 'text' })} remove={() => dispatch({ type: 'deleteSelected' })} order={move => dispatch({ type: 'layer', id: picture.id, move })}/>
            : <><h3>{selected?.type === 'text' ? 'Text' : selected?.type === 'shape' ? 'Shape' : 'Design properties'}</h3><Inspector doc={doc} page={page} selected={selected} selectedIds={state.selectedIds} swatches={s.swatches} kitFonts={s.kitFonts} dispatch={dispatch}/></>}
          {(!picture || panel === 'position') && <details className="sg-post-property-section"><summary><Layers size={18}/> Layers</summary><div><LayersPanel page={page} selectedId={state.selectedElementId} selectedIds={state.selectedIds} dispatch={dispatch}/></div></details>}
        </div>
      </aside>
    </div>
  </BrandTokensContext.Provider>
}
