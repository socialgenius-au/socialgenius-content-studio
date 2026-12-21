import {useEffect,useState} from 'react'
import {assetsApi,uploadApi} from '../../api/client'
import type {BrandKitStore} from '../../lib/carousel/assetsStore'
import type {BrandKit,KitLogo} from '../../lib/carousel/brandKit'
import {logoVariantPixels,paletteFingerprint,type LogoVariant} from '../../lib/carousel/logoVariants'
import {storedUrlFor} from '../../pages/carousel-creator/components/ImagePicker'
import type {Asset} from '../../types'
const variantNames:Record<LogoVariant,string>={brand:'Brand colours',white:'White',black:'Black',gold:'Gold'}
type Preview={kind:LogoVariant;blob:Blob;url:string}
export default function BrandLogoVariants({store,kitId,onSaved,onApply,allowAll=false,disabled=false}:{store:BrandKitStore;kitId:number;onSaved?:(k:BrandKit)=>void;onApply?:(logo:KitLogo,all:boolean)=>void;disabled?:boolean;allowAll?:boolean}){
 const [kit,setKit]=useState<BrandKit|null>(null),[source,setSource]=useState<number|null>(null),[previews,setPreviews]=useState<Preview[]>([]),[fingerprint,setFingerprint]=useState(''),[tolerance,setTolerance]=useState(24),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[background,setBackground]=useState('checker'),[all,setAll]=useState(false)
 useEffect(()=>{let live=true;store.get(kitId).then(k=>{if(live){setKit(k);setSource(k.kit.logos.find(l=>!l.label.includes('· CIQE'))?.asset_id??null)}}).catch(()=>{if(live)setStatus('Saved Brand Kit unavailable.')});return()=>{live=false}},[kitId,store])
 useEffect(()=>()=>previews.forEach(p=>URL.revokeObjectURL(p.url)),[previews])
 async function generate(){
  setBusy(true);setStatus('');setPreviews([])
  try{
   const latest=await store.get(kitId),master=latest.kit.logos.find(l=>l.asset_id===source&&!l.label.includes('· CIQE'))
   if(!master)throw Error('Choose a preserved master logo.')
   const image=await createImageBitmap((await assetsApi.download(master.asset_id)).data as Blob)
   try{
    if(image.width*image.height>12_000_000)throw Error('Use a logo smaller than 12 megapixels.')
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height
    const ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0)
    const output=logoVariantPixels(ctx.getImageData(0,0,image.width,image.height).data,image.width,image.height,latest.kit.colors,tolerance)
    canvas.width=output.width;canvas.height=output.height
    const items:Preview[]=[]
    for(const kind of Object.keys(output.variants) as LogoVariant[]){
     ctx.putImageData(new ImageData(new Uint8ClampedArray(output.variants[kind]),output.width,output.height),0,0)
     const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG creation failed')),'image/png'))
     items.push({kind,blob,url:URL.createObjectURL(blob)})
    }
    setPreviews(items);setFingerprint(paletteFingerprint(latest.kit.colors));setKit(latest)
    setStatus(output.sourceMatte?'Source matte removed, including enclosed background. Review all edges before approval.':'Source already transparent; any remaining rectangle may be the canvas container.')
   }finally{image.close()}
  }catch(e){setStatus(e instanceof Error?e.message:'Logo preview failed.')}finally{setBusy(false)}
 }
 async function approve(){
  if(!previews.length)return
  setBusy(true);setStatus('')
  try{
   const latest=await store.get(kitId)
   if(paletteFingerprint(latest.kit.colors)!==fingerprint)throw Error('Brand colours changed. Regenerate previews before approving.')
   const logos:KitLogo[]=[]
   for(const p of previews){
    const asset=(await uploadApi.upload(new File([p.blob],'logo-'+p.kind+'.png',{type:'image/png'}))).data as Asset
    logos.push({id:crypto.randomUUID(),label:variantNames[p.kind]+' · CIQE '+fingerprint.replace(/#/g,''),asset_id:asset.id,url:storedUrlFor(asset)})
   }
   const current=await store.get(kitId)
   if(paletteFingerprint(current.kit.colors)!==fingerprint)throw Error('Brand colours changed during upload. No approved logos were overwritten.')
   const saved=await store.update(current.id,current.name,{...current.kit,logos:[...current.kit.logos,...logos]})
   setKit(saved);onSaved?.(saved);setPreviews([]);setStatus('Approved transparent variants saved centrally; master retained.')
  }catch(e){setStatus(e instanceof Error?e.message:'Approval failed.')}finally{setBusy(false)}
 }
 const variants=kit?.kit.logos.filter(l=>l.label.includes('· CIQE'))??[]
 const stale=variants.length>0&&!variants.some(l=>l.label.endsWith(paletteFingerprint(kit!.kit.colors).replace(/#/g,'')))
 return <section className="space-y-2 p-2 border rounded" aria-label="Coordinated transparent logos">
 <strong>Coordinated transparent logos</strong>
 {kit&&<><div className="flex gap-1">{[kit.kit.colors.primary,kit.kit.colors.secondary,kit.kit.colors.accent].map((c,i)=><span key={i} title={c??'Not set'} style={{background:c,width:22,height:22,border:'1px solid currentColor'}}/>)}</div>
 <small>Current saved Brand Kit · {kit.name}. {stale?'Colours changed. Regenerate and approve new variants.':'Master logo is preserved.'}</small>
 <label className="block">Master logo<select className="w-full bg-background border rounded" value={source??''} onChange={e=>{setSource(+e.target.value);setPreviews([])}}>{kit.kit.logos.filter(l=>!l.label.includes('· CIQE')).map(l=><option key={l.id} value={l.asset_id}>{l.label}</option>)}</select></label>
 <label className="block">Colour tolerance<input type="range" min={0} max={80} value={tolerance} onChange={e=>{setTolerance(+e.target.value);setPreviews([])}}/></label>
 <button disabled={busy||disabled||source===null} onClick={()=>void generate()}>Generate / regenerate logo previews</button>
 {previews.length>0&&<><label>Preview background<select value={background} onChange={e=>setBackground(e.target.value)}><option value="checker">Transparency grid</option><option value="light">Light</option><option value="dark">Dark</option><option value="brand">Brand background</option></select></label><div className="grid grid-cols-2 gap-2">{previews.map(p=><div key={p.kind}><div style={{height:90,background:background==='checker'?'conic-gradient(#bbb 25%,#fff 0 50%,#bbb 0 75%,#fff 0) 0 0/16px 16px':background==='light'?'white':background==='dark'?'#181818':kit.kit.colors.background??kit.kit.colors.primary}}><img src={p.url} alt={variantNames[p.kind]+' transparent logo preview'} style={{width:'100%',height:'100%',objectFit:'contain'}}/></div>{variantNames[p.kind]}</div>)}</div>
 <button disabled={busy||disabled} onClick={()=>void approve()}>Approve and save all four variants</button></>}
 {onApply&&variants.length>0&&<>{allowAll&&<label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> Apply matching logo across all slides</label>}{variants.map(l=><button className="block" key={l.id} disabled={disabled||busy} onClick={()=>onApply(l,all)}>Apply {l.label.split(' · ')[0]}</button>)}</>}
 </>}
 {(busy||status)&&<small role="status" className="block">{busy?'Processing logo variants…':status}</small>}
 </section>
}
