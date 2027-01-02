import {convertImageMode} from '../../../lib/carousel/composition'
import type {ImageMode} from '../../../lib/postDocument'
import {reviewNewComposition} from '../../../lib/carousel/compositionAnalysis'
import {kitTokens} from '../../../lib/carousel/brandKit'
import {themeById} from '../../../lib/carousel/layouts'
import FieldAssistant from './FieldAssistant'
import { useEffect, useRef, useState } from 'react'
import { Sparkles, UploadCloud } from 'lucide-react'
import { uploadApi } from '../../../api/client'
import { storedUrlFor } from '../../carousel-creator/components/ImagePicker'
import { focusedCreative, focusedCreativeStatus } from '../../../api/focusedCreative'
import type { Asset } from '../../../types'
import type { DocumentFormat, ImageSource, PostDocument } from '../../../lib/postDocument'
import type { BrandKit } from '../../../lib/carousel/brandKit'
import { AI_LAYOUTS, buildAiPost, type AiQuota, type AiPlan } from '../aiPostDesign'
import SlideView from '../../carousel-creator/components/SlideView'

type Availability = {configured:boolean;image_enabled:boolean;quota:AiQuota}
const message = (e: unknown) => {
  const detail = (e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
  return typeof detail==='string'?detail:e instanceof Error?e.message:'Request failed. Check API usage before retrying.'
}

export default function AiPostCreator({format,kit,onCreate,onBusy,initial}:{initial?:{idea:string;brand:string;audience:string;mode?:'generate'|'upload'|'placeholder';topicId?:string};format:DocumentFormat;kit:BrandKit|null;onCreate:(doc:PostDocument)=>Promise<void>;onBusy:(busy:boolean)=>void}) {
  const [idea,setIdea]=useState(initial?.idea??'')
  const [brand,setBrand]=useState((initial?.brand||kit?.kit.brand_names[0]?.text||kit?.name||'').slice(0,200))
  const [audience,setAudience]=useState((initial?.audience??''))
  const [layout,setLayout]=useState<'auto'|'editorial'|'gallery'|'modern'>('auto')
  const [imageMode,setImageMode]=useState<ImageMode|'auto'>('auto')
  const [mode,setMode]=useState<'generate'|'upload'|'placeholder'>(initial?.mode??'placeholder')
  const [file,setFile]=useState<File|null>(null)
  const [availability,setAvailability]=useState<Availability|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [preview,setPreview]=useState<PostDocument|null>(null)
  const [imageError,setImageError]=useState('')
  const [pendingPlan,setPendingPlan]=useState<AiPlan|null>(null)
  const inFlight=useRef(false)
  const load=()=>focusedCreativeStatus().then(r=>setAvailability({...r.data,configured:r.data.configured&&!!r.data.tools?.post_creator,quota:r.data.quota as AiQuota})).catch(()=>setError('Could not check AI availability. No paid request was made.'))
  useEffect(()=>{void load()},[])
  const q=availability?.quota
  const limitReached=!!q&&(q.text_day.used>=q.text_day.limit||q.text_month.used>=q.text_month.limit)
  async function create(){
    if(inFlight.current||!availability?.configured||limitReached)return
    inFlight.current=true;onBusy(true);setBusy(true);setError('');setImageError('');setPreview(null)
    try{
      let source:ImageSource|undefined
      if(mode==='upload'){
        if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)throw Error('Select a PNG, JPEG or WebP image under 20 MB.')
        const asset=(await uploadApi.upload(file)).data as Asset
        const url=storedUrlFor(asset);if(!url)throw Error('Uploaded image could not be located.')
        source={kind:'asset',assetId:asset.id,url}
      }
      const aspect=format.width===format.height?'square':format.width>format.height?'landscape':'portrait'
      const text=await focusedCreative<{proposal:AiPlan;provenance:unknown}>({task:'post',idea:idea.trim(),brand:brand.trim(),audience:audience.trim(),layout,aspect,brand_kit_id:kit?.id,topic_id:initial?.topicId})
      let doc=await reviewNewComposition(buildAiPost(text.proposal,format,source,kit?.kit.brand_names[0]?.text||kit?.name||brand,audience,kit),kit?kitTokens(kit.kit,themeById('forest')):undefined)
      setPendingPlan(text.proposal)
      doc={...doc,context:{...doc.context,workflow:{...doc.context.workflow,focusedCreative:text.provenance}}}
      if(imageMode!=='auto'){
       const pages=doc.pages.map(p=>{const img=p.elements.find(e=>e.type==='image'&&e.role==='hero_image');return img?convertImageMode(p,img.id,imageMode):p})
       doc={...doc,pages}
      }
      setPreview(doc)
      // Preview is explicitly reviewed and saved as a new editable project.
    }catch(e){setError(message(e))}finally{void load();setBusy(false);onBusy(false);inFlight.current=false}
  }
  async function generateArtwork(){
    if(!preview||!pendingPlan||inFlight.current)return
    inFlight.current=true;onBusy(true);setBusy(true);setImageError('')
    try{
      const aspect=format.width===format.height?'square':format.width>format.height?'landscape':'portrait'
      const art=await focusedCreative<{asset:{id:number;file_path:string;url:string};provenance:unknown}>({task:'post_image',prompt:pendingPlan.image_prompt,aspect,brand_kit_id:kit?.id,topic_id:initial?.topicId})
      const url=storedUrlFor(art.asset);if(!url)throw Error('AI artwork could not be located.')
      let doc=await reviewNewComposition(buildAiPost(pendingPlan,format,{kind:'asset',assetId:art.asset.id,url},kit?.kit.brand_names[0]?.text||kit?.name||brand,audience,kit,"ai_generated"),kit?kitTokens(kit.kit,themeById('forest')):undefined)
      if(imageMode!=='auto')doc={...doc,pages:doc.pages.map(p=>{const img=p.elements.find(e=>e.type==='image'&&e.role==='hero_image');return img?convertImageMode(p,img.id,imageMode):p})}
      setPreview({...doc,context:{...preview.context,workflow:{...preview.context.workflow,focusedArtwork:art.provenance}}})
      setPendingPlan(null)
    }catch(e){setImageError(message(e))}finally{void load();setBusy(false);onBusy(false);inFlight.current=false}
  }
  async function savePreview(){
    if(!preview||inFlight.current)return
    inFlight.current=true;onBusy(true);setBusy(true);setError('')
    try{await onCreate(preview)}catch(e){setError(message(e))}finally{setBusy(false);onBusy(false);inFlight.current=false}
  }
  return <div className="sg-ai-post-form">
    <p className="sg-ai-post-intro">Describe the post. OpenAI proposes the wording and optional artwork; Social Genius assembles an editable design in a new project.</p>
    <div className="sg-field-with-assistant"><label>What should the post be about?<textarea aria-label="Post idea" value={idea} onChange={e=>setIdea(e.target.value)} maxLength={20000} rows={4} disabled={busy||!!preview} placeholder="Create an elegant wellness post about ageing with confidence, encouraging readers to book a consultation."/></label><FieldAssistant field="Post idea" value={idea} context={{brand,audience,identity:kit?.kit.identity}} maxChars={20000} onApply={setIdea} disabled={busy||!!preview} onUsage={()=>void load()}/></div>
    <div className="sg-ai-post-fields"><label>Brand or business name<input value={brand} onChange={e=>setBrand(e.target.value)} maxLength={200} disabled={busy||!!preview||!!kit} placeholder="Flourish Wellness"/></label><div className="sg-field-with-assistant"><label>Audience (optional)<input value={audience} onChange={e=>setAudience(e.target.value)} maxLength={5000} disabled={busy||!!preview} placeholder="Women aged 45+"/></label><FieldAssistant field="Target audience" value={audience} context={{brand,idea,identity:kit?.kit.identity}} maxChars={5000} onApply={setAudience} disabled={busy||!!preview} onUsage={()=>void load()}/></div></div>
    <label>Design<select disabled={busy||!!preview} value={layout} onChange={e=>setLayout(e.target.value as typeof layout)}><option value="auto">Let ChatGPT choose</option>{Object.entries(AI_LAYOUTS).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label>Artwork<select disabled={busy||!!preview} value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="generate" disabled={availability?.image_enabled===false}>Generate new artwork</option><option value="upload">Use my own image</option><option value="placeholder">Add an image later (text only)</option></select></label>
    {mode!=='placeholder'&&<label>Image composition<select aria-label="AI artwork insertion mode" disabled={busy||!!preview} value={imageMode} onChange={e=>setImageMode(e.target.value as typeof imageMode)}><option value="auto">Intelligent selection</option><option value="background">Full-background photo</option><option value="independent">Independent photo</option><option value="shape">Image with shape</option></select></label>}
    {mode==='upload'&&<label><UploadCloud size={16}/> Choose image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||!!preview} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>}
    {q&&<div className="sg-ai-post-usage">Today: {q.text_day.used}/{q.text_day.limit} text attempts · {q.image_day.used}/{q.image_day.limit} image attempts<br/>Shared monthly: {q.text_month.used}/{q.text_month.limit} text · {q.image_month.used}/{q.image_month.limit} images. Limits reset in UTC.</div>}
    {availability&&!availability.configured&&<p role="alert">The administrator has not enabled the dedicated AI connection.</p>}
    {limitReached&&<p role="alert">Text generation allowance reached.</p>}
    <small>This uses the Social Genius prepaid OpenAI API. One separately quoted text request and, if selected, one separately confirmed image request. Failed attempts may still be charged. Never sends your uploaded photograph to OpenAI. Use non-confidential briefs.</small>
    {!preview&&<button type="button" className="sg-ai-post-primary" disabled={busy||!availability?.configured||limitReached||idea.trim().length<3||(mode==='upload'&&!file)||(mode==='generate'&&availability?.image_enabled===false)} onClick={()=>void create()}><Sparkles size={19}/>{busy?'Creating your editable post…':'Review OpenAI quote'}</button>}
    {busy&&<p role="status">Please wait. Image generation can take a minute or two. No automatic retries.</p>}
    {error&&<p role="alert">{error}</p>}
    {preview&&<div className="sg-ai-post-preview">
      {imageError&&<p role="alert">{imageError} Your text is ready. You can save it with a replaceable image placeholder.</p>}
      <SlideView doc={preview} pageId={preview.pages[0].id} style={{maxHeight:360,width:'100%'}}/>
      <div className="sg-field-with-assistant"><label>Social caption<textarea value={preview.context.message?.socialCaption??''} rows={3} maxLength={1500} onChange={e=>setPreview(v=>v?{...v,context:{...v.context,message:{...v.context.message,socialCaption:e.target.value}}}:null)}/></label><FieldAssistant field="Social caption" value={preview.context.message?.socialCaption??''} context={{brand,idea,audience,identity:kit?.kit.identity}} maxChars={1500} onApply={text=>setPreview(v=>v?{...v,context:{...v.context,message:{...v.context.message,socialCaption:text}}}:null)} disabled={busy} onUsage={()=>void load()}/></div>
      {mode==='generate'&&pendingPlan&&<button type="button" disabled={busy||!availability?.image_enabled} onClick={()=>void generateArtwork()}>Review separate artwork quote</button>}
      <button type="button" disabled={busy} onClick={()=>void savePreview()}>Save as new editable project</button>
      <button type="button" disabled={busy} onClick={()=>{setPreview(null);setPendingPlan(null);setError('');setImageError('')}}>Discard draft</button>
    </div>}
  </div>
}
