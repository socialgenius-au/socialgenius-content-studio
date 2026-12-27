import { GUIDED_POST_NOTE } from '../guidedPost'
import { parseCreativeLayout, nativeText } from '../../../lib/creative/externalCreative'
import {analyseComposition} from '../../../lib/carousel/compositionAnalysis'
import {recommendAdaptiveContrast} from '../../../lib/carousel/composition'
import {resolveColor as resolveCreativeColor} from '../../../lib/postDocument'
import {PALETTE_MODES,paletteSuggestions,type PaletteMode} from '../../../lib/carousel/paletteIntelligence'
import {kitIdOf} from '../../../lib/carousel/brandKit'
import { createPortal } from 'react-dom'
import { useAuth } from '../../../contexts/AuthContext'
import { editorReducer, initialState, type EditorAction } from '../../carousel-creator/editorState'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ComponentProps } from 'react'
import { ArrowRight, CirclePlay, Crop, FolderOpen, Grid2X2, Image, Layers, LayoutTemplate, Lock, Maximize, Menu, Search, Shapes, SlidersHorizontal, Sparkles, StickyNote, Target, Type, Unlock, UploadCloud, X, PanelLeft, PanelRight, Eye, MonitorSmartphone, ImagePlus, ImageDown, Expand, Move, Eraser, Scissors, FlipHorizontal, Square, PencilLine } from 'lucide-react'
import { assetsApi, carouselTemplatesApi, uploadApi, generateApi } from '../../../api/client'
import { BrandTokensContext, useBrandTokens } from '../../../lib/carousel/brandContext'
import { makeBrandLogo, makeBrandName } from '../../../lib/carousel/brandKit'
import { CAROUSEL_THEMES, LAYOUTS, themeById } from '../../../lib/carousel/layouts'
import { createHttpTemplateStore } from '../../../lib/carousel/assetsStore'
import { applyTemplateSlides, templateDocumentFrom, type TemplateSummary, type Template } from '../../../lib/carousel/templates'
import { makeImage, makeText, makeShape, newSlide, touch, findElementDeep, hasDimensionLock } from '../../../lib/carousel/ops'
import type { BrandTokens, ImageElement, PostDocument, PostElement, PostPage, TextElement, TextSlotCode } from '../../../lib/postDocument'
import type { Asset } from '../../../types'
import {defaultSnapOptions,type Box} from '../../../lib/carousel/geometry'
import {imageReplacement} from '../../../components/common-design/imageReplacement'
import ProfessionalLibrary from '../../../components/common-design/ProfessionalLibrary'
import {CommonDesignToolbar,COMMON_STAGE_SETTINGS} from '../../../components/common-design/capabilities'
import StageCanvas from '../../carousel-creator/components/StageCanvas'
import SlideView from '../../carousel-creator/components/SlideView'
import Inspector from '../../carousel-creator/components/Inspector'
import DesignPanel from '../../carousel-creator/components/DesignPanel'
import { allFormatOptions, checkCustomSize, customFormat } from '../../../lib/carousel/formats'
import LayersPanel from '../../carousel-creator/components/LayersPanel'
import BrandPanel from '../../carousel-creator/components/BrandPanel'
import AnimatePanel from '../../carousel-creator/components/AnimatePanel'
import ImagePicker, { storedUrlFor, type PickedImage } from '../../carousel-creator/components/ImagePicker'
import { illustratedPage, illustratedTemplates, starterFormat } from '../illustratedTemplates'
import { usePostSession } from '../session'
import {TextRoleEditor,FontCombinationPicker} from './TextRoleEditor'
import PostImageProperties, { type ImagePanel } from './PostImageProperties'
import HoverToolRail from './HoverToolRail'
import CreativeRefinement from './CreativeRefinement'
import './PostWorkspace.css'
import { adaptPreview, fitPlatformDocument, platformSafeArea, previewPlatforms, previewFormat, platformDocumentForFormat,keepTemporaryPlatform,hasTemporaryPlatform,releaseTemporaryPlatform } from '../platformPreview'

function RailButton({label,children,...props}:ComponentProps<'button'>&{label:string}) {
  return <button type="button" aria-label={label} {...props}>{children}</button>
}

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


type PlatformSnapshot = Pick<PostDocument,'format'|'pages'>
type PlatformSnapshots = Record<string,PlatformSnapshot>
function previewVersion(doc:PostDocument,platform:string,tokens?:BrandTokens):PostDocument {
  return platformDocumentForFormat(doc,previewFormat(platform),tokens)
}

type PreviewState=ReturnType<typeof initialState>
type PreviewTool=string
export function ExpandedPreview({doc,master,pageId,platform:initialPlatform,onClose,onSave,onApplyMaster,finalisation}:{doc:PostDocument;master:PostDocument;pageId:string;platform:string;onClose:()=>void;onSave:(d:PlatformSnapshots,p:string)=>void;onApplyMaster:(d:PostDocument)=>void;finalisation?:{onKeep:(doc:PostDocument)=>void;onReset:()=>PostDocument}}){
 const session=usePostSession(),tokens=useBrandTokens()
 const [draft,rawDispatch]=useReducer((s:PreviewState,a:EditorAction|{type:'restorePreview';state:PreviewState})=>a.type==='restorePreview'?a.state:editorReducer(s,a),doc,d=>initialState(structuredClone(d),session.state.themeId,pageId))
 const [platform,setPlatform]=useState(initialPlatform)
 const versions=useRef<Record<string,PreviewState>>({})
 const measured=useRef<Record<string,Box>>({})
 const [bounds,setBounds]=useState<Box|undefined>()
 const [refine,setRefine]=useState(false)
 const [confirm,setConfirm]=useState(false),[showGuides,setShowGuides]=useState(true),[properties,setProperties]=useState(true)
 const [width,setWidth]=useState(320),[tab,setTab]=useState<typeof propertyTabs[number]>('Edit'),[imagePanel,setImagePanel]=useState<ImagePanel>('image')
 const [creative,setCreative]=useState<PreviewTool|null>(null)
 const [snapOptions,setSnapOptions]=useState({...defaultSnapOptions,smartSpacing:true})
 const pageIndex=draft.doc.pages.findIndex(p=>p.id===draft.activeSlideId),page=draft.doc.pages[pageIndex]
 const selection=draft.selectedIds.map(id=>findElementDeep(page.elements,id)).filter((e):e is PostElement=>!!e)
 const selected=selection.length===1?selection[0]:undefined,picture=selected?.type==='image'?selected:undefined
 const aspectLocked=selection.length>0&&selection.every(e=>!!e.maintainAspectRatio||e.type==='group'),dimensionsLocked=selection.some(hasDimensionLock),slideSelected=!selection.length
 const dispatch=useCallback((a:EditorAction)=>rawDispatch(a.type==='align'||a.type==='distribute'||a.type==='group'?{...a,measured:measured.current}:a),[])
 useEffect(()=>{setTab('Edit');setImagePanel('image');setCreative(null)},[draft.selectedElementId,platform])
 const selectSlide=()=>{dispatch({type:'selectElement',id:null});setProperties(true);setTab('Edit');setCreative(null)}
 const patchImage=(patch:Partial<ImageElement>)=>{if(picture)dispatch({type:'updateElement',id:picture.id,patch})}
 const replacePicture=(asset:PickedImage)=>patchImage(imageReplacement(asset))
 const switchPlatform=(p:string)=>{versions.current[platform]=draft;const next=versions.current[p]??initialState(previewVersion(master,p,tokens),session.state.themeId,pageId);measured.current={};setBounds(undefined);setCreative(null);rawDispatch({type:'restorePreview',state:next});setPlatform(p)}
 const save=()=>{if(finalisation){finalisation.onKeep(draft.doc);return}const all:PlatformSnapshots={};for(const [p,v] of Object.entries(versions.current))if(p!==platform&&v.dirty)all[p]={format:v.doc.format,pages:fitPlatformDocument(v.doc,v.doc.format,tokens).pages};all[platform]={format:draft.doc.format,pages:fitPlatformDocument(draft.doc,draft.doc.format,tokens).pages};onSave(all,platform)}
 const close=()=>{if(draft.dirty||Object.entries(versions.current).some(([p,v])=>p!==platform&&v.dirty))setConfirm(true);else onClose()}
 const reset=()=>{if(window.confirm('Reset this platform from the current master? Other platform drafts stay unchanged. You can undo this reset.')){dispatch({type:'commitDoc',doc:touch(finalisation?finalisation.onReset():adaptPreview(master,platform,tokens)),activeSlideId:pageId});setCreative(null)}}
 const applyMaster=()=>{if(window.confirm('Replace the master composition with this platform design, fitted to the original master size? Other temporary platform drafts stay unchanged. You can undo this in the main editor.'))onApplyMaster(touch(fitPlatformDocument({...master,format:draft.doc.format,pages:structuredClone(draft.doc.pages)},master.format,tokens)))}
 return createPortal(<div className="sg-expanded-preview-overlay" onClick={e=>{if(e.target===e.currentTarget)close()}}>
  <section role="dialog" aria-modal="true" aria-label="Expanded editable preview" className="sg-expanded-preview">
   <header className="sg-expanded-preview-header"><strong>{finalisation?'Edit temporary platform adaptation':'Expanded editable preview'}</strong>{!finalisation&&<label>Platform <select aria-label="Preview platform" value={platform} onChange={e=>switchPlatform(e.target.value)}>{previewPlatforms.map(p=><option key={p}>{p}</option>)}</select></label>}<small>{draft.doc.format.width} × {draft.doc.format.height}</small><label><input type="checkbox" checked={showGuides} onChange={e=>setShowGuides(e.target.checked)}/> Safe area</label>
   <button type="button" onClick={()=>dispatch({type:'commitDoc',doc:touch(fitPlatformDocument(draft.doc,draft.doc.format,tokens)),selectIds:draft.selectedIds})}>Fit to safe area</button><button type="button" aria-pressed={properties} onClick={()=>setProperties(v=>!v)}>Properties</button><button type="button" onClick={()=>dispatch({type:'undo'})} disabled={!draft.past.length}>Undo</button><button type="button" onClick={()=>dispatch({type:'redo'})} disabled={!draft.future.length}>Redo</button><button type="button" className="sg-preview-primary" onClick={save}>Keep for this session / export</button>{finalisation?<button type="button" onClick={()=>setRefine(true)}><Sparkles size={17}/> Refine with AI</button>:<button type="button" onClick={applyMaster}>Apply Changes to Master</button>}<button type="button" onClick={reset}>Reset from Master</button><button type="button" onClick={close}>Close ×</button></header>
   <div className="sg-expanded-preview-tools"><CommonDesignToolbar active={creative} onChange={setCreative}/><button type="button" onClick={selectSlide}>Slide properties</button>{(['text','shape','image'] as const).map(k=><button key={k} type="button" onClick={()=>{dispatch({type:'addElement',kind:k});setProperties(true)}}>Add {k}</button>)}<small>Platform edits stay separate from the master.</small></div>
   <div className="sg-expanded-preview-body">
    <div className="sg-post-stage"><StageCanvas key={platform} {...COMMON_STAGE_SETTINGS} slideSelected={slideSelected} onSelectSlide={selectSlide} onSelectObject={()=>setProperties(true)} onMeasure={v=>{measured.current=v;const b=draft.selectedElementId?v[draft.selectedElementId]:undefined;setBounds(old=>JSON.stringify(old)===JSON.stringify(b)?old:b)}} doc={draft.doc} pageId={page.id} selectedId={draft.selectedElementId} selectedIds={draft.selectedIds} snapOptions={snapOptions} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} fitHeight activeDesignTool={creative} onOpenDesignTool={setCreative} onCloseDesignTool={()=>setCreative(null)} safeArea={showGuides?platformSafeArea(draft.doc.format):undefined} dispatch={dispatch}/></div>
    {properties&&<aside className="sg-post-properties sg-preview-properties" aria-label="Preview properties" style={{width}}>
     <div role="separator" aria-label="Resize preview properties" aria-orientation="vertical" aria-valuemin={220} aria-valuemax={620} aria-valuenow={width} tabIndex={0} className="sg-preview-resizer" onDoubleClick={()=>setWidth(320)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setWidth(w=>Math.max(220,Math.min(620,w+(e.key==='ArrowLeft'?24:-24))))}}} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const right=e.currentTarget.parentElement?.getBoundingClientRect().right??0;setWidth(Math.max(220,Math.min(620,right-e.clientX)))}}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}/>
     <div className="sg-post-property-tabs">{propertyTabs.map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setImagePanel(t==='Effects'?'effects':'image')}}>{t}</button>)}<button type="button" aria-label="Close preview properties" onClick={()=>setProperties(false)}>×</button></div>
     <div className="sg-post-properties-content"><details className="sg-post-property-section"><summary><Layers size={18}/> Selection Pane</summary><div><LayersPanel professional slideSelected={slideSelected} onSelectSlide={selectSlide} page={page} selectedId={draft.selectedElementId} selectedIds={draft.selectedIds} dispatch={dispatch}/></div></details>
      <details className="sg-post-property-section"><summary>Snapping</summary><div className="p-2 text-xs">{([['edges','Slide edges'],['centre','Slide centre'],['objects','Other objects'],['grid','Grid (5%)']] as const).map(([k,label])=><label key={k} className="flex gap-2 p-1"><input type="checkbox" checked={snapOptions[k]} onChange={e=>setSnapOptions(v=>({...v,[k]:e.target.checked}))}/>{label}</label>)}</div></details>
      {selection.length>0&&<div className="flex flex-wrap gap-2 px-2 text-xs"><label><input type="checkbox" checked={aspectLocked} disabled={selection.some(e=>e.type==='group')} onChange={e=>dispatch({type:'updateSelected',patch:{maintainAspectRatio:e.target.checked}})}/> Maintain aspect ratio</label><label><input type="checkbox" checked={selection.every(e=>!!e.dimensionsLocked)} onChange={e=>dispatch({type:'updateSelected',patch:{dimensionsLocked:e.target.checked}})}/> Lock dimensions</label></div>}
      {tab==='Animate'?<AnimatePanel pageOnly doc={draft.doc} page={page} pageIndex={pageIndex} selected={selected} dispatch={dispatch}/>:picture?<><div className="sg-post-property-actions">{(['image','crop','position','effects'] as const).map(p=><button type="button" key={p} aria-pressed={imagePanel===p} onClick={()=>setImagePanel(p)}>{p==='image'?'Image':p==='crop'?'Crop & flip':p==='position'?'Position':'Effects'}</button>)}</div><PostImageProperties brandKitId={kitIdOf(draft.doc)} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} key={picture.id} image={picture} panel={imagePanel} update={patchImage} replace={replacePicture} addText={()=>dispatch({type:'addElement',kind:'text'})} remove={()=>dispatch({type:'deleteSelected'})} order={move=>dispatch({type:'layer',id:picture.id,move})}/></>:<><h3>{slideSelected?'Slide Properties':selection.length>1?'Multiple objects':selected?.name??'Properties'}</h3><Inspector professional editableBounds={bounds} themeId={draft.themeId} slideSelected={slideSelected} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} onBackgroundTool={setCreative} doc={draft.doc} page={page} selected={selected} selectedIds={draft.selectedIds} swatches={session.swatches} kitFonts={session.kitFonts} dispatch={dispatch}/></>}
     </div></aside>}
   </div>
   {finalisation&&<CreativeRefinement open={refine} onClose={()=>setRefine(false)} sessionOverride={{doc:draft.doc,state:draft,dispatch,kit:session.kit,tokens,kitFonts:session.kitFonts}}/>}
   {draft.notice&&<small role="status" style={{padding:8}}>{draft.notice}</small>}{confirm&&<div className="sg-expanded-preview-tools"><strong>Save your preview changes?</strong><button type="button" onClick={save}>Keep for this session / export</button><button type="button" onClick={onClose}>Discard changes</button><button type="button" onClick={()=>setConfirm(false)}>Continue editing</button></div>}
  </section></div>,document.body)
}

function ProfessionalPreview({doc,page,onApply,onAdapt}:{doc:PostDocument;page:PostPage;onApply:(p:PostPage)=>void;onAdapt:(d:PostDocument)=>void}){
  const [expanded,setExpanded]=useState(false)
  const tokens=useBrandTokens()
  const [fontEpoch,setFontEpoch]=useState(0)
  useEffect(()=>{let active=true;void document.fonts?.ready.then(()=>{if(active)setFontEpoch(v=>v+1)});return()=>{active=false}},[doc])
  const [platform,setPlatform]=useState('Instagram')
  const [compare,setCompare]=useState(false)
  const [finish,setFinish]=useState('Editorial')
  const [scrim,setScrim]=useState(45)
  const texts=page.elements.filter(e=>e.type==='text'&&e.visible)
  const small=texts.filter(e=>e.type==='text'&&e.style.fontSize<.035)
  const candidate=useMemo<PostPage>(()=>{
    const ctx=document.createElement('canvas').getContext('2d')
    const short=Math.min(doc.format.width,doc.format.height)
    const movable=page.elements.filter(e=>e.type==='text'&&e.visible&&!e.locked&&!e.dynamic&&e.rotation===0)
    const largest=Math.max(0,...movable.map(e=>e.type==='text'?e.style.fontSize:0))
    return {...page,elements:page.elements.filter(e=>!(e.type==='shape'&&!e.locked&&e.name.startsWith('Professional scrim · '))).flatMap(e=>{
      if(e.type!=='text'||!movable.includes(e))return e
      const headline=e.style.fontSize>=largest*.85
      const width=Math.min(.90,Math.max(e.width,finish==='Editorial'?.84:.76))
      const x=finish==='Modern'? .05:Math.max(.05,Math.min(.95-width,e.x+(e.width-width)/2))
      const font=typeof e.style.fontFamily==='string'?e.style.fontFamily:e.style.fontFamily.fallback
      const weight=Math.max(e.style.fontWeight,headline?600:500)
      let size=Math.min(.16,Math.max(e.style.fontSize,headline?.075:.04))
      const padding=0
      if(ctx){for(let i=0;i<20;i++){
        ctx.font=weight+' '+size*short+'px '+JSON.stringify(font)
        const longest=Math.max(...e.content.split('\n').map(line=>ctx.measureText(line).width))
        if(longest<=(width*doc.format.width-2*padding*short)||size<=.035)break
        size=Math.max(.035,size-.004)
      }}
      const next={...e,x,width,y:Math.max(.04,Math.min(e.y,.92-size*short/doc.format.height)),style:{...e.style,fontSize:size,fontWeight:weight,align:finish==='Modern'?'left':e.style.align,color:finish==='Contrast'?'#FFFFFF':e.style.color,shadow:{color:'#000000',blur:.008,offsetX:0,offsetY:.002}}}
      if(finish!=='Contrast'||scrim===0)return next
      const lineCount=Math.max(1,...[e.content.split('\n').length,Math.ceil((ctx?.measureText(e.content).width??0)/(width*doc.format.width))])
      const textHeight=next.height==='auto'?lineCount*size*short/doc.format.height*next.style.lineHeight:next.height
      const top=Math.max(0,next.y-.035),bottom=Math.min(1,next.y+textHeight+.035)
      const shade=makeShape({name:'Professional scrim · '+e.id,x:Math.max(0,x-.04),y:top,width:Math.min(1-Math.max(0,x-.04),width+.08),height:Math.max(.01,bottom-top),opacity:scrim/100,fill:{kind:'gradient',angle:180,stops:[{offset:0,color:'#00000000'},{offset:.25,color:'#000000'},{offset:.75,color:'#000000'},{offset:1,color:'#00000000'}]}})
      return [shade,next]
    })}
  },[page,doc.format.width,doc.format.height,finish,scrim])
  const [safe,setSafe]=useState(true)
  const [regenerate,setRegenerate]=useState(false)
  const [sessionEpoch,setSessionEpoch]=useState(0)
  const adapted=useMemo(()=>regenerate?adaptPreview(doc,platform,tokens):previewVersion(doc,platform,tokens),[doc,platform,regenerate,tokens,fontEpoch,sessionEpoch])
  const area=platformSafeArea(adapted.format)
  return <div style={{display:'grid',gap:10}}>
    <strong>Mobile platform preview</strong><button type="button" onClick={()=>setExpanded(true)}>Expand &amp; Edit</button>{expanded&&<ExpandedPreview doc={adapted} master={doc} pageId={page.id} platform={platform} onClose={()=>setExpanded(false)} onApplyMaster={d=>{onAdapt(d);setRegenerate(true)}} onSave={(d,p)=>{Object.values(d).forEach(v=>keepTemporaryPlatform(doc,v));setSessionEpoch(v=>v+1);setRegenerate(false);setPlatform(p);setExpanded(false)}}/>}
    <select value={platform} onChange={e=>{setRegenerate(false);setPlatform(e.target.value)}}>{previewPlatforms.map(p=><option key={p}>{p}</option>)}</select>
    <small>Adapted format {adapted.format.ratio} · {adapted.format.width} × {adapted.format.height}. Master canvas remains unchanged. {hasTemporaryPlatform(doc,previewFormat(platform))&&!regenerate?'Temporary session version':'Temporary preview'}.</small>
    <div style={{maxWidth:480,width:'100%',margin:'auto',background:platform==='TikTok'?'#111':'#fff',color:platform==='TikTok'?'#fff':'#222',border:'5px solid #555',borderRadius:18,overflow:'hidden'}}>
      <div style={{padding:10,fontWeight:700}}>{platform} · Business profile</div>
      <div style={{position:'relative'}}><SlideView doc={adapted} pageId={page.id} style={{width:'100%'}}/>{safe&&<div style={{position:'absolute',top:area.top*100+'%',bottom:area.bottom*100+'%',left:area.left*100+'%',right:area.right*100+'%',border:'1px dashed #E5B96B',pointerEvents:'none'}}/>}</div>
      <div style={{padding:10}}>{platform==='Instagram'?'♡  ◯  ➤':platform==='TikTok'?'♡  Comment  Share':'Like · Comment · Share'}</div>
    </div>
    <label><input type="checkbox" checked={safe} onChange={e=>setSafe(e.target.checked)}/> Show suggested safe area</label><button type="button" onClick={()=>{keepTemporaryPlatform(doc,{format:adapted.format,pages:adapted.pages});setSessionEpoch(v=>v+1);setRegenerate(false)}}>Keep for session export</button><button type="button" onClick={()=>{releaseTemporaryPlatform(doc,previewFormat(platform));setRegenerate(true);setSessionEpoch(v=>v+1)}}>Re-adapt from master</button><small>Auto-fit keeps the composition together within suggested safe margins. The background fills unused space. Expand & Edit to refine; temporary edits expire after 20 minutes, or are released after download. Only explicit Save As creates another project.</small>
    <strong>Professional Finish · local design intelligence</strong>
    <p>{small.length} text layer(s) below suggested mobile readability size (3.5% of shorter canvas side).</p>
    <small>Review contrast over busy artwork, actual font loading, headline hierarchy, logo, safe margins, CTA and visual journey. These require visual judgment.</small>
    <button type="button" onClick={()=>setCompare(v=>!v)}>{compare?'Hide comparison':'Compare professional alternatives'}</button>
    {compare&&<><label>Finishing direction<select value={finish} onChange={e=>setFinish(e.target.value)}>{['Editorial','Contrast','Modern'].map(v=><option key={v}>{v}</option>)}</select></label>{finish==='Contrast'&&<label>Soft dark background · {scrim}%<input type="range" min={0} max={90} step={5} value={scrim} onChange={e=>setScrim(Number(e.target.value))}/></label>}<small>Before</small><SlideView doc={doc} pageId={page.id} style={{width:'100%'}}/><small>After — editable typography, alignment and contrast treatment</small><SlideView doc={{...doc,pages:doc.pages.map(p=>p.id===page.id?candidate:p)}} pageId={page.id} style={{width:'100%'}}/><small>Check wrapping and overlap before applying. Locked layers are unchanged.</small><button type="button" onClick={()=>{onApply(candidate);setCompare(false)}}>Apply selected finish</button></>}
  </div>
}

function PromptImageCreator({ratio,onInsert}:{ratio:string;onInsert:(file:File)=>Promise<void>}) {
  const [mode,setMode]=useState<'simple'|'advanced'>('simple')
  const [idea,setIdea]=useState('')
  const [approved,setApproved]=useState('')
  const [review,setReview]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [result,setResult]=useState<Blob|null>(null)
  const [preview,setPreview]=useState('')
  useEffect(()=>{if(!result){setPreview('');return}const url=URL.createObjectURL(result);setPreview(url);return()=>URL.revokeObjectURL(url)},[result])
  async function run(task:()=>Promise<void>){setBusy(true);setError('');try{await task()}catch(e){const data=(e as {response?:{data?:unknown}}).response?.data;const parsed=data instanceof Blob?await data.text().then(t=>JSON.parse(t)).catch(()=>null):data;const detail=(parsed as {detail?:unknown}|null)?.detail;setError(typeof detail==='string'?detail:e instanceof Error?e.message:'Request failed')}finally{setBusy(false)}}
  function enhance(){void run(async()=>{const response=await generateApi.prompt({instruction:'Rewrite the following image idea as one detailed image generation prompt. Preserve intent; specify composition, lighting, style and negative space for editable text. No embedded lettering or watermark. Return only the prompt. Idea: '+idea,context:{aspect_ratio:ratio}});const p=response.data.prompt;if(typeof p!=='string'||!p.trim())throw Error('No prompt returned');setApproved(p.slice(0,4000));setReview(true)})}
  function generate(){void run(async()=>{setResult(null);const response=await generateApi.image(approved.trim());if(!(response.data instanceof Blob)||!response.data.type.startsWith('image/'))throw Error('No image returned');setResult(response.data);setReview(false)})}
  return <div style={{display:'grid',gap:10,padding:8}}>
    <strong>AI Image Creator</strong><small>Generate artwork without embedded text. AI requests may consume your allowance.</small>
    <label>Prompt mode<select disabled={busy} value={mode} onChange={e=>{setMode(e.target.value==='advanced'?'advanced':'simple');setReview(false)}}><option value="simple">Simple English</option><option value="advanced">Advanced Prompt</option></select></label>
    <textarea aria-label="Image idea" rows={5} maxLength={3500} disabled={busy} value={idea} onChange={e=>setIdea(e.target.value)} placeholder="Describe the image you want"/>
    <button type="button" disabled={busy||!idea.trim()} onClick={()=>{if(mode==='simple')enhance();else{setApproved(idea);setReview(true)}}}>{busy?'Working…':mode==='simple'?'Enhance prompt':'Review prompt'}</button>
    {review&&createPortal(<div style={{position:'fixed',inset:0,zIndex:11000,background:'rgba(0,0,0,.75)',display:'grid',placeItems:'center'}}><section role="dialog" aria-modal="true" aria-label="Review image prompt" style={{background:'#211d17',color:'#fff5e5',padding:20,borderRadius:12,width:'min(90vw,650px)',maxHeight:'90vh',overflow:'auto',display:'grid',gap:12}}><strong>Review and approve your image prompt</strong><textarea aria-label="Approved image prompt" rows={10} maxLength={4000} disabled={busy} value={approved} onChange={e=>setApproved(e.target.value)}/><small>Image generation may incur AI charges. Approve only when satisfied.</small>{error&&<p role="alert">{error}</p>}<button type="button" disabled={busy||!approved.trim()} onClick={generate}>{busy?'Generating…':'Approve & generate image'}</button><button type="button" disabled={busy} onClick={()=>setReview(false)}>Cancel</button></section></div>,document.body)}
    {preview&&<><img src={preview} alt="Generated artwork preview" style={{width:'100%',objectFit:'contain'}}/><button type="button" disabled={busy} onClick={()=>{if(result)void run(async()=>{await onInsert(new File([result],'ai-artwork.png',{type:'image/png'}));setResult(null)})}}>Use image in canvas</button><button type="button" disabled={busy} onClick={()=>setReview(true)}>Refine / regenerate prompt</button></>}
    {error&&!review&&<p role="alert">{error}</p>}
  </div>
}


function ExternalCreativeAssistant({page,doc,onApply}:{page:PostPage;doc:PostDocument;onApply:(p:PostPage)=>void}){
 const [request,setRequest]=useState('Improve the headline and message while keeping the design consistent with my brand.')
 const [raw,setRaw]=useState('')
 const [geminiBusy,setGeminiBusy]=useState(false)
 const [status,setStatus]=useState('')
 const [review,setReview]=useState<{base:PostPage;next:PostPage;notes:string}|null>(null)
 const [brand,setBrand]=useState('')
 const prompt='Act as a professional creative director. Improve the existing editable post according to the request. Do not invent claims or prices. Return only JSON: {"changes":[{"id":"existing layer id","text":"optional replacement text","color":"optional #RRGGBB","fontSize":0.06,"x":0.1,"y":0.1,"width":0.8}],"notes":"branding, logo placement and marketing recommendations"}. Only include fields that need changing. Geometry is normalized; fontSize is a fraction of the shorter side. Only change unlocked text layers. Do not add or remove layers. Request: '+request+'; brand guidance: '+brand+'; canvas: '+doc.format.width+'x'+doc.format.height+'; existing text layers: '+JSON.stringify(page.elements.flatMap(e=>e.type==='text'&&!e.locked?[{id:e.id,name:e.name,text:e.content,x:e.x,y:e.y,width:e.width,fontSize:e.style.fontSize,color:e.style.color,fontFamily:e.style.fontFamily}]:[]))
 function prepare(){
  try{
   const parsed=JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))
   if(!parsed||!Array.isArray(parsed.changes)||parsed.changes.length>50)throw Error('Expected a changes array with at most 50 entries.')
   const changes=new Map<string,Record<string,unknown>>()
   for(const v of parsed.changes){
    if(!v||typeof v.id!=='string'||changes.has(v.id)||!page.elements.some(e=>e.id===v.id&&e.type==='text'&&!e.locked))throw Error('Unknown, duplicate or locked text layer.')
    if(Object.keys(v).some(k=>!['id','text','color','fontSize','x','y','width'].includes(k)))throw Error('Unsupported change field.')
    if(v.text!==undefined&&(typeof v.text!=='string'||!v.text.trim()||v.text.length>500))throw Error('Invalid text.')
    if(v.color!==undefined&&(typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color)))throw Error('Invalid colour.')
    for(const [k,min,max] of [['fontSize',.015,.2],['x',0,.98],['y',0,.98],['width',.02,1]] as const){if(v[k]!==undefined&&(typeof v[k]!=='number'||!Number.isFinite(v[k])||v[k]<min||v[k]>max))throw Error('Invalid '+k)}
    changes.set(v.id,v)
   }
   const elements=page.elements.map(e=>{
    const v=changes.get(e.id);if(!v||e.type!=='text')return e
    const x=typeof v.x==='number'?v.x:e.x,width=typeof v.width==='number'?v.width:e.width
    if(x+width>1.001)throw Error('Text exceeds canvas width.')
    return {...e,x,width,y:typeof v.y==='number'?v.y:e.y,content:typeof v.text==='string'?v.text:e.content,style:{...e.style,...(typeof v.color==='string'?{color:v.color}:{}),...(typeof v.fontSize==='number'?{fontSize:v.fontSize}:{})}}
   })
   setReview({base:page,next:{...page,elements},notes:typeof parsed.notes==='string'?parsed.notes.slice(0,4000):''});setStatus('')
  }catch(e){setReview(null);setStatus(e instanceof Error?e.message:'Invalid response')}
 }
 return <details open><summary style={{fontWeight:600,cursor:'pointer'}}>Creative Assistant — Gemini / ChatGPT</summary><div style={{display:'grid',gap:8,padding:8}}>
 <small>Gemini sends prepared text and brand guidance to Google. Use non-confidential content only. ChatGPT external mode makes no API calls.</small>
 <label>What would you like to improve?<textarea rows={3} value={request} onChange={e=>setRequest(e.target.value)}/></label>
 <label>Brand guidance (optional)<textarea rows={2} value={brand} onChange={e=>setBrand(e.target.value)}/></label>
 <label>Prepared prompt<textarea readOnly rows={4} value={prompt}/></label>
 <button type="button" onClick={()=>void navigator.clipboard.writeText(prompt).then(()=>setStatus('Prompt copied.')).catch(()=>setStatus('Copy the prompt manually.'))}>Copy enhancement prompt</button>
 <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT ↗</a>
 <button type="button" disabled={geminiBusy||!request.trim()} onClick={()=>{setGeminiBusy(true);setReview(null);setStatus('');void generateApi.geminiEnhance(prompt).then(r=>{if(typeof r.data.content!=='string')throw Error('Invalid Gemini response');setRaw(r.data.content);setStatus('Gemini response ready. Review proposed changes.')}).catch(e=>setStatus(e?.response?.data?.detail||'Gemini unavailable. Use ChatGPT External Mode.')).finally(()=>setGeminiBusy(false))}}>{geminiBusy?'Gemini is working…':'Enhance with Gemini'}</button>
 <label>Paste response JSON<textarea rows={5} value={raw} onChange={e=>{setRaw(e.target.value);setReview(null)}}/></label>
 <button type="button" disabled={!raw.trim()} onClick={prepare}>Review proposed changes</button>
 {review&&<div style={{display:'grid',gap:8}}><small>Proposed editable design</small><SlideView doc={{...doc,pages:[review.next]}} pageId={review.next.id} style={{width:'100%'}}/><p style={{whiteSpace:'pre-wrap'}}>{review.notes}</p><button type="button" disabled={review.base!==page} onClick={()=>{onApply(review.next);setReview(null);setStatus('Changes applied. Use Undo to restore.')}}>Apply changes</button><button type="button" onClick={()=>setReview(null)}>Discard</button>{review.base!==page&&<small>Design changed. Review again before applying.</small>}</div>}
 {status&&<p role="status">{status}</p>}
 </div></details>
}

function CreativeStudio({ onImport, ratio }: { onImport: (file: File, layout: string, prompt: string) => Promise<void>; ratio: string }) {
  const [industry,setIndustry] = useState('Restaurants')
  const [product,setProduct] = useState('Biryani')
  const [audience,setAudience] = useState('')
  const [goal,setGoal] = useState('Generate enquiries')
  const [objective,setObjective] = useState('Desire')
  const [character,setCharacter] = useState('Premium and authentic')
  const [techniques,setTechniques] = useState<string[]>(['Lighting','Perspective','Atmosphere'])
  const [journey,setJourney] = useState('')
  const [brandFonts,setBrandFonts] = useState('')
  const [layout,setLayout] = useState('')
  const [file,setFile] = useState<File|null>(null)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const prompt = 'Act as a senior art director. Create an exceptional social media post concept. Industry: '+industry+'; product: '+product+'; audience: '+(audience || 'relevant local customers')+'; business goal: '+goal+'; communication objective: '+objective+'; brand character: '+character+'; visual techniques: '+techniques.join(', ')+'; aspect ratio: '+ratio+'. Generate a text-free artwork image, no logos or lettering, with intentional negative space for editable typography. Separately provide a JSON object in a code block with a layers array (maximum 12). Each layer has text, x, y, width, fontSize, fontWeight, color (hex), align (left/center/right), fontFamily. Geometry is normalized 0 to 1; fontSize is a fraction of the shorter canvas side, 0.015 to 0.2. Use compelling concise headline, supporting copy and CTA; avoid invented prices or claims. Make the layout fit the artwork and leave room for the brand logo. Design for mobile readability: prioritize a dominant headline, concise supporting copy, minimum suggested supporting text size 0.035, strong contrast and quiet text areas. Avoid placing text over busy highlights. Keep key content clear of platform overlays. Provide professional finishing recommendations separately after the JSON: hierarchy, contrast, spacing, font loading, visual balance, platform adaptation and psychological journey. Do not add lettering to the artwork.' + ' Psychological journey: '+(journey||'Attention to desire')+'; approved fonts: '+(brandFonts||'Choose appropriate readable fonts')+'.'
  return <div className="sg-creative-studio" style={{display:'grid',gap:10,padding:8}}>
    <strong>AI Creative Studio</strong><small>ChatGPT hybrid workflow · no API calls</small>
    {([{label:'Industry',value:industry,set:setIndustry},{label:'Product / service',value:product,set:setProduct},{label:'Audience',value:audience,set:setAudience},{label:'Business objective',value:goal,set:setGoal},{label:'Brand character',value:character,set:setCharacter}]).map(f=><label key={f.label}>{f.label}<input style={{width:'100%',padding:8}} value={f.value} onChange={e=>f.set(e.target.value)}/></label>)}
    <label>Communication objective<select style={{width:'100%',padding:8}} value={objective} onChange={e=>setObjective(e.target.value)}>{creativeObjectives.map(o=><option key={o}>{o}</option>)}</select></label>
    <details><summary>Visual techniques ({techniques.length})</summary>{creativeTechniques.map(t=><label key={t} style={{display:'flex',gap:8}}><input type="checkbox" checked={techniques.includes(t)} onChange={e=>setTechniques(old=>e.target.checked?[...old,t]:old.filter(v=>v!==t))}/>{t}</label>)}</details>
    <label>Psychological journey<textarea rows={2} value={journey} onChange={e=>setJourney(e.target.value)}/></label><label>Approved brand fonts<input value={brandFonts} onChange={e=>setBrandFonts(e.target.value)}/></label><label>Creative prompt<textarea readOnly rows={7} style={{width:'100%',padding:8}} value={prompt}/></label>
    <button type="button" onClick={()=>void navigator.clipboard.writeText(prompt).then(()=>setMessage('Prompt copied. Paste it into ChatGPT.')).catch(()=>setMessage('Select and copy the prompt manually.'))}>Copy creative prompt</button>
    <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT ↗</a>
    <strong>Import creative result</strong><small>Save the generated artwork and paste the JSON layout below. Import replaces the working design.</small>
    <label>Artwork<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
    <label>Layout JSON<textarea rows={6} style={{width:'100%',padding:8}} value={layout} onChange={e=>setLayout(e.target.value)}/></label>
    <button type="button" disabled={!file||!layout.trim()||busy} onClick={()=>{if(!file)return;setBusy(true);setMessage('');void onImport(file,layout,prompt).then(()=>setMessage('Editable design created. Apply Brand Kit and save as template.')).catch(e=>setMessage(e instanceof Error?e.message:'Import failed')).finally(()=>setBusy(false))}}>{busy?'Importing…':'Create editable post'}</button>
    {message&&<p role="status">{message}</p>}
  </div>
}


const treatments = ['Luxury editorial','Soft romantic','Dark cinematic','Bold contemporary','Minimalist','Traditional heritage','Black and white','Warm vintage','Natural daylight','High contrast','Pastel elegance','Golden glow','Magazine cover','Fine art','Modern geometric']
const palettes = [['#10372c','#f7e7c6','#c7a46b'],['#f4e4e1','#592d42','#ad647e'],['#161820','#f7f0e6','#a6a8b8'],['#902a45','#ffffff','#ffd67d'],['#f5f3ed','#202522','#807b69'],['#532c24','#fff1cf','#d6ad61'],['#171717','#ffffff','#bcbcbc'],['#634936','#fff0d6','#d5aa7b'],['#e8eee2','#233e32','#64886b'],['#10213e','#ffffff','#f4ba42'],['#eee4f2','#473651','#a77ca9'],['#503a21','#fff4dc','#e4b75e'],['#20232b','#ffffff','#e2c2a2'],['#e5ded3','#39302a','#8e735d'],['#164a53','#ffffff','#e9b76b']]
const headlines = ['Discover {p}','What makes {p} different?','Meet a fresh take on {p}','Discover the beauty of {p}','Make {p} memorable','Your ideal {p}','Find joy in {p}','Find your place with {p}','Imagine more with {p}','Made with you in mind','Timeless elegance','Discover our approach','Rooted in authenticity','Here for you','A different approach to {p}','Every detail matters','Explore value in {p}','Beyond the ordinary','Confidence in every detail','Here to help','Discover {p} clearly','Simply {p}','Get to know {p}','Looking for {p}?','Find your next step','Ready for your next step?','Ask about availability','Explore your options','Tell us what matters','Your journey starts here']

function GuidedCreative({doc,onApply,onClose}:{doc:PostDocument;page:PostPage;onApply:(p:PostPage)=>void;onClose:()=>void}){
 const [pages]=useState(()=>{
 const serif='Playfair Display, Georgia, serif', elegant='Cormorant Garamond, Georgia, serif', sans='Montserrat, Arial, sans-serif', script='Great Vibes, cursive'
 const t=(content:string,x:number,y:number,width:number,fontSize:number,color:string,fontFamily=serif,italic=false,align:'left'|'center'|'right'='center')=>makeText(doc.format,{name:content.slice(0,40),content,x,y,width,style:{fontFamily,fontSize,fontWeight:400,italic,lineHeight:1.05,align,color,letterSpacing:0}})
 const p=(x:number,y:number,width:number,height:number,mask:'none'|'circle'|'rounded'='none')=>makeImage({name:'Replaceable photograph',source:{kind:'asset',url:'/post-creator-v2/art/portrait.webp'},fit:'cover',x,y,width,height,mask,cornerRadius:.06})
 const r=(name:string,x:number,y:number,width:number,height:number,fill:string)=>makeShape({name,shape:'rect',x,y,width,height,fill})
 const e=(name:string,x:number,y:number,width:number,height:number,fill:string)=>makeShape({name,shape:'ellipse',x,y,width,height,fill})
 const line=(x:number,y:number,w:number,c:string)=>r('Fine rule',x,y,w,.0025,c)
 const frame=(x:number,y:number,w:number,h:number,c:string)=>makeShape({name:'Fine frame',shape:'rect',x,y,width:w,height:h,stroke:{color:c,width:.002},fill:undefined})
 const page=(name:string,color:string,elements:PostPage['elements'])=>newSlide({kind:'solid',color},elements,name)
 const tag=(el:TextElement,code:TextSlotCode)=>({...el,textSlot:code})
 const decor=(el:TextElement)=>({...el,role:'decorative' as const})
 const ink='#263747',rose='#b66e79',gold='#aa8b54',ivory='#faf3e7',green='#254b40'
 return [
 page('The Founder · Luxury editorial', '#fbf8f1',[
 r('Warm editorial backdrop',.48,0,.52,.835,'#e8ded0'),
 r('Architectural column',.91,0,.09,.835,'#c5b49e'),
 makeImage({name:'Oval photograph frame',source:{kind:'asset',url:'/post-creator-v2/art/portrait.webp'},fit:'cover',x:.49,y:.045,width:.50,height:.79,mask:'circle',cornerRadius:0,frameFill:'#d7c5af'}),
 decor(t('♧',.075,.035,.32,.105,'#a38a53',elegant)),
 tag(t('F L O U R I S H',.035,.145,.43,.036,'#9a8050',elegant),'L'),
 tag(t('W E L L N E S S',.035,.19,.43,.019,'#9a8050',sans),'L2'),
 line(.14,.232,.22,'#c5b28c'),
 tag(t('M E E T',.035,.275,.43,.032,'#a38a53',elegant),'H'),
 tag(t('KELLY',.018,.325,.46,.117,'#29372f',elegant),'B'),
 tag(t('Your health\nis my priority',.065,.465,.37,.062,'#9a8050',elegant,true,'left'),'HERO'),
 tag(t('Guiding you towards a life\nof balance, confidence\nand lasting wellbeing.',.065,.635,.35,.035,'#41463b',elegant,false,'left'),'C'),
 tag(t('LET’S CONNECT',.065,.779,.37,.021,'#9a8050',sans,false,'left'),'CTA'),
 r('Ivory footer',0,.835,1,.165,'#f5eee3'),
 line(.04,.837,.92,'#d9cbb3'),
 ...['✧','♧','☼','♡'].flatMap((v,k)=>[decor(t(v,.025+k*.25,.85,.20,.061,'#a38a53',elegant)),tag(t(['Build your\nfoundations','Nurture your\nwellbeing','Age with\nconfidence','Flourish\nfor life'][k],.025+k*.25,.921,.20,.025,'#41463b',elegant),(k===0?'O':('O'+(k+1))) as TextSlotCode)]),
 ...[.25,.50,.75].map(x=>r('Footer divider',x,.86,.0015,.115,'#d9cbb3'))
 ]),
 page('The Story · Natural elegance','#a29485',[e('Soft halo',.38,.08,.58,.72,'#c4b5a4'),p(.45,.12,.51,.76,'rounded'),t('About\nMe',.06,.07,.39,.12,'#fff8ed',script,true,'left'),line(.07,.42,.26,'#eee2d2'),t('My mission is to\ninspire gentle rituals,\nconscious care and\nconfidence through\nsimplicity.',.07,.53,.34,.037,'#fff8ed',elegant,false,'left'),t('FLOURISH / 01',.07,.92,.35,.022,'#fff8ed',sans,false,'left')]),
 page('The Message · Premium lifestyle',ivory,[r('Rose photo mat',.025,.22,.43,.73,'#ead4d1'),p(.04,.24,.40,.69,'rounded'),r('Audience label',.50,.06,.42,.05,'#efd9d6'),t('WOMEN OVER 50',.50,.073,.42,.024,ink,sans),t('You Cannot',.46,.15,.52,.077,ink),t('Heal What\nYou',.46,.25,.52,.082,rose),t('Refuse to Feel',.46,.46,.52,.059,ink,elegant,true),line(.53,.59,.36,rose),t('♥',.67,.57,.08,.036,rose),t('K E L L Y',.48,.65,.48,.046,ink,elegant),t('FLOURISH WELLNESS',.48,.73,.48,.023,ink,sans),r('Footer label',.49,.85,.46,.06,'#efd9d6'),t('WISDOM · CLARITY · CARE',.49,.868,.46,.019,ink,sans)]),
 page('The Muse · Botanical editorial',green,[e('Organic surround',.12,.17,.76,.65,'#e9e6d8'),e('Organic accent',.07,.35,.25,.28,'#e9e6d8'),e('Organic accent',.69,.21,.23,.30,'#e9e6d8'),p(.20,.22,.60,.60,'circle'),t('Quality',.05,.025,.90,.13,'#fff8ed',elegant,true),t('Makers',.05,.80,.90,.13,'#fff8ed',elegant,true),r('Pink label',.05,.32,.22,.055,'#efd9d6'),t('Kelly',.05,.33,.22,.032,green,elegant),r('Pink label',.73,.66,.22,.055,'#efd9d6'),t('Flourish',.73,.67,.22,.032,green,elegant)]),
 page('The Cover · Fashion editorial','#686b4d',[t('FLOURISH',.02,.055,.96,.14,'#fff9eb',elegant),e('Portrait surround',.26,.24,.48,.64,'#85876a'),p(.29,.27,.42,.58,'rounded'),t('MAGAZINE',.70,.025,.27,.022,'#fff9eb',sans),t('SPECIAL ISSUE',.73,.22,.24,.019,'#fff9eb',sans),t('Confidence\nis timeless.',.72,.48,.26,.043,'#fff9eb',script,true),line(.05,.90,.90,'#e0cda4'),t('THE WELLNESS EDIT',.06,.93,.88,.025,'#fff9eb',sans)]),
 page('The Bloom · Vintage botanical','#f2e7d4',[frame(.035,.035,.93,.93,gold),e('Petal one',.07,.09,.19,.25,'#d8a6a0'),e('Petal two',.18,.04,.19,.25,'#e7c1ad'),e('Petal three',.73,.43,.19,.25,'#c2b68e'),p(.23,.10,.54,.55,'rounded'),t('✿',.08,.54,.15,.09,gold,elegant),t('✿',.76,.08,.15,.09,gold,elegant),line(.13,.69,.74,gold),t('BLOOM',.08,.72,.84,.095,green,elegant),t('In your own time.',.08,.84,.84,.055,green,script,true),t('FLOURISH WELLNESS',.08,.94,.84,.021,gold,sans)]),
 page('The Heritage · Art deco','#233d32',[frame(.025,.025,.95,.95,'#c5a66c'),frame(.045,.045,.91,.91,'#c5a66c'),...Array.from({length:5},(_,k)=>r('Art deco side stripe',.065+k*.012,.13,.004,.50,'#c5a66c')),...Array.from({length:5},(_,k)=>r('Art deco side stripe',.88+k*.012,.13,.004,.50,'#c5a66c')),e('Gold arch',.17,.075,.66,.61,'#b99b63'),p(.20,.105,.60,.55,'rounded'),t('THE ART OF\nBECOMING',.07,.70,.86,.071,'#f4d99a',elegant),t('A life shaped with intention.',.08,.88,.84,.035,'#f4d99a',elegant,true)]),
 page('The Signature · Quiet luxury','#e9dfd3',[r('Portrait mat',.035,.035,.50,.93,'#d0bda8'),p(.055,.055,.46,.89),frame(.025,.025,.95,.95,gold),t('01 / THE SIGNATURE',.57,.09,.38,.022,gold,sans),line(.59,.18,.32,gold),t('SHE KNEW\nHER WORTH',.56,.29,.40,.067,ink,elegant),t('And everything\nchanged.',.58,.55,.36,.044,ink,elegant,true),line(.59,.75,.32,gold),t('FLOURISH',.56,.82,.40,.027,gold,sans)]),
 page('The Journal · Modern collage','#e0e6d8',[r('Editorial colour block',.49,.02,.49,.66,'#b5c3a9'),r('Editorial colour block',.02,.40,.49,.58,'#d2b797'),p(.53,.06,.41,.57,'rounded'),p(.06,.44,.41,.50,'rounded'),t('STILL\nBECOMING',.04,.10,.46,.075,green,elegant),e('Gold accent',.43,.36,.10,.10,'#bca477'),t('And that is\nbeautiful.',.53,.72,.43,.056,green,script,true),t('FLOURISH FOR LIFE',.53,.91,.43,.022,green,sans)])
 ]
 })
 return <div role="dialog" aria-label="Finished design gallery" style={{position:'fixed',inset:0,zIndex:1000,background:'#10100e',color:'#fff5df',overflow:'auto',padding:'24px clamp(16px,4vw,64px)'}}>
 <header style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h1>Flourish Wellness · Finished designs</h1><button onClick={onClose}>Return to editor</button></header><p>Choose a design to edit its text and replace its photograph in the manual editor.</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,280px),1fr))',gap:24}}>{pages.map(p=><button key={p.id} onClick={()=>{onApply(p);onClose()}} style={{background:'#222',color:'#fff',border:'1px solid #66532d',borderRadius:10,padding:8,cursor:'pointer',minWidth:0}}><SlideView doc={{...doc,pages:[p]}} pageId={p.id} style={{width:'100%'}}/><h3>{p.name}</h3><span>Edit this design</span></button>)}</div></div>
}

function LocalCreative({doc,onApply}:{doc:PostDocument;onApply:(page:PostPage)=>void}){
 const {kit}=usePostSession()
 const tokens=useBrandTokens()
 const [paletteMode,setPaletteMode]=useState<PaletteMode>(kit?'respect':'freedom')
 const [preferredPalette,setPreferredPalette]=useState('')

 const [industry,setIndustry]=useState('Beauty')
 const [product,setProduct]=useState('Bridal makeup')
 const [objective,setObjective]=useState('Sophistication')
 const [treatment,setTreatment]=useState(treatments[0])
 const [photo,setPhoto]=useState<ImageElement|null>(()=>doc.pages[0]?.elements.find((e):e is ImageElement=>e.type==='image'&&e.source.kind==='asset')??null)
 const [draft,setDraft]=useState<PostPage[]>([])
 const [manual,setManual]=useState(false)
 const [cutout,setCutout]=useState<ImageElement|null>(null)
 const [subjectPosition,setSubjectPosition]=useState('Auto')
 const [subjectScale,setSubjectScale]=useState(1)
 const [subjectFlip,setSubjectFlip]=useState(false)
 const [subjectBackground,setSubjectBackground]=useState('')
 const [framing,setFraming]=useState('Auto')
 const [lighting,setLighting]=useState('Auto')
 const [direction,setDirection]=useState('Auto')
 const active=doc.pages[0]
 const snapshot=(pages:PostPage[])=>pages.map(p=>p.id===active?.id?active:p)
 const saveEdits=()=>{setDraft(snapshot);setRounds(old=>old.map(r=>({...r,pages:snapshot(r.pages)})));setManual(true)}
 const [rounds,setRounds]=useState<{label:string;pages:PostPage[]}[]>([])
 const [compare,setCompare]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 function generate(){
  if(!photo||!product.trim()||(paletteMode==='respect'&&!paletteSuggestions('respect',kit?.kit.colors).length))return []
  const base=treatments.indexOf(treatment), oi=creativeObjectives.indexOf(objective)
  const alternatives=[base, base===4?0:4, base===3?6:3]
  const pages=alternatives.map((ti,i)=>{
   const recommendations=paletteSuggestions(paletteMode,kit?.kit.colors,[industry,product,objective,kit?.name,...Object.values(kit?.kit.identity??{})].join(' '))
   const preferredColours=recommendations.find(p=>p.name===preferredPalette)
   const [bg,fg,accent]=(i===0&&preferredColours?preferredColours:recommendations[i%Math.max(1,recommendations.length)])?.colors??palettes[ti]
   // Role-specific typography: headline, supporting copy and action have independent visual voices.
   const typeSystems=[
    ['Baskerville, Georgia, serif','Georgia, serif','Arial, sans-serif',400],
    ['Palatino Linotype, Palatino, serif','Georgia, serif','Verdana, sans-serif',400],
    ['Arial Black, Arial, sans-serif','Arial, sans-serif','Arial, sans-serif',800],
    ['Impact, sans-serif','Helvetica Neue, Arial, sans-serif','Arial Black, Arial, sans-serif',800],
    ['Helvetica Neue, Arial, sans-serif','Arial, sans-serif','Helvetica Neue, Arial, sans-serif',400],
    ['Times New Roman, serif','Palatino, serif','Georgia, serif',700],
    ['Didot, Georgia, serif','Helvetica Neue, Arial, sans-serif','Arial, sans-serif',400],
    ['Courier New, monospace','Georgia, serif','Courier New, monospace',700],
    ['Verdana, sans-serif','Trebuchet MS, sans-serif','Verdana, sans-serif',600],
    ['Arial Black, Arial, sans-serif','Arial, sans-serif','Impact, sans-serif',900],
    ['Palatino, Georgia, serif','Georgia, serif','Trebuchet MS, sans-serif',400],
    ['Georgia, serif','Palatino, serif','Arial, sans-serif',400],
    ['Baskerville, Georgia, serif','Helvetica Neue, Arial, sans-serif','Arial, sans-serif',700],
    ['Times New Roman, serif','Georgia, serif','Verdana, sans-serif',400],
    ['Trebuchet MS, sans-serif','Verdana, sans-serif','Arial, sans-serif',700]
   ] as const
   const [font,bodyFont,actionFont,headlineWeight]=typeSystems[ti]
   const title=headlines[oi].replace('{p}',product.trim())
   // Each alternative uses a distinct composition, not a palette permutation.
   const portrait=doc.format.width/doc.format.height<.8
   const preferred=([0,2,3,4,9,25,26].includes(oi)?3:[5,6,7,8,10,17].includes(oi)?[0,2,3,1,4,5,3,6,2,1,6,5,7,4,7][ti]:[20,21,22].includes(oi)?6:[0,2,3,1,4,5,3,6,2,1,6,5,7,4,7][ti])
   const layout=i===0?preferred:i===1?(preferred===0?2:0):(preferred===4?6:4)
   const side=subjectPosition==='Auto'?(layout===1?'Left':'Right'):subjectPosition
   const split=(layout===0||layout===1||layout===5)&&side!=='Centre'&&!portrait
   const left=side==='Left'
   const boxes=[
    {x:.52,y:.04,width:.44,height:.92},
    {x:.04,y:.04,width:.44,height:.92},
    {x:.20,y:.035,width:.60,height:.40},
    {x:0,y:0,width:1,height:.55},
    {x:.06,y:.49,width:.88,height:.48},
    {x:.56,y:.13,width:.40,height:.74},
    {x:.30,y:.05,width:.40,height:.36},
    {x:.04,y:.04,width:.92,height:.46}
   ]
   const imageBox=split?{...boxes[layout],x:left?.04:boxes[layout].x}:layout===0||layout===1||layout===5?boxes[2]:boxes[layout]
   const tx=split?(left?.54:.055):layout===6?.18:.07,tw=split?.39:layout===6?.64:.86
   const ty=split?(layout===5?.27:.16):layout===4?.035:imageBox.y+imageBox.height+.035
   const ink=fg
   const align=split||layout===3||layout===7?'left':'center'
   const text=(name:string,content:string,y:number,size:number,color:string,weight:number)=>makeText(doc.format,{name,content,x:tx,y,width:tw,style:{fontFamily:name==='Headline'?font:name==='CTA'?actionFont:bodyFont,fontSize:size,fontWeight:weight,lineHeight:1.08,align,color}})
   const grades:NonNullable<ImageElement['adjust']>[]=[{brightness:104,contrast:115,saturation:86,sepia:12},{brightness:112,contrast:87,saturation:78,sepia:8},{brightness:78,contrast:130,saturation:75},{contrast:122,saturation:125},{saturation:78,contrast:102},{sepia:22,saturation:90},{grayscale:100,contrast:118},{sepia:45,contrast:92},{brightness:108,saturation:105},{contrast:135,saturation:112},{brightness:113,saturation:70},{sepia:30,brightness:110},{contrast:118,saturation:88},{saturation:65,contrast:90},{contrast:110,saturation:115}]
   const original=makeImage({name:'Original photograph',source:photo.source,fit:layout===2?'contain':'cover',focal:photo.focal??{x:.5,y:.5},zoom:photo.zoom??1,adjust:grades[ti],...imageBox})
   const frame=framing==='Auto'?(['Attention','Authority','Visual attraction'].includes(objective)?'Close-up':['Aspiration','Belonging'].includes(objective)?'Wide composition':'Original'):framing
   const scale=subjectScale*(frame==='Close-up'?1.25:frame==='Wide composition'?.75:frame==='Medium shot'?1.05:1)
   const flip=direction==='Auto'?subjectFlip:direction==='Reverse'
   const light=lighting==='Auto'?{}:lighting==='Soft daylight'?{brightness:115,contrast:88,saturation:90}:lighting==='Dramatic'?{brightness:82,contrast:135}:lighting==='Warm glow'?{brightness:108,sepia:25}:lighting==='Cool studio'?{brightness:105,saturation:80,contrast:110}:{grayscale:100,contrast:120}
   const w=imageBox.width*Math.min(1,scale),h=imageBox.height*Math.min(1,scale)
   const image=cutout?{...original,source:cutout.source,fit:'contain' as const,flipX:flip,x:imageBox.x+(side==='Left'?0:side==='Right'?imageBox.width-w:(imageBox.width-w)/2),y:imageBox.y+imageBox.height-h,width:w,height:h,zoom:Math.max(1,scale),adjust:{...original.adjust,...light}}:{...original,flipX:flip,zoom:Math.max(1,(photo.zoom??1)*(frame==='Close-up'?1.35:frame==='Medium shot'?1.1:1)),fit:frame==='Wide composition'?'contain' as const:original.fit,adjust:{...original.adjust,...light}}
   const support=['Make a lasting impression.','Discover a different perspective.','Explore the possibilities.','Beauty in every detail.','A look to remember.','Make your vision a reality.','Celebrate your moment.','Find what feels right for you.','Imagine the possibilities.','Your needs come first.','Refined details. Individual style.','Discover our approach.','Celebrate your own style.','We are here to help.','Find your own expression.','Care in every detail.','Explore options that suit you.','Make it uniquely yours.','Discuss your needs with us.','Take the next step with confidence.','Know your options.','Keep it simple.','Learn what is possible.','Find an approach that suits you.','Explore your next step.','Plan your next step.','Check current availability.','Ask about available options.','Share your ideas with us.','Let us discuss your vision.'][oi]
   const cta=['Discover more','Explore the details','See what is possible','Explore the look','Discover more','Explore your options','Find out more','Connect with us','Explore your vision','Talk to us','Book a consultation','Learn more','Discover our approach','Get in touch','Explore more','Ask us','Request a quote','Enquire today','Talk to us','Ask a question','Learn more','Explore more','Learn more','Discuss your needs','Find out more','Enquire today','Check availability','Ask about options','Share your ideas','Enquire today'][oi]
   return newSlide({kind:'solid',color:subjectBackground||bg},[
    image,
    text('Service',product.toUpperCase(),ty,.022,ink,600),
    text('Headline',ti===3||ti===9?title.toUpperCase():title,ty+.045,Math.min(layout===6?.052:layout===3?.105:.085,Math.max(.028,tw/(Math.max(title.length,12)*.32))),ink,headlineWeight),
    text('Supporting copy',support,ty+.19,.025,ink,400),
    text('CTA',cta,ty+.29,.028,ink,700)

   ],treatments[ti]+' · '+objective)
  })
  return pages
 }
 useEffect(()=>{if(!photo||busy||rounds.length>=3||manual)return;let live=true;const pages=generate();setDraft(pages);setCompare(false)
  void Promise.all(pages.map(async p=>{try{const samples=await analyseComposition(p,doc.format,tokens);return {...p,elements:p.elements.map(e=>{if(e.type!=='text'||e.locked||e.composition?.readability)return e;const r=recommendAdaptiveContrast(e,doc.format,samples,resolveCreativeColor(e.style.color,tokens));return r?{...e,composition:{mode:'independent' as const,...e.composition,readability:r}}:e})}}catch{return p}})).then(next=>{if(live)setDraft(next)})
  return()=>{live=false}
 },[photo,objective,treatment,industry,product,doc.format.width,doc.format.height,busy,manual,cutout,subjectPosition,subjectScale,subjectFlip,subjectBackground,framing,lighting,direction,paletteMode,preferredPalette,kit,tokens])
 return <section style={{display:'grid',gap:8,padding:8,minWidth:0}}>
 <strong>Creative Intelligence · no AI API</strong>{kit?.kit.logos.length? <small>Use an approved transparent Brand Kit logo; preview its contrast over the finished artwork in Palette intelligence.</small>:null}<small>Change either setting to preview three designs. Keep a selection to save its three alternatives for comparison ({rounds.length}/3).</small>
 <label>Industry<input value={industry} onChange={e=>setIndustry(e.target.value)}/></label>
 <label>Product or service<input value={product} maxLength={80} onChange={e=>setProduct(e.target.value)}/></label>
 <label>Original photograph<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||rounds.length>0} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;setBusy(true);setError('');try{if(f.size>20*1024*1024)throw Error('Image exceeds 20 MB');const asset=(await uploadApi.upload(f)).data as Asset;setCutout(null);setPhoto(makeImage({source:{kind:'asset',assetId:asset.id,url:storedUrlFor(asset)}}))}catch(err){setError(err instanceof Error?err.message:'Upload failed')}finally{setBusy(false)}}}/></label>
 <button type="button" disabled={rounds.length>0} onClick={()=>{const p=doc.pages[0]?.elements.find((e):e is ImageElement=>e.type==='image'&&e.source.kind==='asset');if(p){setCutout(null);setPhoto(p);}else setError('Add a photograph to the canvas first.')}}>Use canvas photograph</button>
 <label>Communication objective<select disabled={rounds.length>=3} value={objective} onChange={e=>setObjective(e.target.value)}>{creativeObjectives.map(o=><option key={o}>{o}</option>)}</select></label>
 <label>Palette mode<select value={paletteMode} onChange={e=>{setPaletteMode(e.target.value as PaletteMode);setPreferredPalette('')}}>{PALETTE_MODES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 {paletteMode==='respect'&&!paletteSuggestions('respect',kit?.kit.colors).length&&<small>Choose a saved Brand Kit or another palette mode.</small>}<label>Coordinated palette<select value={preferredPalette} onChange={e=>setPreferredPalette(e.target.value)}><option value="">Intelligent recommendation</option>{paletteSuggestions(paletteMode,kit?.kit.colors,[industry,product,objective,kit?.name,...Object.values(kit?.kit.identity??{})].join(' ')).map(p=><option key={p.name}>{p.name}</option>)}</select></label>
 <label>Visual treatment<select disabled={rounds.length>=3} value={treatment} onChange={e=>setTreatment(e.target.value)}>{treatments.map(t=><option key={t}>{t}</option>)}</select></label>
 <button type="button" disabled={!draft.length||busy||rounds.length>=3} onClick={()=>{setRounds(old=>[...old,{label:objective+' / '+treatment,pages:snapshot(draft)}]);if(rounds.length===2)setCompare(true)}}>Keep selection {Math.min(3,rounds.length+1)} · 3 designs</button>
 {error&&<p role="alert">{error}</p>}
 {rounds.length===3&&<button type="button" onClick={()=>setCompare(v=>!v)}>{compare?'Show latest three':'Compare all nine'}</button>}
 {(compare?rounds:rounds.length===3?rounds.slice(-1):draft.length?[{label:objective+' / '+treatment,pages:draft}]:[]).map((r,j)=><div key={j}><strong>{r.label}</strong><div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:4}}>{r.pages.map((p,i)=><button key={p.id} type="button" onClick={()=>{setDraft(snapshot);setRounds(old=>old.map(r=>({...r,pages:snapshot(r.pages)})));onApply(p.id===active?.id?active:p)}} style={{minWidth:0,padding:2}}><SlideView doc={{...doc,pages:[p]}} pageId={p.id} style={{width:'100%'}}/><small>{i===0?'Selected style':'Alternative '+i}</small></button>)}</div></div>)}
 <button type="button" onClick={()=>{setRounds([]);setCompare(false);setManual(false);const pages=generate();setDraft(pages)}}>Start new session</button>
 </section>
}


function PostSizes({doc,onResize}:{doc:PostDocument;onResize:(d:PostDocument)=>void}){
 const tokens=useBrandTokens()
 const options=allFormatOptions().filter(o=>!/carousel|document/i.test(o.formatKey))
 const [platform,setPlatform]=useState(doc.format.platformKey)
 const [custom,setCustom]=useState(false)
 const [w,setW]=useState(String(doc.format.width)),[h,setH]=useState(String(doc.format.height))
 const presets=options.filter(o=>o.platformKey===platform)
 const platformLabel=presets[0]?.platformLabel.toLowerCase()??''
 const ratio=platformLabel==='instagram'?'4:5':platformLabel==='tiktok'?'9:16':platformLabel==='x'?'16:9':'1:1'
 const recommended=presets.find(p=>p.ratio===ratio&&/feed|photo|post/i.test(p.label)&&!/story|reel|video|cover|profile/i.test(p.label))??presets.find(p=>p.ratio===ratio)??presets[0]
 const alternatives=presets.filter(p=>p!==recommended)
 const maxW=Math.max(0,...presets.map(p=>p.width)),maxH=Math.max(0,...presets.map(p=>p.height))
 const check=checkCustomSize(Number(w),Number(h))
 const above=Number(w)>maxW||Number(h)>maxH
 const below=Number(w)<Math.min(...presets.map(p=>p.width))*.6||Number(h)<Math.min(...presets.map(p=>p.height))*.6
 return <section style={{display:'grid',gap:8,padding:8}}><strong>Platform and size</strong><select value={platform} onChange={e=>{setPlatform(e.target.value);setCustom(false)}}>{[...new Map(options.map(o=>[o.platformKey,o.platformLabel]))].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
 {recommended&&<button type="button" onClick={()=>{setCustom(false);onResize(touch(fitPlatformDocument(doc,recommended,tokens)))}}>Recommended · {recommended.label} · {recommended.width} × {recommended.height}</button>}
 <details key={platform}><summary>Advanced sizes</summary><div style={{display:'grid',gap:8,paddingTop:8}}>
 {alternatives.map(p=><button key={p.formatKey} type="button" onClick={()=>{setCustom(false);onResize(touch(fitPlatformDocument(doc,p,tokens)))}}>{p.label} · {p.width} × {p.height}</button>)}
 <button type="button" onClick={()=>setCustom(v=>!v)}>Custom size</button>
 {custom&&<><label>Width<input type="number" value={w} onChange={e=>setW(e.target.value)}/></label><label>Height<input type="number" value={h} onChange={e=>setH(e.target.value)}/></label>
 <small>Recommended design envelope: {maxW} × {maxH} px. This is not a verified platform upload limit.</small>
 {!check.ok&&<p role="alert">{check.error}</p>}{above&&<p role="alert">Above recommended dimensions; platform may rescale the artwork.</p>}{below&&<p role="alert">Low resolution: text may not be readable on mobile.</p>}
 <button type="button" disabled={!check.ok} onClick={()=>{if(check.ok)onResize(touch(fitPlatformDocument(doc,{...customFormat(check.width,check.height),platformKey:platform},tokens)))}}>Apply custom size</button></>}
 </div></details>
 </section>
}

export default function PostWorkspace({ onProjects, onLivePreview, templateRevision = 0, onTemplateSelected, selectedTemplateId }: { onProjects?: () => void; onLivePreview?: () => void; templateRevision?: number; onTemplateSelected?: (value:{id:number;name:string}|null)=>void; selectedTemplateId?:number|null }) {
  const {user}=useAuth()
  const restricted=user?.role==='post_creator_client'
  const s = usePostSession()
  const {state,dispatch:rawDispatch,doc}=s
  const measured=useRef<Record<string,Box>>({})
  const [measuredSelection,setMeasuredSelection]=useState<Box|undefined>()
  const dispatch=useCallback((a:EditorAction)=>rawDispatch(a.type==='align'||a.type==='distribute'||a.type==='group'?{...a,measured:measured.current}:a),[rawDispatch])
  const pageIndex = doc.pages.findIndex(p => p.id === state.activeSlideId)
  const page = doc.pages[pageIndex]
  const selected = state.selectedIds.length === 1 ? findElementDeep(page.elements,state.selectedElementId) : undefined
  const picture = selected?.type === 'image' ? selected : undefined
  const theme = themeById(state.themeId)
  const latest = useRef(state)
  latest.current = state

  const [tool, setTool] = useState<Tool>('Design')
  const [guided,setGuided]=useState(false)
  const [showTextRoles,setShowTextRoles]=useState(false)
  const [creative,setCreative]=useState<string|null>(null)
  const [designTab, setDesignTab] = useState<typeof designTabs[number]>('Templates')
  const [filter, setFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [filterOpen, setFilterOpen] = useState(true)
  const [mobilePanel, setMobilePanel] = useState<'library' | 'properties' | null>(null)
  const [focus, setFocus] = useState(false)
  const [simple,setSimple]=useState(doc.provenance.note===GUIDED_POST_NOTE)
  const [leftOpen,setLeftOpen] = useState(doc.provenance.note!==GUIDED_POST_NOTE)
  const [libraryWidth,setLibraryWidth] = useState<number|null>(null)
  const automaticPanelWidth=()=>Math.max(140,Math.round((typeof window==='undefined'?1440:window.innerWidth)*.2-69))
  const workspaceRef=useRef<HTMLDivElement>(null)
  const clampLibraryWidth=(w:number)=>Math.max(200,Math.min(720,Math.max(200,(workspaceRef.current?.clientWidth??1200)-440),w))

  const [rightOpen,setRightOpen] = useState(doc.provenance.note!==GUIDED_POST_NOTE)
  const [layersOpen,setLayersOpen]=useState(false)
  const propertyScroll=useRef<HTMLDivElement>(null)
  const [slideSelected,setSlideSelected]=useState(true)
  const [snapOptions,setSnapOptions]=useState({...defaultSnapOptions,smartSpacing:true})
  const selection = state.selectedIds.map(id=>findElementDeep(page.elements,id)).filter((el):el is PostElement=>!!el)
  const aspectLocked = selection.length > 0 && selection.every(el=>!!el.maintainAspectRatio || el.type==='group')
  const dimensionsLocked = selection.some(hasDimensionLock)
  const setAspectLocked=(value:boolean)=>dispatch({type:'updateSelected',patch:{maintainAspectRatio:value}})
  const setDimensionsLocked=(value:boolean)=>dispatch({type:'updateSelected',patch:{dimensionsLocked:value}})
  const selectSlideProperties=()=>{dispatch({type:'selectElement',id:null});setSlideSelected(true);setRightOpen(true);setInspectorTab('Edit');setCreative(null);setMobilePanel('properties')}
  useEffect(()=>{setSlideSelected(true)},[page.id])
  const [rightWidth,setRightWidth] = useState<number|null>(null)
  const [previewWidth,setPreviewWidth] = useState(320)
  const [previewOpen,setPreviewOpen] = useState(false)
  const [guidance,setGuidance] = useState(true)
  const [why,setWhy] = useState(false)
  useEffect(()=>{if(doc.pages.length>1&&page)dispatch({type:'commitDoc',doc:touch({...doc,pages:[page]}),activeSlideId:page.id,selectIds:[]})},[doc,page,dispatch])
  const [notes, setNotes] = useState(false)
  const [zoom, setZoom] = useState(62)
  const [inspectorTab, setInspectorTab] = useState<typeof propertyTabs[number]>('Edit')
  const [panel, setPanel] = useState<ImagePanel>('image')
  useEffect(()=>{if(state.selectedIds.length){setSlideSelected(false);setRightOpen(true);if(simple)setLeftOpen(false);setInspectorTab('Edit');setPanel('image')}},[state.selectedIds.join(',')])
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
    carouselTemplatesApi.list({ library: 'personal', offset, limit: TEMPLATE_BATCH, q: industryKey || searchKey, related: relatedKey || undefined })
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
      if(template.professional){
        // A published master is never edited in-place. Keep the user's document
        // identity/workflow/kit but use the design's original canvas format.
        const {platformVersions:_,...context}=result.doc.context as typeof result.doc.context & {platformVersions?:unknown}
        const copy={...result.doc,context,format:template.document.format,variants:undefined,provenance:{origin:'template' as const,templateId:String(template.id)}}
        dispatch({type:'commitDoc',doc:copy,activeSlideId:result.slideIds[0]})
        setEditingTemplate(null);onTemplateSelected?.(null)
        setNotice('Professional design copied to your editable post. The published master is unchanged.')
      }else{
        dispatch({ type: 'commitDoc', doc: result.doc, activeSlideId: result.slideIds[0] })
        setEditingTemplate({id:template.id,name:template.name,pageId:result.slideIds[0]})
        onTemplateSelected?.({id:template.id,name:template.name})
      }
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
    patchImage(imageReplacement(asset))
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
    setRightOpen(true)
    setInspectorTab(tab)
    setPanel(nextPanel)
    setMobilePanel('properties')
  }

  const query = search.trim().toLowerCase()
  const matches = (templateMode === 'all' ? previews : []).filter(t => (filter === 'All' || t.category === filter) && t.name.toLowerCase().includes(query))
  const saved = filter === 'All' && loadedKey === requestKey && (templateMode === 'all' || !!relatedKey || !!industryKey) ? templates : []

  return <BrandTokensContext.Provider value={s.tokens}>
    {showTextRoles&&<div className="sg-role-overlay" role="dialog" aria-modal="true" aria-label="Change post text"><TextRoleEditor key={page.id} doc={doc} page={page} onClose={()=>setShowTextRoles(false)} onApply={p=>{dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(q=>q.id===p.id?p:q)}),activeSlideId:p.id,selectIds:[]});setNotice('Text changes applied. Design preserved.');setShowTextRoles(false)}}/></div>}
    {guided&&<GuidedCreative doc={doc} page={page} onClose={()=>{setGuided(false);setTool('Design')}} onApply={p=>dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(old=>old.id===page.id?{...p,id:page.id}:old)}),activeSlideId:page.id,selectIds:[]})}/>}
    <div ref={workspaceRef} className={'sg-post-workspace sg-post-vertical-workspace' + (focus ? ' sg-post-focus' : '')} style={{'--sg-library-width':leftOpen&&!focus?(libraryWidth===null?'calc(20vw - 69px)':libraryWidth+'px'):'0px','--sg-properties-width':rightOpen&&!focus?(rightWidth===null?'calc(20vw - 69px)':rightWidth+'px'):'0px'} as CSSProperties} data-mobile-panel={mobilePanel ?? ''} data-testid="pcv2-workspace">
      <HoverToolRail className="sg-post-rail" label="Design tools" side="right">
        {(simple?tools.filter(t=>['Design','Elements','Text','Media','Uploads','Projects'].includes(t.label)):tools).map(({ label, Icon }) => <button key={label} type="button" aria-label={label} aria-pressed={tool === label} onClick={() => {
          if (label === 'AI Tools') { setGuided(true); return }
          if (label === 'Projects' && onProjects) { onProjects(); return }
          setTool(label)
          setLeftOpen(true)
          if(simple)setRightOpen(false)
          setMobilePanel(mobilePanel === 'library' && tool === label ? null : 'library')
        }}><Icon size={24}/><span>{label}</span></button>)}
      </HoverToolRail>
      <aside style={{display:leftOpen&&!focus?undefined:"none",position:"relative",minWidth:0}} className="sg-post-library" aria-label="Design library">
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
          <ProfessionalLibrary onUse={id=>void applyTemplate(id)} preferred={s.kit?.kit.identity?.industry} singlePage disabled={templateBusy}/>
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
          {!restricted&&<a className="sg-post-more" href="/templates">See more templates <ArrowRight size={18}/></a>}
        </> : <div className="sg-post-library-content">
          {tool === 'Design' && designTab === 'Layouts' ? <div className="sg-post-layout-options">{LAYOUTS.map(layout => <button key={layout.id} type="button" onClick={() => dispatch({ type: 'applyLayout', layout: layout.id })}><LayoutTemplate size={18}/>{layout.label}</button>)}</div>
            : tool === 'Design' && designTab === 'Styles' ? <div className="sg-post-layout-options">{CAROUSEL_THEMES.map(style => <button type="button" key={style.id} onClick={() => {
              dispatch({ type: 'setTheme', themeId: style.id })
              dispatch({ type: 'setBackground', background: { kind: 'solid', color: style.background } })
            }}><span style={{ background: style.background, borderColor: style.accent }}/>{style.label}</button>)}</div>
            : tool === 'Brand Kit' ? <BrandPanel kit={s.kit} missingKitId={s.missingKit} kits={s.kits} error={s.kitError} busy={s.kitBusy} report={s.kitReport} onChooseKit={id => void s.chooseKit(id)} onApply={s.applyKit} onDetach={() => void s.chooseKit(null)} onManage={() => window.open('/create-brief','_blank','noopener')} onAddLogo={logo => dispatch({ type: 'addPrepared', element: makeBrandLogo(logo) })} onAddName={name => dispatch({ type: 'addPrepared', element: makeBrandName(name, doc.format, theme) })}/>
            : tool === 'Apps' ? <PostSizes key={doc.format.width + 'x' + doc.format.height} doc={doc} onResize={d=>dispatch({type:"commitDoc",doc:d})}/>
            : tool === 'AI Tools' ? <><ExternalCreativeAssistant page={page} doc={doc} onApply={p=>{dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(q=>q.id===p.id?p:q)}),activeSlideId:p.id,selectIds:[]});setNotice('ChatGPT enhancements applied.')}}/>{!restricted&&<PromptImageCreator ratio={doc.format.width+':'+doc.format.height} onInsert={async file=>{const asset=(await uploadApi.upload(file)).data as Asset;dispatch({type:'addPrepared',element:makeImage({name:'AI artwork',source:{kind:'asset',assetId:asset.id,url:storedUrlFor(asset)},origin:'ai_generated'})});setNotice('AI image added to canvas.')}}/>}<details open><summary style={{cursor:'pointer',padding:'10px 4px',fontWeight:600}}>Creative Intelligence — Show / Hide</summary><LocalCreative key={doc.format.width+'x'+doc.format.height} doc={doc} onApply={p=>{dispatch({type:'commitDoc',doc:touch({...doc,pages:[p]}),activeSlideId:p.id,selectIds:[]});setNotice('Creative alternative applied.')}}/></details><details><summary style={{cursor:'pointer',padding:'10px 4px',fontWeight:600}}>Optional ChatGPT artwork import</summary><CreativeStudio ratio={doc.format.width+':'+doc.format.height} onImport={async (file,layout)=>{
              const layoutTexts=parseCreativeLayout(layout,doc.format)
              if(layoutTexts.length>12||layoutTexts.some(t=>t.fontSize<.015||t.fontSize>.2))throw Error('Choose 1–12 layers with font sizes from .015 to .2.')
              const layers=layoutTexts.map(t=>nativeText(doc.format,t))
              if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new Error('Choose a PNG, JPEG or WebP image under 20 MB.')
              const asset=(await uploadApi.upload(file)).data as Asset
              const current=latest.current.doc
              const next=newSlide({kind:'solid',color:'#ffffff'}, [], 'AI creative post')
              const artwork=makeImage({name:'AI artwork',source:{kind:'asset',assetId:asset.id,url:storedUrlFor(asset)},x:0,y:0,width:1,height:1,origin:'ai_generated'})
              const composed={...next,elements:[artwork,...layers]}
              dispatch({type:'commitDoc',doc:touch({...current,pages:[composed]}),activeSlideId:composed.id})
              setNotice('AI artwork and editable text imported.')
            }}/></details></>
            : tool === 'Media' || tool === 'Uploads' ? <ImagePicker insertionModes onPick={(asset,mode) => {
              dispatch({ type: 'insertImageMode', mode:mode??'independent', element: makeImage({ name: asset.name, alt: asset.name, source: { kind: 'asset', assetId: asset.assetId, url: asset.url } }) })
              setMobilePanel(null)
            }}/>
            : tool === 'Text' ? <><button type="button" onClick={() => { dispatch({ type: 'addElement', kind: 'text' }); showProperties('Edit') }}>Add text</button><button type="button" onClick={()=>setShowTextRoles(true)}>Change text with AI or codes</button><FontCombinationPicker doc={doc} page={page} onApply={p=>{dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(q=>q.id===p.id?p:q)}),activeSlideId:p.id});setNotice('Font combination applied. Undo or check text fit.')}}/></>
            : <DesignPanel doc={doc} page={page} theme={theme} selectedIds={state.selectedIds} dispatch={dispatch} libraryStore={s.libraryStore}/>}
        </div>}
        <div role="separator" aria-label="Resize design library" aria-orientation="vertical" aria-valuemin={140} aria-valuemax={720} aria-valuenow={libraryWidth??automaticPanelWidth()} tabIndex={0} title="Drag to resize; double-click to reset" style={{position:'absolute',right:0,top:0,bottom:0,width:8,cursor:'col-resize',touchAction:'none',zIndex:20,background:'rgba(190,150,70,.18)'}} onDoubleClick={()=>setLibraryWidth(null)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setLibraryWidth(w=>clampLibraryWidth((w??automaticPanelWidth())+(e.key==='ArrowRight'?24:-24)))}}} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const left=e.currentTarget.parentElement?.getBoundingClientRect().left??0;setLibraryWidth(clampLibraryWidth(e.clientX-left))}}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}/>
      </aside>
      <main className="sg-post-centre" aria-label="Editable design canvas">
        {(notice || state.notice) && <div className="sg-post-canvas-message" role="status">{notice || state.notice}<button type="button" aria-label="Dismiss message" onClick={() => { setNotice(''); dispatch({ type: 'clearNotice' }) }}>×</button></div>}
        <div style={{display:"flex",flex:1,minHeight:0,minWidth:0}}><div className="sg-post-stage" style={{flex:1,minWidth:0}} onDoubleClick={()=>showProperties("Edit")}><StageCanvas {...COMMON_STAGE_SETTINGS} onMeasure={v=>{measured.current=v;const b=state.selectedElementId?v[state.selectedElementId]:undefined;setMeasuredSelection(old=>JSON.stringify(old)===JSON.stringify(b)?old:b)}} slideSelected={slideSelected&&!state.selectedIds.length} onSelectSlide={selectSlideProperties} onSelectObject={()=>setSlideSelected(false)} snapOptions={snapOptions} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} doc={doc} pageId={page.id} selectedId={state.selectedElementId} selectedIds={state.selectedIds} zoomFactor={zoom / 62} fitHeight defaultColorMode={slideSelected?'element':undefined} activeDesignTool={creative} onOpenDesignTool={setCreative} onCloseDesignTool={()=>setCreative(null)} dispatch={dispatch}/></div>{previewOpen&&<aside style={{width:previewWidth,maxWidth:"65%",flexShrink:0,position:"relative",overflow:"auto",padding:12,background:"#211d17"}}><div role="separator" aria-label="Resize platform adaptation" aria-orientation="vertical" aria-valuemin={220} aria-valuemax={720} aria-valuenow={previewWidth} tabIndex={0} title="Drag to resize; double-click to reset" style={{position:'absolute',left:0,top:0,bottom:0,width:8,cursor:'col-resize',touchAction:'none',zIndex:20,background:'rgba(190,150,70,.25)'}} onDoubleClick={()=>setPreviewWidth(320)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setPreviewWidth(w=>Math.max(220,Math.min(720,w+(e.key==='ArrowLeft'?24:-24))))}}} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const right=e.currentTarget.parentElement?.getBoundingClientRect().right??e.clientX;setPreviewWidth(Math.max(140,Math.min(720,right-e.clientX)))}}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}/><button type="button" onClick={()=>setPreviewOpen(false)}>Close adaptation</button><ProfessionalPreview doc={doc} page={page} onAdapt={d=>{dispatch({type:'commitDoc',doc:d,activeSlideId:page.id});setNotice('Platform versions updated. Check project autosave status.')}} onApply={p=>{dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(v=>v.id===p.id?p:v)}),activeSlideId:p.id});setNotice('Text finishing applied. Review layout; undo if needed.')}}/></aside>}</div>
        {selected&&!selected.locked&&guidance&&<section style={{padding:8,background:"#29251e",display:"grid",gap:5}}><div>Design guidance <button type="button" aria-label="Why this recommendation" onClick={()=>setWhy(v=>!v)}>ⓘ</button><button type="button" aria-label="Dismiss guidance" onClick={()=>setGuidance(false)}>×</button></div>{why&&<small>Margins and alignment create visual order and reduce clipping. These suggestions are geometric starting points, not a guarantee of visual balance.</small>}<div style={{display:"flex",gap:8}}>{[.07,Math.max(.07,(1-selected.width)/2)].map((x,i)=>{const y=Math.max(.05,Math.min(selected.y,.95-(typeof selected.height==="number"?selected.height:.15)));const nx=Math.max(0,Math.min(x,1-selected.width));const sample={...page,elements:page.elements.map(e=>e.id===selected.id?{...e,x:nx,y}:e)};return <button type="button" key={i} style={{width:110}} onClick={()=>dispatch({type:"updateElement",id:selected.id,patch:{x:nx,y}})}><SlideView doc={{...doc,pages:[sample]}} pageId={page.id} style={{width:"100%"}}/><small>{i===0?"Align to margin":"Centre horizontally"}</small></button>})}</div></section>}{!guidance&&<button type="button" onClick={()=>setGuidance(true)}>Show design guidance</button>}
        {notes && <label className="sg-post-notes">Project notes<textarea aria-label="Project notes" value={s.workflow.insights.notes} onChange={e => {
          const value = e.target.value
          s.setWorkflow(current => ({ ...current, insights: { ...current.insights, notes: value } }))
        }}/></label>}
        <footer className="sg-post-footer">
          <button type="button" aria-expanded={notes} onClick={() => setNotes(v => !v)}><StickyNote size={17}/> Notes</button>
          <label className="sg-post-zoom"><input aria-label="Canvas zoom" type="range" min="25" max="125" value={zoom} onChange={e => setZoom(Number(e.target.value))}/><span>{zoom}%</span></label>
          <button type="button" aria-label="Toggle properties" className="sg-post-mobile-properties" onClick={() => setMobilePanel(v => v === 'properties' ? null : 'properties')}><Menu size={17}/></button>
          <button type="button" aria-label="Toggle focus mode" aria-pressed={focus} onClick={() => setFocus(v => !v)}><Maximize size={18}/></button>
        </footer>
      </main>
      <HoverToolRail className="sg-post-toolbar sg-post-tool-rail" label="Canvas tools" side="left">
        <RailButton label="Change text" onClick={()=>setShowTextRoles(true)}><PencilLine size={20}/></RailButton>
        <RailButton label={simple?"Show all editing tools":"Simplify editing tools"} aria-pressed={!simple} onClick={()=>{setSimple(v=>!v);if(!simple){setLeftOpen(false);setRightOpen(false);setMobilePanel(null);setCreative(null)}}}><SlidersHorizontal size={20}/></RailButton>
        {simple?<RailButton label="Colours" aria-pressed={creative==='colour'} onClick={()=>setCreative(v=>v==='colour'?null:'colour')}><span style={{width:20,height:20,borderRadius:"50%",background:"conic-gradient(#e3bd62,#e6f0b2,#72ae9e,#7594d9,#bc82be,#e3bd62)"}}/></RailButton>:<CommonDesignToolbar active={creative} onChange={setCreative} iconOnly/>}
        <RailButton label="Library" aria-pressed={leftOpen} onClick={()=>{setFocus(false);if(window.innerWidth<=1200){setLeftOpen(true);setMobilePanel(v=>v==='library'?null:'library')}else setLeftOpen(v=>!v)}}><PanelLeft size={20}/></RailButton>
        <RailButton label="Properties" aria-pressed={rightOpen} onClick={()=>{setFocus(false);if(window.innerWidth<=1200){setRightOpen(true);setMobilePanel(v=>v==='properties'?null:'properties')}else setRightOpen(v=>!v)}}><PanelRight size={20}/></RailButton>
        <RailButton label="Selection Pane" onClick={()=>{setLayersOpen(true);setFocus(false);showProperties('Edit');requestAnimationFrame(()=>propertyScroll.current?.scrollTo({top:0}))}}><Layers size={20}/></RailButton>
        <RailButton label="Slide Properties" onClick={()=>{setFocus(false);selectSlideProperties()}}><Square size={20}/></RailButton>
        {onLivePreview&&<RailButton label="Live preview" onClick={onLivePreview}><Eye size={20}/></RailButton>}
        {!simple&&<RailButton label="Platform adaptation" aria-pressed={previewOpen} onClick={()=>setPreviewOpen(v=>!v)}><MonitorSmartphone size={20}/></RailButton>}
        {!simple&&<RailButton label="Open media" onClick={()=>{setTool('Media');setLeftOpen(true);setMobilePanel('library')}}><ImagePlus size={20}/></RailButton>}
        {(!simple||picture)&&<><RailButton label="Edit image" disabled={!picture} onClick={()=>showProperties('Edit')}><Image size={20}/></RailButton>
        {picture&&<><RailButton label="Fit" disabled={picture.locked} aria-pressed={picture.fit==='contain'} onClick={()=>patchImage({fit:'contain'})}><ImageDown size={20}/></RailButton><RailButton label="Fill" disabled={picture.locked} aria-pressed={picture.fit==='cover'} onClick={()=>patchImage({fit:'cover'})}><Expand size={20}/></RailButton><RailButton label="Image positioning" onClick={()=>showProperties('Edit','image')}><Move size={20}/></RailButton></>}
        <RailButton label={backgroundBusy?'Removing background…':'Remove BG'} disabled={!picture||picture.locked||backgroundBusy||picture.source.kind!=='asset'} aria-expanded={backgroundMenu} onClick={()=>setBackgroundMenu(v=>!v)}><Eraser size={20}/></RailButton>
        {backgroundMenu&&picture&&<><RailButton label="Remove complex background" onClick={()=>void removeBackground('complex')}><Scissors size={20}/></RailButton><RailButton label="Remove flat-colour background" onClick={()=>void removeBackground('flat')}><Square size={20}/></RailButton></>}
        <RailButton label="Crop" disabled={!picture||picture.locked} onClick={()=>showProperties('Edit','crop')}><Crop size={20}/></RailButton>
        <RailButton label="Flip" disabled={!picture||picture.locked} onClick={()=>picture&&patchImage({flipX:!picture.flipX})}><FlipHorizontal size={20}/></RailButton></>}
        {!simple&&<RailButton label="Animate" onClick={()=>showProperties('Animate')}><CirclePlay size={20}/></RailButton>}
        {(!simple||selected)&&<><RailButton label="Position" onClick={()=>showProperties('Edit','position')}><Move size={20}/></RailButton>
        <RailButton label={selected?.locked?'Unlock selected':'Lock selected'} disabled={!selected} onClick={()=>selected&&dispatch({type:'updateElement',id:selected.id,patch:{locked:!selected.locked}})}>{selected?.locked?<Unlock size={20}/>:<Lock size={20}/>}</RailButton></>}
      </HoverToolRail>
      <aside style={{display:rightOpen&&!focus?undefined:"none",position:"relative"}} className="sg-post-properties" aria-label="Properties"><div role="separator" aria-label="Resize properties" aria-orientation="vertical" aria-valuemin={140} aria-valuemax={720} aria-valuenow={rightWidth??automaticPanelWidth()} tabIndex={0} title="Drag to resize; double-click to reset" style={{position:'absolute',left:0,top:0,bottom:0,width:8,cursor:'col-resize',touchAction:'none',zIndex:20,background:'rgba(190,150,70,.25)'}} onDoubleClick={()=>setRightWidth(null)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setRightWidth(w=>Math.max(140,Math.min(720,(w??automaticPanelWidth())+(e.key==='ArrowLeft'?24:-24))))}}} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const right=e.currentTarget.parentElement?.getBoundingClientRect().right??e.clientX;setRightWidth(Math.max(220,Math.min(720,right-e.clientX)))}}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}/>
        <div className="sg-post-property-tabs">{propertyTabs.map(tab => <button type="button" key={tab} aria-pressed={inspectorTab === tab} onClick={() => showProperties(tab, tab === 'Effects' ? 'effects' : 'image')}>{tab}</button>)}<button type="button" className="sg-post-close-properties" aria-label="Close properties" onClick={() => {setMobilePanel(null);setRightOpen(false)}}><X size={18}/></button></div>
        <div className="sg-post-properties-content" ref={propertyScroll}>
          <details className="sg-post-property-section" open={layersOpen} onToggle={e=>setLayersOpen(e.currentTarget.open)}><summary><Layers size={18}/> Selection Pane</summary><div><LayersPanel professional slideSelected={slideSelected&&!state.selectedIds.length} onSelectSlide={selectSlideProperties} page={page} selectedId={state.selectedElementId} selectedIds={state.selectedIds} dispatch={dispatch}/></div></details>
          <details className="sg-post-property-section"><summary >Snapping</summary><div className="p-2 text-xs">{([['edges','Slide edges'],['centre','Slide centre'],['objects','Other objects'],['grid','Grid (5%)']] as const).map(([key,label])=><label key={key} className="flex gap-2 p-1"><input type="checkbox" checked={snapOptions[key]} onChange={e=>setSnapOptions(v=>({...v,[key]:e.target.checked}))}/>{label}</label>)}<button type="button" onClick={()=>setSnapOptions({edges:false,centre:false,objects:false,grid:false,smartSpacing:true})}>Disable all snapping</button><small className="block">Hold Alt to bypass</small></div></details>
          {state.selectedIds.length>0&&<div className="flex flex-wrap gap-2 px-2 text-xs"><label><input type="checkbox" checked={aspectLocked} disabled={selection.some(el=>el.type==='group')} onChange={e=>setAspectLocked(e.target.checked)}/> Maintain aspect ratio</label><label><input type="checkbox" checked={selection.length>0&&selection.every(el=>!!el.dimensionsLocked)} onChange={e=>setDimensionsLocked(e.target.checked)}/> Lock dimensions</label></div>}
          {inspectorTab === 'Animate' ? <AnimatePanel doc={doc} page={page} pageIndex={pageIndex} selected={selected} dispatch={dispatch}/>
            : picture ? <PostImageProperties brandKitId={kitIdOf(doc)} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} key={picture.id} image={picture} panel={panel} update={patchImage} replace={replacePicture} addText={() => dispatch({ type: 'addElement', kind: 'text' })} remove={() => dispatch({ type: 'deleteSelected' })} order={move => dispatch({ type: 'layer', id: picture.id, move })}/>
            : <><h3>{slideSelected&&!state.selectedIds.length?'Slide Properties':state.selectedIds.length>1?'Multiple objects':selected?.type==='text'?(selected.role.includes('cta')?'CTA':'Text'):selected?.type==='shape'?'Shape':selected?.type==='group'?'Group':'Design properties'}</h3><Inspector professional editableBounds={measuredSelection} themeId={state.themeId} slideSelected={slideSelected&&!state.selectedIds.length} aspectLocked={aspectLocked} dimensionsLocked={dimensionsLocked} onBackgroundTool={setCreative} doc={doc} page={page} selected={selected} selectedIds={state.selectedIds} swatches={s.swatches} kitFonts={s.kitFonts} dispatch={dispatch}/></>}

        </div>
      </aside>
    </div>
  </BrandTokensContext.Provider>
}

