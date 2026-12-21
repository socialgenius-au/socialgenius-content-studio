import {useEffect,useRef,useState} from 'react'
import {brandKitsApi} from '../../api/client'
import {createHttpBrandKitStore} from '../../lib/carousel/assetsStore'
import {kitIdOf,type BrandKit} from '../../lib/carousel/brandKit'
import {PALETTE_MODES,paletteSuggestions,paletteDocument,type Palette,type PaletteMode,type PaletteScope} from '../../lib/carousel/paletteIntelligence'
import {analyseComposition} from '../../lib/carousel/compositionAnalysis'
import {recommendAdaptiveContrast} from '../../lib/carousel/composition'
import {resolveColor,type PostDocument,type BrandTokens} from '../../lib/postDocument'
const store=createHttpBrandKitStore(brandKitsApi)
export default function PaletteIntelligence({doc,pageId,owner,tokens,onPreview,onApply,onClose}:{doc:PostDocument;pageId:string;owner:string|null;tokens?:BrandTokens;onPreview:(d:PostDocument|null)=>void;onApply:(d:PostDocument)=>void;onClose:()=>void}){
 const [kit,setKit]=useState<BrandKit|null>(null),[mode,setMode]=useState<PaletteMode>(kitIdOf(doc)?'respect':'freedom'),[scope,setScope]=useState<PaletteScope>('slide'),[ids,setIds]=useState([pageId]),[preserve,setPreserve]=useState(true),[context,setContext]=useState(''),[custom,setCustom]=useState<Palette['colors']>(['#ffffff','#222222','#537d89']),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[proposal,setProposal]=useState<{base:PostDocument;next:PostDocument}|null>(null)
 const latest=useRef(doc);latest.current=doc
 useEffect(()=>{let live=true;const id=kitIdOf(doc);setKit(null);if(id)store.get(id).then(k=>{if(live)setKit(k)}).catch(()=>{if(live)setMessage('Saved Brand Kit unavailable. Creative Freedom remains available.')});return()=>{live=false}},[doc.context.brand?.brandKitId])
 const page=doc.pages.find(p=>p.id===pageId)!
 const palettes=paletteSuggestions(mode,kit?.kit.colors,[kit?.name,...Object.values(kit?.kit.identity??{}),JSON.stringify(doc.context),context].join(' '))
 const next=(p:Palette)=>paletteDocument(doc,pageId,ids,p,scope,owner,preserve,tokens)
 const apply=(d:PostDocument)=>{onPreview(null);if(JSON.stringify(d.pages)===JSON.stringify(doc.pages)){setMessage('No eligible colours changed. Choose a different palette, select a layer, or explicitly allow literal overrides.');return}onApply(d);setProposal(null);setMessage('Palette applied. Review contrast before export.')}
 async function review(){
  setBusy(true);setMessage('');setProposal(null)
  try{
   const elements=await Promise.all(page.elements.map(async e=>{
    if(e.type!=='text'||e.locked||!e.visible||e.composition?.readability)return e
    const samples=await analyseComposition(page,doc.format,tokens,e.id)
    const r=recommendAdaptiveContrast(e,doc.format,samples,resolveColor(e.style.color,tokens))
    return r?{...e,composition:{mode:'independent' as const,...e.composition,readability:r}}:e
   }))
   if(latest.current!==doc)return
   const d={...doc,pages:doc.pages.map(p=>p.id===pageId?{...p,elements}:p)}
   setProposal({base:doc,next:d});onPreview(d)
   const logos=page.elements.filter(e=>e.type==='image'&&e.role==='brand_logo')
   setMessage((elements.some((e,i)=>e!==page.elements[i])?'Adaptive contrast proposal ready.':'No additional contrast recommended.')+(logos.length?' Review logo background and contrast in selected logo properties; use approved transparent variants.':''))
  }catch{setMessage('Artwork pixels unavailable. No changes made.')}finally{setBusy(false)}
 }
 return <section className="space-y-2 p-2 text-xs" aria-label="Colour Palette Explorer" onPointerLeave={()=>{if(!proposal)onPreview(null)}}>
 <div className="flex justify-between"><strong>Colour Palette Explorer</strong><button onClick={()=>{onPreview(null);onClose()}}>Close</button></div>
 <label>Palette mode<select className="w-full bg-background border rounded" value={mode} onChange={e=>{onPreview(null);setMode(e.target.value as PaletteMode)}}>{PALETTE_MODES.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
 <label>Audience, occasion or objective<input className="w-full bg-background border rounded" value={context} onChange={e=>setContext(e.target.value)} placeholder="Optional context"/></label>
 <label>Apply to<select className="w-full bg-background border rounded" value={scope} onChange={e=>{onPreview(null);setScope(e.target.value as PaletteScope)}}>{[['element','Selected element'],['section','Selected group / section'],['slide','Current slide'],['selected','Selected slides'],['all','All slides']].map(([v,label])=><option key={v} value={v} disabled={['element','section'].includes(v)&&!owner}>{label}</option>)}</select></label>
 {scope==='selected'&&<div className="max-h-24 overflow-auto">{doc.pages.map((p,i)=><label key={p.id} className="block"><input type="checkbox" checked={ids.includes(p.id)} onChange={e=>setIds(v=>e.target.checked?[...v,p.id]:v.filter(id=>id!==p.id))}/> Slide {i+1}</label>)}</div>}
 <label className="block"><input type="checkbox" checked={preserve} onChange={e=>{onPreview(null);setPreserve(e.target.checked)}}/> Preserve explicitly set colours (except selected element)</label>
 <small>Hover to preview on the canvas. Click to apply. Locked elements remain unchanged.</small>
 <div className="grid grid-cols-2 gap-1">{palettes.map(p=><button key={p.name} type="button" title={p.reason} className="border rounded p-1 text-left" onPointerEnter={()=>onPreview(next(p))} onPointerLeave={()=>onPreview(null)} onFocus={()=>onPreview(next(p))} onBlur={()=>onPreview(null)} onClick={()=>apply(next(p))}>{p.name}<span className="flex">{p.colors.map((c,i)=><span key={i} className="h-4 flex-1" style={{background:c}}/>)}</span></button>)}</div>
 {!palettes.length&&<p>Choose a saved Brand Kit or switch to Creative Freedom.</p>}
 {mode==='freedom'&&<div>Custom {custom.map((c,i)=><input key={i} type="color" aria-label={['Background','Text','Accent'][i]} value={c} onChange={e=>{const colors=[...custom] as Palette['colors'];colors[i]=e.target.value;setCustom(colors);onPreview(next({name:'Custom',colors,reason:''}))}}/>)} <button onClick={()=>apply(next({name:'Custom',colors:custom,reason:''}))}>Apply custom</button></div>}
 <hr/><strong>Rendered artwork quality review</strong><button className="border rounded p-1 block" disabled={busy} onClick={()=>void review()}>{busy?'Analysing…':'Preview adaptive Smart Gradient'}</button>
 {message&&<p role="status">{message}</p>}{proposal&&proposal.base===doc&&<div><button onClick={()=>apply(proposal.next)}>Approve contrast</button> <button onClick={()=>{setProposal(null);onPreview(null)}}>Discard</button></div>}
 </section>
}
