import {useEffect,useMemo,useRef,useState} from 'react'
import {brandKitsApi} from '../../api/client'
import {createHttpBrandKitStore} from '../../lib/carousel/assetsStore'
import {kitIdOf,contrastRatio,type BrandKit} from '../../lib/carousel/brandKit'
import {PALETTE_MODES,paletteSuggestions,paletteDocument,paletteAnchors,type Palette,type PaletteMode,type PaletteScope,type PaletteLocks} from '../../lib/carousel/paletteIntelligence'
import {pageColors} from '../../lib/carousel/creativeColors'
import {analyseComposition} from '../../lib/carousel/compositionAnalysis'
import {recommendAdaptiveContrast,type DetailSample} from '../../lib/carousel/composition'
import {resolveColor,type PostDocument,type BrandTokens} from '../../lib/postDocument'
import ColorWheel from '../../pages/carousel-creator/components/ColorWheel'
import QuickColourPencils,{parseColourInput,type ColourNotation} from './QuickColourPencils'
const store=createHttpBrandKitStore(brandKitsApi)
const names=['Primary','Secondary','Tertiary'] as const
const selectionModes:[string,PaletteLocks][]=[
 ['Change primary only',[false,true,true]],['Change secondary only',[true,false,true]],['Change tertiary only',[true,true,false]],
 ['Change primary and secondary',[false,false,true]],['Change primary and tertiary',[false,true,false]],['Change secondary and tertiary',[true,false,false]],['Change all three',[false,false,false]]
]
export default function PaletteIntelligence({doc,pageId,owner,tokens,onPreview,onApply,onClose}:{doc:PostDocument;pageId:string;owner:string|null;tokens?:BrandTokens;onPreview:(d:PostDocument|null)=>void;onApply:(d:PostDocument)=>void;onClose:()=>void}){
 const [kit,setKit]=useState<BrandKit|null>(null),[mode,setMode]=useState<PaletteMode>(kitIdOf(doc)?'respect':'freedom'),[scope,setScope]=useState<PaletteScope>('slide'),[ids,setIds]=useState([pageId]),[preserve,setPreserve]=useState(false),[context,setContext]=useState('')
 const [edited,setEdited]=useState<Palette['colors']|null>(null),[locks,setLocks]=useState<PaletteLocks>([false,false,false]),[count,setCount]=useState(20),[role,setRole]=useState<number|null>(null),[notation,setNotation]=useState<ColourNotation>('HEX'),[input,setInput]=useState('')
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[proposal,setProposal]=useState<{base:PostDocument;next:PostDocument}|null>(null),[analysis,setAnalysis]=useState<{base:PostDocument;samples:Record<string,DetailSample[]>}|null>(null)
 const latest=useRef(doc);latest.current=doc
 useEffect(()=>{let live=true;const id=kitIdOf(doc);setKit(null);if(id)store.get(id).then(k=>{if(live)setKit(k)}).catch(()=>{if(live)setMessage('Saved Brand Kit unavailable. Creative Freedom remains available.')});return()=>{live=false}},[doc.context.brand?.brandKitId])
 const page=doc.pages.find(p=>p.id===pageId)!
 const kitColors=kit?.kit.colors
 const initial=useMemo(()=>paletteAnchors(kitColors,pageColors(page,tokens,10)),[kitColors,page,tokens])
 const anchors=edited??initial
 const samples=analysis?.base===doc?analysis.samples:undefined,local=samples?.[pageId]
 const effectiveMode=mode==='respect'&&!kitColors?'freedom':mode
 const palettes=useMemo(()=>paletteSuggestions(effectiveMode,kitColors,[kit?.name,...Object.values(kit?.kit.identity??{}),JSON.stringify(doc.context),context].join(' '),{
    anchors,locked:locks,count,photoLuminance:local?.length?local.reduce((n,s)=>n+s.luminance,0)/local.length:undefined,photoDetail:local?.length?local.reduce((n,s)=>n+s.detail,0)/local.length:undefined
 }),[effectiveMode,kitColors,kit,doc.context,context,anchors,locks,count,local])
 useEffect(()=>{
  let active=true
  const targets=doc.pages.filter(p=>scope==='all'||(scope==='selected'?ids.includes(p.id):p.id===pageId))
  void Promise.all(targets.map(async p=>{try{return [p.id,await analyseComposition(p,doc.format,tokens)] as const}catch{return [p.id,[]] as const}})).then(results=>{if(active)setAnalysis({base:doc,samples:Object.fromEntries(results)})})
  return()=>{active=false}
 },[doc,pageId,scope,ids,tokens])
 const next=(p:Palette)=>paletteDocument(doc,pageId,ids,p,scope,owner,preserve,tokens,samples)
 const apply=(d:PostDocument)=>{onPreview(null);if(JSON.stringify(d.pages)===JSON.stringify(doc.pages)){setMessage('No eligible colours changed. Choose a different palette, select a layer, or allow literal overrides.');return}onApply(d);setProposal(null);setMessage('Applied to the current editable design. Changes are saved by the editor.')}
 const roleColour=(i:number,c:string)=>anchors.map((a,j)=>j===i?c:a) as Palette['colors']
 const updateRole=(i:number,c:string)=>{if(locks[i])return;setEdited(roleColour(i,c));setInput('');onPreview(null)}
 const previewRole=(i:number,c:string|null)=>onPreview(c&&!locks[i]?next({name:'Current roles',colors:roleColour(i,c),reason:''}):null)
 const updateLocks=(value:PaletteLocks)=>{setEdited(anchors);setLocks(value);onPreview(null);setCount(20)}
 const applyPalette=(p:Palette)=>{setEdited(p.colors);apply(next(p))}
 async function review(){
  setBusy(true);setMessage('');setProposal(null)
  try{
   const elements=await Promise.all(page.elements.map(async e=>{
    if(e.type!=='text'||e.locked||!e.visible||e.composition?.readability)return e
    const data=await analyseComposition(page,doc.format,tokens,e.id)
    const r=recommendAdaptiveContrast(e,doc.format,data,resolveColor(e.style.color,tokens))
    return r?{...e,composition:{mode:'independent' as const,...e.composition,readability:r}}:e
   }))
   if(latest.current!==doc)return
   const d={...doc,pages:doc.pages.map(p=>p.id===pageId?{...p,elements}:p)}
   setProposal({base:doc,next:d});onPreview(d)
   setMessage(elements.some((e,i)=>e!==page.elements[i])?'Adaptive contrast proposal ready.':'No additional contrast recommended.')
  }catch{setMessage('Artwork pixels unavailable. No changes made.')}finally{setBusy(false)}
 }
 const paletteButton=(p:Palette,i:number,recommendation=false)=><button key={p.colors.join('/')} type="button" title={p.reason} className="border rounded p-1 text-left min-w-0" data-testid={recommendation?'recommended-palette':'exploration-palette'} onPointerEnter={()=>onPreview(next(p))} onPointerLeave={()=>onPreview(null)} onFocus={()=>onPreview(next(p))} onBlur={()=>onPreview(null)} onClick={()=>applyPalette(p)}>{recommendation&&i===0?'Best match · ':''}{p.name}<span className="flex">{p.colors.map((c,j)=><span key={j} className="h-4 flex-1" style={{background:c}}/>)}</span>{recommendation&&i===0&&<small>{p.reason}</small>}</button>
 return <section className="space-y-2 p-2 text-xs" aria-label="Colour Palette Explorer" onPointerLeave={()=>onPreview(null)}>
 <div className="flex justify-between"><strong>Colour Palette Explorer</strong><button onClick={()=>{onPreview(null);onClose()}}>Close</button></div>
 <label>Palette mode<select className="w-full bg-background border rounded" value={mode} onChange={e=>{onPreview(null);setMode(e.target.value as PaletteMode);setCount(20)}}>{PALETTE_MODES.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
 {mode==='respect'&&!kitColors&&<small>Brand colours unavailable; showing Creative Freedom until the Brand Kit loads.</small>}
 <label>Audience, occasion or objective<input className="w-full bg-background border rounded" value={context} onChange={e=>setContext(e.target.value)} placeholder="Optional context"/></label>
 <label>Apply to<select className="w-full bg-background border rounded" value={scope} onChange={e=>{onPreview(null);setScope(e.target.value as PaletteScope)}}>{[['element','Selected element'],['section','Selected group / section'],['slide','Current slide'],['selected','Selected slides'],['all','All slides']].map(([v,label])=><option key={v} value={v} disabled={['element','section'].includes(v)&&!owner}>{label}</option>)}</select></label>
 {scope==='selected'&&<div className="max-h-24 overflow-auto">{doc.pages.map((p,i)=><label key={p.id} className="block"><input type="checkbox" checked={ids.includes(p.id)} onChange={e=>setIds(v=>e.target.checked?[...v,p.id]:v.filter(id=>id!==p.id))}/> Slide {i+1}</label>)}</div>}
 <div className="grid grid-cols-3 gap-1">{names.map((n,i)=><div key={n} className="min-w-0 text-center"><button type="button" className="w-full rounded border p-1" aria-expanded={role===i} disabled={locks[i]} onClick={()=>{setRole(role===i?null:i);setInput('');onPreview(null)}}>{n}<span className="block h-7 rounded border" style={{background:anchors[i]}}/></button><label className="block"><input type="checkbox" aria-label={'Lock '+n} checked={locks[i]} onChange={e=>updateLocks(locks.map((x,j)=>j===i?e.target.checked:x) as PaletteLocks)}/> Lock</label></div>)}</div>
 {role!==null&&!locks[role]&&<div className="border rounded p-1 space-y-1"><strong>{names[role]} colour</strong><QuickColourPencils tokens={tokens} onPreview={c=>previewRole(role,c)} onApply={c=>updateRole(role,c)}/><details><summary>Advanced colour wheel</summary><ColorWheel showPencils={false} value={anchors[role]} onChange={c=>updateRole(role,c)}/></details><div className="flex gap-1"><select aria-label="Role colour notation" value={notation} onChange={e=>{setNotation(e.target.value as ColourNotation);setInput('')}}>{['HEX','RGB','HSL'].map(v=><option key={v}>{v}</option>)}</select><input className="min-w-0 flex-1 border rounded" aria-label={names[role]+' custom colour'} value={input} placeholder={notation==='HEX'?anchors[role]:notation==='RGB'?'R, G, B':'H, S, L'} onChange={e=>{setInput(e.target.value);previewRole(role,parseColourInput(e.target.value,notation))}}/><button disabled={!parseColourInput(input,notation)} onClick={()=>{const c=parseColourInput(input,notation);if(c)updateRole(role,c)}}>Set</button></div></div>}
 <label>Generate combinations<select aria-label="Selective colour generation" className="w-full bg-background border rounded" value={locks.map(x=>x?'1':'0').join('')} onChange={e=>updateLocks(e.target.value.split('').map(x=>x==='1') as PaletteLocks)}>{selectionModes.map(([label,v])=><option key={label} value={v.map(x=>x?'1':'0').join('')}>{label}</option>)}<option value="111">All roles locked</option></select></label>
 <button type="button" className="border rounded px-2 py-1" onPointerEnter={()=>onPreview(next({name:'Current roles',colors:anchors,reason:''}))} onPointerLeave={()=>onPreview(null)} onClick={()=>applyPalette({name:'Current roles',colors:anchors,reason:''})}>Apply selected colours</button>
 <label className="block"><input type="checkbox" checked={preserve} onChange={e=>{onPreview(null);setPreserve(e.target.checked)}}/> Preserve explicitly set colours</label>
 {contrastRatio(anchors[0],anchors[1])<4.5&&<small role="status">Primary and secondary have limited contrast. Text may use a supporting neutral without changing locked palette anchors.</small>}
 <small>Hover or focus to preview. Click to apply. Locked artwork and logo masters stay unchanged.</small>
 {locks.every(Boolean)?<p role="status">All three roles are locked. Unlock at least one role for new coordinated combinations.</p>:<>
 <strong>Four recommended palettes</strong><small className="block">Ranked locally using brand, content context and available visual detail — no paid AI request.</small>
 <div className="grid grid-cols-2 gap-1">{palettes.slice(0,4).map((p,i)=>paletteButton(p,i,true))}</div>
 <strong>Explore more palettes</strong><div className="grid grid-cols-2 gap-1">{palettes.slice(4).map((p,i)=>paletteButton(p,i))}</div>
 {palettes.length<20&&<small>Approved constraints limit distinct combinations. Unlock another role or switch creative mode.</small>}
 <button className="border rounded p-1" disabled={count>=100} onClick={()=>setCount(n=>Math.min(100,n+16))}>Show more palettes</button>
 </>}
 <hr/><strong>Rendered artwork quality review</strong><button className="border rounded p-1 block" disabled={busy} onClick={()=>void review()}>{busy?'Analysing…':'Preview adaptive Smart Gradient'}</button>
 {message&&<p role="status">{message}</p>}{proposal&&proposal.base===doc&&<div><button onClick={()=>apply(proposal.next)}>Approve contrast</button> <button onClick={()=>{setProposal(null);onPreview(null)}}>Discard</button></div>}
 </section>
}
