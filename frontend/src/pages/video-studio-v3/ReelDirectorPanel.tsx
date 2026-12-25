import {useEffect,useMemo,useRef,useState} from 'react'
import type {DocumentFormat} from '../../lib/postDocument'
import {assetsApi} from '../../api/client'
import {useAuth} from '../../contexts/AuthContext'
import {downloadBytes} from '../../lib/carousel/browserBackend'
import type {ReelMetadata} from './reelMaster'
import type {ReelPlan} from './reelProduction'
import {buildReelPrompt,buildReelPromptPack,directorSettings,reelReferences,reelTiming,safeReelFile,type ExternalVideoProvider,type ReelDirectorSettings} from './reelDirector'

const btn='border rounded px-3 py-1.5 hover:bg-muted disabled:opacity-40'

export default function ReelDirectorPanel({plan,meta,format,onSettings}:{plan:ReelPlan;meta:ReelMetadata;format:DocumentFormat;onSettings:(s:ReelDirectorSettings)=>void}){
 const settings=directorSettings(plan,meta)
 const available=useMemo(()=>reelReferences(meta),[meta])
 const [provider,setProvider]=useState<ExternalVideoProvider>('meta')
 const [sceneId,setSceneId]=useState('')
 const [keys,setKeys]=useState<string[]>([])
 const [reviewed,setReviewed]=useState('')
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('')
 const flight=useRef(false),alive=useRef(true)
 const {user}=useAuth(),ownerNow=useRef(user?.id);ownerNow.current=user?.id
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const checkOwner=(owner:number|undefined)=>{if(!alive.current||!owner||ownerNow.current!==owner)throw Error('Account or Reel changed. No reference pack was downloaded.')}
 const selected=available.filter(r=>keys.includes(r.key))
 const chosenScene=plan.scenes.some(s=>s.id===sceneId)?sceneId:''
 const logoRef=available.find(r=>r.key==='logo:'+settings.logoId)
 const needsLogo=settings.logoTreatment==='integrated'&&(!logoRef||!keys.includes(logoRef.key))
 const signature=JSON.stringify({plan,brand:meta.brandMode==='freedom'?null:meta.brand?.version,settings,format,keys:selected.map(r=>r.key)})
 let prompt='',error='',total=0
 try{total=reelTiming(plan).total;prompt=buildReelPrompt({plan,meta,format,provider,sceneId:chosenScene||undefined,references:selected})}catch(e){error=e instanceof Error?e.message:'Prompt unavailable.'}
 const ready=!!user&&!!prompt&&!needsLogo&&reviewed===signature&&!busy
 const base=safeReelFile(String(meta.brief.topic||'reel'))
 const change=(patch:Partial<ReelDirectorSettings>)=>{onSettings({...settings,...patch});setStatus('')}
 const copy=async()=>{if(!ready)return;try{await navigator.clipboard.writeText(prompt);setStatus('Prompt copied. Paste it into your chosen video generator.')}catch{setStatus('Clipboard unavailable. Use Download prompt instead.')}}
 const pack=async()=>{
  if(!ready||flight.current)return
  flight.current=true;setBusy(true);setStatus('Preparing approved reference copies and both sets of prompts…')
  const owner=user?.id
  try{
   checkOwner(owner)
   const bytes=await buildReelPromptPack({plan,meta,format,references:selected,download:async id=>{checkOwner(owner);const {data}=await assetsApi.download(id);checkOwner(owner);return data}})
   checkOwner(owner)
   downloadBytes(base+'-video-prompt-pack.zip','application/zip',bytes)
   setStatus('Prompt pack prepared for download. Unzip it and attach the listed files manually.')
  }catch(e){if(alive.current)setStatus(e instanceof Error?e.message:'Reference download failed; no incomplete pack was created.')}
  finally{flight.current=false;if(alive.current)setBusy(false)}
 }
 return <section className="border rounded-lg p-4 grid gap-3" aria-label="External AI video production">
  <div><h3 className="text-lg font-semibold">AI video production prompt</h3><p className="text-sm">Generate the footage externally in Meta or Gemini; edit and export in this Reel master. No automatic provider calls or paid video generation.</p></div>
  <div className="grid sm:grid-cols-2 gap-2">
   <label>Video generator<select className="block border rounded w-full p-2 bg-background" value={provider} onChange={e=>setProvider(e.target.value as ExternalVideoProvider)}><option value="meta">Meta video generator</option><option value="gemini">Google Gemini video generator</option></select></label>
   <label>Prompt scope<select className="block border rounded w-full p-2 bg-background" value={chosenScene} onChange={e=>setSceneId(e.target.value)}><option value="">Full Reel ({total}s)</option>{plan.scenes.map((s,i)=><option key={s.id} value={s.id}>Scene {i+1} · {s.role} · {s.seconds}s</option>)}</select></label>
   <label>Audio direction<select className="block border rounded w-full p-2 bg-background" value={settings.audioMode} onChange={e=>change({audioMode:e.target.value as ReelDirectorSettings['audioMode']})}><option value="silent">Clean footage; audio added in Reel Creator</option><option value="ambient">Natural ambience only</option><option value="dialogue">Reviewed narration if supported</option></select></label>
   {available.some(r=>r.kind==='logo')&&<>
    <label>Logo treatment<select className="block border rounded w-full p-2 bg-background" value={settings.logoTreatment} onChange={e=>{const treatment=e.target.value as ReelDirectorSettings['logoTreatment'];change({logoTreatment:treatment});if(treatment==='integrated'&&logoRef)setKeys(v=>v.includes(logoRef.key)?v:[logoRef.key,...v].slice(0,6))}}><option value="editable">Clean footage + editable original logo</option><option value="integrated">Physically integrate exact logo reference in footage</option></select></label>
    <label>Original logo variation<select className="block border rounded w-full p-2 bg-background" value={settings.logoId??''} onChange={e=>{const id=e.target.value;change({logoId:id});if(settings.logoTreatment==='integrated')setKeys(v=>['logo:'+id,...v.filter(k=>k!==logoRef?.key&&k!=='logo:'+id)].slice(0,6))}}>{meta.brand?.kit.logos.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
    {settings.logoTreatment==='editable'&&<label>Reserve negative space for native logo<select className="block border rounded w-full p-2 bg-background" value={settings.logoPosition} onChange={e=>change({logoPosition:e.target.value as ReelDirectorSettings['logoPosition']})}><option value="top-left">Upper left</option><option value="top-centre">Upper centre</option><option value="lower-left">Lower left</option><option value="lower-centre">Lower centre</option></select></label>}
   </>}
  </div>
  {settings.logoTreatment==='integrated'&&<p className="text-sm border rounded p-2">Integrated mode asks the external generator to print or emboss the actual reference on the depicted object. It cannot guarantee a pixel-exact mark. This logo is baked into the footage. Existing native artwork stays untouched; remove any duplicate overlays manually.</p>}
  {!!available.length&&<fieldset className="border rounded p-2"><legend className="font-medium">Reference images to include in transfer pack (optional, maximum 6)</legend><p className="text-sm">Only select authorised PNG, JPEG or WebP brand assets. Nothing is sent externally by Content Studio. Attach the downloaded files manually.</p><div className="grid sm:grid-cols-2 gap-1">{available.map(r=><label key={r.key} className="flex gap-2 items-start"><input type="checkbox" checked={keys.includes(r.key)} disabled={busy||(!keys.includes(r.key)&&keys.length>=6)} onChange={e=>setKeys(v=>e.target.checked?[...v,r.key]:v.filter(k=>k!==r.key))}/><span>{r.label} ({r.kind})</span></label>)}</div></fieldset>}
  {needsLogo&&<p role="alert" className="text-sm">Select the exact original logo reference or switch to editable branding before transferring this prompt.</p>}
  {error?<p role="alert">{error}</p>:<label>Review the generated prompt<textarea className="block rounded border w-full p-2 bg-background font-mono text-xs" readOnly rows={14} value={prompt}/></label>}
  <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={reviewed===signature} disabled={!!error||needsLogo||busy} onChange={e=>setReviewed(e.target.checked?signature:'')}/><span>I reviewed the storyboard, brand information and selected attachments and have permission to transfer them. I will check the provider’s terms and generated output.</span></label>
  <div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={!ready} onClick={()=>void copy()}>Copy prompt</button><button type="button" className={btn} disabled={!ready} onClick={()=>{downloadBytes(base+'-'+provider+(chosenScene?'-scene':'-full')+'.txt','text/plain;charset=utf-8',new TextEncoder().encode(prompt));setStatus('Prompt prepared for download.')}}>Download prompt</button><button type="button" className={btn} disabled={!ready} onClick={()=>void pack()}>{busy?'Preparing pack…':'Download both providers + references (ZIP)'}</button></div>
  {status&&<p role="status" className="text-sm">{status}</p>}
  <div className="flex flex-wrap gap-3 text-sm"><a className="underline" href="https://muse.ai/" target="_blank" rel="noopener noreferrer">Open Meta video generator</a><a className="underline" href="https://gemini.google.com/" target="_blank" rel="noopener noreferrer">Open Gemini</a></div>
  <p className="text-sm"><strong>After generation:</strong> download the video, return to Video Studio V3, select Upload Media, add it to the video track and trim to the reviewed timing. Then use editable graphics, captions and audio; save for review, approve the revision and export.</p>
 </section>
}
