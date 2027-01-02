import {useNavigationGuard} from '../../components/navigation/navigationSafety'
import VisualJourney from '../../components/common-design/VisualJourney'
import {videoJourney} from '../../components/common-design/visualJourneyModel'
import {summaryVisual,artVisual} from '../../components/common-design/visualJourneyPreview'
import { scopedSessionKey } from '../../api/saasContext'
import { VirtualAssetPicker } from '../../components/VirtualAssetLibrary'
import { videoScenePresets } from '../../components/videoTemplatePresets'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import UniversalLivePreview, { type VideoPreviewTransport, type VideoAdaptationTarget } from '../../components/common-design/UniversalLivePreview'
import universalCss from '../../components/common-design/UniversalLivePreview.css?inline'
import hoverRailCss from '../post-creator-v2/components/HoverToolRail.css?inline'
import { referenceVideosApi, assetsApi, brandKitsApi, generateApi, videoStudioDraftsApi, videoExportApi, uploadApi, transcribeApi } from '../../api/client'
import editorHtml from '../../../../ui-v3/index.html?raw'
import productionStyles from '../../../../ui-v3/productionStyles.js?raw'
import recordingStudio from '../../../../ui-v3/recordingStudio.js?raw'
import reelCaptions from '../../../../ui-v3/reelCaptions.js?raw'
import { kitSwatches } from '../../lib/carousel/brandKit'
import ReelSceneEditor from './ReelSceneEditor'
import {proposeReferencePlan,type ReelStyleFamily} from './reelProduction'
import {newReelDesign,readReelDesign,reelDesignDuration,reelSize,reelTokens,loadReelFonts,renderReelJob} from './reelScenes'
import type { PostDocument } from '../../lib/postDocument'
import {prepareFrameContext,drawFrame} from '../../lib/carousel/videoRender'
import {browserBackend} from '../../lib/carousel/browserBackend'
import {withMediaToken} from '../../api/mediaAccess'
import {adaptReelGraphics} from './reelAdaptation'
import { readManagedReel, reelApiError, reelContentKey, type ReelMetadata } from './reelMaster'
// Keep V3's approved DOM timeline as the single editor. Extensions execute after its initialization.
const extendedEditorHtml = editorHtml.replace('</body></html>', () => '<script>' + productionStyles + '</script><script>' + recordingStudio + '</script><script>' + reelCaptions + '</script></body></html>')
type ExportMedia = {
 asset_id: number
 start_time: number
 end_time: number
 trim_in: number
 volume: number
 fade_in?: number
 fade_out?: number
}

type ExportVideo = ExportMedia & { muted: boolean; speed: number; fit_mode: 'fit' | 'fill'; crop_x: number; crop_y: number; contrast: number; saturation: number; brightness: number; transition?: string; transition_duration?: number; insert_x?: number; insert_y?: number; insert_width?: number; insert_height?: number }

type PreviewBridge = Omit<VideoPreviewTransport,'host'|'width'|'height'|'renderWidth'|'renderHeight'|'time'|'duration'|'playing'|'available'|'muted'|'volume'|'speed'|'loop'> & {
 open:()=>void; close:()=>void; setTemporaryFormat?:(target:VideoAdaptationTarget|null)=>void;
 snapshot:()=>Omit<VideoPreviewTransport,'setPlaying'|'seek'|'setMuted'|'setVolume'|'setSpeed'|'setLoop'>
}
export default function VideoStudioV3({managedReelId,onManagedReel}:{managedReelId?:number;onManagedReel?:(meta:ReelMetadata)=>void} = {}) {
 const departureCheck=useRef<(()=>Promise<boolean>)|null>(null)
 useNavigationGuard(()=>departureCheck.current?.()??true)
 const frame = useRef<HTMLIFrameElement>(null)
 const openManaged = useRef<(()=>void)|null>(null)
 const sceneRef=useRef<PostDocument|null>(null)
 const [sceneDesign,setSceneDesign]=useState<PostDocument|null>(null)
 const [styleFamilies,setStyleFamilies]=useState<ReelStyleFamily[]>([])
 const [editDesign,setEditDesign]=useState<PostDocument|null>(null)
 const [sceneMeta,setSceneMeta]=useState<ReelMetadata|null>(null)
 const [handoffNotice,setHandoffNotice]=useState('')
 const [journeyStage,setJourneyStage]=useState('edit')
 const activeRender=useRef<AbortController|null>(null)
 const queueDesignSave=useRef<(()=>void)|null>(null)
 const setDesign=(doc:PostDocument|null)=>{
  sceneRef.current=doc;setSceneDesign(doc)
  const plan=doc?.context.workflow?.reelProduction as {approved?:boolean;scenes?:{script:string}[]}|undefined
  frame.current?.contentWindow?.postMessage({type:'sg-reel-approved-script',script:plan?.approved&&Array.isArray(plan.scenes)?plan.scenes.map((s,i)=>'Scene '+(i+1)+'\n'+String(s.script)).join('\n\n'):''},window.location.origin)
 }
 const [bridge,setBridge]=useState<PreviewBridge|null>(null)
 const [adaptation,setAdaptation]=useState<VideoAdaptationTarget|null>(null)
 const adaptationRef=useRef<VideoAdaptationTarget|null>(null)
 const [previewDesign,setPreviewDesign]=useState<PostDocument|null>(null)
 const changeAdaptation=(target:VideoAdaptationTarget|null)=>{
  if(!bridge?.setTemporaryFormat)return
  try {
   const doc=target&&sceneRef.current&&sceneMeta?adaptReelGraphics(sceneRef.current,target,sceneMeta):null
   setPreviewDesign(doc);bridge.setTemporaryFormat(target);adaptationRef.current=target;setAdaptation(target)
  }catch(e){frame.current?.contentWindow?.postMessage({type:'sg-reel-render-progress',message:reelApiError(e,'Could not adapt the preview')},window.location.origin)}
 }

 const [transport,setTransport]=useState<VideoPreviewTransport|null>(null)
 useEffect(()=>{
  if(!bridge)return
  const update=()=>setTransport({...bridge.snapshot(),adaptation,setAdaptation:managedReelId?changeAdaptation:undefined,renderAdaptation:managedReelId&&adaptation&&['instagram','facebook','youtube','tiktok','linkedin'].includes(adaptation.platformKey)&&[[1080,1920],[1080,1080],[1920,1080]].some(([w,h])=>w===adaptation.width&&h===adaptation.height)?bridge.renderAdaptation:undefined,cancelAdaptationRender:managedReelId?bridge.cancelAdaptationRender:undefined,setPlaying:bridge.setPlaying,seek:bridge.seek,setMuted:bridge.setMuted,setVolume:bridge.setVolume,setSpeed:bridge.setSpeed,setLoop:bridge.setLoop})
  update();const timer=window.setInterval(update,100)
  return ()=>window.clearInterval(timer)
 },[bridge,adaptation,managedReelId,sceneMeta])
 useEffect(()=>{
  if(!managedReelId||!sceneMeta)return
  type Clock={read:()=>{time:number;playing:boolean;aspect:string;canvas:HTMLElement};setEnd:(v:number)=>void}
  let stopped=false,raf=0,overlay:HTMLCanvasElement|null=null,clock:Clock|undefined
  const run=async()=>{
   clock=(frame.current?.contentWindow as (Window&{sgReelDesignClock?:Clock})|null)?.sgReelDesignClock
   if(!clock)return
   clock.setEnd(reelDesignDuration(sceneDesign))
   const design=previewDesign??sceneDesign
   if(!design)return
   try{
    await loadReelFonts(sceneMeta)
    const fc=await prepareFrameContext(design,browserBackend(),{alpha:true,tokens:reelTokens(sceneMeta),resolveUrl:withMediaToken,strictImages:true})
    if(stopped)return
    overlay=fc.main.image as HTMLCanvasElement
    overlay.setAttribute('aria-label','Native editable scene graphics preview')
    Object.assign(overlay.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'12'})
    clock.read().canvas.append(overlay)
    let last=-1
    const paint=async()=>{
     if(stopped||!clock||!overlay)return
     const live=clock.read(),size=reelSize(live.aspect)
     const matching=!!previewDesign||size.width===design.format.width&&size.height===design.format.height
     overlay.style.display=matching?'block':'none'
     const frameIndex=Math.floor(live.time*30+1e-5)
     if(matching&&frameIndex!==last){last=frameIndex;try{await drawFrame(fc,frameIndex*1000/30)}catch{overlay.style.display='none'}}
     if(!stopped)raf=requestAnimationFrame(()=>void paint())
    }
    void paint()
   }catch(e){
    frame.current?.contentWindow?.postMessage({type:'sg-reel-render-progress',message:reelApiError(e,'Native scene preview failed')},window.location.origin)
   }
  }
  void run()
  return()=>{stopped=true;cancelAnimationFrame(raf);overlay?.remove();clock?.setEnd(0)}
 },[managedReelId,sceneMeta?.brand?.version,sceneDesign,previewDesign])
 useEffect(() => {
  let disposed = false
  let v3DraftId: number | null = null
  let draftRequestPending = false
  let reelMeta: ReelMetadata | null = null
  let loadedDocument: Document | null = null
  const recordingUploads=new Map<string,Promise<any>>()
  let savedContentKey=''
  let loaded=false, pendingDraft:any=null, autosaveTimer:number|undefined, autosaveBlocked=false
  const notifySave=(message:string,error=false)=>frame.current?.contentWindow?.postMessage({type:'sg-v3-server-result',message,error},window.location.origin)
  const currentSnapshot=()=> (frame.current?.contentWindow as (Window&{sgReelSnapshot?:()=>unknown})|null)?.sgReelSnapshot?.()
  const cancelScheduled=()=>{window.clearTimeout(autosaveTimer);autosaveTimer=undefined;pendingDraft=null}
  const reviewKey=(draft:any)=>reelContentKey({...draft,reelDesign:sceneRef.current})
  const loadServerDraft=async(id:number)=>{
   if(draftRequestPending)return
   draftRequestPending=true
   loaded=false;cancelScheduled();autosaveBlocked=false
   const target=frame.current?.contentWindow
   try{
    const result=await videoStudioDraftsApi.get(id)
    if(result.data.project_json?.editor_version!==3)throw Error('Not a V3 draft')
    const draft=result.data.project_json.draft
    if(draft?.version!==1||!Array.isArray(draft.clips))throw Error('Invalid draft')
    const meta=result.data.project_json.reel?readManagedReel(result.data.project_json):null
    if(managedReelId!=null&&(!meta||id!==managedReelId))throw Error('Not this Reel master')
    if(managedReelId==null&&meta){window.location.assign('/reel-creator?draft='+id);return}
    const assigned=new Map<number,string>()
    for(const clip of draft.clips){const match=/^server-([1-9]\d*)$/.exec(clip.asset);if(match)assigned.set(Number(match[1]),String(clip.label))}
    const media=await Promise.all([...assigned].map(async([assetId,name])=>{const {data:blob}=await assetsApi.download(assetId);return{id:assetId,name,kind:String(blob.type).split('/')[0],blob}}))
    if(disposed)return
    v3DraftId=id;reelMeta=meta
    if(meta){setSceneMeta(meta);setDesign(readReelDesign(draft.reelDesign));savedContentKey=reviewKey(draft);onManagedReel?.(meta)}
    target?.postMessage({type:'sg-v3-server-result',draft,media,managed:meta,message:meta?'Reel master #'+id+' opened':'V3 server draft loaded'},window.location.origin)
   }catch(error){target?.postMessage({type:'sg-v3-server-result',error:true,message:reelApiError(error,'V3 draft or its assigned media unavailable')},window.location.origin)}
   finally{draftRequestPending=false}
  }
  openManaged.current=()=>{
   const doc=frame.current?.contentDocument
   if(managedReelId==null||!doc||!doc.getElementById('app')||loadedDocument===doc)return
   loadedDocument=doc
   void loadServerDraft(managedReelId)
  }
  const saveManagedSnapshot=async(draft:any)=>{
   if(!reelMeta||v3DraftId!==managedReelId||!v3DraftId)throw Error('The managed master has not loaded.')
   if(draft?.version!==1||!Array.isArray(draft.clips))throw Error('Invalid draft')
   if(draft.clips.some((clip:{asset?:string})=>clip.asset&&!/^server-[1-9]\d*$/.test(clip.asset)))throw Error('Upload locally attached media before cloud save or export.')
   // Capture the exact revision payload before awaiting the network: edits may continue meanwhile.
   const native={...draft,reelDesign:sceneRef.current}
   const contentKey=reelContentKey(native)
   if(contentKey===savedContentKey)return reelMeta
   const result=await videoStudioDraftsApi.update(v3DraftId,{name:'V3 · '+String(draft.title).slice(0,100),project_json:{editor_version:3,draft:native},expected_reel_revision:reelMeta.revision})
   reelMeta=readManagedReel(result.data.project_json)
   savedContentKey=contentKey
   setSceneMeta(reelMeta);onManagedReel?.(reelMeta)
   return reelMeta
  }
  const flushAuto=async()=>{
   autosaveTimer=undefined
   if(disposed||!loaded||!reelMeta||autosaveBlocked||!pendingDraft)return
   if(draftRequestPending||activeRender.current){autosaveTimer=window.setTimeout(()=>void flushAuto(),1000);return}
   const draft=pendingDraft
   pendingDraft=null
   if(reviewKey(draft)===savedContentKey)return
   draftRequestPending=true
   notifySave('Autosaving Reel…')
   try{await saveManagedSnapshot(draft);notifySave('Reel revision '+reelMeta.revision+' autosaved')}
   catch(e){
    if(!pendingDraft)pendingDraft=draft
    autosaveBlocked=true
    notifySave(reelApiError(e,'Autosave failed')+' — changes remain in this tab; use Cloud save to retry, or reopen on a revision conflict.',true)
   }finally{draftRequestPending=false}
   if(pendingDraft&&!autosaveBlocked&&autosaveTimer===undefined)autosaveTimer=window.setTimeout(()=>void flushAuto(),1500)
  }
  const queueAutosave=(draft:any)=>{
   if(!loaded||!reelMeta||!draft)return
   pendingDraft=draft
   window.clearTimeout(autosaveTimer)
   if(!autosaveBlocked)autosaveTimer=window.setTimeout(()=>void flushAuto(),1500)
  }
  queueDesignSave.current=()=>queueAutosave(currentSnapshot())
  departureCheck.current=async()=>{
   if(!loaded){const win=frame.current?.contentWindow as (Window&{sgCanLeave?:()=>boolean})|null;return win?.sgCanLeave?.()??true}
   const current=currentSnapshot()
   if(draftRequestPending||activeRender.current){window.alert('Wait for the current save or render before leaving.');return false}
   if(!current||reviewKey(current)===savedContentKey)return true
   queueAutosave(current);cancelScheduled();pendingDraft=current;await flushAuto()
   if(reviewKey(current)!==savedContentKey){window.alert('The reel has unsaved changes. Use Cloud save to resolve the issue before leaving.');return false}
   return true
  }
  const preventLoss=(event:BeforeUnloadEvent)=>{
   if(!loaded)return
   const current=currentSnapshot()
   if(draftRequestPending||activeRender.current||current&&reviewKey(current)!==savedContentKey){event.preventDefault();event.returnValue=''}
  }
  window.addEventListener('beforeunload',preventLoss)
  const receive = async (event: MessageEvent) => {
   if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin) return
   const target = frame.current?.contentWindow
   if(event.data?.type==='sg-reel-loaded-snapshot'&&reelMeta&&!loaded){
    loaded=true
    if(reviewKey(event.data.draft)!==savedContentKey)notifySave('Reel opened. Cloud save before reviewing the restored editor state.')
    return
   }
   if(event.data?.type==='sg-reel-autosave'){queueAutosave(event.data.draft);return}
   if(event.data?.type==='sg-reel-reference-imported'&&reelMeta?.reference){
    try{
     const size=reelSize(String(event.data.aspect)),doc=sceneRef.current??newReelDesign(reelMeta,size.width,size.height)
     if(doc.context.workflow?.reelProduction||doc.context.workflow?.reelProductionDraft)return
     setStyleFamilies(Array.isArray(event.data.styles)?event.data.styles:[])
     const plan=proposeReferencePlan(reelMeta,event.data.durations)
     setEditDesign({...doc,context:{...doc.context,workflow:{...doc.context.workflow,reelProductionDraft:plan}}})
    }catch(e){notifySave(reelApiError(e,'Could not prepare the original reference-led storyboard'),true)}
    return
   }
   if(event.data?.type==='sg-reel-edit-design'&&reelMeta){
    setJourneyStage('edit')
    if(activeRender.current)return
    setStyleFamilies(Array.isArray(event.data.styles)?event.data.styles:[])
    const size=reelSize(String(event.data.aspect))
    const doc=sceneRef.current??newReelDesign(reelMeta,size.width,size.height)
    if(doc.format.width!==size.width||doc.format.height!==size.height){
     if(!window.confirm('Adapt the editable graphics to the selected master dimensions? The shared layout fitter preserves proportion; review composition before applying.'))return
     setEditDesign(adaptReelGraphics(doc,{...size,safe:{top:5,left:5,bottom:5,right:5}},reelMeta))
    }else setEditDesign(doc)
    return
   }
   if(event.data?.type==='sg-reel-take-media'&&reelMeta){
    const {request,ids}=event.data
    try{
     if(!Array.isArray(ids)||!ids.length||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('Invalid recording take.')
     const media=[]
     for(const id of ids){const {data:blob}=await assetsApi.download(id);if(blob.size>100*1024*1024)throw Error('Recorded source exceeds take limit.');media.push({id,name:'Saved take source '+id,kind:blob.type.split('/')[0],blob})}
     target?.postMessage({type:'sg-reel-take-media-result',request,media},window.location.origin)
    }catch(e){target?.postMessage({type:'sg-reel-take-media-result',request,error:reelApiError(e,'Recording take unavailable')},window.location.origin)}
    return
   }
   if(event.data?.type==='sg-reel-transcribe'&&reelMeta){
    const {request,assetId}=event.data
    try{
     if(!Number.isSafeInteger(assetId)||assetId<=0)throw Error('Select saved audio or video.')
     const list=await transcribeApi.list(assetId)
     const cached=Array.isArray(list.data)?list.data[0]:null
     const result=cached??(await transcribeApi.transcribe(assetId)).data
     if(!Array.isArray(result.segments))throw Error('No transcript segments returned.')
     target?.postMessage({type:'sg-reel-transcribe-result',request,segments:result.segments},window.location.origin)
    }catch(e){target?.postMessage({type:'sg-reel-transcribe-result',request,error:reelApiError(e,'Local transcription unavailable')},window.location.origin)}
    return
   }
   if(event.data?.type==='sg-reel-review' &&reelMeta&&managedReelId){
    setJourneyStage('review')
    if(draftRequestPending||activeRender.current){notifySave('Wait for the current save or render before reviewing.');return}
    draftRequestPending=true
    const reply=(message:string)=>target?.postMessage({type:'sg-v3-server-result',message},window.location.origin)
    try{
     const action=event.data.action
     if(action==='review'){
      if(!window.confirm('Save current Reel as a new review revision? Review it using Live Preview before approving.'))return
      cancelScheduled();await saveManagedSnapshot(event.data.draft);autosaveBlocked=false
     }else if(action==='approve'){
      if(reviewKey(event.data.draft)!==savedContentKey)throw Error('The Reel has unsaved edits. Save for review again.')
      if(!window.confirm('Approve exactly revision '+reelMeta.revision+' for final MP4 rendering?'))return
     }else return
     const result=await videoStudioDraftsApi.reviewReel(managedReelId,reelMeta.revision,action)
     reelMeta=readManagedReel(result.data.project_json);setSceneMeta(reelMeta);onManagedReel?.(reelMeta)
     reply(action==='review'?'Saved revision '+reelMeta.revision+' for review. Open Live Preview, then Approve revision.':'Revision '+reelMeta.revision+' approved. Render MP4 when ready.')
    }catch(e){reply(reelApiError(e,'Review action failed'))}
    finally{draftRequestPending=false}
    return
   }
   if(event.data?.type==='sg-reel-cancel-render'){activeRender.current?.abort();return}
   if(event.data?.type==='sg-v3-live-preview-open'){
    const child=frame.current?.contentDocument
    const adapter=(target as (Window & {sgUniversalPreview?:PreviewBridge})|null)?.sgUniversalPreview
    if(!child||!adapter)return
    if(!child.getElementById('sg-universal-preview-style')){const style=child.createElement('style');style.id='sg-universal-preview-style';style.textContent=universalCss+'\n'+hoverRailCss;child.head.append(style)}
    adapter.open();setBridge(adapter);return
   }

   if (event.data?.type === 'sg-v3-radiant-demo') {
    if(managedReelId!=null){target?.postMessage({type:'sg-v3-radiant-error',name:'Demo is not available in a managed master'},window.location.origin);target?.postMessage({type:'sg-v3-radiant-done'},window.location.origin);return}
    const sources = [
     {id:8131889,name:'Serum application'},
     {id:6810360,name:'Radiant skin cream'},
     {id:6750889,name:'Spa skincare ritual'},
     {id:6940609,name:'Facial mask treatment'},
    ]
    for (const source of sources) {
     try {
      const {data: imported} = await referenceVideosApi.importPublished('https://www.pexels.com/video/'+source.id+'/')
      const ref = imported.reference ?? imported
      const assetId = Number(ref.asset_id ?? imported.asset_id)
      if (!Number.isSafeInteger(assetId) || assetId <= 0) throw Error('Missing imported asset')
      const {data:blob} = await assetsApi.download(assetId)
      if (!disposed) target?.postMessage({type:'sg-v3-radiant-media',id:assetId,name:source.name,kind:'video',blob},window.location.origin)
      const video = document.createElement('video')
      const url = URL.createObjectURL(blob)
      try {
       video.muted = true; video.preload = 'auto'; video.src = url
       await new Promise<void>((resolve,reject)=>{
        const timer = window.setTimeout(()=>reject(Error('Still decode timeout')),12000)
        video.onloadeddata=()=>{clearTimeout(timer);resolve()}
        video.onerror=()=>{clearTimeout(timer);reject(Error('Still decode failed'))}
       })
       const canvas = document.createElement('canvas')
       canvas.width = video.videoWidth; canvas.height = video.videoHeight
       const ctx = canvas.getContext('2d')
       if (!ctx || !canvas.width || !canvas.height) throw Error('Invalid still')
       ctx.drawImage(video,0,0)
       const still = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.92))
       if (!still) throw Error('Still unavailable')
       const name = source.name+' — campaign still.jpg'
       const {data: uploaded} = await uploadApi.upload(new File([still],name,{type:'image/jpeg'}))
       if (!disposed) target?.postMessage({type:'sg-v3-radiant-media',id:uploaded.id,name,kind:'image',blob:still},window.location.origin)
      } finally {video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
     } catch { if (!disposed) target?.postMessage({type:'sg-v3-radiant-error',name:source.name},window.location.origin) }
    }
    // Extract real stills from successfully imported footage, then persist them through the existing upload API.
    if (!disposed) target?.postMessage({type:'sg-v3-radiant-done'},window.location.origin)
    return
   }
   if (event.data?.type === 'sg-v3-presets') {
    target?.postMessage({type:'sg-v3-preset-list',presets:videoScenePresets},window.location.origin)
    return
   }
   if (event.data?.type === 'sg-v3-brand-kits') {
    if(managedReelId!=null){const brand=reelMeta?.brand;const kits=brand?kitSwatches(brand.kit).map(s=>({name:brand.name+' · '+s.label,color:s.hex})):[];target?.postMessage({type:'sg-v3-brand-kit-list',kits},window.location.origin);return}
    try {
     const { data } = await brandKitsApi.list()
     const kits = (Array.isArray(data) ? data : []).map((item: {name: string; primary?: string}) => ({name:item.name,color:item.primary}))
     target?.postMessage({type:'sg-v3-brand-kit-list',kits},window.location.origin)
    } catch {
     target?.postMessage({type:'sg-v3-brand-kit-list',kits:[],error:true},window.location.origin)
    }
    return
   }
   if (event.data?.type === 'sg-v3-ai') {
    if(managedReelId!=null){target?.postMessage({type:'sg-v3-ai-result',content:'Managed Reel production uses the approved brief and editable context. No external AI request was sent.'},window.location.origin);return}
    const prompt = typeof event.data.prompt === 'string' ? event.data.prompt.trim().slice(0, 2000) : ''
    if (!prompt) return
    try {
     const { data } = await generateApi.chat({ prompt, context: { workspace: 'Video Studio V3', title: String(event.data.title).slice(0, 100) } })
     target?.postMessage({type:'sg-v3-ai-result',content:String(data.content)},window.location.origin)
    } catch {
     target?.postMessage({type:'sg-v3-ai-result',content:'The assistant could not respond. Check the acceptance AI configuration.'},window.location.origin)
    }
    return
   }
   if(event.data?.type==='sg-v3-brand-assets'){
    const kit=reelMeta?.brand?.kit
    const ids=new Map<number,string>()
    for(const item of [...(kit?.logos??[]),...(kit?.assets??[])])if(Number.isSafeInteger(item.asset_id)&&item.asset_id>0)ids.set(item.asset_id,item.label)
    try{
     const {data}=await assetsApi.list();const owned=Array.isArray(data)?data:[]
     const assets=owned.filter(a=>ids.has(a.id)&&['image','video','audio'].includes(a.file_type)).map(a=>({id:a.id,name:ids.get(a.id)||a.original_filename,kind:a.file_type}))
     target?.postMessage({type:'sg-v3-library-result',assets},window.location.origin)
    }catch{target?.postMessage({type:'sg-v3-library-result',error:true},window.location.origin)}
    return
   }
   if (event.data?.type === 'sg-v3-library') {
    try {
     const response = await assetsApi.list()
     const rows = Array.isArray(response.data) ? response.data : response.data.items
     const assets = (Array.isArray(rows) ? rows : []).slice(0,100).map((a: any)=>({id:a.id,name:a.original_filename || a.filename || a.file_name || String(a.file_path || '').split('/').pop(),kind:String(a.file_type || '').split('/')[0]})).filter((a: any)=>Number.isSafeInteger(a.id)&&['video','image','audio'].includes(a.kind))
     target?.postMessage({type:'sg-v3-library-result',assets},window.location.origin)
    } catch {target?.postMessage({type:'sg-v3-library-result',error:true},window.location.origin)}
    return
   }
   if (event.data?.type === 'sg-v3-recorded-upload') {
    const { request, file } = event.data
    if (typeof request !== 'string' || request.length > 100) return
    try {
     if (!(file instanceof File) || !['video/webm','video/mp4','audio/webm','audio/mp4'].includes(file.type)
         || !file.size || file.size > 100 * 1024 * 1024 || !/^Take-(?:[a-f0-9]{8}|[a-f0-9-]{36})-(screen|camera|mic|system)\.(webm|mp4|m4a)$/.test(file.name)) {
      throw Error('Unsupported recording or recording size limit exceeded')
     }
     const key=file.name+':'+file.size
     let upload=recordingUploads.get(key)
     if(!upload){
      upload=(async()=>{
       if(reelMeta){
        const {data:assets}=await assetsApi.list({file_type:file.type.split('/')[0]})
        const prior=(Array.isArray(assets)?assets:[]).find(a=>a.original_filename===file.name&&Number(a.file_size)===file.size)
        if(prior)return {data:prior}
       }
       return uploadApi.upload(file)
      })()
      recordingUploads.set(key,upload)
      upload.catch(()=>recordingUploads.delete(key))
     }
     const {data}=await upload
     if (!disposed) target?.postMessage({type:'sg-v3-recorded-result' ,request,asset:{
      id:data.id, name:data.original_filename, kind:file.type.split('/')[0],
     }},window.location.origin)
    } catch(error) {
     if (!disposed) target?.postMessage({type:'sg-v3-recorded-result',request,error:error instanceof Error?error.message:'Unable to save recording'},window.location.origin)
    }
    return
   }
   if (event.data?.type === 'sg-v3-upload') {
    setJourneyStage('media')
    const file = event.data.file
    try {
     if (!(file instanceof File)) throw new Error('Invalid file')
     const { data } = await uploadApi.upload(file)
     target?.postMessage({type:'sg-v3-upload-result', asset: {
      id: data.id, name: data.original_filename, kind: file.type.split("/")[0],
     }, file}, window.location.origin)
    } catch {
     target?.postMessage({type:'sg-v3-upload-result', error:true}, window.location.origin)
    }
    return
   }
   if (event.data?.type === 'sg-v3-library-download') {
    const id=Number(event.data.id)
    try {
     if(!Number.isSafeInteger(id)||id<=0) throw Error('Invalid asset')
     const response=await assetsApi.download(id)
     target?.postMessage({type:'sg-v3-library-media',id,blob:response.data},window.location.origin)
    } catch {target?.postMessage({type:'sg-v3-library-media',id,error:true},window.location.origin)}
    return
   }
   if (event.data?.type === 'sg-v3-export') {
    setJourneyStage('export')
    const reply = (message: string) => target?.postMessage({type:'sg-v3-export-result',message},window.location.origin)
    try {
     const { clips, width, height, texts = [] } = event.data
     const adaptation=event.data.adaptation as VideoAdaptationTarget|undefined
    if(adaptation&&(!reelMeta||!adaptationRef.current||JSON.stringify(adaptation)!==JSON.stringify(adaptationRef.current)||adaptation.width!==width||adaptation.height!==height||!['instagram','facebook','youtube','tiktok','linkedin'].includes(adaptation.platformKey)))throw Error('Choose a supported temporary Reel adaptation in Live Preview before rendering.')
    const supportedCanvas = (width === 1080 && height === 1920)
     || (width === 1920 && height === 1080)
     || (width === 1080 && height === 1080)
    if (!Array.isArray(clips)||(!reelMeta&&!clips.length)||clips.length>100||!supportedCanvas) throw Error('Invalid export project')
     if (!Array.isArray(texts)||texts.length>100||texts.some((t: Record<string, any>)=>typeof t.text!=='string'||t.text.length>4000||![t.start_time,t.end_time,t.x,t.y,t.font_size].every(Number.isFinite)||t.start_time<0||t.end_time<=t.start_time)) throw Error('Invalid text layers')
     const video: ExportVideo[] = []
     const upperVideo: ExportVideo[] = []
     const audio: ExportMedia[] = []
     const overlays = []
     for (const clip of clips) {
      if (!['video','audio','image'].includes(clip.kind)||!Number.isFinite(clip.start)||!Number.isFinite(clip.duration)||clip.start<0||clip.duration<=0) throw Error('Unsupported clip')
      let id = Number(clip.serverId)
      if (!Number.isSafeInteger(id)||id<=0) {
       if(reelMeta)throw Error('Save timeline media to the Asset Library before rendering a managed Reel.')
       if (!(clip.blob instanceof Blob)) throw Error('Missing media')
       const uploaded = await uploadApi.upload(new File([clip.blob],String(clip.name),{type:clip.blob.type}))
       id = uploaded.data.id
      }
      const trim = clip.trim ?? 0
      if (!Number.isFinite(trim) || trim < 0) throw Error('Invalid clip trim')
      const props = clip.properties ?? {}
      const muted = Boolean(clip.muted || props.clipMuted === 1)
      const fade = (value: unknown) =>
       typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(60, value)) : 0
      const effect = (value: unknown) =>
       typeof value === 'number' && Number.isFinite(value) ? Math.max(-100, Math.min(100, value)) : 0
      const requestedVolume = Number(clip.volume ?? 1)
      if (!Number.isFinite(requestedVolume)) throw Error('Invalid clip volume')
      const item = {asset_id:id,start_time:clip.start,end_time:clip.start+clip.duration,trim_in:trim,volume:muted?0:Math.max(0,Math.min(1,requestedVolume))}
      const percent = (value: unknown, fallback: number, min = 0) =>
       typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(100, value)) : fallback
      if (clip.kind === 'video') {
       if (clip.track !== 0 && clip.track !== 1) throw Error('Invalid video track')
       const track = clip.track === 0 ? video : upperVideo
       const transitions: Record<string,string> = {'Fade':'fade_black','Dissolve':'dissolve','Cross-dissolve':'dissolve','Wipe':'wipe','Slide':'slide','Push':'push','Zoom':'zoom_punch'}
       const seconds = fade(props.transitionDuration)
       track.push({...item,transition:seconds>0?(transitions[String(props.transition)]||'cut'):'cut',transition_duration:seconds,muted,speed:1,contrast:effect(props.contrast),saturation:effect(props.saturation),brightness:effect(props.brightness),fit_mode:props.fitMode==='fill'?'fill':'fit',crop_x:percent(props.cropX,50),crop_y:percent(props.cropY,50),...(clip.track===1?{insert_x:percent(props.imageX,0),insert_y:percent(props.imageY,0),insert_width:percent(props.imageWidth,100,1),insert_height:percent(props.imageHeight,100,1)}:{})})
      } else if (clip.kind === 'image') {
       overlays.push({ ...item,animation:['Fade','Slide','Zoom'].includes(String(props.transition))?String(props.transition):'None',animation_duration:fade(props.transitionDuration),x:percent(props.imageX,0),y:percent(props.imageY,0),width:percent(props.imageWidth,100,1),height:percent(props.imageHeight,100,1),opacity:Math.max(0,Math.min(1,Number(clip.opacity ?? 1))),muted:true })
      } else {
       const fadeIn = Math.min(clip.duration,fade(props.fadeIn))
       const fadeOut = Math.min(clip.duration,fade(props.fadeOut))
       const scale = Math.min(1,clip.duration/(fadeIn+fadeOut || 1))
       audio.push({...item,fade_in:fadeIn*scale,fade_out:fadeOut*scale})
      }
     }
     if (!video.length&&!reelMeta) video.push(...upperVideo.splice(0))
     if (!video.length&&!reelMeta) throw Error('Add video first')
     for (const track of [video, upperVideo]) {
      track.sort((a, b) => a.start_time - b.start_time)
      if (track.some((clip, index) => index > 0 && clip.start_time < track[index - 1].end_time - 1e-6)) {
       throw Error('Overlapping clips on the same video track are unsupported')
      }
     }
     const baseEnd = video[video.length-1]?.end_time??0
     const additionalVideo = []
     for (const clip of upperVideo) {
      if(reelMeta){
       // Native Reel upper footage remains independently positioned, even without a base clip.
       additionalVideo.push({...clip,insert_x:clip.insert_x??0,insert_y:clip.insert_y??0,insert_width:clip.insert_width??100,insert_height:clip.insert_height??100})
       if (!clip.muted && (await assetsApi.hasAudioStream(clip.asset_id)).data.has_audio) audio.push(clip)
       continue
      }
      if (clip.start_time < baseEnd) {
       const visible = {...clip,end_time:Math.min(clip.end_time,baseEnd)}
       additionalVideo.push({...visible,insert_x:visible.insert_x??0,insert_y:visible.insert_y??0,insert_width:visible.insert_width??100,insert_height:visible.insert_height??100})
       if (!clip.muted && (await assetsApi.hasAudioStream(clip.asset_id)).data.has_audio) {
        audio.push(visible)
       }
      }
      if (clip.end_time > baseEnd) {
       const start = Math.max(clip.start_time,baseEnd)
       video.push({...clip,start_time:start,trim_in:clip.trim_in+start-clip.start_time})
      }
     }
     // Reconstructor stores entrance effects; the join planner reads the outgoing clip.
     for (let i=0;i<video.length;i++) {
      const incoming=video[i+1]
      video[i].transition=incoming?.transition||'cut'
      video[i].transition_duration=incoming?.transition_duration||0
     }
     const duration=Math.max(0,...[...video,...audio,...overlays,...texts,...additionalVideo].map(clip => Number(clip.end_time)),reelDesignDuration(sceneRef.current))
     if(!duration)throw Error('Add an editable scene, text, image, video or audio before rendering.')
     const components=String(event.data.canvasBackground??'').match(/\d+/g)
     const background=components&&components.length>=3?'#'+components.slice(0,3).map(v=>Math.max(0,Math.min(255,Number(v))).toString(16).padStart(2,'0')).join(''):undefined
     const project={canvas_width:width,canvas_height:height,video_clips:video,additional_video_clips:additionalVideo,
      audio_tracks:audio,text_overlays:texts,media_overlays:overlays,timeline_duration:duration,...(reelMeta&&background?{canvas_background:background}:{})}
     let blob:Blob
     if(reelMeta&&managedReelId){
      if(draftRequestPending||activeRender.current)throw Error('Wait for the current save or render.')
      draftRequestPending=true
      const controller=new AbortController();activeRender.current=controller
      try{
       if(reelMeta.approvedRevision!==reelMeta.revision||reelMeta.status!=='approved'||reviewKey(event.data.draft)!==savedContentKey)throw Error('Save for review and approve the exact current revision before rendering.')
       const saved=reelMeta
       const outputDoc=adaptation&&sceneRef.current?adaptReelGraphics(sceneRef.current,adaptation,saved):sceneRef.current
       blob=await renderReelJob({doc:outputDoc,adaptation:adaptation?.platformKey,meta:saved,draftId:managedReelId,project,width,height,duration,signal:controller.signal,onProgress:message=>target?.postMessage({type:'sg-reel-render-progress',message},window.location.origin)})
      }finally{draftRequestPending=false;activeRender.current=null}
     }else blob=(await videoExportApi.exportProject(project)).data
     if(disposed)return
     const url=URL.createObjectURL(blob)
     const link=document.createElement('a');link.href=url;link.download=adaptation?'social-genius-reel-'+adaptation.platformKey+'-'+width+'x'+height+'.mp4':'social-genius-v3.mp4';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
     reply('MP4 rendered — check downloads')
    } catch(e) {reply(reelApiError(e,'Export failed'))}
    return
   }
   if (event.data?.type === 'sg-v3-list-drafts') {
    if(managedReelId!=null){if(window.confirm('Leave this master? Cloud-save current changes first.'))window.location.assign('/reel-creator');else target?.postMessage({type:'sg-v3-draft-list',drafts:[]},window.location.origin);return}
    try {
     const { data } = await videoStudioDraftsApi.list()
     const drafts = (Array.isArray(data) ? data : [])
      .filter(draft => typeof draft.name === 'string' && draft.name.startsWith('V3 · '))
      .map(draft => ({ id: draft.id, name: draft.name.slice(5) }))
     target?.postMessage({type:'sg-v3-draft-list',drafts},window.location.origin)
    } catch {
     target?.postMessage({type:'sg-v3-draft-list',error:true},window.location.origin)
    }
    return
   }
   if (event.data?.type === 'sg-v3-save-server') {
    if (draftRequestPending){notifySave('A save is already in progress. Wait for it to finish.');return}
    draftRequestPending = true
    try {
     const draft = event.data.draft
     if(managedReelId!=null&&(!reelMeta||v3DraftId!==managedReelId))throw Error('The managed master has not loaded. Reopen it before saving.')
     if (draft?.version !== 1 || !Array.isArray(draft.clips)) throw Error('Invalid draft')
     if (draft.clips.some((clip: { asset?: string }) => clip.asset && !/^server-[1-9]\d*$/.test(clip.asset))) throw Error('Upload locally attached media before cloud save')
     if(reelMeta){cancelScheduled();await saveManagedSnapshot(draft);autosaveBlocked=false}
     else{
      const body={name:'V3 · '+String(draft.title).slice(0,100),project_json:{editor_version:3,draft}}
      const result=v3DraftId===null?await videoStudioDraftsApi.create(body):await videoStudioDraftsApi.update(v3DraftId,body)
      v3DraftId=result.data.id
     }
     target?.postMessage({type:'sg-v3-server-result',saved:true,message:'Server draft '+v3DraftId+' saved'},window.location.origin)
    } catch (error) {
     if(reelMeta){autosaveBlocked=true;pendingDraft=currentSnapshot()}
     target?.postMessage({type:'sg-v3-server-result',error:true,message:reelApiError(error,'Server save failed')},window.location.origin)
    } finally { draftRequestPending = false }
    return
   }
   if (event.data?.type === 'sg-v3-open-server') {
    const id=Number(event.data.id)
    if(!Number.isSafeInteger(id)||id<=0)return
    if(managedReelId!=null&&id!==managedReelId){target?.postMessage({type:'sg-v3-server-result',error:true,message:'Open another master from My Reels.'},window.location.origin);return}
    await loadServerDraft(id)
    return
   }
   if(event.data?.type === 'sg-v3-import-analysis') {
    const params = new URLSearchParams(window.location.search)
    const referenceId = managedReelId!=null?reelMeta?.reference?.referenceId??0:Number(params.get('reference'))
    const handoffId = managedReelId!=null?reelMeta?.reference?.handoffId??0:Number(params.get('handoff'))
    try {
     if (!Number.isSafeInteger(referenceId) || referenceId <= 0 || !Number.isSafeInteger(handoffId) || handoffId <= 0) throw Error('Invalid handoff reference')
     const {data:savedHandoff} = await referenceVideosApi.handoff(referenceId,handoffId)
     const cached = JSON.parse(sessionStorage.getItem(scopedSessionKey('sg-reconstructor-editor-blueprint')) || 'null')
     const matches = cached?.version === 1 && cached.referenceId === referenceId && cached.handoffId === handoffId && Array.isArray(cached.scenes)
     const sourceScenes = matches ? cached.scenes : savedHandoff.scenes
     if (!Array.isArray(sourceScenes) || !sourceScenes.length) throw Error('Handoff contains no scenes')
     const sourceBlueprint = matches ? cached : {version:1,referenceId,handoffId,direction:{},replacement:{},assets:[],scenes:sourceScenes}
     // Retain reviewed timing, transitions and explicit replacement media; never copy reference wording,
     // reference brand graphics or audio directions into a managed original client Reel.
     const blueprint = reelMeta ? {...sourceBlueprint,direction:Object.fromEntries(Object.entries(sourceBlueprint.direction??{}).filter(([key])=>/^Scene \d+ · (Transitions|Transition duration|Overlay asset|Overlay size|Overlay animation|Overlay duration)$/.test(key)))} : sourceBlueprint
     let cursor = 0
     const scenes = sourceScenes.map((item: {number:number;plannedDuration?:number;role:string;story:string;start:number;end:number}) => {
      const sourceStart = Number(item.start), sourceEnd = Number(item.end)
      const duration = matches ? Number(item.plannedDuration ?? sourceEnd-sourceStart) : sourceEnd-sourceStart
      if (![sourceStart,sourceEnd,duration].every(Number.isFinite) || sourceStart < 0 || sourceEnd <= sourceStart || duration <= 0) throw Error('Invalid reconstruction scene timing')
      const start = cursor; cursor += duration
      return reelMeta?{number:item.number,role:'Scene',sourceStart,sourceEnd,start,end:cursor}:{...item,sourceStart,sourceEnd,start,end:cursor}
     })
     if(reelMeta&&sceneRef.current?.context.workflow?.reelProduction)throw Error('This master already has an approved storyboard. Edit its scenes instead of reimporting the reference.')
     if(reelMeta)proposeReferencePlan(reelMeta,scenes.map(s=>s.end-s.start))
     const media: Array<{id:number;name:string;kind:string;blob:Blob}> = []
     const failures: string[] = []
     const prohibitedSource=managedReelId!=null&&!reelMeta?.reference?.allowOriginal?Number((await referenceVideosApi.get(referenceId)).data.asset_id):null
     for (const item of (Array.isArray(blueprint.assets)?blueprint.assets:[]).slice(0,60)) {
      const id = Number(item.assetId)
      if (!Number.isSafeInteger(id) || id <= 0 || id===prohibitedSource) continue
      try {
       const {data:blob} = await assetsApi.download(id)
       media.push({id,name:String(item.title||'Asset'),kind:item.type==='images'?'image':item.type==='videos'?'video':'audio',blob})
      } catch { failures.push('Asset '+id+' could not be downloaded') }
     }
     let sourceAssetId: number | null = null
     try {
      if(managedReelId!=null&&!reelMeta?.reference?.allowOriginal)throw Error('Original reference footage not licensed for reuse')
      const {data:reference} = await referenceVideosApi.get(referenceId)
      const id = Number(reference.asset_id)
      if (!Number.isSafeInteger(id) || id <= 0) throw Error('Reference has no media')
      const {data:blob} = await assetsApi.download(id)
      if (!(blob instanceof Blob)) throw Error('Reference media is not a file')
      sourceAssetId = id
      if (!media.some(item=>item.id===id)) media.push({id,name:'Original reference footage',kind:'video',blob})
     } catch { failures.push('Original reference footage is unavailable') }
     if (!disposed) target?.postMessage({type:'sg-v3-analysis-result',scenes,blueprint:{...blueprint,scenes,sourceAssetId},media,importWarnings:failures},window.location.origin)
    } catch(error) {
     if (!disposed) target?.postMessage({type:'sg-v3-analysis-result',error:true,message:error instanceof Error?error.message:'Unable to load reconstruction handoff'},window.location.origin)
    }
    return
   }
   if(event.data?.type !== 'sg-v3-import-assets') return
   try {
    const review = JSON.parse(sessionStorage.getItem(scopedSessionKey('sg-reconstructor-asset-finder-v1')) || '{}')
    const selections = Array.isArray(review.selected) ? review.selected : []
    const assets = []
    for (const item of selections.slice(0, 30)) {
     if (!Number.isSafeInteger(item.assetId) || item.assetId <= 0) continue
     try {
      const response = await assetsApi.download(item.assetId)
      assets.push({ id: item.assetId, name: String(item.title || 'Asset'), scene: item.scene, kind: item.type === 'images' ? 'image' : item.type === 'videos' ? 'video' : 'audio', blob: response.data })
     } catch { /* inaccessible assets remain unimported */ }
    }
    if (!disposed) target?.postMessage({type:'sg-v3-assets-result',assets,requested:selections.length},window.location.origin)
   } catch { if (!disposed) target?.postMessage({type:'sg-v3-assets-result',assets:[],requested:0,error:true},window.location.origin) }
  }
  window.addEventListener('message',receive)
  openManaged.current?.()
  return () => { disposed = true; departureCheck.current=null; cancelScheduled(); queueDesignSave.current=null; activeRender.current?.abort(); openManaged.current=null; window.removeEventListener('beforeunload',preventLoss); window.removeEventListener('message',receive) }
 },[managedReelId,onManagedReel])
 const openExistingControl=(id:string)=>{
  if(activeRender.current){setHandoffNotice('Wait for the current Reel export to finish.');return}
  const control=frame.current?.contentDocument?.getElementById(id)
  if(!control){setHandoffNotice('The Reel editor is still opening. Try again in a moment.');return}
  setHandoffNotice('');setJourneyStage(id==='sg-native-scenes'?'plan':'media');control.click()
 }
 return <div>
  <div className="flex justify-end items-center gap-2 px-3 py-1 border-b bg-background"><VisualJourney title={managedReelId!=null?'Reel Creator':'Video Editor'} previewFor={(v,i)=>{const d=editDesign??sceneDesign;if(i<=2)return summaryVisual(i===0?'live':'projected',sceneMeta?.brief.topic,[sceneMeta?.brief.platform,sceneMeta?.brand?.name]);if(d)return artVisual(i===3||i===4&&bridge?'live':'projected',i===4?previewDesign??d:d,i===3?'Current scene graphics':i===4?'Scene graphics preview':'Expected graphics · not rendered',undefined,undefined,true);return undefined}} steps={videoJourney} active={bridge?'review':editDesign?'edit':journeyStage} completed={managedReelId!=null?['brief']:[]}/></div>
   {managedReelId!=null&&<div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b text-sm bg-background text-foreground"><button type="button" disabled={!sceneMeta} className="rounded bg-primary text-primary-foreground px-3 py-1.5 disabled:opacity-40" onClick={()=>openExistingControl('sg-native-scenes')}>Open Intelligent Reel Director</button><button type="button" disabled={!sceneMeta} className="rounded border px-3 py-1.5 disabled:opacity-40" onClick={()=>openExistingControl('upload')}>Upload generated footage</button><span>Plan → transfer prompt → generate externally → upload → review/export</span>{handoffNotice&&<span role="status">{handoffNotice}</span>}</div>}
  {editDesign&&sceneMeta&&<ReelSceneEditor doc={editDesign} meta={sceneMeta} styles={styleFamilies} onApply={doc=>{setDesign(doc);queueDesignSave.current?.()}} onClose={()=>setEditDesign(null)}/>}
  <VirtualAssetPicker onMedia={async asset => {
   const { data: file } = await assetsApi.download(asset.id)
   frame.current?.contentWindow?.postMessage({
    type: 'sg-v3-upload-result', asset: { id: asset.id, name: asset.original_filename, kind: asset.file_type }, file,
   }, window.location.origin)
  }} />
  {bridge&&transport&&frame.current?.contentDocument?.body&&createPortal(<UniversalLivePreview video={transport} onClose={()=>{changeAdaptation(null);setTransport(null);setBridge(null);bridge.close()}}/>,frame.current.contentDocument.body)}
  <iframe ref={frame} onLoad={()=>openManaged.current?.()} title="Video Studio V3" allowFullScreen allow="camera; microphone; display-capture" srcDoc={extendedEditorHtml} style={{border:0,width:'100%',height:managedReelId!=null?'calc(var(--sg-content-height, 100dvh) - 174px)':'calc(var(--sg-content-height, 100dvh) - 82px)',display:'block'}} />
 </div>
}

