import {generateApi} from '../../api/client'
import {localCompression,compressionPrompt,parseCompression,acceptCompression,restoreCompression,textNeedsSpace} from '../../lib/carousel/contentCompression'
import {ensureCreativeFonts} from '../../lib/carousel/loadCreativeFonts'
import {useEffect,useMemo,useRef,useState} from 'react'
import type {ImageComposition,ImageElement,ImageMode,Point,PostElement,PostPage,TextComposition,TextElement,TextFitMode,TextMode,SubjectLayer,SubjectBlend} from '../../lib/postDocument'
import {resolveColor} from '../../lib/postDocument'
import {ARTWORK_BLACK,ARTWORK_WHITE,compositionAlternatives,convertImageMode,convertTextMode,DEFAULT_SUBJECT_OPACITY,imageMode,insertImageMode,setTextFit,subjectPhoto,recommendAdaptiveContrast,type DetailSample,type VisualSamples,validSubjectPolygon,wholeCompositionAlternatives,compositionQuality,proportionalCompositionAlternatives} from '../../lib/carousel/composition'
import {segmentSubjects} from '../../lib/carousel/subjectSegmentation'
import {makeImage,makeText,findElementDeep} from '../../lib/carousel/ops'
import {IMAGE_MASKS} from '../../lib/carousel/masks'
import {elementBox} from '../../lib/carousel/geometry'
import {analyseComposition} from '../../lib/carousel/compositionAnalysis'
import {browserBackend} from '../../lib/carousel/browserBackend'
import {withMediaToken} from '../../api/mediaAccess'
import {useBrandTokens} from '../../lib/carousel/brandContext'
import ImagePicker from '../../pages/carousel-creator/components/ImagePicker'
import type {ToolPanelProps} from './capabilities'

export const IMAGE_MODES:{id:ImageMode;label:string}[]=[{id:'background',label:'Slide background'},{id:'independent',label:'Independent image'},{id:'shape',label:'Image with shape'}]
export const TEXT_MODES:{id:TextMode;label:string}[]=[{id:'background',label:'Background-integrated text'},{id:'independent',label:'Independent text'},{id:'shape',label:'Text with shape'}]
const FIT_MODES:{id:TextFitMode;label:string}[]=[{id:'scale',label:'Scale proportionally'},{id:'reflow',label:'Reflow text'},{id:'auto-fit',label:'Auto-fit container'},{id:'fixed',label:'Fixed font size'},{id:'auto-expand',label:'Auto-expand text box'}]
const field='w-full rounded border border-border bg-background px-2 py-1 text-foreground'
export function ImageModeSelect({mode,onChange}:{mode:ImageMode;onChange:(v:ImageMode)=>void}){
 return <label className="block text-xs">Insert image as<select className={field} aria-label="Image insertion mode" value={mode} onChange={e=>onChange(e.target.value as ImageMode)}>{IMAGE_MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
}
export function TextModeSelect({mode,onChange}:{mode:TextMode;onChange:(v:TextMode)=>void}){
 return <label className="block text-xs">Text mode<select className={field} aria-label="Text insertion mode" value={mode} onChange={e=>onChange(e.target.value as TextMode)}>{TEXT_MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
}
function Range({label,value,onChange,min=0,max=100,step=1}:{label:string;value:number;onChange:(v:number)=>void;min?:number;max?:number;step?:number}){
 return <label>{label} <small>{Math.round(value*100)/100}</small><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))}/></label>
}
function Slider({label,value,onChange}:{label:string;value:number;onChange:(v:number)=>void}){return <Range label={label} value={value*100} onChange={v=>onChange(v/100)}/>}
const replaceDeep=(els:PostElement[],el:PostElement):PostElement[]=>els.map(e=>e.id===el.id?el:e.type==='group'?{...e,children:replaceDeep(e.children,el)}:e)
const applyElement=(page:PostPage,el:PostElement):PostPage=>({...page,elements:replaceDeep(page.elements,el)})
export default function CompositionPanel({page,format,owner,onClose,onPreview,onApply,doc,onApplyDocument,allowRemoteAssistance=true}:ToolPanelProps){
 const tokens=useBrandTokens()
 const [draft,setDraft]=useState<PostPage|null>(null)
 const [imageInsert,setImageInsert]=useState<ImageMode>('independent')
 const [textInsert,setTextInsert]=useState<TextMode>('independent')
 const [pick,setPick]=useState(false)
 const [maskEditor,setMaskEditor]=useState(false)
 const [subjectId,setSubjectId]=useState<string|null>(null)
 const [detecting,setDetecting]=useState(false)
 const [sensitivity,setSensitivity]=useState(.5)
 const [whole,setWhole]=useState(!owner)
 const [scope,setScope]=useState<'current'|'selected'|'all'>('current')
 const [slideIds,setSlideIds]=useState<string[]>([])
 const [scopeBusy,setScopeBusy]=useState(false)
 const [scopeMessage,setScopeMessage]=useState('')
 const [detectionStatus,setDetectionStatus]=useState('')
 const currentRef=useRef<PostPage|null>(null)

 const [points,setPoints]=useState<Point[]>([])
 const [vertex,setVertex]=useState<number|null>(null)
 const pointDrag=useRef<number|null>(null)
 const [outlineInput,setOutlineInput]=useState('')
 useEffect(()=>setOutlineInput(points.map(p=>`${p.x.toFixed(3)},${p.y.toFixed(3)}`).join('\n')),[points])
 const [natural,setNatural]=useState<{width:number;height:number}|null>(null)
 const [samples,setSamples]=useState<VisualSamples>([])
 const [analysisStatus,setAnalysisStatus]=useState('Geometry-only suggestions')
 const [previewId,setPreviewId]=useState<string|null>(null)
 useEffect(()=>{setDraft(null);setPreviewId(null);onPreview(null)},[page,owner])
 const current=draft??page
 const el=findElementDeep(current.elements,owner)
 currentRef.current=current
 useEffect(()=>()=>{currentRef.current=null},[])
 const selectedSubject=current.subjectLayers?.find(m=>m.id===subjectId)
 const photo=subjectPhoto(current)
 const photoUrl=photo?.url
 useEffect(()=>{setNatural(null);setPoints(page.subjectMask?.sourceUrl===photoUrl?page.subjectMask?.points??[]:[]);setMaskEditor(false);setSubjectId(null);setDetectionStatus('');setSamples([]);setAnalysisStatus('Geometry-only suggestions')},[photoUrl,page.id])
 const change=(p:PostPage)=>{setDraft(p);onPreview(p)}
 const commit=(p:PostPage)=>{setDraft(null);setPreviewId(null);onPreview(null);onApply(p)}
 const reset=()=>{setPreviewId(null);onPreview(draft)}
 const applyMode=(mode:ImageMode)=>{
  if(el?.type!=='image'||el.locked)return
  if(current.elements.some(e=>e.id===el.id))change(convertImageMode(current,el.id,mode))
  else if(mode!=='background'){const converted=convertImageMode({...current,elements:[el]},el.id,mode).elements[0];if(converted)change(applyElement(current,converted))}
 }
 const layerPatch=(patch:Partial<SubjectLayer>)=>selectedSubject&&change({...current,subjectLayers:current.subjectLayers?.map(m=>m.id===subjectId?{...m,...patch}:m)})
 const selectLayer=(layer:SubjectLayer)=>{setSubjectId(layer.id);setVertex(null);setPoints(layer.points);setNatural({width:layer.sourceWidth,height:layer.sourceHeight});setMaskEditor(true)}
 const makeLayer=(points:Point[],width:number,height:number,name:string):SubjectLayer=>({id:crypto.randomUUID(),name,sourceUrl:photoUrl!,sourceWidth:width,sourceHeight:height,points,afterElementId:current.elements[current.elements.length-1]?.id??null,opacity:1,feather:0,blend:'normal',visible:true})
 const detect=async()=>{
  if(!photoUrl)return
  setDetecting(true);setDetectionStatus('Detecting foreground regions on this device…')
  const snapshot=current
  try{
   const img=await browserBackend().loadImage(withMediaToken(photoUrl)) as HTMLImageElement|null
   if(!img)throw Error('Image unavailable')
   const canvas=document.createElement('canvas'),ratio=Math.min(1,112/Math.max(img.naturalWidth||img.width,img.naturalHeight||img.height))
   canvas.width=Math.max(4,Math.round((img.naturalWidth||img.width)*ratio));canvas.height=Math.max(4,Math.round((img.naturalHeight||img.height)*ratio))
   const c=canvas.getContext('2d');if(!c)throw Error('Canvas unavailable')
   c.drawImage(img,0,0,canvas.width,canvas.height)
   const results=segmentSubjects(c.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,sensitivity)
   if(currentRef.current!==snapshot){setDetectionStatus('Composition changed; run detection again.');return}
   const slots=12-(current.subjectLayers?.length??0)
   const layers=results.slice(0,Math.max(0,slots)).map((p,i)=>makeLayer(p.points,img.naturalWidth||img.width,img.naturalHeight||img.height,`Detected region ${(current.subjectLayers?.length??0)+i+1}`))
   if(!layers.length){setDetectionStatus(slots<=0?'Maximum 12 foreground layers reached.':'No distinct regions detected. Adjust sensitivity or trace an outline manually.');return}
   change({...current,subjectLayers:[...(current.subjectLayers??[]),...layers]})
   selectLayer(layers[0]);setDetectionStatus(`${layers.length} foreground candidate(s). Review and correct each outline; local colour segmentation is not semantic recognition.`)
  }catch{setDetectionStatus('Photo pixels unavailable. Manual outlining remains available.')}finally{setDetecting(false)}
 }

 const alternatives=useMemo(()=>whole?wholeCompositionAlternatives(current,format,samples,tokens):compositionAlternatives(current,format,owner,samples),[whole,current,format,samples,tokens,owner])
 const quality=useMemo(()=>compositionQuality(current,format,tokens),[current,format,tokens])
 const applyScope=async()=>{
  if(!doc||!onApplyDocument||scope==='current'){if(draft)commit(draft);return}
  setScopeBusy(true);setScopeMessage('')
  try{
   const wanted=new Set(scope==='all'?doc.pages.map(p=>p.id):[page.id,...slideIds])
   let skipped=0
   const pages=await Promise.all(doc.pages.map(async p=>{
    if(!wanted.has(p.id))return p
    if(p.id===page.id&&draft)return draft
    let sample:VisualSamples=[]
    try{sample=await analyseComposition(p,format,tokens)}catch{/* geometry fallback */}
    const a=proportionalCompositionAlternatives(p,format,sample,tokens)[0]
    if(!a){skipped++;return p}
    return a.page
   }))
   if(currentRef.current!==current){setScopeMessage('Artwork changed; review again before applying.');return}
   setDraft(null);setPreviewId(null);onPreview(null);onApplyDocument({...doc,pages});setScopeMessage(skipped?`Applied to eligible slides; ${skipped} protected or complex slide(s) left unchanged.`:'Applied coordinated proportions to selected slides.')
  }finally{setScopeBusy(false)}
 }
 const editText=(v:Partial<TextComposition>,extra:Partial<TextElement>={})=>{if(el?.type==='text'&&!el.locked)change(applyElement(current,{...el,...extra,composition:{...(el.composition??{mode:'independent'}),...v}}))}
 const editPhoto=(v:Partial<ImageComposition>,extra:Partial<ImageElement>={})=>{if(el?.type==='image'&&!el.locked)change(applyElement(current,{...el,...extra,composition:{...(el.composition??{mode:imageMode(el)}),...v}}))}
 const hex=(value:any)=>{const col=resolveColor(typeof value==='object'&&value.kind==='gradient'?value.stops[0]?.color??'#FFFFFF':value,tokens);return /^#[0-9a-f]{6}$/i.test(col)?col:'#FFFFFF'}
 const analyse=async()=>{
  setAnalysisStatus('Analysing composition locally…')
  try{
   const result=await analyseComposition(current,format,tokens,whole?undefined:el?.type==='text'?owner??undefined:undefined);if(currentRef.current!==current){setAnalysisStatus('Artwork changed; analyse again.');return}setSamples(result);setAnalysisStatus('Photo detail and brightness analysed on this device. Includes editable background paint and texture. Not automatic subject segmentation.')
  }catch{setSamples([]);setAnalysisStatus('Composition pixels unavailable; geometry-only recommendations remain available.')}
 }
 const [rewriteId,setRewriteId]=useState<string|null>(null),[rewrite,setRewrite]=useState<{id:string;original:string;text:string}|null>(null),[rewriteBusy,setRewriteBusy]=useState(false),[rewriteStatus,setRewriteStatus]=useState('')
 const longText=current.elements.filter((e):e is TextElement=>e.type==='text'&&!e.locked&&!e.dynamic&&e.visible&&(textNeedsSpace(e,format,tokens)||!!e.originalContent))
 const rewriteEl=longText.find(e=>e.id===rewriteId)??longText.find(e=>e.id===owner)??longText[0]
 async function proposeCompression(ai=false){
  if(!rewriteEl||rewriteBusy||(ai&&!allowRemoteAssistance))return
  const source=rewriteEl;setRewrite(null);setRewriteStatus('');setRewriteBusy(true)
  try{
   const local=localCompression(source)
   const text=ai?parseCompression(source,(await generateApi.geminiEnhance(compressionPrompt(source,format))).data.content):local
   if(!text){setRewriteStatus('No safe deterministic shortening found. Use the approved Gemini proposal or allocate more space.');return}
   if(currentRef.current!==current){setRewriteStatus('Artwork changed. Prepare a fresh proposal.');return}
   setRewrite({id:source.id,original:source.content,text})
   setRewriteStatus(ai?'Review the meaning, facts and qualifications before accepting.':'Local concise wording proposal. Review before accepting.')
  }catch(e){setRewriteStatus(e instanceof Error?e.message:'No safe proposal available. Original wording retained.')}finally{setRewriteBusy(false)}
 }
 async function autoCompose(){
  if(scopeBusy)return
  setScopeBusy(true);setScopeMessage('Analysing measurements and photo regions…');try{
   await ensureCreativeFonts([current],tokens)
   let visual:VisualSamples=[];try{visual=await analyseComposition(current,format,tokens)}catch{/* geometry alternative */}
   if(currentRef.current!==current){setScopeMessage('Artwork changed. Prepare a fresh proposal.');return}
   setSamples(visual)
   const candidates=wholeCompositionAlternatives(current,format,visual,tokens)
   if(!candidates.length){setScopeMessage('No safe automatic arrangement for this protected composition. Use manual controls.');return}
   setWhole(true);change(candidates[0].page);setScopeMessage('Recommended editable arrangement previewed. Apply composition to confirm; original remains unchanged until then.')
  }catch{setScopeMessage('Font measurements unavailable. No changes applied.')}finally{setScopeBusy(false)}
 }
 const recommendedReadability=el?.type==='text'&&samples.length?recommendAdaptiveContrast(el,format,samples,resolveColor(el.style.color,tokens)):null

 return <section className="sg-colors sg-gradient-editor" aria-label="Intelligent composition" data-testid="common-composition">
  <div className="sg-gradient-top"><strong>Composition</strong><button aria-label="Close composition" type="button" onClick={()=>{onPreview(null);onClose()}}>×</button></div>
  <div className="sg-gradient-section">
    <strong>Add editable content</strong>
    <ImageModeSelect mode={imageInsert} onChange={setImageInsert}/>
    <button type="button" onClick={()=>setPick(v=>!v)} aria-expanded={pick}>Choose photograph</button>
    {pick&&<ImagePicker onPick={a=>{const e=makeImage({name:a.name,alt:a.name,source:{kind:'asset',assetId:a.assetId,url:a.url}});change(insertImageMode(current,e,imageInsert));setPick(false)}}/>}
    <TextModeSelect mode={textInsert} onChange={setTextInsert}/>
    <button type="button" onClick={()=>change({...current,elements:[...current.elements,convertTextMode(makeText(format),textInsert)]})}>Add text in selected mode</button>
  </div>
  {el?.locked?<p>Unlock the selected object before editing its composition.</p>:null}
  {el?.type==='image'&&!el.locked&&el.source.kind!=='qr'&&<div className="sg-gradient-section">
   <strong>{el.name}</strong>
   <label>Image mode<select className={field} aria-label="Convert image mode" value={imageMode(el)} onChange={e=>applyMode(e.target.value as ImageMode)}>{IMAGE_MODES.map(m=><option key={m.id} value={m.id} disabled={m.id==='background'&&!current.elements.some(e=>e.id===el.id)}>{m.label}</option>)}</select></label>
   <small>Conversion previews crop and frame changes. The original photo is retained. Apply to commit or Cancel to restore.</small>
   <Slider label="Image opacity %" value={el.composition?.imageOpacity??1} onChange={v=>editPhoto({imageOpacity:v})}/>
   <label>Fit<select className={field} value={el.fit} aria-label="Composition image fit" onChange={e=>editPhoto({}, {fit:e.target.value as ImageElement['fit']})}><option value="cover">Fill</option><option value="contain">Fit</option></select></label>
   <Slider label="Focal point X %" value={el.focal?.x??.5} onChange={v=>editPhoto({},{focal:{x:v,y:el.focal?.y??.5}})}/>
   <Slider label="Focal point Y %" value={el.focal?.y??.5} onChange={v=>editPhoto({},{focal:{x:el.focal?.x??.5,y:v}})}/>
   <Range label="Image zoom" min={1} max={8} step={.05} value={el.zoom??1} onChange={v=>editPhoto({},{zoom:v})}/>
   <Range label="Photo rotation inside frame" min={-180} max={180} value={el.composition?.imageRotation??0} onChange={v=>editPhoto({imageRotation:v})}/>
   {imageMode(el)==='shape'&&(()=>{
    const container=el.composition?.container??{fill:ARTWORK_WHITE,fillOpacity:0,placement:'under' as const,borderOpacity:1}
    const edit=(patch:Partial<NonNullable<ImageComposition['container']>>)=>editPhoto({container:{...container,...patch}})
    return <>
     <label>Shape<select className={field} aria-label="Image container shape" value={el.mask??'none'} onChange={e=>editPhoto({},{mask:e.target.value as ImageElement['mask']})}>{IMAGE_MASKS.map(m=><option key={m.id} value={m.id}>{m.id==='none'?'Rectangle':m.label}</option>)}</select></label>
     <Range label="Corner radius %" min={0} max={20} value={(el.cornerRadius??.04)*100} onChange={v=>editPhoto({},{cornerRadius:v/100})}/>
     <label>Shape fill<input type="color" aria-label="Shape fill colour" value={hex(container.fill)} onChange={e=>edit({fill:e.target.value})}/></label>
     <Slider label="Shape opacity %" value={container.fillOpacity} onChange={v=>edit({fillOpacity:v})}/>
     <label>Fill position<select className={field} value={container.placement} onChange={e=>edit({placement:e.target.value as 'under'|'overlay'})}><option value="under">Behind image</option><option value="overlay">Colour overlay above image</option></select></label>
     <small>Opaque photos hide a fill beneath them. Use the overlay setting to tint the image without changing image opacity.</small>
     <label>Border colour<input type="color" aria-label="Shape border colour" value={hex(container.border?.color??'#FFFFFF')} onChange={e=>edit({border:{color:e.target.value,width:container.border?.width??.006}})}/></label>
     <Range label="Border thickness %" min={0} max={5} step={.1} value={(container.border?.width??0)*100} onChange={v=>edit({border:v?{color:container.border?.color??'#FFFFFF',width:v/100}:undefined})}/>
     <Slider label="Border opacity %" value={container.borderOpacity} onChange={v=>edit({borderOpacity:v})}/>
    </>
   })()}
  </div>}
  {el?.type==='text'&&!el.locked&&<div className="sg-gradient-section">
    <strong>{el.name}</strong>
    <label>Text mode<select className={field} aria-label="Convert text mode" value={el.composition?.mode??'independent'} onChange={e=>change(applyElement(current,convertTextMode(el,e.target.value as TextMode)))}>{TEXT_MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
    <label>Text fitting<select className={field} aria-label="Text fitting behaviour" value={el.composition?.fit??'scale'} onChange={e=>change(applyElement(current,setTextFit(el,e.target.value as TextFitMode,format)))}>{FIT_MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
    <Slider label="Text opacity %" value={el.composition?.textOpacity??1} onChange={v=>editText({textOpacity:v})}/>
    {el.composition?.mode==='shape'&&<>
      <label>Text shape colour<input type="color" aria-label="Text shape colour" value={hex(el.box?.fill??'#FFFFFF')} onChange={e=>editText({},{box:{...el.box,fill:e.target.value}})}/></label>
      <Slider label="Text shape opacity %" value={el.composition?.boxOpacity??0} onChange={v=>editText({boxOpacity:v})}/>
      <label>Text border colour<input type="color" aria-label="Text border colour" value={hex(el.box?.stroke?.color??ARTWORK_WHITE)} onChange={e=>editText({},{box:{...el.box,stroke:{color:e.target.value,width:el.box?.stroke?.width??.004}}})}/></label>
      <Range label="Text border thickness %" min={0} max={5} step={.1} value={(el.box?.stroke?.width??0)*100} onChange={v=>editText({},{box:{...el.box,stroke:v?{color:el.box?.stroke?.color??ARTWORK_WHITE,width:v/100}:undefined}})}/>
      <Slider label="Text border opacity %" value={el.composition.boxBorderOpacity??1} onChange={v=>editText({boxBorderOpacity:v})}/>
      <Range label="Horizontal padding %" min={0} max={10} step={.1} value={(el.box?.paddingX??0)*100} onChange={v=>editText({},{box:{...el.box,paddingX:v/100}})}/>
      <Range label="Vertical padding %" min={0} max={10} step={.1} value={(el.box?.paddingY??0)*100} onChange={v=>editText({},{box:{...el.box,paddingY:v/100}})}/>
    </>}
    <strong>Readability halo</strong>
    {recommendedReadability&&<button type="button" onClick={()=>editText({readability:recommendedReadability})}>Preview local contrast recommendation</button>}
    {samples.length>0&&!recommendedReadability&&<small>Local brightness and text colour suggest no halo is necessary.</small>}
    <div className="sg-gradient-styles">
     <button type="button" onClick={()=>editText({readability:{color:ARTWORK_BLACK,opacity:.45,spread:1}})}>Darken behind text</button>
     <button type="button" onClick={()=>editText({readability:{color:ARTWORK_WHITE,opacity:.45,spread:1}})}>Lighten behind text</button>
     <button type="button" onClick={()=>editText({readability:undefined})}>Remove halo</button>
    </div>
    {el.composition?.readability&&<><Slider label="Halo opacity %" value={el.composition.readability.opacity} onChange={v=>editText({readability:{...el.composition!.readability!,opacity:v}})}/><label>Halo style<select className={field} aria-label="Halo style" value={el.composition.readability.kind??'radial'} onChange={e=>editText({readability:{...el.composition!.readability!,kind:e.target.value as 'radial'|'linear'|'soft'}})}><option value="radial">Soft halo</option><option value="linear">Directional gradient</option><option value="soft">Smart Contrast</option></select></label>
    <label>Halo colour<input type="color" aria-label="Halo colour" value={hex(el.composition.readability.color)} onChange={e=>editText({readability:{...el.composition!.readability!,color:e.target.value}})}/></label>
    {el.composition.readability.kind==='linear'&&<Range label="Halo direction" min={0} max={360} value={el.composition.readability.direction??90} onChange={v=>editText({readability:{...el.composition!.readability!,direction:v}})}/>}
    <Slider label="Halo feather %" value={el.composition.readability.feather??1} onChange={v=>editText({readability:{...el.composition!.readability!,feather:v}})}/>
    <Range label="Halo affected area" min={.2} max={1.5} step={.05} value={el.composition.readability.spread} onChange={v=>editText({readability:{...el.composition!.readability!,spread:v}})}/></>}
    <strong>Selective Depth Reveal</strong>
    {!(current.subjectMask?.sourceUrl===photoUrl||current.subjectLayers?.some(m=>m.sourceUrl===photoUrl))?<small>Outline a foreground subject in the background photo first.</small>:<>
     {el.composition?.depthReveal?<><Slider label="Foreground subject opacity %" value={el.composition.depthReveal.subjectOpacity} onChange={v=>editText({depthReveal:{...el.composition!.depthReveal!,subjectOpacity:v}})}/><div className="sg-gradient-styles">{[['Natural',1],['Transparent',.3],['Ghost',.7],['Bold',.1]] .map(([label,v])=><button type="button" key={String(label)} onClick={()=>editText({depthReveal:{subjectOpacity:Number(v)}})}>{label}</button>)}<button type="button" onClick={()=>editText({depthReveal:{subjectOpacity:.3,variant:'outline'}})}>Outline</button>
     <button type="button" onClick={()=>editText({depthReveal:{subjectOpacity:.3,variant:'gradient',direction:90,feather:1,intensity:1}})}>Gradient</button>
     <button type="button" onClick={()=>editText({depthReveal:undefined})}>Disable reveal</button></div>
     {el.composition.depthReveal.variant==='gradient'&&<><Range label="Reveal direction" min={0} max={360} value={el.composition.depthReveal.direction??90} onChange={v=>editText({depthReveal:{...el.composition!.depthReveal!,direction:v}})}/><Slider label="Reveal gradient feather %" value={el.composition.depthReveal.feather??1} onChange={v=>editText({depthReveal:{...el.composition!.depthReveal!,feather:v}})}/><Slider label="Reveal effect intensity %" value={el.composition.depthReveal.intensity??1} onChange={v=>editText({depthReveal:{...el.composition!.depthReveal!,intensity:v}})}/></>}
     </>:<button type="button" onClick={()=>editText({mode:'background',depthReveal:{subjectOpacity:DEFAULT_SUBJECT_OPACITY}},{height:typeof el.height==='number'?el.height:Math.max(.01,elementBox(el,format).h),autoSize:'fixed'})}>Enable 30% subject reveal</button>}
     <small>Only the overlap between the outlined subject and text changes. The original photo remains intact. For foreground layers, place this text above the source photograph and below the desired cutout using its layer position.</small>
    </>}
  </div>}
  <div className="sg-gradient-section">
   <strong>Design Around Image</strong>
   <button type="button" disabled={!photo} onClick={()=>{setSubjectId(null);setPoints(current.subjectMask?.points??[]);setMaskEditor(v=>!v)}} aria-expanded={maskEditor}>Edit foreground subject outline</button>
   <Range label="Detection sensitivity" min={0} max={100} value={sensitivity*100} onChange={v=>setSensitivity(v/100)}/>
   <button type="button" disabled={!photo||detecting} onClick={()=>void detect()}>Detect foreground subjects locally</button>
   <small role="status">{detectionStatus}</small>
   <button type="button" disabled={!photo||!natural||!validSubjectPolygon(points)||(current.subjectLayers?.length??0)>=12} onClick={()=>{if(!natural)return;const layer=makeLayer(points,natural.width,natural.height,`Foreground ${(current.subjectLayers?.length??0)+1}`);change({...current,subjectLayers:[...(current.subjectLayers??[]),layer]});selectLayer(layer)}}>Add outline as foreground layer</button>
   {current.subjectLayers?.map(m=><div key={m.id} className="sg-gradient-styles"><button type="button" aria-pressed={subjectId===m.id} onClick={()=>selectLayer(m)}>{m.name}{m.sourceUrl!==photoUrl?' (inactive photo)':''}</button><button type="button" aria-label={`Remove ${m.name}`} onClick={()=>{change({...current,subjectLayers:current.subjectLayers?.filter(s=>s.id!==m.id)});if(subjectId===m.id){setSubjectId(null);setMaskEditor(false)}}}>Remove</button></div>)}
   {selectedSubject&&<div>
    <label>Foreground name<input className={field} value={selectedSubject.name} onChange={e=>layerPatch({name:e.target.value})}/></label>
    <label>Foreground layer position<select aria-label="Foreground layer position" className={field} value={selectedSubject.afterElementId??''} onChange={e=>layerPatch({afterElementId:e.target.value||null})}><option value="">Above original photo</option>{current.elements.map(e=><option key={e.id} value={e.id}>Above {e.name}</option>)}</select></label>
    <Slider label="Cutout opacity %" value={selectedSubject.opacity} onChange={v=>layerPatch({opacity:v})}/>
    <Slider label="Subject edge feather %" value={selectedSubject.feather} onChange={v=>layerPatch({feather:v})}/>
    <label>Subject blend mode<select className={field} aria-label="Subject blend mode" value={selectedSubject.blend} onChange={e=>layerPatch({blend:e.target.value as SubjectBlend})}>{['normal','multiply','screen','overlay','soft-light'].map(b=><option key={b} value={b}>{b}</option>)}</select></label>
    <label><input type="checkbox" checked={selectedSubject.visible} onChange={e=>layerPatch({visible:e.target.checked})}/> Show foreground layer</label>
   </div>}
   {maskEditor&&photo&&(!selectedSubject||selectedSubject.sourceUrl===photoUrl)&&<div>
    <small>Click around the subject to trace it, drag existing vertices to correct the contour, or edit the coordinates. The outline follows crop and zoom.</small>
    <div className="relative" data-testid="subject-outline" onPointerDown={e=>{const r=e.currentTarget.getBoundingClientRect();if(points.length<128)setPoints(old=>[...old,{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}])}}>
     <img alt="Original background for manual subject outline" src={withMediaToken(photo.url)} className="block w-full" draggable={false} onLoad={e=>setNatural({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})}/>
     <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full"><polygon points={points.map(p=>`${p.x*100},${p.y*100}`).join(' ')} fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth=".65"/>{points.map((p,i)=><circle key={i} cx={p.x*100} cy={p.y*100} r={vertex===i?2.1:1.4} fill="currentColor" style={{pointerEvents:'auto',cursor:'grab',touchAction:'none'}} aria-label={`Outline vertex ${i+1}`} onPointerDown={e=>{e.stopPropagation();setVertex(i);pointDrag.current=i;e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(pointDrag.current!==i)return;const r=e.currentTarget.ownerSVGElement!.getBoundingClientRect();const pt={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};setPoints(old=>old.map((p,j)=>j===i?pt:p))}} onPointerUp={()=>{pointDrag.current=null}} onPointerCancel={()=>{pointDrag.current=null}}/>)}</svg>
    </div>
    <label>Outline points (normalised X,Y)<textarea aria-label="Subject outline points" className={field} rows={3} value={outlineInput} onChange={e=>setOutlineInput(e.target.value)} onBlur={e=>{const v=e.target.value.split('\n').filter(Boolean).map(s=>s.split(',').map(Number));if(v.length<=128&&v.every(a=>a.length===2&&a.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))setPoints(v.map(([x,y])=>({x,y})));else setOutlineInput(points.map(p=>`${p.x.toFixed(3)},${p.y.toFixed(3)}`).join('\n'))}}/></label>
    <div className="sg-gradient-styles"><button type="button" onClick={()=>setPoints(v=>v.slice(0,-1))}>Remove last point</button><button type="button" disabled={vertex===null} onClick={()=>{setPoints(old=>old.filter((_,i)=>i!==vertex));setVertex(null)}}>Remove selected vertex</button><button type="button" onClick={()=>{setPoints([]);setVertex(null)}}>Clear outline</button></div>
    <button type="button" disabled={!natural||!validSubjectPolygon(points)} onClick={()=>natural&&(selectedSubject?layerPatch({points}):change({...current,subjectMask:{sourceUrl:photo.url,sourceWidth:natural.width,sourceHeight:natural.height,points}}))}>Preview subject outline</button>
    {current.subjectMask&&<button type="button" onClick={()=>change({...current,subjectMask:undefined})}>Remove subject mask</button>}
   </div>}
   <button type="button" onClick={()=>void analyse()}>Analyse photo locally</button>
   <small role="status">{analysisStatus}</small>
   <strong>Intelligent Design Assistant</strong>
   <button type="button" disabled={scopeBusy} onClick={()=>void autoCompose()}>Auto Compose · preview recommendation</button>
   {rewriteEl&&<details><summary>Long text · wording and readability</summary><label>Text<select value={rewriteEl.id} onChange={e=>{setRewriteId(e.target.value);setRewrite(null)}}>{longText.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label><small>Visual wrapping does not change wording. Compression requires your approval.</small><button type="button" disabled={rewriteBusy} onClick={()=>void proposeCompression()}>Suggest shorter wording locally</button>{allowRemoteAssistance&&<button type="button" disabled={rewriteBusy} onClick={()=>void proposeCompression(true)}>{rewriteBusy?'Preparing…':'Ask approved Gemini for concise wording'}</button>}{rewriteStatus&&<small role="status">{rewriteStatus}</small>}{rewrite&&rewrite.id===rewriteEl.id&&rewrite.original===rewriteEl.content&&<><p>{rewrite.text}</p><button type="button" onClick={()=>{change(applyElement(current,acceptCompression(rewriteEl,rewrite.text)));setRewrite(null)}}>Preview shortened wording</button></>}{rewriteEl.originalContent&&<button type="button" onClick={()=>change(applyElement(current,restoreCompression(rewriteEl)))}>Restore original wording</button>}</details>}
   <label><input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/> Optimise whole composition</label>
   <small>{whole?'Editable proportion and placement alternatives, including dedicated text and image regions where safe. Glyph wrapping, spacing and visual detail inform the ranking; protected artwork stays intact.':'Four editable placement or background crop alternatives, ranked by collision, protected outline and image detail. Text and assets are preserved.'}</small>
   {alternatives.map((a,i)=><div key={a.id} className="sg-gradient-styles"><button type="button" aria-pressed={previewId===a.id} onMouseEnter={()=>{setPreviewId(a.id);onPreview(a.page)}} onMouseLeave={reset} onFocus={()=>{setPreviewId(a.id);onPreview(a.page)}} onBlur={reset} onClick={()=>{change(a.page);setPreviewId(a.id)}}>{a.label}{i===0?' · Recommended':''}</button></div>)}
   {!alternatives.length&&<small>Select an unlocked top-level object or group.</small>}
   <strong>Composition quality review</strong>
   {quality.length?<ul className="text-xs list-disc pl-4">{quality.slice(0,8).map((q,i)=><li key={i}>{q}</li>)}</ul>:<small>No local geometry, hierarchy or mobile-size warnings detected. This is not a guarantee of visual quality; review rendered artwork and platform previews.</small>}
   {whole&&doc&&doc.pages.length>1&&<><label>Composition scope<select value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="current">Current slide</option><option value="selected">Selected slides</option><option value="all">All slides</option></select></label>{scope==='selected'&&doc.pages.filter(p=>p.id!==page.id).map(p=><label key={p.id}><input type="checkbox" checked={slideIds.includes(p.id)} onChange={e=>setSlideIds(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/> {p.name||('Slide '+(doc.pages.indexOf(p)+1))}</label>)}{scope!=='current'&&<small>Each selected slide is analysed separately. Applying this scope accepts the recommended proportions for those slides; layouts with protected or complex artwork are skipped.</small>}</>}
   {scopeMessage&&<small role="status">{scopeMessage}</small>}
  </div>
  <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" disabled={scopeBusy||(!draft&&(!whole||scope==='current'))} onClick={()=>void applyScope()}>{scopeBusy?'Analysing / applying…':'Apply composition'}</button><button type="button" onClick={()=>{setDraft(null);setPreviewId(null);onPreview(null)}}>Cancel preview</button></div>
 </section>
}
