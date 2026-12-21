import BrandLogoVariants from './BrandLogoVariants'
import {approvedLogoPatch} from '../../lib/carousel/logoVariants'
import type {KitLogo} from '../../lib/carousel/brandKit'
import {useEffect,useRef,useState} from 'react'
import {assetsApi,brandKitsApi,uploadApi} from '../../api/client'
import {withMediaToken} from '../../api/mediaAccess'
import {createHttpBrandKitStore} from '../../lib/carousel/assetsStore'
import type {BrandKitSummary} from '../../lib/carousel/brandKit'
import {transparentLogoPixels} from '../../lib/carousel/logoTransparency'
import type {ImageElement} from '../../lib/postDocument'
import type {Asset} from '../../types'
import {storedUrlFor} from '../../pages/carousel-creator/components/ImagePicker'

const store=createHttpBrandKitStore(brandKitsApi)
const btn='rounded border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50'
type Source=Extract<ImageElement['source'],{kind:'asset'}>&{url:string}
export default function LogoBackgroundTools({element,brandKitId,update,applyAll}:{element:ImageElement;brandKitId?:number|null;update:(patch:Partial<ImageElement>)=>void;applyAll?:(logo:KitLogo)=>void}){
 const [open,setOpen]=useState(false),[tolerance,setTolerance]=useState(24),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('')
 const [preview,setPreview]=useState<{blob:Blob;url:string;source:string;tolerance:number}|null>(null)
 const [applied,setApplied]=useState<Source|null>(null),[kits,setKits]=useState<BrandKitSummary[]|null>(null),[kitId,setKitId]=useState<number|null>(null)
 const current=useRef(element),alive=useRef(true)
 current.current=element
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview])
 const source:Source|null=element.source.kind==='asset'&&element.source.url?{...element.source,url:element.source.url}:null
 const sourceUrl=source?.url
 useEffect(()=>{setPreview(null);setError('');setStatus('');setKits(null);setApplied(v=>v?.url===sourceUrl?v:null)},[sourceUrl])
 if(!source)return null
 const same=(url:string)=>alive.current&&!current.current.locked&&current.current.source.kind==='asset'&&current.current.source.url===url
 const process=async()=>{
  setBusy(true);setError('');setPreview(null);setStatus('')
  try{
   const blob=source.assetId!=null?(await assetsApi.download(source.assetId)).data as Blob:await fetch(withMediaToken(source.url)).then(r=>{if(!r.ok)throw Error('Logo image unavailable');return r.blob()})
   const bitmap=await createImageBitmap(blob)
   let png:Blob
   try{
    if(bitmap.width*bitmap.height>12_000_000)throw Error('Use a logo smaller than 12 megapixels.')
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height
    const c=canvas.getContext('2d');if(!c)throw Error('Canvas unavailable')
    c.drawImage(bitmap,0,0)
    const pixels=c.getImageData(0,0,canvas.width,canvas.height)
    pixels.data.set(transparentLogoPixels(pixels.data,canvas.width,canvas.height,tolerance))
    c.putImageData(pixels,0,0)
    png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG unavailable')),'image/png'))
   }finally{bitmap.close()}
   if(same(source.url))setPreview({blob:png,url:URL.createObjectURL(png),source:source.url,tolerance})
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not process logo.')}
  finally{if(alive.current)setBusy(false)}
 }
 const apply=async()=>{
  if(!preview||!same(preview.source)||preview.tolerance!==tolerance)return
  setBusy(true);setError('')
  try{
   const asset=(await uploadApi.upload(new File([preview.blob],'transparent-logo.png',{type:'image/png'}))).data as Asset
   const next:Source={kind:'asset',assetId:asset.id,url:storedUrlFor(asset)}
   if(!same(preview.source))return
   const c=current.current.composition
   update({source:next,frameFill:undefined,...(c?.container?{composition:{...c,container:{...c.container,fillOpacity:0}}}:{})})
   setApplied(next);setPreview(null);setOpen(true)
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not save transparent logo.')}
  finally{if(alive.current)setBusy(false)}
 }
 const chooseKit=async()=>{
  setBusy(true);setError('')
  try{const list=await store.list();if(alive.current){setKits(list);setKitId(list.some(k=>k.id===brandKitId)?brandKitId!:null)}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not load Brand Kits.')}
  finally{if(alive.current)setBusy(false)}
 }
 const save=async()=>{
  if(kitId==null||!applied?.assetId||!same(applied.url))return
  setBusy(true);setError('');setStatus('')
  try{
   const latest=await store.get(kitId)
   if(!latest.kit.logos.some(l=>l.asset_id===applied.assetId)){
    await store.update(latest.id,latest.name,{...latest.kit,logos:[...latest.kit.logos,{id:crypto.randomUUID(),label:(element.name+' (transparent)').slice(0,60),asset_id:applied.assetId,url:applied.url}]})
   }
   if(alive.current){setStatus('Transparent logo saved to Brand Kit. Original retained.');setKits(null)}
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not save to Brand Kit.')}
  finally{if(alive.current)setBusy(false)}
 }
 return <section className="space-y-2 rounded border border-border p-2" aria-label="Logo background tools">
  <button type="button" className={btn} disabled={element.locked||busy} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Remove Logo Background</button>
  {open&&<>
   <small className="block text-muted-foreground">Remove a solid-colour matte locally. Preview carefully if the artwork uses the same colour.</small>
   <label className="block text-xs">Colour tolerance · {tolerance}<input type="range" className="w-full" aria-label="Logo colour tolerance" min={0} max={80} value={tolerance} disabled={busy||element.locked} onChange={e=>{setTolerance(Number(e.target.value));setPreview(null)}}/></label>
   <button type="button" className={btn} disabled={busy||element.locked} onClick={()=>void process()}>Preview transparency</button>
   {preview&&<><div style={{backgroundColor:'#fff',backgroundImage:'conic-gradient(#bbb 25%,#fff 0 50%,#bbb 0 75%,#fff 0)',backgroundSize:'16px 16px'}}><img className="mx-auto max-h-36 max-w-full object-contain" alt="Transparent logo preview" src={preview.url}/></div>
   <button type="button" className={btn} disabled={busy||element.locked} onClick={()=>void apply()}>Apply transparent logo</button></>}
   {applied?.url===source.url&&<><small className="block">Transparent PNG applied. Original logo retained.</small><button type="button" className={btn} disabled={busy||element.locked} onClick={()=>void chooseKit()}>Save transparent logo to Brand Kit</button></>}
   {kits&&<><label className="block text-xs">Brand Kit<select className="w-full rounded border border-border bg-background p-1" aria-label="Destination Brand Kit" value={kitId??''} onChange={e=>setKitId(e.target.value?Number(e.target.value):null)}><option value="">Choose a Brand Kit</option>{kits.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label><button type="button" className={btn} disabled={busy||kitId==null} onClick={()=>void save()}>Save logo</button></>}
   {brandKitId&&<BrandLogoVariants store={store} kitId={brandKitId} allowAll={!!applyAll} disabled={element.locked} onApply={(logo,all)=>{if(all&&applyAll){if(window.confirm('Apply this approved transparent logo to matching logos on all slides?'))applyAll(logo)}else update(approvedLogoPatch(element,logo))}}/>}
   {busy&&<small role="status" className="block">Processing…</small>}
   {status&&<small role="status" className="block">{status}</small>}
   {error&&<small role="alert" className="block text-destructive">{error}</small>}
  </>}
 </section>
}
