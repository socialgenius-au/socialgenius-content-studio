import {useState} from 'react'
import type {TextElement} from '../../../lib/postDocument'
import {CREATIVE_FONTS,FONT_CATEGORIES,recommendedFonts,type CreativeFont} from '../../../lib/carousel/creativeFonts'
import type {TextSlot} from '../../../lib/carousel/textRoles'

export default function FontPreviewPicker({element,slot,onPreview,onApply}:{element:TextElement;slot?:TextSlot;onPreview:(font:string|null)=>void;onApply:(font:string)=>void}){
  const [expanded,setExpanded]=useState(false)
  const [query,setQuery]=useState('')
  const [category,setCategory]=useState('All')
  const fonts:readonly CreativeFont[]=expanded?CREATIVE_FONTS.filter(f=>(category==='All'||f.category===category)&&f.name.toLowerCase().includes(query.toLowerCase())):recommendedFonts(slot?.role)
  const sample=(element.content||'Type preview').trim().replace(/\s+/g,' ').slice(0,36)
  const current=typeof element.style.fontFamily==='string'?element.style.fontFamily:element.style.fontFamily.fallback
  return <div className="sg-font-picker" data-font-picker onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerLeave={()=>onPreview(null)}>
    <div className="sg-font-title"><strong>{slot?.code??'Text'} · Fonts</strong><button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Less':'All '+CREATIVE_FONTS.length}</button></div>
    {expanded&&<><input aria-label="Search creative fonts" placeholder="Find a font…" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Font category" value={category} onChange={e=>setCategory(e.target.value)}><option>All</option>{FONT_CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></>}
    <div className="sg-font-options">{fonts.map(f=><button type="button" key={f.name} aria-label={'Use '+f.name} aria-pressed={current===f.stack||current.split(',')[0].replace(/['"]/g,'').trim()===f.name} onPointerEnter={()=>onPreview(f.stack)} onPointerLeave={()=>onPreview(null)} onFocus={()=>onPreview(f.stack)} onBlur={()=>onPreview(null)} onClick={()=>{onPreview(null);onApply(f.stack)}}><span style={{fontFamily:f.stack,fontSize:17,lineHeight:1.1}}>{sample}</span><small>{f.name}</small></button>)}</div>
    {!fonts.length&&<small>No matching fonts.</small>}
  </div>
}
