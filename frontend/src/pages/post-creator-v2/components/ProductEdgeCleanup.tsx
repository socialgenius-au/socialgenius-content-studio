import {useEffect,useRef,useState} from 'react'
import {assetsApi,uploadApi} from '../../../api/client'
import {useAuth} from '../../../contexts/AuthContext'
import {cleanWhiteEdgePixels} from '../../../lib/creative/whiteEdgeCleanup'
import type {ImageElement} from '../../../lib/postDocument'
import type {Asset} from '../../../types'
import {storedUrlFor} from '../../carousel-creator/components/ImagePicker'

const button='rounded border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50'
type Preview={blob:Blob;url:string;assetId:number;strength:number}
export default function ProductEdgeCleanup({image,update}:{image:ImageElement;update:(patch:Partial<ImageElement>)=>void}){
 const assetId=image.source.kind==='asset'?image.source.assetId:undefined
 const {user}=useAuth()
 const current=useRef({image,userId:user?.id});current.current={image,userId:user?.id}
 const alive=useRef(true),[open,setOpen]=useState(false),[strength,setStrength]=useState(55),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview])
 useEffect(()=>{setPreview(null);setError('')},[assetId,image.id,user?.id])
 const matches=(id:number,owner:number|undefined)=>alive.current&&current.current.userId===owner&&!current.current.image.locked&&current.current.image.id===image.id&&current.current.image.source.kind==='asset'&&current.current.image.source.assetId===id
 if(assetId==null||image.role==='brand_logo'||image.role==='background_graphic')return null
 async function prepare(){
  if(assetId==null||busy||image.locked)return
  const owner=user?.id
  setBusy(true);setError('');setPreview(null);setStatus('')
  try{
   const blob=(await assetsApi.download(assetId)).data as Blob
   const bitmap=await createImageBitmap(blob)
   let png:Blob
   try{
    if(bitmap.width*bitmap.height>12_000_000)throw Error('Choose an image under 12 megapixels.')
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas is unavailable.')
    ctx.drawImage(bitmap,0,0)
    const data=ctx.getImageData(0,0,canvas.width,canvas.height)
    const result=cleanWhiteEdgePixels(data.data,canvas.width,canvas.height,strength)
    if(!result.changed){if(matches(assetId,owner))setStatus('No light edge detected at this strength. Try a higher strength.');return}
    data.data.set(result.pixels);ctx.putImageData(data,0,0)
    png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('Cannot create PNG.')),'image/png'))
   }finally{bitmap.close()}
   if(matches(assetId,owner))setPreview({blob:png,url:URL.createObjectURL(png),assetId,strength})
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not clean image edges.')}
  finally{if(alive.current)setBusy(false)}
 }
 async function apply(){
  const owner=user?.id
  if(!preview||busy||preview.strength!==strength||!matches(preview.assetId,owner))return
  setBusy(true);setError('')
  try{
   const name=image.name.replace(/[^\w -]/g,'-').slice(0,70)+'-clean-edges.png'
   const asset=(await uploadApi.upload(new File([preview.blob],name,{type:'image/png'}))).data as Asset
   if(!asset.id||!storedUrlFor(asset))throw Error('Unable to save cleaned image.')
   if(!matches(preview.assetId,owner))return
   update({source:{kind:'asset',assetId:asset.id,url:storedUrlFor(asset)}})
   setPreview(null);setStatus('Cleaned image applied. Use Undo to restore the original.')
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not save cleaned image.')}
  finally{if(alive.current)setBusy(false)}
 }
 return <section className="space-y-2 rounded border border-border p-2" aria-label="Product edge cleanup">
  <button type="button" className={button} aria-expanded={open} disabled={image.locked||busy} onClick={()=>setOpen(v=>!v)}>Clean white shadow / edges</button>
  {open&&<>
   <p className="text-xs">Remove light fringe around an existing transparent cutout. Preview first: white product details may also be affected.</p>
   <label className="block text-xs">Cleanup strength · {strength}%<input type="range" aria-label="Cleanup strength" min={10} max={100} step={5} value={strength} disabled={busy||image.locked} className="w-full" onChange={e=>{setStrength(Number(e.target.value));setPreview(null);setStatus('')}}/></label>
   <button type="button" className={button} disabled={busy||image.locked} onClick={()=>void prepare()}>Preview cleanup</button>
   {preview&&<><div style={{backgroundColor:'#4e4e4e',backgroundImage:'conic-gradient(#666 25%,#444 0 50%,#666 0 75%,#444 0)',backgroundSize:'16px 16px'}}><img className="mx-auto max-h-40 max-w-full object-contain" alt="Cleaned product preview" src={preview.url}/></div>
    <button type="button" className={button} disabled={busy||image.locked} onClick={()=>void apply()}>Apply cleaned image</button></>}
   {busy&&<small role="status">Processing image…</small>}
   {status&&<small role="status" className="block">{status}</small>}
   {error&&<small role="alert" className="block text-destructive">{error}</small>}
  </>}
 </section>
}
