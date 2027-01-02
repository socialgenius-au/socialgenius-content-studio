import {positioningText} from '../../lib/creative/masterPositioning'
import VisualJourney from './VisualJourney'
import {journeyStep} from './visualJourneyModel'
import {summaryVisual,artVisual} from './/visualJourneyPreview'
import { useEffect, useMemo, useRef, useState } from 'react'
import { activeWorkspace } from '../../api/saasContext'
import { useAuth } from '../../contexts/AuthContext'
import { assetsApi, brandKitsApi, carouselsApi, generateApi, uploadApi } from '../../api/client'
import { stripMediaToken, withMediaToken } from '../../api/mediaAccess'
import { createHttpBrandKitStore, type BrandKitStore } from '../../lib/carousel/assetsStore'
import { createHttpCarouselServer, type CarouselServer, type ServerCarousel } from '../../lib/carousel/serverStore'
import { kitTokens, loadKitFonts, readableOn, type BrandKit, type BrandKitSummary } from '../../lib/carousel/brandKit'
import { BrandTokensContext } from '../../lib/carousel/brandContext'
import { themeById } from '../../lib/carousel/layouts'
import { downloadBytes } from '../../lib/carousel/browserBackend'
import { buildZip, type ZipEntry } from '../../lib/carousel/zip'
import { svgFileToPng } from '../../lib/carousel/importersBrowser'
import { validateImportFile } from '../../lib/carousel/importers'
import { analysePixels, compositionQuality } from '../../lib/carousel/composition'
import { customFormat, resizeDocument } from '../../lib/carousel/formats'
import { validatePostDocument, type PostElement, type ImageSource, type PostDocument, type PostPage } from '../../lib/postDocument'
import { readStrategy, STRATEGY_ID, type StrategyData } from '../../pages/post-creator-v2/strategyRoom'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import { storedUrlFor } from '../../pages/carousel-creator/components/ImagePicker'
import { FIELDS, blankCreativeBrief, brandBrief, briefText, publicBrandSummary, generateExternalPrompt, selectedFormat, topicsFor, nativeImportPage, buildExternalDocument, suggestLogoPlacement, parseCreativeLayout, externalAlternatives, persistExternalMaster, requestCreativeSuggestions, type CreativeBrief, type CreativeTarget, type PromptMode, type StaticAnalysis, type ImportPage, type LayoutText } from '../../lib/creative/externalCreative'
import type { Asset } from '../../types'
import UniversalLivePreview from './UniversalLivePreview'
import StaticMaskRefiner from './StaticMaskRefiner'
import MetaImagePanel from './MetaImagePanel'
import './ExternalCreativeWorkflow.css'
import { approvedBriefLayouts, blockingCompositionIssues, canvasWhite, compareArtworkUrls, cropForeground, hexOrWhite, nativeBackground, nativeBackgroundPhoto, recomposeSeparated, recommendedText, reviewedTextLayouts, type ArtworkMatch, type BackgroundChoice, type RasterPlacement, type SeparatedLayer } from '../../lib/creative/staticLayerTools'
import { contrastRatio } from '../../lib/carousel/brandKit'
import { updateElement, type ElementPatch } from '../../lib/carousel/ops'
import { buildStructuredPage } from '../../lib/creative/structuredPackage'
import { revealCanvasPaint } from '../../lib/carousel/importedBackdrop'
import { readStructuredArchive } from '../../lib/creative/structuredArchive'

const enc = new TextEncoder()
const input='w-full rounded border border-border bg-background p-2 text-sm'
const btn='sg-external-action rounded border border-border px-3 py-2 text-sm font-medium'
const primary='sg-external-action sg-external-primary rounded border px-4 py-2 text-sm font-semibold'
const label='grid gap-1 text-sm font-medium'
const box='rounded-xl border border-border bg-card p-4 space-y-3'
const MAX_BYTES=20*1024*1024
const MAX_BATCH=8
type LocalImage={file:File;url:string;width:number;height:number;svgWarnings?:string[]}
type Item=LocalImage & {slot?:string;provider?:'meta';id:string;selected:boolean;mode:'quick'|'intelligent';analysis?:StaticAnalysis;chosen:number[];texts:Record<number,string>;clean?:LocalImage;foreground:boolean;background:string;json:string;logo?:ImportPage['logo'];restored?:LocalImage;candidate?:LocalImage;pairMatch?:ArtworkMatch;pairChoice?:'match'|'recompose';allowComplex:boolean;merge:boolean;useBrief:boolean;split:boolean;maskReviewed:boolean;method:'auto'|'flat'|'complex';tolerance:number;raster:RasterPlacement;bgKind:BackgroundChoice['kind'];bgSecond:string;bgOpacity:number;bgPhoto?:LocalImage;logoConfirmed:boolean;contrast:boolean}
type Review={slotIds?:string[];doc:PostDocument; files:Map<string,File>; variants:{name:string;page:PostPage}[][]; selected:number[];originalUrls:string[];packageWarnings?:string[];packageAssets?:{name:string;url:string}[]}
export type ExternalCreativeSeed={kitId:number;brief:Partial<CreativeBrief>;logoAssetId?:number|null;caption?:string}
export type ExternalCreativeDestination={format:PostDocument['format'];slots:{id:string;label:string;brief:Partial<CreativeBrief>}[];defaultSlot?:string;onApply:(doc:PostDocument,slotIds:string[])=>Promise<ServerCarousel>}
type Props={destination?:ExternalCreativeDestination;target:CreativeTarget;initial?:ExternalCreativeSeed;server?:CarouselServer;brandStore?:BrandKitStore;onCreated?:(c:ServerCarousel)=>void;onClose?:()=>void}
function errorText(e:unknown){const d=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;return typeof d==='string'?d:e instanceof Error?e.message:'Operation failed. Please retry.'}
const localSource=(url:string):ImageSource=>({kind:'asset',url})
async function loadLocal(file:File, makeUrl:(b:Blob)=>string):Promise<LocalImage>{
 let svgWarnings:string[]|undefined
 if(file.type==='image/svg+xml'||/\.svg$/i.test(file.name)){
  const validation=validateImportFile(file);if(validation.error)throw Error(validation.error)
  const converted=await svgFileToPng(file);file=converted.file;svgWarnings=converted.warnings
 }
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>MAX_BYTES)throw Error('Choose a PNG, JPEG or WebP under 20 MB. SVG is converted using the existing raster import.')
 const url=makeUrl(file),img=new Image()
 img.src=url;await img.decode()
 if(img.naturalWidth*img.naturalHeight>8_000_000||Math.min(img.naturalWidth,img.naturalHeight)<32||Math.max(img.naturalWidth,img.naturalHeight)/Math.min(img.naturalWidth,img.naturalHeight)>10)throw Error('Images must have sides of at least 32 px, at most 8 megapixels, and a practical aspect ratio.')
 return {file,url,width:img.naturalWidth,height:img.naturalHeight,svgWarnings}
}
function formatOf(img:LocalImage){
 const scale=Math.min(4096/Math.max(img.width,img.height),Math.max(1,100/Math.min(img.width,img.height))),w=Math.round(img.width*scale),h=Math.round(img.height*scale)
 return customFormat(Math.max(100,w),Math.max(100,h))
}
async function localDetail(image:LocalImage,foreground:boolean,background:string){
 const img=new Image();img.src=image.url;await img.decode()
 const canvas=document.createElement('canvas');canvas.width=120;canvas.height=Math.max(36,Math.round(120*image.height/image.width))
 const ctx=canvas.getContext('2d');if(!ctx)return []
 ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,canvas.height)
 const rect=foreground?{x:.1,y:.25,w:.8,h:.6}:{x:0,y:0,w:1,h:1}
 const s=Math.min(rect.w*canvas.width/img.naturalWidth,rect.h*canvas.height/img.naturalHeight)
 const w=img.naturalWidth*s,h=img.naturalHeight*s
 ctx.drawImage(img,rect.x*canvas.width+(rect.w*canvas.width-w)/2,rect.y*canvas.height+(rect.h*canvas.height-h)/2,w,h)
 return analysePixels(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)
}
async function logoInk(assetId:number,makeUrl:(b:Blob)=>string):Promise<number|undefined>{
 try{const {data}=await assetsApi.download(assetId);const url=makeUrl(data);try{const img=new Image();img.src=url;await img.decode()
  const c=document.createElement('canvas');c.width=40;c.height=40;const ctx=c.getContext('2d');if(!ctx)return
  ctx.drawImage(img,0,0,40,40);const p=ctx.getImageData(0,0,40,40).data;let total=0,n=0
  for(let i=0;i<p.length;i+=4)if(p[i+3]>180){const f=(v:number)=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};total+=.2126*f(p[i])+.7152*f(p[i+1])+.0722*f(p[i+2]);n++}
  return n?total/n:undefined
 }finally{URL.revokeObjectURL(url)}}catch{return undefined}
}
const coreFields=new Set(['topic','objective','audience','message','headline','copy','cta','platform'])
export default function ExternalCreativeWorkflow(props:Props){
 const {user}=useAuth()
 // Mount a wholly new session on account change. No cross-account client-side draft.
 if(!user)return null
 return <CreativeSession key={user.id+':'+props.target} {...props} owner={user.id}/>
}
function CreativeSession({target,initial,server:serverProp,brandStore:storeProp,onCreated,onClose,destination,owner}:Props&{owner:number}){
 const server=useMemo(()=>serverProp??createHttpCarouselServer(carouselsApi),[serverProp])
 const brandStore=useMemo(()=>storeProp??createHttpBrandKitStore(brandKitsApi),[storeProp])
 const [kits,setKits]=useState<BrandKitSummary[]>([]),[kit,setKit]=useState<BrandKit|null>(null),[kitId,setKitId]=useState('')
 const [strategy,setStrategy]=useState<StrategyData|null>(null),[strategyNotice,setStrategyNotice]=useState('')
 const [entryId,setEntryId]=useState(''),[pathway,setPathway]=useState<'direct'|'calendar'|'reference'>('direct')
 const [brief,setBrief]=useState(()=>blankCreativeBrief(target))
 const [mode,setMode]=useState<PromptMode>('complete'),[prompt,setPrompt]=useState(''),[share,setShare]=useState(false)
 const [assetIds,setAssetIds]=useState<number[]>([]),[suggestion,setSuggestion]=useState(''),[quota,setQuota]=useState('')
 const [packageJson,setPackageJson]=useState(''),[packageSvg,setPackageSvg]=useState(''),[packageFiles,setPackageFiles]=useState<File[]>([]),[packagePhoto,setPackagePhoto]=useState(false)
 const [packageName,setPackageName]=useState('')
 const [items,setItems]=useState<Item[]>([]),[review,setReview]=useState<Review|null>(null),[livePreview,setLivePreview]=useState<PostDocument|null>(null)
 const [aiOptions,setAiOptions]=useState<{label:string;text:string;reason:string}[]>([])
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[rights,setRights]=useState(false),[approved,setApproved]=useState(false)
 const [activeAction,setActiveAction]=useState(''),[actionErrors,setActionErrors]=useState<Record<string,string>>({}),[maskItem,setMaskItem]=useState(''),[previewPage,setPreviewPage]=useState(0),[previewElement,setPreviewElement]=useState('')
 const actionError=(key:string)=>actionErrors[key]?<p role="alert" className="text-sm text-destructive">{actionErrors[key]}</p>:null
 const [created,setCreated]=useState<ServerCarousel|null>(null),[pending,setPending]=useState<PostDocument|null>(null)
 const reviewUrls=useRef(new Set<string>()),urls=useRef(new Set<string>()),uploaded=useRef(new Map<File,ImageSource>()),alive=useRef(true),lock=useRef(false),kitRequest=useRef(0)
 const {user}=useAuth(),ownerNow=useRef(user?.id);ownerNow.current=user?.id
 const workspace=useRef(activeWorkspace())
 const checkOwner=()=>{if(!alive.current||ownerNow.current!==owner||workspace.current!==activeWorkspace())throw Error('Account or workflow changed. No further actions were performed.')}
 const makeUrl=(blob:Blob)=>{checkOwner();const url=URL.createObjectURL(blob);urls.current.add(url);return url}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;for(const u of urls.current)URL.revokeObjectURL(u);urls.current.clear()}},[])
 useEffect(()=>{let active=true
  brandStore.list().then(v=>{if(active)setKits(v)}).catch(e=>{if(active)setNotice(errorText(e))})
  server.get(STRATEGY_ID).then(r=>{if(active)setStrategy(readStrategy(r))}).catch(e=>{if(active)setStrategyNotice((e as {kind?:string}).kind==='not_found'?'No approved Strategy Room record yet. Direct briefs remain available.':'Strategy unavailable. Direct briefs remain available.')})
  return()=>{active=false}
 },[brandStore,server])
 const topics=useMemo(()=>kit?topicsFor(strategy,kit.id,target):[],[kit,strategy,target])
 const entry=topics.find(e=>e.id===entryId)
 const brandTokens=useMemo(()=>kit?kitTokens(kit.kit,themeById('forest')):undefined,[kit])
 useEffect(()=>{
  if(!kit||!strategy||pathway!=='direct'||entryId||initial)return
  const version=strategy.versions.filter(v=>v.brandKitId===kit.id).slice(-1)[0]
  if(version)setBrief(old=>{const enriched=brandBrief(target,kit,version,undefined,strategy);return {...old,masterPositioning:enriched.masterPositioning,...Object.fromEntries(FIELDS.flatMap(([k])=>!old[k].trim()&&enriched[k]?[ [k,enriched[k]] ]:[]))}})
 },[kit,strategy,pathway,entryId,target])
 const resetReview=()=>{for(const u of reviewUrls.current){URL.revokeObjectURL(u);urls.current.delete(u)}reviewUrls.current.clear();setReview(null);setApproved(false);setPending(null);setCreated(null);setPreviewPage(0);setPreviewElement('');setActionErrors(e=>({...e,review:'',save:''}))}
 const updateBrief=(patch:Partial<CreativeBrief>)=>{setBrief(b=>({...b,...patch}));setPrompt('');setShare(false);resetReview()}
 const changeKit=async(id:string,seed?:ExternalCreativeSeed)=>{
  const request=++kitRequest.current
  for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();uploaded.current.clear();setLivePreview(null)
  setKitId(id);setKit(null);setEntryId('');setPathway('direct');setAssetIds([]);setItems([]);setPackageFiles([]);setPackageName('');setPackageJson('');setPackageSvg('');setPackagePhoto(false);setRights(false);setPrompt('');setShare(false);setSuggestion('');setAiOptions([]);setBrief(blankCreativeBrief(target));resetReview()
  if(!id)return
  try{const loaded=await brandStore.get(Number(id));checkOwner();if(request!==kitRequest.current)return
   const version=strategy?.versions.filter(v=>v.brandKitId===loaded.id).slice(-1)[0]
   setKit(loaded);setAssetIds(seed?seed.logoAssetId&&loaded.kit.logos.some(l=>l.asset_id===seed.logoAssetId)?[seed.logoAssetId]:[]:loaded.kit.logos[0]?[loaded.kit.logos[0].asset_id]:[]);setBrief({...brandBrief(target,loaded,version,undefined,strategy),...seed?.brief,masterPositioning:positioningText(strategy,loaded.id),target});void loadKitFonts(loaded.kit,withMediaToken)
  }catch(e){if(alive.current&&request===kitRequest.current)setNotice(errorText(e))}
 }
 // A wizard seed is used once (the owner-keyed session remounts on account changes).
 const initialLoaded=useRef(false)
 useEffect(()=>{if(initial&&!initialLoaded.current){initialLoaded.current=true;void changeKit(String(initial.kitId),initial)}},[initial])
 const chooseTopic=(id:string)=>{
  if(!kit)return
  const topic=topics.find(t=>t.id===id),v=strategy?.versions.find(s=>s.version===topic?.version)??strategy?.versions.filter(s=>s.brandKitId===kit.id).slice(-1)[0]
  setEntryId(id);setAssetIds(kit.kit.logos[0]?[kit.kit.logos[0].asset_id]:[]);setBrief(brandBrief(target,kit,v,topic,strategy));setPrompt('');setShare(false);resetReview()
 }
 const run=async(fn:()=>Promise<void>,key='general')=>{if(lock.current)return;lock.current=true;setBusy(true);setActiveAction(key);setActionErrors(old=>({...old,[key]:''}));setNotice('');try{checkOwner();await fn();checkOwner()}catch(e){if(alive.current){let message=errorText(e);const detail=(e as {response?:{data?:unknown}})?.response?.data;if(detail instanceof Blob){try{message=JSON.parse(await detail.text()).detail||message}catch{/* preserve error */}}setActionErrors(old=>({...old,[key]:message}));if(key==='general')setNotice(message)}}finally{lock.current=false;if(alive.current){setBusy(false);setActiveAction('')}}}
 const actionLabel=(key:string,label:string,working:string)=>activeAction===key?working:label
 const approvedStrategy=kit?(entry?strategy?.versions.find(v=>v.version===entry.version&&v.brandKitId===kit.id):strategy?.versions.filter(v=>v.brandKitId===kit.id).slice(-1)[0]):undefined
 const referenceAssets=approvedStrategy?.references.flatMap(r=>r.assetId&&Number.isSafeInteger(r.assetId)?[{id:r.id,label:'Strategy reference · '+r.name,asset_id:r.assetId,url:r.url}]:[])??[]
 const assets=kit?[...kit.kit.logos,...kit.kit.assets,...referenceAssets].filter((a,i,all)=>all.findIndex(v=>v.asset_id===a.asset_id)===i):[]
 const selectedAssets=assets.filter(a=>assetIds.includes(a.asset_id))
 const downloadAsset=async(id:number,label:string)=>{
  if(!assets.some(a=>a.asset_id===id))throw Error('This asset is not linked to the selected kit or approved strategy.')
  const {data}=await assetsApi.download(id);checkOwner();const blob=data as Blob
  if(!blob.type.startsWith('image/')||blob.size>MAX_BYTES)throw Error('Brand asset must be an image under 20 MB.')
  const extension=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/svg+xml':'svg','image/gif':'gif'} as Record<string,string>)[blob.type.split(';')[0]]
  if(!extension)throw Error('Unsupported brand image type.')
  return {name:label.replace(/[^a-z0-9_-]/gi,'-').slice(0,60)+'.'+extension,data:new Uint8Array(await blob.arrayBuffer()),mime:blob.type}
 }
 const loadMetaReferences=async()=>{
  const refs:string[]=[]
  for(const a of selectedAssets){
   const downloaded=await downloadAsset(a.asset_id,a.label)
   let f=new File([new Uint8Array(downloaded.data)],downloaded.name,{type:downloaded.mime})
   if(f.type==='image/svg+xml')f=(await svgFileToPng(f)).file
   if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>8*1024*1024)throw Error('Meta references must be PNG, JPEG or WebP under 8 MB (SVG is converted).')
   const data=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('Unable to read reference.'));r.readAsDataURL(f)})
   checkOwner();refs.push(data)
  }
  return refs
 }
 const pack=async(includePrompt:boolean)=>{
  if(!kit||!share||(includePrompt&&!prompt.trim()))throw Error('Review the external sharing approval and prompt first.')
  const entries:ZipEntry[]=includePrompt?[{name:'creative-brief.txt',data:enc.encode(briefText(brief))},{name:'meta-ai-prompt.txt',data:enc.encode(prompt)},{name:'brand-identity.txt',data:enc.encode(publicBrandSummary(kit))}]:[]
  let total=entries.reduce((a,b)=>a+b.data.length,0)
  for(const [i,a] of selectedAssets.entries()){
   const file=await downloadAsset(a.asset_id,'asset-'+(i+1)+'-'+a.label);total+=file.data.length
   if(total>40*1024*1024)throw Error('Pack exceeds 40 MB. Select fewer brand assets.')
   entries.push(file)
  }
  if(!entries.length)throw Error('Select brand assets first.')
  checkOwner();downloadBytes(includePrompt?'SG-Creative-Generation-Pack.zip':'SG-Selected-Brand-Assets.zip','application/zip',buildZip(entries));setNotice('Download prepared.')
 }
 const changeItem=(id:string,patch:Partial<Item>)=>{setItems(old=>old.map(i=>i.id===id?{...i,...patch}:i));resetReview()}
 const invalidateLayers=(id:string,patch:Partial<Item>)=>{changeItem(id,{restored:undefined,candidate:undefined,foreground:false,maskReviewed:false,...patch});setMaskItem('')}
 const preparedFile=async(blob:Blob,name:string)=>loadLocal(new File([blob],name,{type:'image/png'}),makeUrl)
 const uploadLocal=async(files:File[],provider?:'meta')=>{
  if(!kit)throw Error('Select a Brand Kit first.')
  if(files.length+items.length>MAX_BATCH||[...items.map(i=>i.file),...files].reduce((n,f)=>n+f.size,0)>60*1024*1024)throw Error('Choose at most eight images and 60 MB total per batch.')
  const added:Item[]=[]
  for(const file of files){const img=await loadLocal(file,makeUrl);added.push({...img,slot:destination?.slots.filter(s=>!items.some(i=>i.slot===s.id)&&!added.some(i=>i.slot===s.id)).sort((a,b)=>Number(b.id===destination.defaultSlot)-Number(a.id===destination.defaultSlot))[0]?.id,provider,id:crypto.randomUUID(),selected:target==='carousel'||(!items.length&&!added.length),mode:'quick',chosen:[],texts:{},foreground:false,background:kit.kit.colors.background||canvasWhite,json:'',allowComplex:false,merge:true,useBrief:false,split:false,maskReviewed:false,method:'auto',tolerance:24,raster:'extend',bgKind:'solid',bgSecond:kit.kit.colors.secondary||canvasWhite,bgOpacity:1,logoConfirmed:false,contrast:true})}
  setItems(v=>[...v,...added]);resetReview();setRights(false);setNotice('Images loaded locally. Only chosen, approved artwork will be uploaded.')
 }
 const doAnalysis=async(item:Item)=>{
  const {data}=await assetsApi.analyseStaticCreative(item.file);checkOwner()
  const a=data as StaticAnalysis
  if(!Array.isArray(a.lines)||a.width!==item.width||a.height!==item.height)throw Error('Could not align OCR results with the original image.')
  invalidateLayers(item.id,{analysis:a,chosen:a.lines.map((l,i)=>recommendedText(l)?i:-1).filter(i=>i>=0),texts:{},pairChoice:undefined})
  setNotice(a.lines.length?'Review suggested copy, deselect product markings and false detections.':'No text detected. Background-only reconstruction, paired artwork and Quick Import remain available.')
 }
 const loadPair=async(item:Item,file:File)=>{
  const clean=await loadLocal(file,makeUrl),pairMatch=await compareArtworkUrls(item,clean,item.analysis?.lines.map(l=>l.patch)??[])
  checkOwner();invalidateLayers(item.id,{clean,pairMatch,pairChoice:undefined,json:''})
 }
 const prepare=async(item:Item,separate:boolean)=>{
  if(item.clean&&!item.pairChoice)throw Error('Compare the pair and choose matching artwork or recomposition first.')
  const base=item.clean??item
  let restored:LocalImage=item.restored??base
  if(!item.clean&&item.chosen.length&&!item.restored){
   const regions=item.chosen.map(i=>{const l=item.analysis?.lines[i];if(!l)throw Error('Analyse and review text first.');return {...l.patch,color:l.color}})
   const {data}=await assetsApi.prepareStaticLayers(item.file,{regions,allowComplex:item.allowComplex,separate:false});checkOwner()
   restored=await preparedFile(data,'reviewed-text-free.png')
  }
  changeItem(item.id,{restored,candidate:undefined,foreground:false,maskReviewed:false})
  if(separate){
   const {data}=await assetsApi.prepareStaticLayers(restored.file,{regions:[],separate:true,method:item.method,tolerance:item.tolerance});checkOwner()
   const candidate=await preparedFile(data,'reviewed-alpha.png')
   changeItem(item.id,{restored,candidate,foreground:false,maskReviewed:false})
  }
 }
 const preview=async()=>{
  if(!kit)throw Error('Select a Brand Kit.')
  if(pathway==='calendar'&&!entry)throw Error('Select an approved Calendar topic.')
  const chosen=items.filter(i=>i.selected)
  if(!chosen.length||target!=='carousel'&&chosen.length!==1)throw Error('Select the artwork to import.')
  if(destination&&(chosen.some(i=>!destination.slots.some(s=>s.id===i.slot))||new Set(chosen.map(i=>i.slot)).size!==chosen.length))throw Error('Assign every selected creative to a unique slide.')
  for(const u of reviewUrls.current){URL.revokeObjectURL(u);urls.current.delete(u)}reviewUrls.current.clear();setReview(null);setApproved(false)
  const temporaryUrl=(blob:Blob)=>{const u=makeUrl(blob);reviewUrls.current.add(u);return u}
  const files=new Map<string,File>(),pages:PostPage[]=[],variants:Review['variants']=[],format=destination?.format??selectedFormat(brief)
  for(const item of chosen){
   const itemBrief={...brief,...destination?.slots.find(s=>s.id===item.slot)?.brief}
   files.set(item.url,item.file)
   let art:LocalImage|undefined,texts:LayoutText[]=[],separated:SeparatedLayer[]|undefined
   const originalFormat=formatOf(item),pairMismatch=item.clean&&item.pairChoice==='recompose'
   const isIntelligent=item.mode==='intelligent'
   if(item.logo&&!item.logoConfirmed)throw Error(item.file.name+': confirm the original contains no duplicate logo or additional branding is intentional.')
   if(isIntelligent){
    if(item.clean&&!item.pairChoice)throw Error(item.file.name+': review matching artwork or choose recomposition.')
    if(item.chosen.length&&!item.clean&&!item.restored)throw Error(item.file.name+': prepare the selected text removal, then review the resulting artwork.')
    if(item.json.trim()&&!item.clean)throw Error(item.file.name+': JSON requires separately supplied artwork.')
    if(item.json.trim())texts=parseCreativeLayout(item.json,originalFormat)
    else if(item.useBrief){
     if(!item.clean&&item.chosen.length===0)throw Error('Use approved brief copy with reviewed text-free artwork or selected text removal first, to avoid duplicate copy.')
     texts=approvedBriefLayouts(itemBrief,originalFormat,kit.kit.font_roles,kit.kit.colors.text||readableOn(item.background))
    }else texts=reviewedTextLayouts(item.analysis?.lines??[],item.chosen,item.texts,originalFormat,itemBrief,kit.kit.font_roles,item.merge)
    if(item.candidate&&item.maskReviewed){
     const cropped=await cropForeground(item.candidate.url,item.split)
     separated=cropped.map((layer,index)=>{
      if(layer.blob.size>MAX_BYTES)throw Error('Prepared foreground exceeds 20 MB.')
      const file=new File([layer.blob],'foreground-'+(index+1)+'.png',{type:'image/png'}),url=temporaryUrl(file);files.set(url,file)
      return {source:localSource(url),rect:layer.rect,name:cropped.length>1?'Separated foreground region '+(index+1):'Separated foreground (reviewed group)'}
     })
    }else if(item.candidate&&!item.maskReviewed)throw Error(item.file.name+': inspect and approve the alpha candidate, refine it or discard it.')
    else art=item.restored?.url===item.url?item.clean:item.restored??item.clean
    if(art)files.set(art.url,art.file)
   }
   const independent=!!separated?.length
   // A mismatched clean pair is deliberately treated as independent artwork,
   // not placed behind OCR positions under an inaccurate "exact match" claim.
   if(pairMismatch&&!independent&&art){
    separated=[{source:localSource(art.url),rect:{x:0,y:0,width:1,height:1},name:'Independent text-free artwork (opaque)'}]
    art=undefined
   }
   const artworkFormat=pairMismatch&&item.clean?formatOf(item.clean):originalFormat
   const bgChoice:BackgroundChoice={kind:item.bgKind,color:item.background,second:item.bgSecond,opacity:item.bgOpacity,image:item.bgPhoto?localSource(item.bgPhoto.url):undefined}
   if(independent&&item.bgKind==='image'&&!item.bgPhoto)throw Error(item.file.name+': select a replacement background image.')
   if(item.bgPhoto&&item.bgKind==='image'&&independent)files.set(item.bgPhoto.url,item.bgPhoto.file)
   if(independent&&item.contrast&&item.bgKind==='solid')texts=texts.map(t=>contrastRatio(t.color,item.background)<4.5?{...t,color:readableOn(item.background)}:t)
   let logo=item.logo
   if(logo?.position==='auto'){
    const samples=await localDetail(item.candidate??art??item,false,item.background)
    const ink=await logoInk(logo.assetId,makeUrl);checkOwner()
    logo={...logo,rect:suggestLogoPlacement(originalFormat,texts,samples,ink,false)}
   }
   texts=texts.map(t=>({...t,role:brief.cta.trim()&&t.text.trim()===brief.cta.trim()?'primary_cta':brief.headline.trim()&&t.text.trim()===brief.headline.trim()?'primary_headline':t.role}))
   const source:ImportPage={original:localSource(item.url),artwork:art?localSource(art.url):undefined,texts,name:item.file.name,separated,foreground:independent,background:item.raster==='fit'?canvasWhite:item.background,nativeBackground:independent?nativeBackground(bgChoice):undefined,backgroundLayer:independent?nativeBackgroundPhoto(bgChoice):undefined,logo}
   // Crop is explicit and only available for opaque raster without native text.
   if(item.raster==='crop'&&!separated?.length&&texts.length)throw Error(item.file.name+': crop would misalign native text. Choose whole-image fit / extension or separate the foreground.')
   if(item.raster==='crop'&&!separated?.length&&!texts.length)source.rasterFit='cover'
   const page=nativeImportPage(artworkFormat,source,kit)
   const temporary=buildExternalDocument(brief,kit,[page],undefined,undefined,format)
   const differentRatio=Math.abs(artworkFormat.width/artworkFormat.height-format.width/format.height)>.025
   let fitted=source.rasterFit==='cover'?page:resizeDocument({...temporary,format:artworkFormat},format,'fit').pages[0]
   // Native backgrounds (including an independently opaque/transparent image)
   // fill the target canvas, never the shrunk source rectangle.
   if(independent)fitted={...fitted,elements:fitted.elements.map(e=>e.name==='Independent background photograph'?{...e,x:0,y:0,width:1,height:1}:e)}
   const allocations=separated?.length&&(differentRatio||pairMismatch||texts.length)?recomposeSeparated(fitted,format):[]
   if(pairMismatch&&texts.length&&!allocations.length)throw Error(item.file.name+': the mismatched pair cannot be safely recomposed with these elements. Refine one grouped foreground, shorten reviewed copy or use matching artwork.')
   // Prefer a real proportional allocation when the target ratio differs;
   // retain a reviewed preserve-layout alternative for optional comparison.
   const best=(differentRatio||pairMismatch)&&allocations.length?allocations[0]:{name:independent?(differentRatio?'No safe reflow · proportional fit':'Preserve reviewed layout'):source.rasterFit==='cover'?'Reviewed crop':art?'Reviewed reconstruction':'Flattened original · whole image',page:fitted}
   const choices=[best]
   if(separated?.length&&texts.length){
    const one=buildExternalDocument(brief,kit,[best.page],undefined,undefined,format)
    for(const alt of [...allocations,...externalAlternatives(one,kit,brief.brandMode)]){
     if(choices.length>=4)break
     const safeForeground=alt.page.elements.filter(e=>e.visible&&e.type==='image'&&(e.name.startsWith('Separated foreground')||e.name.startsWith('Independent text-free artwork'))).every(e=>e.type==='image'&&e.fit==='contain'&&!e.mask&&e.composition?.mode!=='background')
     const nativeArtworkCount=best.page.elements.filter(e=>e.visible&&e.type==='image'&&e.role!=='brand_logo'&&e.composition?.mode!=='background').length
     const altArtworkCount=alt.page.elements.filter(e=>e.visible&&e.type==='image'&&e.role!=='brand_logo'&&e.composition?.mode!=='background').length
     if(safeForeground&&nativeArtworkCount===altArtworkCount&&!choices.some(c=>JSON.stringify(c.page)===JSON.stringify(alt.page))&&!blockingCompositionIssues(alt.page,format).length)choices.push(alt)
    }
   }
   if(differentRatio&&independent&&choices.length<4&&!pairMismatch&&!choices.some(c=>JSON.stringify(c.page)===JSON.stringify(fitted)))choices.push({name:'Preserve original layout (fit)',page:fitted})
   pages.push(best.page);variants.push(choices)
  }
  const importedDoc=buildExternalDocument(brief,kit,pages,entry,chosen.every(i=>i.provider==='meta')?'Meta Muse Image API':chosen.some(i=>i.provider==='meta')?'Mixed Meta and manual external creative':'manual external creative',destination?.format)
  const doc=initial?.caption?{...importedDoc,context:{...importedDoc.context,message:{...importedDoc.context.message,socialCaption:initial.caption}}}:importedDoc
 const errors=validatePostDocument(doc)
  if(!errors.ok)throw Error(errors.errors.slice(0,3).join('; '))
  setApproved(false);setPending(null);setPreviewPage(0);setPreviewElement('');setReview({doc,files,variants,selected:pages.map(()=>0),originalUrls:chosen.map(i=>i.url),slotIds:destination?chosen.map(i=>i.slot!):undefined})
  setNotice('Review and try the editable layers below. Only the selected master will be saved. Raster interiors are not independently editable.')
 }
 const importArchive=async(file:File)=>{
  if(!kit||target!=='post')throw Error('Select a Brand Kit first.')
  if(!/\.zip$/i.test(file.name)||file.size>60*1024*1024)throw Error('Choose an editable creative ZIP under 60 MB.')
  const archive=await readStructuredArchive(new Uint8Array(await file.arrayBuffer()));checkOwner()
  const nextFiles=archive.assets.map(a=>new File([a.data],a.name,{type:a.mime}))
  // Validate schema/filenames before altering the brief or replacing a previous import.
  const dummySources=new Map(nextFiles.map(f=>[f.name,localSource('blob:archive-validation/'+f.name)]))
  await buildStructuredPage({json:archive.json,svg:archive.svg,format:selectedFormat({...brief,format:archive.format}),assets:dummySources,includePhotoBackground:archive.photo,rasterPath:async p=>localSource('blob:archive-validation/'+p.id)})
  checkOwner()
  resetReview();setRights(false);setPackageName(file.name);setPackageFiles(nextFiles);setPackageJson(archive.json);setPackageSvg(archive.svg);setPackagePhoto(archive.photo)
  if(archive.format!==brief.format)updateBrief({format:archive.format})
  setNotice('ZIP ready: '+nextFiles.length+' image assets, '+archive.format.replace('x',' × ')+' px. Confirm usage rights and review.')
 }
 const previewPackage=async()=>{
  if(!kit||target!=='post'||!rights)throw Error('Select the Brand Kit and confirm rights first.')
  if(pathway==='calendar'&&!entry)throw Error('Select an approved Calendar topic.')
  if(!packageJson.trim())throw Error('Paste the structured design JSON.')
  if(packageFiles.length>20||packageFiles.reduce((n,f)=>n+f.size,0)>60*1024*1024)throw Error('Choose at most 20 assets and 60 MB in total.')
  resetReview()
  const tempUrl=(blob:Blob)=>{const url=makeUrl(blob);reviewUrls.current.add(url);return url}
  const files=new Map<string,File>(),sources=new Map<string,ImageSource>()
  for(const file of packageFiles){
   if(sources.has(file.name))throw Error('Duplicate asset filename: '+file.name)
   if(!/\.(png|jpe?g|webp)$/i.test(file.name)||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Package images must be PNG, JPEG or WebP: '+file.name)
   const local=await loadLocal(file,tempUrl);checkOwner()
   files.set(local.url,local.file);sources.set(file.name,localSource(local.url))
  }
  const {page,warnings}=await buildStructuredPage({
   json:packageJson,svg:packageSvg,format:selectedFormat(brief),assets:sources,includePhotoBackground:packagePhoto,
   rasterPath:async path=>{
    const raster=await svgFileToPng(new File([path.svg],path.id+'.svg',{type:'image/svg+xml'}));checkOwner()
    const url=tempUrl(raster.file);files.set(url,raster.file);return localSource(url)
   }
  })
  checkOwner()
  const reference=items.find(i=>i.selected)
  const master=buildExternalDocument(brief,kit,[page],entry,'Structured creative package')
  const doc={...master,context:{...master.context,...(initial?.caption?{message:{...master.context.message,socialCaption:initial.caption}}:{}),workflow:{...master.context.workflow,externalCreative:{brief,source:'Structured creative package',reconstruction:'independent native layers and isolated graphics',limitations:warnings}}}}
  const result=validatePostDocument(doc)
  if(!result.ok)throw Error(result.errors.slice(0,3).join('; '))
  setReview({doc,files,variants:[[{name:'Imported structured layout',page}]],selected:[0],originalUrls:[reference?.url??''],packageWarnings:warnings,packageAssets:[...files].filter(([url])=>[...sources.values()].some(s=>s.kind==='asset'&&s.url===url)).map(([url,f])=>({name:f.name,url}))})
  setNotice('Structured package ready. Review layout, image edges, and editable layers before saving. No image-generation request was made.')
 }
 const chosenDoc=review?{...review.doc,pages:review.doc.pages.map((p,i)=>review.variants[i]?.[review.selected[i]]?.page??p)}:null
 const revisePreview=(patch:(p:PostPage)=>PostPage)=>{
  setReview(r=>{if(!r)return r;return {...r,variants:r.variants.map((list,i)=>i===previewPage?list.map((v,j)=>j===r.selected[i]?{...v,page:patch(v.page)}:v):list)}})
  setApproved(false)
 }
 const editPreview=(el:PostElement,patch:ElementPatch)=>{
  if(!chosenDoc)return
  const page=chosenDoc.pages[previewPage]
  const next=updateElement(chosenDoc,page.id,el.id,patch)
  revisePreview(()=>next.pages[previewPage])
 }
 async function uploadSource(url:string,file:File):Promise<ImageSource>{
  const existing=uploaded.current.get(file);if(existing)return existing
  checkOwner();const {data}=await uploadApi.upload(file);checkOwner()
  const asset=data as Asset,stored=storedUrlFor(asset)
  if(!asset.id||!stored)throw Error('Upload did not return a valid asset.')
  const source:ImageSource={kind:'asset',assetId:asset.id,url:stripMediaToken(stored)}
  uploaded.current.set(file,source);return source
 }
 const saveMaster=async()=>{
  if(!kit||!review||!chosenDoc||!rights||!approved)throw Error('Approve rights and the reviewed master first.')
  if(pathway==='calendar'&&!entry)throw Error('Select an approved Calendar topic.')
  // Stop before upload when a known Calendar master already exists.
  if(entry&&target!=='reel'&&(entry.projectId||entry.carouselProjectId)&&!pending)throw Error('This topic already has a master. Open it from Content Calendar.')
  let doc=pending
  if(!doc){
   const sources=new Map<string,ImageSource>()
   const used=new Set<string>()
   const collect=(v:unknown)=>{if(Array.isArray(v)){v.forEach(collect);return}if(v&&typeof v==='object'){const r=v as Record<string,unknown>;if(r.kind==='asset'&&typeof r.url==='string')used.add(r.url);Object.values(r).forEach(collect)}}
   collect(chosenDoc)
   for(const [url,file] of review.files)if(used.has(url))sources.set(url,await uploadSource(url,file))
   const replace=(v:unknown):unknown=>{
    if(Array.isArray(v))return v.map(replace)
    if(v&&typeof v==='object'){const r=v as Record<string,unknown>;if(r.kind==='asset'&&typeof r.url==='string'&&sources.has(r.url))return sources.get(r.url);return Object.fromEntries(Object.entries(r).map(([k,x])=>[k,replace(x)]))}
    return v
   }
   doc=replace(chosenDoc) as PostDocument
   if(!validatePostDocument(doc).ok)throw Error('The permanent document is invalid.')
   setPending(doc)
  }
  checkOwner()
  const made=destination?await destination.onApply(doc,review.slotIds??[]):await persistExternalMaster(server,doc,kit,target==='reel'?undefined:entry);checkOwner()
  setCreated(made);setNotice('Selected permanent editable master saved. Other alternatives were not uploaded.')
  onCreated?.(made)
 }
 const allCore=FIELDS.filter(([k])=>coreFields.has(k)),advanced=FIELDS.filter(([k])=>!coreFields.has(k))
 const field=([key,name]:typeof FIELDS[number])=><label key={key} className={label}>{name}<textarea rows={key==='copy'||key==='instructions'?3:1} maxLength={4000} className={input} value={brief[key]} onChange={e=>updateBrief({[key]:e.target.value})}/></label>
 return <BrandTokensContext.Provider value={brandTokens??{}}><div className="sg-external-creative sg-ui-light max-w-6xl mx-auto p-4 space-y-4 text-foreground">
  <header className="flex flex-wrap justify-between items-center gap-2"><div><h1 className="text-2xl font-semibold">Import External AI Creative</h1><p className="text-sm text-muted-foreground">Prepare the brief, generate via the approved Meta API pilot or transfer manually, then review and edit in Content Studio.</p></div><VisualJourney title="External AI creative" previewFor={(v,i)=>{if(v.id==='edit'||v.id==='review'){const d=created?.document??livePreview??pending;if(d)return artVisual(v.id==='edit'&&created||v.id==='review'&&review?'live':'projected',d,v.id==='edit'?'Editable master':'Layer review',undefined,brandTokens,true)}if(v.id==='import'&&items[0])return summaryVisual('live',items[0].file.name,[items.length+' imported assets'],{image:items[0].url});return summaryVisual(prompt&&i<=1||i===0?'live':'projected',kit?.name,Object.values(brief))}} steps={[journeyStep('brief','Brief','Define the artwork and brand requirements.',4),journeyStep('prompt','Generate','Copy or generate from the approved prompt.',5),journeyStep('import','Import artwork','Upload external images or a structured package.',12),journeyStep('review','Review layers','Review native layers and confirm rights.',7),journeyStep('edit','Editable master','Open the reconstructed native design.',6)]} active={created?'edit':review?'review':items.length||packageJson||packageFiles.length?'import':prompt?'prompt':'brief'} completed={created?['edit']:approved?['review']:[]}/>{onClose?<button className={btn} disabled={busy} onClick={onClose}>Close</button>:<a className={btn} href={target==='carousel'?'/carousel-creator':target==='reel'?'/reel-creator':'/post-creator-v2'}>Return to {target==='reel'?'Reel':target==='carousel'?'Carousel':'Post'} Creator</a>}</header>
  {notice&&<p className="rounded border border-border p-3 text-sm" role="status">{notice}</p>}
  <fieldset disabled={busy||!!pending||!!created} className="space-y-4 min-w-0">
   {destination?<section className={box}><h2 className="font-semibold">Import into existing carousel</h2><p>Brand: {kit?.name??"Loading…"} · {destination.format.width} × {destination.format.height}. Assign each file to the slide you intend to replace. Other slides are preserved.</p></section>:<>
   <section className={box}><h2 className="font-semibold">1. Brand and creative brief</h2>
    <p className="text-xs text-muted-foreground">Signed-in private workspace: {user?.username}. Only Brand Kits and approved strategy topics available to this account are listed. Switch accounts to change private workspaces.</p>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className={label}>Brand Kit<select className={input} value={kitId} onChange={e=>void changeKit(e.target.value)}><option value="">Select existing Brand Kit</option>{kits.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
     <label className={label}>Brand direction<select className={input} value={brief.brandMode} onChange={e=>updateBrief({brandMode:e.target.value as CreativeBrief['brandMode']})}><option value="respect">Brand Respect</option><option value="inspired">Brand Inspired</option><option value="freedom">Creative Freedom</option></select></label>
     <label className={label}>Creation pathway<select className={input} value={pathway} onChange={e=>{setPathway(e.target.value as typeof pathway);chooseTopic('')}}><option value="direct">Direct creation</option><option value="calendar">Content Calendar</option><option value="reference">Authorised reference</option></select></label>
     <label className={label}>Canvas<select className={input} value={brief.format} onChange={e=>updateBrief({format:e.target.value})}><option value="1080x1350">Portrait · 1080 × 1350</option><option value="1080x1080">Square · 1080 × 1080</option><option value="1080x1920">Vertical · 1080 × 1920</option><option value="1920x1080">Landscape · 1920 × 1080</option></select></label>
    </div>
    {strategyNotice&&<p className="text-xs">{strategyNotice}</p>}
    {pathway==='calendar'&&<label className={label}>Approved topic<select className={input} value={entryId} onChange={e=>chooseTopic(e.target.value)}><option value="">Select approved topic</option>{topics.map(t=><option key={t.id} value={t.id}>{t.title} · {t.publishDate}{t.projectId||t.carouselProjectId||t.reelProjectId?' (linked)':''}</option>)}</select></label>}
    {entry&&(entry.projectId||entry.carouselProjectId||entry.reelProjectId)&&<p className="text-sm">This topic has an existing master. Open it through <a className="underline" href="/post-creator-v2?strategyTab=calendar">Content Calendar</a>; do not create a duplicate. {target==='reel'?'Static artwork can still be prepared for the existing Reel.':''}</p>}
    {pathway==='reference'&&<p className="text-xs">Describe an authorised reference in Advanced direction and select approved Brand Kit reference assets. Do not share or copy material without rights.</p>}
    {kit&&<details><summary className="cursor-pointer font-medium">Brand context loaded · {kit.name}</summary><pre className="whitespace-pre-wrap text-xs p-2">{publicBrandSummary(kit)}</pre></details>}
    <div className="grid gap-3 sm:grid-cols-2">{allCore.map(field)}</div>
    <details open={pathway==='reference'}><summary className="cursor-pointer font-medium">Advanced creative direction (optional)</summary><div className="grid sm:grid-cols-2 gap-3 mt-3">{advanced.map(field)}</div></details>
   </section>
   <section className={box}><h2 className="font-semibold">2. Creative prompt and manual transfer</h2>
    <label className={label}>Generation mode<select className={input} value={mode} onChange={e=>{setMode(e.target.value as PromptMode);setPrompt('');setShare(false);setAiOptions([]);setSuggestion('')}}><option value="complete">Complete creative</option><option value="artwork">Artwork only + editable layout</option><option value="alternatives">Four creative alternatives</option></select></label>
    <button className={primary} disabled={!kit||!brief.topic.trim()||pathway==='calendar'&&!entry} onClick={()=>{if(kit){setPrompt(generateExternalPrompt({...brief,masterPositioning:positioningText(strategy,kit.id)},kit,mode));setShare(false);setSuggestion('')}}}>Generate Creative Prompt</button>
    {prompt&&<label className={label}>Review / edit full prompt<textarea className={input} rows={12} value={prompt} onChange={e=>{setPrompt(e.target.value);setShare(false)}}/></label>}
    <p className="text-xs text-muted-foreground">Review all brand and strategic wording. Remove confidential information, internal links and personal information before sharing with any external provider. Only selected assets are downloaded.</p>
    {!!assets.length&&<div className="grid gap-1 sm:grid-cols-2">{assets.map(a=><label className="flex items-center gap-2 text-sm" key={a.asset_id}><input type="checkbox" checked={assetIds.includes(a.asset_id)} onChange={e=>{setAssetIds(v=>e.target.checked?[...v,a.asset_id]:v.filter(i=>i!==a.asset_id));setShare(false)}}/>{/^\/uploads\/\d+\//.test(a.url)||kit?.kit.assets.some(v=>v.asset_id===a.asset_id)||kit?.kit.logos.some(v=>v.asset_id===a.asset_id)?<img src={withMediaToken(a.url)} className="w-10 h-10 object-contain" alt=""/>:null}{a.label}</label>)}</div>}
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={share} onChange={e=>setShare(e.target.checked)}/> I reviewed the prompt, brief, brand context and selected assets and authorise external sharing.</label>
    <div className="flex flex-wrap gap-2">
     <button className={btn} disabled={!share||!prompt.trim()} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(prompt);setNotice('Full prompt copied. Paste into WhatsApp Meta AI or your own ChatGPT session.')})}>Copy Full Prompt</button>
     <button className={btn} disabled={!share||!prompt.trim()} onClick={()=>downloadBytes('SG-Meta-AI-Prompt.txt','text/plain; charset=utf-8',enc.encode(prompt))}>Download Prompt</button>
     {kit?.kit.logos.map(l=><button key={l.id} className={btn} disabled={!share} onClick={()=>void run(async()=>{const a=await downloadAsset(l.asset_id,l.label);downloadBytes(a.name,a.mime,a.data)})}>Download Logo · {l.label}</button>)}
     <button className={btn} disabled={!share||!selectedAssets.length} onClick={()=>void run(()=>pack(false))}>Download Selected Brand Assets</button>
     <button className={btn} disabled={!share||!prompt.trim()} onClick={()=>void run(()=>pack(true))}>Download Complete Creative Generation Pack</button>
     <button className={btn} disabled={!prompt.trim()||!share} onClick={()=>void run(async()=>{
      const result=await requestCreativeSuggestions(prompt,{status:async()=>{const status=await generateApi.carouselProductionStatus();checkOwner();return status},suggest:async body=>{checkOwner();return generateApi.fieldSuggestions(body)}},()=>window.confirm('Use one existing Gemini free-tier request on the reviewed prompt? Free-tier providers may use submitted content to improve their services.'))
      checkOwner();setAiOptions(result.options);setSuggestion('');setQuota(JSON.stringify(result.quota??{}))
     })}>Help refine with Gemini</button>
    </div>
    {quota&&<p className="text-xs">Existing Gemini quota status retrieved. Provider endpoint enforces configured limits.</p>}
    {aiOptions.length>0&&<div className="space-y-2"><p className="text-sm font-medium">Choose a suggested direction to review</p>{aiOptions.map((o,i)=><button className={btn} key={i} onClick={()=>setSuggestion(o.text)}>{o.label}: {o.reason}</button>)}<button className={btn} onClick={()=>{setAiOptions([]);setSuggestion('')}}>Discard suggestions</button></div>}
    {suggestion&&<div className="space-y-2"><label className={label}>Gemini suggestions (not applied)<textarea className={input} rows={5} value={suggestion} onChange={e=>setSuggestion(e.target.value)}/></label><button className={btn} onClick={()=>{setPrompt(p=>p+'\n\nReviewed refinement direction:\n'+suggestion);setShare(false);setSuggestion('');setAiOptions([])}}>Append reviewed suggestions</button><button className={btn} onClick={()=>setSuggestion('')}>Discard</button></div>}
    {target!=='reel'&&<><MetaImagePanel key={kitId+'|'+brief.format+'|'+prompt+'|'+assetIds.join(',')} target={target} prompt={prompt} format={brief.format} share={share&&!!kit&&mode==='complete'&&(target==='carousel'||!!brief.headline.trim())&&!(entry?.projectId||entry?.carouselProjectId)} busy={busy} referenceCount={selectedAssets.length} loadReferences={loadMetaReferences} run={run} onImport={files=>uploadLocal(files,'meta')}/>{actionError('meta')}{mode!=='complete'&&<p className="text-xs">Select Complete creative for the API pilot; choose the number of alternatives in its cards.</p>}</>}
    <p className="text-sm">For manual transfer, open WhatsApp Meta AI manually, paste the copied prompt and attach only approved assets. Review the result, download the chosen images, and import below. The manual route does not automate WhatsApp or use a ChatGPT subscription API.</p>
   </section></>}
   <section className={box}><h2 className="font-semibold">{destination?"Select and assign artwork":"3. Select imported artwork"}</h2>
    {target==='post'&&<div className="rounded border border-primary bg-card p-4 space-y-3">
     <h3 className="font-semibold">Import editable design package</h3>
     <p className="text-sm">Upload the ZIP file as it is. Content Studio reads the design and all separate assets automatically.</p>
     <label className={label}>Upload creative ZIP<input className={input} type="file" accept=".zip,application/zip,application/x-zip-compressed" disabled={!kit} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>importArchive(f),'archive')}}/></label>
     {activeAction==='archive'&&<p role="status" className="text-sm">Reading creative package…</p>}{actionError('archive')}
     {packageName&&<p role="status" className="text-sm font-medium break-words">{packageName} · {packageFiles.length} images · {brief.format.replace('x',' × ')} px · Ready for review</p>}
     <label className="text-sm flex gap-2"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have rights to use this creative commercially.</label>
     <button className={primary} disabled={!kit||!packageJson.trim()||!rights} onClick={()=>void run(previewPackage,'package')}>{actionLabel('package','Review editable package','Preparing independent layers…')}</button>{actionError('package')}
     <details className="rounded border border-border p-3 space-y-3"><summary className="cursor-pointer text-sm font-medium">Advanced: import JSON and images separately</summary>
      <label className={label}>Structured design JSON<textarea className={input} rows={6} value={packageJson} maxLength={200000} onChange={e=>{setPackageName('');setPackageJson(e.target.value);resetReview()}} placeholder='{"canvas":{"width":1080,"height":1350,"unit":"px"},"layers":[...]}'/></label>
      <label className={label}>Matching SVG source (if required for vector geometry)<textarea className={input} rows={4} value={packageSvg} maxLength={160000} onChange={e=>{setPackageName('');setPackageSvg(e.target.value);resetReview()}}/></label>
      <label className={label}>Select named PNG/JPEG/WebP assets<input className={input} type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={!kit} onChange={e=>{setPackageName('');setPackageFiles(Array.from(e.target.files??[]));e.target.value='';setRights(false);resetReview()}}/></label>
      {packageFiles.length>0&&<ul className="text-xs list-disc pl-5">{packageFiles.map((f,i)=><li key={f.name+i}>{f.name}</li>)}</ul>}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={packagePhoto} onChange={e=>{setPackagePhoto(e.target.checked);resetReview()}}/> Include full-canvas background photo</label>
      <p className="text-xs">Optional: select a finished reference image below for visual comparison. It is not added to the master.</p>
     </details>
    </div>}
    <label className={label}>External creatives (PNG, JPEG, WebP, SVG → PNG)<input className={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" multiple disabled={!kit} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void run(()=>uploadLocal(files),'upload')}}/></label>
    {actionError('upload')}
    {items.map(item=><article key={item.id} className="rounded border border-border p-3 space-y-2">
     <div className="flex gap-3 items-start"><img className="w-28 max-h-40 object-contain" src={item.url} alt={item.file.name}/><div className="flex-1 min-w-0"><strong className="break-words text-sm">{item.file.name}</strong><p className="text-xs">{item.width} × {item.height}</p>{item.svgWarnings?.map(w=><p className="text-xs" key={w}>{w} Original SVG remains on your device.</p>)}<label className="flex gap-2 text-sm"><input type={target==='carousel'?'checkbox':'radio'} name="creative-selection" checked={item.selected} onChange={e=>{if(target==='carousel')changeItem(item.id,{selected:e.target.checked});else{setItems(v=>v.map(i=>({...i,selected:i.id===item.id})));resetReview()}}}/> {target==='carousel'?'Include as slide':'Select preferred creative'}</label>
      <label className={label}>Import method<select className={input} value={item.mode} onChange={e=>invalidateLayers(item.id,{mode:e.target.value as Item['mode']})}><option value="quick">Quick Import · flattened artwork</option><option value="intelligent">Intelligent Import · reviewed editable components</option></select></label>
      {destination&&<label className={label}>Assign to slide<select className={input} value={item.slot??""} onChange={e=>changeItem(item.id,{slot:e.target.value})}><option value="">Choose slide</option>{destination.slots.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}<button className={btn} onClick={()=>{setItems(v=>v.filter(i=>i.id!==item.id));resetReview()}}>Remove from batch</button></div></div>
     {item.mode==='intelligent'&&<div className="space-y-3">
      <div className="rounded border p-3 space-y-2">
       <h3 className="font-medium">Identify copy and visual layers</h3>
       <button className={btn} onClick={()=>void run(()=>doAnalysis(item),item.id+'-analyse')}>{actionLabel(item.id+'-analyse','Analyse visual elements','Analysing with local OCR…')}</button>
       {actionError(item.id+'-analyse')}
       {item.analysis&&<>
        <div className="flex gap-2"><button className={btn} onClick={()=>invalidateLayers(item.id,{chosen:[]})}>Deselect all markings</button><button className={btn} onClick={()=>invalidateLayers(item.id,{chosen:item.analysis!.lines.map((l,i)=>recommendedText(l)?i:-1).filter(i=>i>=0)})}>Select likely copy</button></div>
        <p className="text-xs">{item.analysis.lines.length} detected markings · review confidence, likely copy and approximate removal support. Background and grouped foreground are not editable until separated. Logos, product printing, borders, shapes and shadows remain raster unless isolated.</p>
        <div className="flex gap-1">{item.analysis.palette.map(c=><span className="border border-border w-8 h-6" key={c} style={{background:c}} title={c}/>)}</div>
        <div className="relative w-fit max-w-full overflow-hidden border rounded"><img src={item.url} alt="Detected text location reference" className="block max-h-80 w-auto max-w-full"/>{item.analysis.lines.map((l,i)=><span key={i} aria-hidden="true" className={'absolute border '+(item.chosen.includes(i)?'border-primary':'border-muted-foreground opacity-60')} style={{left:(l.x*100)+'%',top:(l.y*100)+'%',width:(l.width*100)+'%',height:(l.height*100)+'%'}}><span className="absolute -top-4 left-0 rounded bg-background text-foreground px-0.5 text-[10px]">{i+1}</span></span>)}</div>
        {!!item.analysis.visualRegions?.length&&<div className="space-y-1 text-sm"><p className="font-medium">Estimated visual regions (not yet independent layers)</p>{item.analysis.visualRegions.map((r,i)=><p key={i}>{r.label} · {r.status==='approximate'?'candidate, review mask':'not reliably isolated'} · {Math.round(r.width*100)}% × {Math.round(r.height*100)}%</p>)}</div>}
        {item.analysis.lines.map((line,i)=><div className="border border-border rounded p-2 grid gap-1" key={i}><label className="text-sm flex gap-2"><input type="checkbox" checked={item.chosen.includes(i)} onChange={e=>invalidateLayers(item.id,{chosen:e.target.checked?[...item.chosen,i]:item.chosen.filter(v=>v!==i)})}/> {i+1}. {Math.round(line.confidence*100)}% OCR · {line.suspect?'Possible false text / product marking':line.restoration==='complex'?'Complex raster · review':'Plausible copy · approximate '+(line.restoration??(line.flatFill?'flat':'unknown'))+' removal'}</label><input aria-label={'Correct text '+(i+1)} className={input} value={item.texts[i]??line.text} onChange={e=>changeItem(item.id,{texts:{...item.texts,[i]:e.target.value}})}/><p className="text-xs text-muted-foreground">{line.reviewReason??'Confirm wording and whether this is actual marketing text.'}</p></div>)}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={item.merge} onChange={e=>changeItem(item.id,{merge:e.target.checked})}/> Group nearby compatible lines into multiline headlines or paragraphs</label>
       </>}
       <label className="flex gap-2 text-sm"><input type="checkbox" checked={item.useBrief} onChange={e=>changeItem(item.id,{useBrief:e.target.checked})}/> Use exact approved brief headline, supporting copy and CTA instead (requires text-free artwork or reviewed removal)</label>
      </div>
      <div className="rounded border p-3 space-y-2">
       <h3 className="font-medium">Matching text-free artwork (optional)</h3>
       <label className={label}>Upload matching text-free / transparent product artwork<input className={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>loadPair(item,f),item.id+'-pair')}}/></label>
       {activeAction===item.id+'-pair'&&<p role="status">Comparing proportions and visual arrangement…</p>}{actionError(item.id+'-pair')}
       {item.clean&&<>
        <div className="grid grid-cols-2 gap-2"><div><p className="text-xs">Completed reference</p><img src={item.url} className="max-h-56 object-contain" alt="Original completed reference"/></div><div><p className="text-xs">Text-free candidate</p><img src={item.clean.url} className="max-h-56 object-contain" alt="Paired artwork"/></div></div>
        {item.pairMatch&&<p className="text-sm">{item.pairMatch.aspectMatches?'Similar aspect ratio':'Different aspect ratio'} · {Math.round(item.pairMatch.similarity*100)}% sampled visual similarity outside detected copy. {item.pairMatch.likelyMatch?'Potential matching pair; inspect alignment.':'Arrangement differs, transparent or too little visual detail; use recomposition.'} This is not proof of exact correspondence.</p>}
        <label className={label}>How should we use the pair?<select className={input} value={item.pairChoice??''} onChange={e=>invalidateLayers(item.id,{pairChoice:(e.target.value||undefined) as Item['pairChoice']})}><option value="">Review the two images</option><option value="match" disabled={!item.pairMatch?.likelyMatch}>I confirm matching artwork and positions</option><option value="recompose">Recompose using independent artwork</option></select></label>
        <label className={label}>Optional existing artwork + JSON layout<textarea className={input} rows={3} value={item.json} onChange={e=>changeItem(item.id,{json:e.target.value})} placeholder='{"layers":[{"text":"Headline","x":0.1,"y":0.08,"width":0.8,"fontSize":0.06,"fontWeight":700,"color":"#122233","align":"left","fontFamily":"Arial"}]}'/></label>
        <button className={btn} onClick={()=>invalidateLayers(item.id,{clean:undefined,pairMatch:undefined,pairChoice:undefined,json:''})}>Remove paired artwork</button>
       </>}
      </div>
      <div className="rounded border p-3 space-y-2">
       <h3 className="font-medium">Reconstruct text and actual background</h3>
       <p className="text-xs text-muted-foreground">Select only copy to remove. Smooth restoration estimates hidden pixels; complex regions may alter detail. If removal is unsuitable, use paired artwork or leave that text embedded. Background-only separation is allowed even with no selected text.</p>
       {!item.clean&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={item.allowComplex} onChange={e=>invalidateLayers(item.id,{allowComplex:e.target.checked})}/> Allow approximate complex text removal; I will inspect the result carefully</label>}
       <button className={btn} onClick={()=>void run(()=>prepare(item,false),item.id+'-prepare')}>{actionLabel(item.id+'-prepare','Prepare reviewed artwork / text removal','Preparing selected text regions…')}</button>
       {item.restored&&<div className="grid grid-cols-2 gap-2"><div><p className="text-xs">Original (unchanged)</p><img src={item.url} alt="Original unchanged" className="max-h-52 object-contain"/></div><div><p className="text-xs">Prepared artwork (review before replacing)</p><img src={item.restored.url} alt="Prepared artwork after text removal" className="max-h-52 object-contain"/></div></div>}
       <div className="grid sm:grid-cols-2 gap-2"><label className={label}>Separation method<select className={input} value={item.method} onChange={e=>invalidateLayers(item.id,{method:e.target.value as Item['method']})}><option value="auto">Automatic · smooth or complex</option><option value="flat">Smooth / near-uniform backdrop</option><option value="complex">Complex foreground (approximate)</option></select></label><label className={label}>Smooth background tolerance ({item.tolerance})<input type="range" min="8" max="60" step="2" value={item.tolerance} onChange={e=>invalidateLayers(item.id,{tolerance:Number(e.target.value)})}/></label></div>
       <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>void run(()=>prepare(item,true),item.id+'-prepare')}>{actionLabel(item.id+'-prepare','Separate actual background','Processing local image and mask…')}</button><button className={btn} disabled={item.clean&&!item.pairChoice||!!item.chosen.length&&!item.clean&&!item.restored} onClick={()=>setMaskItem(item.id)}>Refine / draw mask manually</button></div>
       {actionError(item.id+'-prepare')}
       {item.candidate&&<><p className="text-sm font-medium">Approximate foreground · inspect actual transparency against selected paint</p><div className="grid grid-cols-2 gap-2"><img src={item.candidate.url} alt="Separated foreground on neutral background" className="max-h-64 bg-muted object-contain"/><div className="flex justify-center" style={{background:hexOrWhite(item.background)}}><img src={item.candidate.url} alt="Separated foreground on selected colour" className="max-h-64 object-contain"/></div></div>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={item.maskReviewed} onChange={e=>changeItem(item.id,{maskReviewed:e.target.checked,foreground:e.target.checked})}/> I reviewed the alpha edges, product lettering and shadows; use this independent foreground</label>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={item.split} onChange={e=>changeItem(item.id,{split:e.target.checked})}/> Separate disconnected substantial regions when reliable; otherwise retain a grouped foreground</label>
        <button className={btn} onClick={()=>changeItem(item.id,{candidate:undefined,maskReviewed:false,foreground:false})}>Discard mask and keep raster artwork</button></>}
       {maskItem===item.id&&<StaticMaskRefiner source={(item.restored??item.clean??item).url} candidate={(item.candidate??item.restored??item.clean??item).url} onClose={()=>setMaskItem('')} onApply={async blob=>{const candidate=await preparedFile(blob,'refined-foreground.png');checkOwner();changeItem(item.id,{candidate,maskReviewed:false,foreground:false});setMaskItem('')}}/>}
       <p className="text-xs">{item.maskReviewed?'Independent background and foreground are proposed; only the visible alpha cutout can be moved or resized.':'The visible backdrop is still part of the raster unless an alpha candidate is approved.'}</p>
      </div>
     </div>}
     <div className="rounded border p-3 grid gap-2 sm:grid-cols-2">
      <label className={label}>{item.maskReviewed?'Editable background colour':'Canvas / margin colour (not embedded backdrop)'}<input type="color" value={hexOrWhite(item.background)} onChange={e=>changeItem(item.id,{background:e.target.value})}/></label>
      {item.maskReviewed?<><label className={label}>Background treatment<select className={input} value={item.bgKind} onChange={e=>changeItem(item.id,{bgKind:e.target.value as Item['bgKind']})}><option value="solid">Solid colour</option><option value="gradient">Gradient</option><option value="pattern">Grain texture</option><option value="image">Replacement image</option></select></label>
       {(item.bgKind==='gradient'||item.bgKind==='pattern')&&<label className={label}>Secondary colour<input type="color" value={hexOrWhite(item.bgSecond)} onChange={e=>changeItem(item.id,{bgSecond:e.target.value})}/></label>}
       {item.bgKind==='image'&&<><label className={label}>Authorised replacement background<input className={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(async()=>changeItem(item.id,{bgPhoto:await loadLocal(f,makeUrl)}),item.id+'-background')}}/></label>{actionError(item.id+'-background')}{item.bgPhoto&&<img src={item.bgPhoto.url} alt="Replacement background" className="max-h-28"/>}</>}
       <label className={label}>Background opacity ({Math.round(item.bgOpacity*100)}%)<input type="range" min="0" max="1" step=".05" value={item.bgOpacity} onChange={e=>changeItem(item.id,{bgOpacity:Number(e.target.value)})}/></label>
       <label className="flex gap-2 text-sm"><input type="checkbox" checked={item.contrast} onChange={e=>changeItem(item.id,{contrast:e.target.checked})}/> Adjust reconstructed text ink for readability on the new solid background</label>
      </>:<label className={label}>Format adaptation (raster)<select className={input} value={item.raster} onChange={e=>changeItem(item.id,{raster:e.target.value as RasterPlacement})}><option value="fit">Fit whole artwork (neutral margins)</option><option value="crop">Crop to fill (review important content)</option><option value="extend">Fit + extend with canvas colour</option></select></label>}
      <label className={label}>Branding treatment<select className={input} value={item.logo?.assetId??''} onChange={e=>changeItem(item.id,{logo:e.target.value?{assetId:Number(e.target.value),position:'auto'}:undefined,logoConfirmed:false})}><option value="">Retain integrated product / existing logos (no duplicate)</option>{kit?.kit.logos.map(l=><option key={l.id} value={l.asset_id}>Add approved native logo · {l.label}</option>)}</select></label>
      {item.logo&&<><label className="flex gap-2 text-sm"><input type="checkbox" checked={item.logoConfirmed} onChange={e=>changeItem(item.id,{logoConfirmed:e.target.checked})}/> I confirmed no remaining standalone logo will be duplicated, or additional approved branding is intentional</label><label className={label}>Logo placement<select className={input} value={item.logo.position} onChange={e=>changeItem(item.id,{logo:{...item.logo!,position:e.target.value as NonNullable<Item['logo']>['position']}})}><option value="auto">Recommend clear space & contrast</option>{['top-left','top-center','top-right','bottom-left','bottom-center','bottom-right'].map(p=><option key={p}>{p}</option>)}</select></label><p className="text-xs">The original Brand Kit logo is an independent proportional image. Embedded branding stays raster; perspective-correct product replacement is not inferred.</p></>}
     </div>
    </article>)}
    <label className="text-sm flex gap-2"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have rights to use the imported creative, references and artwork commercially.</label>
    <button className={primary} disabled={!kit||!items.some(i=>i.selected)||!rights} onClick={()=>void run(preview,'review')}>{actionLabel('review','Generate and review native reconstruction','Preparing native canvas and composition…')}</button>{actionError('review')}
   </section>
  </fieldset>
  {review&&chosenDoc&&<section className={box}><h2 className="font-semibold">4. Compare original and proposed native master</h2>
   <div className="grid gap-3 sm:grid-cols-2">{chosenDoc.pages.map((page,i)=><div className="grid grid-cols-2 gap-2 border border-border rounded p-2" key={page.id}><div><p className="text-xs">Original {i+1}</p>{review.originalUrls[i]?<img src={review.originalUrls[i]} className="w-full object-contain" alt="Original uploaded creative"/>:<p className="text-xs">No reference image selected.</p>}</div><div><p className="text-xs">Proposed {i+1} · {review.variants[i]?.[review.selected[i]]?.name}</p><SlideView doc={chosenDoc} pageId={page.id}/></div></div>)}</div>
   {review.packageWarnings&&<div className="rounded border p-3 text-sm space-y-1"><strong>Editable package limitations</strong>{review.packageWarnings.map(w=><p key={w}>{w}</p>)}<p>Product pixels and printed logos are not separate vector elements. Inspect image transparency, spacing and font appearance before approving.</p></div>}
   {chosenDoc.pages.length>1&&<label className={label}>Review slide<select className={input} value={previewPage} onChange={e=>{setPreviewPage(Number(e.target.value));setPreviewElement('')}}>{chosenDoc.pages.map((p,i)=><option key={p.id} value={i}>Slide {i+1} · {p.name}</option>)}</select></label>}
   {review.variants[previewPage]?.length>1&&<div className="grid gap-2 grid-cols-2 md:grid-cols-4">{review.variants[previewPage].map((alt,i)=><button key={i} disabled={busy||!!pending||!!created} aria-pressed={review.selected[previewPage]===i} className={'rounded border p-2 '+(i===review.selected[previewPage]?'border-primary':'border-border')} onClick={()=>{setReview(r=>r?{...r,selected:r.selected.map((v,j)=>j===previewPage?i:v)}:r);setPreviewElement('');setApproved(false)}}><SlideView doc={{...chosenDoc,pages:[alt.page]}} pageId={alt.page.id}/><span className="text-xs">{alt.name}</span></button>)}</div>}
   {!pending&&!created&&<div className="rounded border p-3 space-y-2">
    <h3 className="font-medium">Try native editing before approving</h3>
    {review.packageWarnings&&chosenDoc.pages[previewPage].background.kind==='solid'&&<label className={label}>Canvas background colour<input type="color" value={hexOrWhite(typeof chosenDoc.pages[previewPage].background.color==='string'?chosenDoc.pages[previewPage].background.color:'#FFFFFF')} onChange={e=>revisePreview(p=>revealCanvasPaint(p,{kind:'solid',color:e.target.value}))}/></label>}
    <label className={label}>Editable layer<select className={input} value={previewElement} onChange={e=>setPreviewElement(e.target.value)}><option value="">Select an available native layer</option>{chosenDoc.pages[previewPage]?.elements.filter(e=>e.visible&&!e.locked).map(e=><option key={e.id} value={e.id}>{e.name} · {e.type}</option>)}</select></label>
    {chosenDoc.pages[previewPage]?.elements.filter(e=>e.id===previewElement&&e.visible&&!e.locked).map(el=><div key={el.id} className="grid sm:grid-cols-2 gap-2">
     {el.type==='text'&&<><label className={label}>Wording<textarea className={input} value={el.content} onChange={e=>editPreview(el,{content:e.target.value} as ElementPatch)}/></label><label className={label}>Font family<select className={input} value={typeof el.style.fontFamily==='string'?el.style.fontFamily:el.style.fontFamily.fallback} onChange={e=>editPreview(el,{style:{...el.style,fontFamily:e.target.value}} as ElementPatch)}>{[...new Set([typeof el.style.fontFamily==='string'?el.style.fontFamily:el.style.fontFamily.fallback,kit?.kit.font_roles.heading,kit?.kit.font_roles.body,'Arial, sans-serif','Georgia, serif','Inter'].filter(Boolean))].map(f=><option key={f}>{f}</option>)}</select></label><label className={label}>Font size<input type="range" min=".012" max=".15" step=".002" value={el.style.fontSize} onChange={e=>editPreview(el,{style:{...el.style,fontSize:Number(e.target.value)}} as ElementPatch)}/></label><label className={label}>Text colour<input type="color" value={hexOrWhite(typeof el.style.color==='string'?el.style.color:el.style.color.fallback)} onChange={e=>editPreview(el,{style:{...el.style,color:e.target.value}} as ElementPatch)}/></label></>}
     {review.packageAssets&&el.type==='image'&&el.role==='product_image'&&<label className={label}>Replace product (from uploaded assets)<select className={input} value={el.source.kind==='asset'?el.source.url??'':''} onChange={e=>editPreview(el,{source:localSource(e.target.value)} as ElementPatch)}><option value="" disabled>Select local product</option>{review.packageAssets.map(a=><option key={a.url} value={a.url}>{a.name}</option>)}</select></label>}
     {review.packageWarnings&&el.type==='shape'&&typeof el.fill==='string'&&<label className={label}>Shape fill<input type="color" value={hexOrWhite(el.fill)} onChange={e=>editPreview(el,{fill:e.target.value} as ElementPatch)}/></label>}
     <label className={label}>Horizontal position<input type="range" min="0" max={Math.max(0,1-el.width)} step=".005" value={el.x} onChange={e=>editPreview(el,{x:Number(e.target.value)} as ElementPatch)}/></label><label className={label}>Vertical position<input type="range" min="0" max={Math.max(0,1-(typeof el.height==='number'?el.height:.1))} step=".005" value={el.y} onChange={e=>editPreview(el,{y:Number(e.target.value)} as ElementPatch)}/></label><label className={label}>Opacity<input type="range" min="0" max="1" step=".05" value={el.opacity} onChange={e=>editPreview(el,{opacity:Number(e.target.value)} as ElementPatch)}/></label>
     {el.type==='image'&&typeof el.height==='number'&&el.role!=='background_graphic'&&<><label className={label}>Proportional size<input type="range" min=".03" max={Math.min(1-el.x,(1-el.y)*el.width/Math.max(.001,el.height))} step=".005" value={el.width} onChange={e=>{const w=Number(e.target.value);editPreview(el,{width:w,height:w*Number(el.height)/el.width} as ElementPatch)}}/></label><label className={label}>Rotation<input type="range" min="-180" max="180" step="1" value={el.rotation} onChange={e=>editPreview(el,{rotation:Number(e.target.value)} as ElementPatch)}/></label></>}
    </div>)}
    <p className="text-xs text-muted-foreground">Only visible native layers are shown. A raster image's internal objects and content are not editable. The full Common Design Engine offers further controls and undo/redo after save.</p>
   </div>}
   {chosenDoc.pages.flatMap((p,i)=>compositionQuality(p,chosenDoc.format,brandTokens).map(issue=><p className="text-xs text-muted-foreground" key={p.id+issue}>Slide {i+1} · {issue}</p>))}
   <p className="text-xs">Alternatives are temporary. Only independently separated artwork supports reliable layout variations; baked pixels remain raster. Preview and manually refine in the Common Design Engine after saving.</p>
   <button className={btn} disabled={busy} onClick={()=>setLivePreview(chosenDoc)}>Open Universal Live Preview</button>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={approved} disabled={busy||!!pending||!!created} onChange={e=>setApproved(e.target.checked)}/> {destination?"Approve replacement of assigned slides (existing content on those slides will be replaced).":"Approve this selected composition as the permanent master."}</label>
   {!created&&<button className={primary} disabled={busy||!approved||!rights} onClick={()=>void run(saveMaster,'save')}>{busy?'Saving…':pending?'Retry saving master / Calendar link':'Save approved master'}</button>}{actionError('save')}
   {pending&&!created&&<p className="text-xs">Upload references are retained for retry. If Calendar linking fails, the saved master is not overwritten. Retry before leaving.</p>}
   {created&&<div className="flex flex-wrap gap-2"><a className={primary} href={target==='carousel'?'/carousel-creator?doc='+encodeURIComponent(created.id):'/post-creator-v2?draft='+encodeURIComponent(created.id)}>Open editable master</a>{target==='reel'&&<span className="text-xs self-center">Artwork master ID: <code>{created.id}</code></span>}{target==='reel'&&<a className={btn} href="/reel-creator">Open Reel Creator → import this saved native artwork in the scene editor</a>}</div>}
  </section>}
  {livePreview&&<UniversalLivePreview doc={livePreview} kit={kit} onClose={()=>setLivePreview(null)}/>}
 </div></BrandTokensContext.Provider>
}
