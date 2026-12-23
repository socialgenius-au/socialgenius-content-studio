import {useEffect,useRef,useState} from 'react'
import {ChevronLeft,Sparkles} from 'lucide-react'
import type {PostDocument} from '../../../lib/postDocument'
import ImagePicker,{type PickedImage} from '../../carousel-creator/components/ImagePicker'
import {ensureCreativeFonts} from '../../../lib/carousel/loadCreativeFonts'
import {composeDirectorPost,inheritedContent,suggestContent,type DirectorContent} from '../directorCompose'
import type {DirectorSession} from '../directorSession'
import {designKey,type CreativeResource} from '../creativeMix'
import type {DesignRef} from '../artisticStyles'

export default function DirectorCompose({session,back,saveDraft,loadResource,onPreview,onCreate}:{session:DirectorSession;back:()=>void;saveDraft:(draft:Pick<DirectorSession,"contentDraft"|"photoDraft"|"useSourcePhotos">)=>void;loadResource:(ref:DesignRef)=>Promise<CreativeResource>;onPreview:(doc:PostDocument)=>void;onCreate:(doc:PostDocument)=>Promise<void>}){
 const [content,setContent]=useState(()=>session.contentDraft??inheritedContent(session))
 const [photos,setPhotos]=useState<PickedImage[]>(session.photoDraft??[])
 const [useSource,setUseSource]=useState(session.useSourcePhotos??false)
 const [picker,setPicker]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [result,setResult]=useState<{document:PostDocument;notes:string[]}|null>(null)
 const lock=useRef(false)
 useEffect(()=>{saveDraft({contentDraft:content,photoDraft:photos,useSourcePhotos:useSource})},[content,photos,useSource])
 const invalidate=()=>{setResult(null);setError('')}
 const update=(key:keyof DirectorContent,value:string)=>{setContent(c=>({...c,[key]:value}));invalidate()}
 const pick=(p:PickedImage)=>{setPhotos(a=>[...a,p]);setPicker(false);invalidate()}
 const build=async()=>{
  if(lock.current)return
  lock.current=true;setBusy(true);setError('')
  try{
   const refs=Object.values(session.creativeChoices).flatMap(c=>c?.ref?[c.ref]:[])
   const resources=await Promise.all([...new Map(refs.map(r=>[designKey(r),r])).values()].map(loadResource))
   await ensureCreativeFonts(resources.flatMap(r=>r.document.pages)).catch(()=>undefined)
   const created=await composeDirectorPost(session,resources,content,photos,useSource)
   setResult(created)
   onPreview(created.document)
  }catch(e){setError(e instanceof Error?e.message:'Could not compose your post.')}
  finally{lock.current=false;setBusy(false)}
 }
 const edit=async()=>{if(!result||lock.current)return;lock.current=true;setBusy(true);setError('');try{await onCreate(result.document)}catch(e){setError(e instanceof Error?e.message:'Could not open your editable post. Retry.')}finally{lock.current=false;setBusy(false)}}
 return <div className="sg-aicd-compose">
  <h3>Let's create your post.</h3><p>{session.context.calendar?'Your approved calendar brief has been inherited.':'Use your own message or the available Brand Kit and brief.'}</p>
  <fieldset disabled={busy}>
   <div className="sg-aicd-compose-fields">
    <label>Headline / main message<textarea rows={2} value={content.headline} onChange={e=>update('headline',e.target.value)} maxLength={500}/></label>
    <label>Secondary headline (optional)<input value={content.secondary} onChange={e=>update('secondary',e.target.value)} maxLength={200}/></label>
    <label>Supporting text / existing marketing copy<textarea rows={3} value={content.body} onChange={e=>update('body',e.target.value)} maxLength={2000}/></label>
    <label>Call to action (optional)<input value={content.cta} onChange={e=>update('cta',e.target.value)} maxLength={200}/></label>
    {!session.context.kit&&<label>Business name (optional)<input value={content.brand} onChange={e=>update('brand',e.target.value)} maxLength={120}/></label>}
    <label>Creative instructions<textarea rows={2} value={content.instructions} onChange={e=>update('instructions',e.target.value)} maxLength={1000}/></label>
    <label>Social caption (optional)<textarea rows={2} value={content.caption} onChange={e=>update('caption',e.target.value)} maxLength={2200}/></label>
   </div>
   <button type="button" onClick={()=>{setContent(c=>suggestContent(session,c));invalidate()}}><Sparkles size={16}/> Suggest content from my brief and Brand Kit</button>
   <h4>Photographs</h4><p>Choose photographs in placement order, or explicitly reuse authorised library artwork. Missing photographs remain replaceable placeholders.</p>
   {photos.map((p,i)=><div key={i}>{i+1}. {p.name} <button type="button" onClick={()=>{setPhotos(a=>a.filter((_,j)=>j!==i));invalidate()}}>Remove</button></div>)}
   <button type="button" onClick={()=>setPicker(v=>!v)}>{picker?'Close photo picker':'Upload or choose photographs'}</button>
   {picker&&<ImagePicker onPick={pick}/>}
   {session.context.references?.filter(r=>!photos.some(p=>p.assetId===r.assetId)).map(r=><button key={r.id} type="button" onClick={()=>pick(r)}>Use {r.name}</button>)}
   {session.context.kit?.kit.assets.filter(r=>!photos.some(p=>p.assetId===r.asset_id)).map(r=><button key={r.id} type="button" onClick={()=>pick({assetId:r.asset_id,url:r.url,name:r.label})}>Use {r.label}</button>)}
   <label><input type="checkbox" checked={useSource} onChange={e=>{setUseSource(e.target.checked);invalidate()}}/> Use authorised photographs from the selected creative layout where no replacement is provided</label>
   <p>Generated library photographs are illustrative, not evidence of your business or real clients.</p>
  </fieldset>
  {error&&<p role="alert">{error}</p>}
  {result&&<div role="status"><strong>Native editable post is ready.</strong>{result.notes.map((n,i)=><p key={i}>{n}</p>)}<button type="button" disabled={busy} onClick={()=>onPreview(result.document)}>Live Preview</button></div>}
  <footer className="sg-aicd-footer"><button type="button" disabled={busy} onClick={()=>{saveDraft({contentDraft:content,photoDraft:photos,useSourcePhotos:useSource});back()}}><ChevronLeft size={16}/> Back to Mix &amp; Match</button><button type="button" disabled={busy||!content.headline.trim()} onClick={()=>void build()}>{busy?'Working…':'Create post & preview'}</button>{result&&<button type="button" className="sg-aicd-primary" disabled={busy} onClick={()=>void edit()}>Edit Design</button>}</footer>
 </div>
}
