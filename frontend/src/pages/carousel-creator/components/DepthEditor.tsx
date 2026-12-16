import {useEffect,useState} from 'react'
import type {DepthEffect,DepthStyle,DepthColorMode,PostPage} from '../../../lib/postDocument'
import {changeDepth,coordinatedDirection,depthPreset,DEPTH_STYLES,recommendedColors,surpriseColor} from '../../../lib/carousel/depthEffects'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {normalizeColor} from '../../../lib/carousel/creativeColors'
import {hexToHsv,hsvToHex} from '../../../lib/carousel/colorWheel'
import ColorWheel from './ColorWheel'

const modes: {id:DepthColorMode;label:string}[]=[{id:'coordinated',label:'Coordinated'},{id:'independent',label:'Independent'},{id:'experimental',label:'Experimental'}]
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
const hexOf=(channels:number[])=>'#'+channels.map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('')
// HSL lightness, not HSV brightness. Preserve hue and HSL saturation while adjusting it.
function lightness(hex:string){const c=rgb(hex);return (Math.min(...c)+Math.max(...c))/510}
function withLightness(hex:string,l:number){
  const hsv=hexToHsv(hex),oldL=lightness(hex)
  const sat=oldL===0||oldL===1?0:(hsv.v-oldL)/Math.min(oldL,1-oldL)
  const v=l+sat*Math.min(l,1-l)
  return hsvToHex({h:hsv.h,v,s:v?2*(1-l/v):0})
}
export default function DepthEditor({page,owner,onClose,onPreview,onApply}:{page:PostPage;owner:string|null;onClose:()=>void;onPreview:(p:PostPage|null)=>void;onApply:(p:PostPage)=>void}){
  const tokens=useBrandTokens()
  const el=page.elements.find(e=>e.id===owner&&!e.locked&&e.visible)
  const [draft,setDraft]=useState<DepthEffect|null>(null)
  const [hex,setHex]=useState('')
  const [rgbDraft,setRgbDraft]=useState<string[]>([])
  const [wheel,setWheel]=useState(false)
  useEffect(()=>{setDraft(null);onPreview(null);setHex('');setRgbDraft([]);setWheel(false)},[page,owner])
  const effect=draft??el?.depthEffect
  const color=effect?.color??'#000000'
  const preview=(v:DepthEffect)=>{if(el)onPreview(changeDepth(page,el.id,v))}
  const edit=(v:DepthEffect)=>{setDraft(v);preview(v)}
  const commit=(v:DepthEffect|undefined)=>{if(el){setDraft(null);onPreview(null);onApply(changeDepth(page,el.id,v))}}
  const preset=(style:DepthStyle)=>depthPreset(page,style,effect,tokens)
  const update=(patch:Partial<DepthEffect>)=>{if(effect)edit({...effect,...patch})}
  const setColor=(value:string)=>{
    const c=normalizeColor(value)
    if(c?.length===7&&effect){setHex(c);setRgbDraft(rgb(c).map(String));update({color:c})}
  }
  const chooseMode=(mode:DepthColorMode)=>{if(effect){setHex('');setRgbDraft([]);update({mode,color:mode==='coordinated'?recommendedColors(page,effect.style,tokens)[0]:effect.color})}}
  const resetPreview=()=>draft?preview(draft):onPreview(null)
  const controls=[{key:'direction',label:'Direction',max:360,scale:1,unit:'°'},{key:'distance',label:'Distance',max:10,scale:100,unit:'%'},{key:'blur',label:'Blur',max:10,scale:100,unit:'%'},{key:'spread',label:'Spread',max:10,scale:100,unit:'%'},{key:'opacity',label:'Opacity',max:100,scale:100,unit:'%'}] as const
  return <section className="sg-colors sg-gradient-editor sg-depth-editor" aria-label="Intelligent shadows" onPointerEnter={resetPreview}>
    <div className="sg-gradient-top"><strong>Shadows, depth &amp; lighting</strong><button type="button" aria-label="Close shadows" onClick={()=>{onPreview(null);onClose()}}>×</button></div>
    {!el?<small>Select an unlocked element on the canvas.</small>:<>
      <small>{el.name}</small>
      <div className="sg-gradient-styles">{DEPTH_STYLES.map(p=><button type="button" key={p.id} aria-pressed={effect?.style===p.id} onMouseEnter={()=>preview(preset(p.id))} onMouseLeave={resetPreview} onFocus={()=>preview(preset(p.id))} onBlur={resetPreview} onClick={()=>commit(preset(p.id))}>{p.label}</button>)}</div>
      {effect&&<>
        <div className="sg-gradient-section">{controls.map(c=><label key={c.key}>{c.label} <small>{Math.round(effect[c.key]*c.scale*10)/10}{c.unit}</small><input type="range" aria-label={'Shadow '+c.label.toLowerCase()} min={0} max={c.max} step={c.key==='direction'||c.key==='opacity'?1:.1} value={effect[c.key]*c.scale} onChange={e=>update({[c.key]:Number(e.target.value)/c.scale})}/></label>)}</div>
        <label className="sg-gradient-check"><input type="checkbox" checked={effect.linked} onChange={e=>update({linked:e.target.checked,direction:e.target.checked?coordinatedDirection(page,el.id):effect.direction})}/> Link lighting direction</label>
        <div className="sg-gradient-section"><strong>Shadow colour</strong><div className="sg-depth-modes">{modes.map(m=><button type="button" key={m.id} aria-pressed={effect.mode===m.id} onClick={()=>chooseMode(m.id)}>{m.label}</button>)}</div>
        {effect.mode==='coordinated'&&<div className="sg-gradient-palettes">{recommendedColors(page,effect.style,tokens).map(c=><button key={c} type="button" aria-label={'Use recommended shadow colour '+c} title={c} onMouseEnter={()=>preview({...effect,color:c})} onMouseLeave={resetPreview} onClick={()=>setColor(c)}><i style={{background:c}}/></button>)}</div>}
        <button type="button" onClick={()=>setWheel(v=>!v)} aria-expanded={wheel}><span style={{display:'inline-block',background:color,width:15,height:15,verticalAlign:'middle',marginRight:6,border:'1px solid #aaa'}}/> Colour wheel</button>
        {wheel&&<><ColorWheel value={color} onChange={setColor}/><label>Lightness <input type="range" aria-label="Shadow lightness" min={0} max={100} value={Math.round(lightness(color)*100)} onChange={e=>setColor(withLightness(color,Number(e.target.value)/100))}/></label></>}
        <label>HEX <input aria-label="Shadow HEX" value={hex||color} onChange={e=>{setHex(e.target.value);setColor(e.target.value)}} onBlur={()=>setHex(color)}/></label>
        <div className="sg-depth-rgb">{['R','G','B'].map((label,i)=><label key={label}>{label}<input type="number" min={0} max={255} aria-label={'Shadow '+label} value={rgbDraft[i]??rgb(color)[i]} onChange={e=>{const values=rgbDraft.length?[...rgbDraft]:rgb(color).map(String);values[i]=e.target.value;setRgbDraft(values);if(values.every(v=>v!==''&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=255))setColor(hexOf(values.map(Number)))}} onBlur={()=>setRgbDraft(rgb(color).map(String))}/></label>)}</div>
        {effect.mode==='experimental'&&<button type="button" onClick={()=>setColor(surpriseColor())}>Surprise me</button>}</div>
        <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" disabled={!draft} onClick={()=>commit(effect)}>Apply changes</button><button type="button" onClick={()=>commit(undefined)}>Reset effects</button></div>
      </>}
    </>}
  </section>
}
