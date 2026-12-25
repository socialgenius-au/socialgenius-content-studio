import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { assetsApi, brandKitsApi, carouselsApi, generateApi, uploadApi } from '../../api/client'
import { stripMediaToken, withMediaToken } from '../../api/mediaAccess'
import { createHttpBrandKitStore, type BrandKitStore } from '../../lib/carousel/assetsStore'
import { createHttpCarouselServer, type CarouselServer, type ServerCarousel } from '../../lib/carousel/serverStore'
import { kitTokens, loadKitFonts, type BrandKit, type BrandKitSummary } from '../../lib/carousel/brandKit'
import { BrandTokensContext } from '../../lib/carousel/brandContext'
import { themeById } from '../../lib/carousel/layouts'
import { downloadBytes } from '../../lib/carousel/browserBackend'
import { buildZip, type ZipEntry } from '../../lib/carousel/zip'
import { svgFileToPng } from '../../lib/carousel/importersBrowser'
import { validateImportFile } from '../../lib/carousel/importers'
import { analysePixels, compositionQuality } from '../../lib/carousel/composition'
import { customFormat, resizeDocument } from '../../lib/carousel/formats'
import { validatePostDocument, type ImageSource, type PostDocument, type PostPage } from '../../lib/postDocument'
import { readStrategy, STRATEGY_ID, type StrategyData } from '../../pages/post-creator-v2/strategyRoom'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import { storedUrlFor } from '../../pages/carousel-creator/components/ImagePicker'
import { FIELDS, blankCreativeBrief, brandBrief, briefText, publicBrandSummary, generateExternalPrompt, selectedFormat, topicsFor, nativeImportPage, buildExternalDocument, suggestLogoPlacement, ocrLayout, parseCreativeLayout, externalAlternatives, persistExternalMaster, requestCreativeSuggestions, type CreativeBrief, type CreativeTarget, type PromptMode, type StaticAnalysis, type ImportPage, type LayoutText } from '../../lib/creative/externalCreative'
import type { Asset } from '../../types'
import UniversalLivePreview from './UniversalLivePreview'

const enc = new TextEncoder()
const input='w-full rounded border border-border bg-background p-2 text-sm'
const btn='rounded border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'
const primary='rounded bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold disabled:opacity-50'
const label='grid gap-1 text-sm font-medium'
const box='rounded-xl border border-border bg-card p-4 space-y-3'
const MAX_BYTES=20*1024*1024
const MAX_BATCH=8
type LocalImage={file:File;url:string;width:number;height:number;svgWarnings?:string[]}
type Item=LocalImage & {id:string;selected:boolean;mode:'quick'|'intelligent';analysis?:StaticAnalysis;chosen:number[];texts:Record<number,string>;clean?:LocalImage;foreground:boolean;background:string;json:string;logo?:ImportPage['logo']}
type Review={doc:PostDocument; files:Map<string,File>; entries:{name:string;page:PostPage}[]; selected:number; originalUrls:string[]}
type Props={target:CreativeTarget;server?:CarouselServer;brandStore?:BrandKitStore;onCreated?:(c:ServerCarousel)=>void;onClose?:()=>void}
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
async function restoreFlatPatches(item:Item,makeUrl:(b:Blob)=>string):Promise<LocalImage>{
 if(!item.analysis||!item.chosen.length)throw Error('Select detected text that has a safe flat-area candidate, or supply separate artwork.')
 if(item.analysis.width!==item.width||item.analysis.height!==item.height)throw Error('Image orientation differs from OCR. Supply separate artwork.')
 const image=new Image();image.src=item.url;await image.decode()
 const canvas=document.createElement('canvas');canvas.width=item.width;canvas.height=item.height
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas is unavailable.')
 ctx.drawImage(image,0,0)
 for(const i of item.chosen){const line=item.analysis.lines[i];if(!line?.flatFill)throw Error('This text is embedded in a complex region. Use text-free artwork instead.')
  const p=line.patch;ctx.fillStyle=line.flatFill;ctx.fillRect(Math.floor(p.x*item.width),Math.floor(p.y*item.height),Math.ceil((p.x+p.width)*item.width)-Math.floor(p.x*item.width),Math.ceil((p.y+p.height)*item.height)-Math.floor(p.y*item.height))}
 const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('Cannot encode restored artwork.')),'image/png'))
 const file=new File([blob],'restored-'+item.file.name.replace(/\.[^.]+$/,'')+'.png',{type:'image/png'})
 if(file.size>MAX_BYTES)throw Error('Restored image exceeds 20 MB; use separately prepared artwork.')
 return {file,url:makeUrl(file),width:item.width,height:item.height}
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
function CreativeSession({target,server:serverProp,brandStore:storeProp,onCreated,onClose,owner}:Props&{owner:number}){
 const server=useMemo(()=>serverProp??createHttpCarouselServer(carouselsApi),[serverProp])
 const brandStore=useMemo(()=>storeProp??createHttpBrandKitStore(brandKitsApi),[storeProp])
 const [kits,setKits]=useState<BrandKitSummary[]>([]),[kit,setKit]=useState<BrandKit|null>(null),[kitId,setKitId]=useState('')
 const [strategy,setStrategy]=useState<StrategyData|null>(null),[strategyNotice,setStrategyNotice]=useState('')
 const [entryId,setEntryId]=useState(''),[pathway,setPathway]=useState<'direct'|'calendar'|'reference'>('direct')
 const [brief,setBrief]=useState(()=>blankCreativeBrief(target))
 const [mode,setMode]=useState<PromptMode>('complete'),[prompt,setPrompt]=useState(''),[share,setShare]=useState(false)
 const [assetIds,setAssetIds]=useState<number[]>([]),[suggestion,setSuggestion]=useState(''),[quota,setQuota]=useState('')
 const [items,setItems]=useState<Item[]>([]),[review,setReview]=useState<Review|null>(null),[livePreview,setLivePreview]=useState<PostDocument|null>(null)
 const [aiOptions,setAiOptions]=useState<{label:string;text:string;reason:string}[]>([])
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[rights,setRights]=useState(false),[approved,setApproved]=useState(false)
 const [created,setCreated]=useState<ServerCarousel|null>(null),[pending,setPending]=useState<PostDocument|null>(null)
 const reviewUrls=useRef(new Set<string>()),urls=useRef(new Set<string>()),uploaded=useRef(new Map<File,ImageSource>()),alive=useRef(true),lock=useRef(false),kitRequest=useRef(0)
 const {user}=useAuth(),ownerNow=useRef(user?.id);ownerNow.current=user?.id
 const checkOwner=()=>{if(!alive.current||ownerNow.current!==owner)throw Error('Account or workflow changed. No further actions were performed.')}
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
  if(!kit||!strategy||pathway!=='direct'||entryId)return
  const version=strategy.versions.filter(v=>v.brandKitId===kit.id).slice(-1)[0]
  if(version)setBrief(old=>{const enriched=brandBrief(target,kit,version);return {...old,...Object.fromEntries(FIELDS.flatMap(([k])=>!old[k].trim()&&enriched[k]?[ [k,enriched[k]] ]:[]))}})
 },[kit,strategy,pathway,entryId,target])
 const resetReview=()=>{for(const u of reviewUrls.current){URL.revokeObjectURL(u);urls.current.delete(u)}reviewUrls.current.clear();setReview(null);setApproved(false);setPending(null);setCreated(null)}
 const updateBrief=(patch:Partial<CreativeBrief>)=>{setBrief(b=>({...b,...patch}));setPrompt('');setShare(false);resetReview()}
 const changeKit=async(id:string)=>{
  const request=++kitRequest.current
  for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();uploaded.current.clear();setLivePreview(null)
  setKitId(id);setKit(null);setEntryId('');setPathway('direct');setAssetIds([]);setItems([]);setRights(false);setPrompt('');setShare(false);setSuggestion('');setAiOptions([]);setBrief(blankCreativeBrief(target));resetReview()
  if(!id)return
  try{const loaded=await brandStore.get(Number(id));checkOwner();if(request!==kitRequest.current)return
   const version=strategy?.versions.filter(v=>v.brandKitId===loaded.id).slice(-1)[0]
   setKit(loaded);setAssetIds(loaded.kit.logos[0]?[loaded.kit.logos[0].asset_id]:[]);setBrief(brandBrief(target,loaded,version));void loadKitFonts(loaded.kit,withMediaToken)
  }catch(e){if(alive.current&&request===kitRequest.current)setNotice(errorText(e))}
 }
 const chooseTopic=(id:string)=>{
  if(!kit)return
  const topic=topics.find(t=>t.id===id),v=strategy?.versions.find(s=>s.version===topic?.version)??strategy?.versions.filter(s=>s.brandKitId===kit.id).slice(-1)[0]
  setEntryId(id);setAssetIds(kit.kit.logos[0]?[kit.kit.logos[0].asset_id]:[]);setBrief(brandBrief(target,kit,v,topic));setPrompt('');setShare(false);resetReview()
 }
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setNotice('');try{checkOwner();await fn();checkOwner()}catch(e){if(alive.current)setNotice(errorText(e))}finally{lock.current=false;if(alive.current)setBusy(false)}}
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
 const uploadLocal=async(files:File[])=>{
  if(!kit)throw Error('Select a Brand Kit first.')
  if(files.length+items.length>MAX_BATCH||[...items.map(i=>i.file),...files].reduce((n,f)=>n+f.size,0)>60*1024*1024)throw Error('Choose at most eight images and 60 MB total per batch.')
  const added:Item[]=[]
  for(const file of files){const img=await loadLocal(file,makeUrl);added.push({...img,id:crypto.randomUUID(),selected:target==='carousel'||(!items.length&&!added.length),mode:'quick',chosen:[],texts:{},foreground:false,background:kit.kit.colors.background||'#FFFFFF',json:''})}
  setItems(v=>[...v,...added]);resetReview();setRights(false);setNotice('Images loaded locally. Only chosen, approved artwork will be uploaded.')
 }
 const doAnalysis=async(item:Item)=>{
  const {data}=await assetsApi.analyseStaticCreative(item.file);checkOwner()
  const a=data as StaticAnalysis
  if(!Array.isArray(a.lines)||a.width!==item.width||a.height!==item.height)throw Error('Could not align OCR results with the original image.')
  changeItem(item.id,{analysis:a,chosen:[],texts:{}})
  setNotice(a.lines.length?'Review OCR text and select only suitable components.':'No text detected. Quick Import or artwork + JSON remains available.')
 }
 const preview=async()=>{
  if(!kit)throw Error('Select a Brand Kit.')
  if(pathway==='calendar'&&!entry)throw Error('Select an approved Calendar topic.')
  const chosen=items.filter(i=>i.selected)
  if(!chosen.length||target!=='carousel'&&chosen.length!==1)throw Error('Select the artwork to import.')
  for(const u of reviewUrls.current){URL.revokeObjectURL(u);urls.current.delete(u)}reviewUrls.current.clear();setReview(null);setApproved(false)
  const temporaryUrl=(blob:Blob)=>{const u=makeUrl(blob);reviewUrls.current.add(u);return u}
  const files=new Map<string,File>(),pages:PostPage[]=[],format=selectedFormat(brief)
  for(const item of chosen){
   files.set(item.url,item.file)
   let art:LocalImage|undefined,texts:LayoutText[]=[]
   const originalFormat=formatOf(item)
   if(item.mode==='intelligent'){
    if(item.clean)art=item.clean
    else art=await restoreFlatPatches(item,temporaryUrl)
    if(!item.foreground&&Math.abs(art.width/art.height-item.width/item.height)>.025)throw Error('Clean full-canvas artwork must match the original proportions. For isolated product artwork, choose independent artwork.')
    if(item.json.trim())texts=parseCreativeLayout(item.json,originalFormat)
    else texts=item.chosen.map((i,index)=>{const line=item.analysis?.lines[i];if(!line)throw Error('Review the detected text before reconstruction.');return {...ocrLayout(line,originalFormat,index),text:item.texts[i]??line.text}}).filter(t=>t.text.trim())
    if(!item.clean&&item.json.trim())throw Error('JSON import needs separately supplied clean artwork; use detected text for flat patches.')
    if(!texts.length&&!item.clean)throw Error('Select at least one reconstructable text layer.')
    files.set(art.url,art.file)
   }
   let logo=item.logo
   if(logo?.position==='auto'){
    const samples=await localDetail(art??item,item.mode==='intelligent'&&item.foreground,item.background)
    const ink=await logoInk(logo.assetId,makeUrl);checkOwner()
    logo={...logo,rect:suggestLogoPlacement(originalFormat,texts,samples,ink,item.foreground)}
   }
   texts=texts.map(t=>({...t,role:brief.cta.trim()&&t.text.trim()===brief.cta.trim()?'primary_cta':brief.headline.trim()&&t.text.trim()===brief.headline.trim()?'primary_headline':t.role}))
   const source:ImportPage={original:localSource(item.url),artwork:art?localSource(art.url):undefined,texts,name:item.file.name,foreground:item.mode==='intelligent'&&item.foreground,background:item.background,logo}
   const page=nativeImportPage(originalFormat,source,kit)
   const temporary=buildExternalDocument(brief,kit,[page])
   // Fit the COMPLETE original canvas, including OCR coordinates, to the target.
   pages.push(resizeDocument({...temporary,format:originalFormat},format,'fit').pages[0])
  }
  const doc=buildExternalDocument(brief,kit,pages,entry)
  const alternatives=pages.length===1&&chosen[0].mode==='intelligent'&&chosen[0].foreground?externalAlternatives(doc,kit,brief.brandMode):[{name:'Reviewed import',page:pages[0]}]
  const errors=validatePostDocument(doc)
  if(!errors.ok)throw Error(errors.errors.slice(0,3).join('; '))
  setApproved(false);setPending(null);setReview({doc,files,entries:alternatives,selected:0,originalUrls:chosen.map(i=>i.url)})
  setNotice('Review the complete composition and choose the permanent master. No project or assets have been saved yet.')
 }
 const chosenDoc=review?{...review.doc,pages:review.doc.pages.map((p,i)=>i===0?review.entries[review.selected].page:p)}:null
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
   for(const [url,file] of review.files)sources.set(url,await uploadSource(url,file))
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
  const made=await persistExternalMaster(server,doc,kit,target==='reel'?undefined:entry);checkOwner()
  setCreated(made);setNotice('Selected permanent editable master saved. Other alternatives were not uploaded.')
  onCreated?.(made)
 }
 const allCore=FIELDS.filter(([k])=>coreFields.has(k)),advanced=FIELDS.filter(([k])=>!coreFields.has(k))
 const field=([key,name]:typeof FIELDS[number])=><label key={key} className={label}>{name}<textarea rows={key==='copy'||key==='instructions'?3:1} maxLength={4000} className={input} value={brief[key]} onChange={e=>updateBrief({[key]:e.target.value})}/></label>
 return <BrandTokensContext.Provider value={brandTokens??{}}><div className="max-w-6xl mx-auto p-4 space-y-4 text-foreground">
  <header className="flex flex-wrap justify-between items-center gap-2"><div><h1 className="text-2xl font-semibold">Import External AI Creative</h1><p className="text-sm text-muted-foreground">Prepare the brief, work manually in WhatsApp Meta AI, then review and edit in Content Studio.</p></div>{onClose?<button className={btn} disabled={busy} onClick={onClose}>Close</button>:<a className={btn} href={target==='carousel'?'/carousel-creator':target==='reel'?'/reel-creator':'/post-creator-v2'}>Return to {target==='reel'?'Reel':target==='carousel'?'Carousel':'Post'} Creator</a>}</header>
  {notice&&<p className="rounded border border-border p-3 text-sm" role="status">{notice}</p>}
  <fieldset disabled={busy||!!pending||!!created} className="space-y-4 min-w-0">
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
    <button className={primary} disabled={!kit||!brief.topic.trim()||pathway==='calendar'&&!entry} onClick={()=>{if(kit){setPrompt(generateExternalPrompt(brief,kit,mode));setShare(false);setSuggestion('')}}}>Generate Creative Prompt</button>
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
    <p className="text-sm">Open WhatsApp Meta AI manually, paste the copied prompt and attach only approved assets. Review the result, download the chosen images, and import below. No Meta AI automation or ChatGPT subscription API is used.</p>
   </section>
   <section className={box}><h2 className="font-semibold">3. Select imported artwork</h2>
    <label className={label}>External creatives (PNG, JPEG, WebP, SVG → PNG)<input className={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" multiple disabled={!kit} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void run(()=>uploadLocal(files))}}/></label>
    {items.map(item=><article key={item.id} className="rounded border border-border p-3 space-y-2">
     <div className="flex gap-3 items-start"><img className="w-28 max-h-40 object-contain" src={item.url} alt={item.file.name}/><div className="flex-1 min-w-0"><strong className="break-words text-sm">{item.file.name}</strong><p className="text-xs">{item.width} × {item.height}</p>{item.svgWarnings?.map(w=><p className="text-xs" key={w}>{w} Original SVG remains on your device.</p>)}<label className="flex gap-2 text-sm"><input type={target==='carousel'?'checkbox':'radio'} name="creative-selection" checked={item.selected} onChange={e=>{if(target==='carousel')changeItem(item.id,{selected:e.target.checked});else{setItems(v=>v.map(i=>({...i,selected:i.id===item.id})));resetReview()}}}/> {target==='carousel'?'Include as slide':'Select preferred creative'}</label>
      <label className={label}>Import method<select className={input} value={item.mode} onChange={e=>changeItem(item.id,{mode:e.target.value as Item['mode']})}><option value="quick">Quick Import · flattened artwork</option><option value="intelligent">Intelligent Import · reviewed editable components</option></select></label>
      <button className={btn} onClick={()=>{setItems(v=>v.filter(i=>i.id!==item.id));resetReview()}}>Remove from batch</button></div></div>
     {item.mode==='intelligent'&&<div className="space-y-2"><p className="text-xs">Local OCR identifies text; font, colour and placement are approximate. Flat-area replacement may obscure surrounding details. Complex text requires a separate text-free artwork.</p>
      <button className={btn} onClick={()=>void run(()=>doAnalysis(item))}>Analyse static creative</button>
      {item.analysis&&<><p className="text-xs">{item.analysis.lines.length} detected lines · measured OCR confidence</p><div className="flex gap-1">{item.analysis.palette.map(c=><span className="border border-border w-8 h-6" key={c} style={{background:c}} title={c}/>)}</div>
       {item.analysis.lines.map((line,i)=><div className="border border-border rounded p-2 grid gap-1" key={i}><label className="text-sm flex gap-2"><input type="checkbox" disabled={!item.clean&&!line.flatFill} checked={item.chosen.includes(i)} onChange={e=>changeItem(item.id,{chosen:e.target.checked?[...item.chosen,i]:item.chosen.filter(v=>v!==i)})}/> {Math.round(line.confidence*100)}% OCR · {line.flatFill?'Approximate flat-area candidate':item.clean?'Use separate artwork':'Complex raster region — unavailable'}</label><input className={input} value={item.texts[i]??line.text} onChange={e=>changeItem(item.id,{texts:{...item.texts,[i]:e.target.value}})}/></div>)}
       {item.analysis.limitations.map(l=><p className="text-xs text-muted-foreground" key={l}>{l}</p>)}</>}
      <label className={label}>Optional separate text-free artwork / transparent product image<input className={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(async()=>changeItem(item.id,{clean:await loadLocal(f,makeUrl)}))}}/></label>
      {item.clean&&<button className={btn} onClick={()=>void run(async()=>{
       const {data}=await assetsApi.separateStaticArtwork(item.clean!.file);checkOwner()
       const result=await loadLocal(new File([data],'separated-'+item.clean!.file.name.replace(/\.[^.]+$/,'')+'.png',{type:'image/png'}),makeUrl)
       changeItem(item.id,{clean:result,foreground:true});setNotice('Approximate foreground separation ready for review. Original source remains on your device; the uploaded original creative remains unchanged.')
      })}>Attempt local foreground separation (approximate)</button>}
      {item.clean&&<div className="flex gap-2 items-center"><img src={item.clean.url} className="w-20 max-h-24 object-contain" alt="Separate artwork"/><button className={btn} onClick={()=>changeItem(item.id,{clean:undefined,chosen:item.chosen.filter(i=>item.analysis?.lines[i]?.flatFill),foreground:false,json:''})}>Remove separate artwork</button></div>}
      {item.clean&&<><label className="flex gap-2 text-sm"><input type="checkbox" checked={item.foreground} onChange={e=>changeItem(item.id,{foreground:e.target.checked})}/> Isolated artwork (native independent image and editable solid background)</label><label className={label}>Optional artwork + JSON layout<textarea className={input} rows={3} value={item.json} onChange={e=>changeItem(item.id,{json:e.target.value})} placeholder='{"layers":[{"text":"Headline","x":0.1,"y":0.08,"width":0.8,"fontSize":0.06,"fontWeight":700,"color":"#122233","align":"left","fontFamily":"Arial"}]}'/></label></>}
     </div>}
     <div className="grid gap-2 sm:grid-cols-2"><label className={label}>Canvas background<input type="color" value={/^#[\da-f]{6}$/i.test(item.background)?item.background:'#FFFFFF'} onChange={e=>changeItem(item.id,{background:e.target.value})}/></label>
     <label className={label}>Add original approved logo<select className={input} value={item.logo?.assetId??''} onChange={e=>changeItem(item.id,{logo:e.target.value?{assetId:Number(e.target.value),position:'auto'}:undefined})}><option value="">Do not add an overlay logo</option>{kit?.kit.logos.map(l=><option key={l.id} value={l.asset_id}>{l.label}</option>)}</select></label>
     {item.logo&&<label className={label}>Logo placement (review visually)<select className={input} value={item.logo.position} onChange={e=>changeItem(item.id,{logo:{...item.logo!,position:e.target.value as NonNullable<Item['logo']>['position']}})}><option value="auto">Recommend on clear space & contrast</option>{['top-left','top-center','top-right','bottom-left','bottom-center','bottom-right'].map(p=><option key={p}>{p}</option>)}</select></label>}</div>
     {item.logo&&<p className="text-xs">The official logo is a separate proportional image. Automatic placement considers detected text, local image detail and contrast; check the preview. Baked-in logos cannot be removed automatically.</p>}
    </article>)}
    <label className="text-sm flex gap-2"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have rights to use the imported creative, references and artwork commercially.</label>
    <button className={primary} disabled={!kit||!items.some(i=>i.selected)||!rights} onClick={()=>void run(preview)}>Review import before saving</button>
   </section>
  </fieldset>
  {review&&chosenDoc&&<section className={box}><h2 className="font-semibold">4. Compare original and proposed native master</h2>
   <div className="grid gap-3 sm:grid-cols-2">{chosenDoc.pages.map((page,i)=><div className="grid grid-cols-2 gap-2 border border-border rounded p-2" key={page.id}><div><p className="text-xs">Original {i+1}</p><img src={review.originalUrls[i]} className="w-full object-contain" alt="Original uploaded creative"/></div><div><p className="text-xs">Proposed {i+1}</p><SlideView doc={chosenDoc} pageId={page.id}/></div></div>)}</div>
   {review.entries.length>1&&<div className="grid gap-2 grid-cols-2 md:grid-cols-4">{review.entries.map((alt,i)=><button key={i} disabled={busy||!!pending||!!created} aria-pressed={review.selected===i} className={'rounded border p-2 '+(i===review.selected?'border-primary':'border-border')} onClick={()=>{setReview(r=>r?{...r,selected:i}:r);setApproved(false)}}><SlideView doc={{...chosenDoc,pages:[alt.page]}} pageId={alt.page.id}/><span className="text-xs">{alt.name}</span></button>)}</div>}
   {chosenDoc.pages.flatMap((p,i)=>compositionQuality(p,chosenDoc.format,brandTokens).map(issue=><p className="text-xs text-muted-foreground" key={p.id+issue}>Slide {i+1} · {issue}</p>))}
   <p className="text-xs">Alternatives are temporary. Only independently separated artwork supports reliable layout variations; baked pixels remain raster. Preview and manually refine in the Common Design Engine after saving.</p>
   <button className={btn} disabled={busy} onClick={()=>setLivePreview(chosenDoc)}>Open Universal Live Preview</button>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={approved} disabled={busy||!!pending||!!created} onChange={e=>setApproved(e.target.checked)}/> Approve this selected composition as the permanent master.</label>
   {!created&&<button className={primary} disabled={busy||!approved||!rights} onClick={()=>void run(saveMaster)}>{busy?'Saving…':pending?'Retry saving master / Calendar link':'Save approved master'}</button>}
   {pending&&!created&&<p className="text-xs">Upload references are retained for retry. If Calendar linking fails, the saved master is not overwritten. Retry before leaving.</p>}
   {created&&<div className="flex flex-wrap gap-2"><a className={primary} href={target==='carousel'?'/carousel-creator?doc='+encodeURIComponent(created.id):'/post-creator-v2?draft='+encodeURIComponent(created.id)}>Open editable master</a>{target==='reel'&&<span className="text-xs self-center">Artwork master ID: <code>{created.id}</code></span>}{target==='reel'&&<a className={btn} href="/reel-creator">Open Reel Creator → import this saved native artwork in the scene editor</a>}</div>}
  </section>}
  {livePreview&&<UniversalLivePreview doc={livePreview} kit={kit} onClose={()=>setLivePreview(null)}/>}
 </div></BrandTokensContext.Provider>
}
