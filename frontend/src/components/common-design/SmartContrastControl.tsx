import {useEffect,useRef,useState} from 'react'
import {resolveColor,type DocumentFormat,type PostPage,type TextElement,type TextComposition} from '../../lib/postDocument'
import {useBrandTokens} from '../../lib/carousel/brandContext'
import {suggestSmartContrast} from '../../lib/carousel/composition'
import {analyseComposition} from '../../lib/carousel/compositionAnalysis'

type Readability=NonNullable<TextComposition['readability']>
export default function SmartContrastControl({element,page,format,update}:{element:TextElement;page:PostPage;format:DocumentFormat;update:(patch:Partial<TextElement>)=>void}){
 const tokens=useBrandTokens(),[busy,setBusy]=useState(false),[status,setStatus]=useState('')
 const current=useRef(element),generation=useRef(0)
 current.current=element
 useEffect(()=>()=>{generation.current++},[])
 const r=element.composition?.readability
 const patch=(readability?:Readability)=>update({composition:{mode:'independent',...current.current.composition,readability}})
 const adjust=(v:Partial<Readability>)=>{generation.current++;setBusy(false);if(r)patch({...r,kind:'soft',...v})}
 const suggest=async()=>{
  const version=++generation.current
  const original=current.current
  setBusy(true);setStatus('')
  const color=resolveColor(original.style.color,tokens)
  if(!original.composition?.readability)patch(suggestSmartContrast(original,format,[],color))
  let samples:Awaited<ReturnType<typeof analyseComposition>>=[]
  try{samples=await analyseComposition(page,format,tokens,element.id)}catch{/* local fallback */}
  if(version!==generation.current)return
  setBusy(false)
  const latest=current.current
  if(latest.id!==original.id||latest.locked||latest.x!==original.x||latest.y!==original.y||latest.width!==original.width||latest.height!==original.height||latest.content!==original.content||resolveColor(latest.style.color,tokens)!==color)return
  patch(suggestSmartContrast(original,format,samples,color))
  setStatus(samples.length?'Suggested from the artwork under the text.':'Suggested from text colour; photo pixels unavailable.')
 }
 return <section className="space-y-2 rounded border border-border p-2" aria-label="Smart Contrast">
  <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" aria-label="Enable Smart Contrast" checked={!!r} disabled={element.locked} onChange={e=>{if(e.target.checked)void suggest();else{generation.current++;setBusy(false);setStatus('');patch(undefined)}}}/> Smart Contrast</label>
  <small className="block text-muted-foreground">Feathered light or dark contrast behind editable text, without a solid box.</small>
  <button type="button" className="rounded border border-border px-2 py-1 text-xs" disabled={busy||element.locked} onClick={()=>void suggest()}>{busy?'Analysing…':'Auto suggest contrast'}</button>
  {r&&<><label className="block text-xs">Contrast strength · {Math.round(r.opacity*100)}%<input className="w-full" type="range" aria-label="Contrast strength" min={0} max={100} value={Math.round(r.opacity*100)} disabled={element.locked} onChange={e=>adjust({opacity:Number(e.target.value)/100})}/></label>
  <label className="block text-xs">Feathering · {Math.round((r.feather??.65)*100)}%<input className="w-full" type="range" aria-label="Contrast feathering" min={10} max={100} value={Math.max(10,Math.round((r.feather??.65)*100))} disabled={element.locked} onChange={e=>adjust({feather:Number(e.target.value)/100})}/></label>
  <div className="flex gap-2"><button type="button" className="rounded border border-border px-2 py-1 text-xs" disabled={element.locked} onClick={()=>adjust({color:'#000000'})}>Dark</button><button type="button" className="rounded border border-border px-2 py-1 text-xs" disabled={element.locked} onClick={()=>adjust({color:'#FFFFFF'})}>Light</button></div></>}
  {status&&<small role="status" className="block">{status}</small>}
  {element.box?.fill&&r&&<small className="block">Turn off the existing filled background separately if you want only the feathered contrast.</small>}
 </section>
}
