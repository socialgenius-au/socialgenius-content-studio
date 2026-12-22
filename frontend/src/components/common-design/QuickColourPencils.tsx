import {useState} from 'react'
import {normalizeColor} from '../../lib/carousel/creativeColors'
import type {BrandTokens} from '../../lib/postDocument'
import {hslHex} from '../../lib/carousel/paletteIntelligence'

const GROUPS:Record<string,string[]>={
 Standard:['#000000','#ffffff','#ff0000','#ff8000','#ffff00','#008000','#0000ff','#800080','#a52a2a','#808080'],
 Bold:['#8b0000','#a0004f','#582c83','#18187f','#00595c','#075a2d','#915700'],
 Vibrant:['#e63946','#ff9500','#ffc400','#22a447','#00a8cc','#405bea','#a133ce'],
 Pastels:['#f8d7da','#fbe6a2','#d1e8d5','#c9def6','#e0d0f4','#f4d6be'],
 Soft:['#d4adab','#d9c5a3','#a8bca9','#a3b7c9','#b7abc8','#d3c8c2'],
 Neutrals:['#ffffff','#f5f5f5','#dddddd','#999999','#555555','#222222','#000000'],
 Earth:['#72543e','#b37f59','#d3bc8d','#6d8044','#3b6654','#b15e4b'],
 Corporate:['#152d50','#3463a0','#007d86','#526575','#a3b3c5','#f1f4f8'],
 Luxury:['#111827','#71603f','#c7a65c','#e7dbc6','#4d244c','#153e50'],
}
const RECENT='sg-cde-recent-colours'
function readRecent():string[]{try{return (JSON.parse(localStorage.getItem(RECENT)||'[]') as string[]).filter(c=>!!normalizeColor(c)).slice(0,14)}catch{return []}}
export type ColourNotation='HEX'|'RGB'|'HSL'
export function parseColourInput(value:string,notation:ColourNotation):string|null{
 if(notation==='HEX')return normalizeColor(value)?.slice(0,7)??null
 const parts=value.replace(/%/g,'').trim().split(/[,\s]+/).filter(Boolean).map(Number)
 if(parts.length!==3||parts.some(n=>!Number.isFinite(n)))return null
 const [a,b,c]=parts
 if(notation==='HSL')return b>=0&&b<=100&&c>=0&&c<=100?hslHex(a,b,c):null
 return parts.every(n=>n>=0&&n<=255)?'#'+parts.map(n=>Math.round(n).toString(16).padStart(2,'0')).join(''):null
}
export default function QuickColourPencils({tokens,onPreview,onApply,compact=false}:{tokens?:BrandTokens;onPreview:(c:string|null)=>void;onApply:(c:string)=>void;compact?:boolean}){
 const [category,setCategory]=useState('Standard'),[recent,setRecent]=useState(readRecent)
 const groups={...GROUPS,Brand:Object.entries(tokens??{}).filter(([k,v])=>k.startsWith('brand.')&&!!normalizeColor(v)).map(([,v])=>v),Recent:recent}
 const select=(c:string)=>{onPreview(null);onApply(c);const next=[c,...recent.filter(x=>x!==c)].slice(0,14);setRecent(next);try{localStorage.setItem(RECENT,JSON.stringify(next))}catch{/* optional preference */}}
 return <div data-testid="quick-colour-pencils" className="space-y-1" onPointerLeave={()=>onPreview(null)}>
   <strong>Colour pencils</strong>
   {!compact&&<div className="flex flex-wrap gap-1" aria-label="Colour families">{Object.keys(groups).map(c=><button key={c} type="button" className="rounded border border-border px-1.5 py-0.5 text-xs" aria-pressed={category===c} onClick={()=>{onPreview(null);setCategory(c)}}>{c}</button>)}</div>}
   <div className="flex flex-wrap gap-1.5" role="group" aria-label={category+' colour pencils'}>{[...new Set((groups as Record<string,string[]>)[category])].map(c=><button type="button" key={c} title={c} aria-label={'Apply '+c} className="rounded border border-border shrink-0" style={{width:24,height:24,background:c,padding:0}} onPointerEnter={()=>onPreview(c)} onPointerLeave={()=>onPreview(null)} onFocus={()=>onPreview(c)} onBlur={()=>onPreview(null)} onClick={()=>select(c)}/>)}</div>
   {!(groups as Record<string,string[]>)[category].length&&<small>{category==='Brand'?'No Brand Kit colours loaded.':'No recent colours yet.'}</small>}
 </div>
}
