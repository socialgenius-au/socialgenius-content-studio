import {useMemo,useState} from 'react'
import {resolveColor,type PostPage,type CreativeFrameOverlay} from '../../../lib/postDocument'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {HARMONIES,harmonyColor,normalizeColor,type ColorMode} from '../../../lib/carousel/creativeColors'
import {CREATIVE_FRAMES,creativeFramePreset,type CreativeFramePreset} from '../../../lib/carousel/creativeFrameCatalog'
import {applyCreativeFrame,frameTargets,presetCreativeFrame} from '../../../lib/carousel/creativeFrameDesign'
import {frameSurface,RECT_FRAME} from '../../../lib/carousel/creativeFramePaint'
import {FrameSvg} from '../../post-creator-v2/canvas/CreativeFrameLayer'
import ColorWheel from './ColorWheel'
const categories=['All',...new Set(CREATIVE_FRAMES.map(p=>p.category))]
type Channel='primary'|'accent'
export default function FrameEditor({page,owner,onClose,onPreview,onApply}:{page:PostPage;owner:string|null;onClose:()=>void;onPreview:(p:PostPage|null)=>void;onApply:(p:PostPage)=>void}){
 const tokens=useBrandTokens(),targets=useMemo(()=>frameTargets(page),[page])
 const [key,setKey]=useState(()=>targets.find(t=>t.owner===owner&&owner!==null)?.key??'canvas')
 const target=targets.find(t=>t.key===key)??targets[0]
 const surface=target.element?frameSurface(target.element,100):RECT_FRAME
 const [category,setCategory]=useState('All'),[mode,setMode]=useState<ColorMode>('element')
 const [draft,setDraft]=useState<{page:PostPage;key:string;value:CreativeFrameOverlay;channel:Channel}|null>(null)
 const [channel,setChannel]=useState<Channel>('primary'),[wheel,setWheel]=useState(false),[hex,setHex]=useState<string|null>(null)
 const active=draft?.page===page&&draft.key===target.key?draft:null
 const frame=active?.value??target.frame??presetCreativeFrame(CREATIVE_FRAMES[0])
 const current=creativeFramePreset(frame.id)!
 const color=normalizeColor(resolveColor(frame[channel],tokens))?.slice(0,7)??'#665a46'
 const build=(value:CreativeFrameOverlay|undefined,ch:Channel=active?.channel??channel,scope=mode)=>applyCreativeFrame(page,target.key,value,scope,tokens,ch)
 const preview=(value:CreativeFrameOverlay,ch:Channel=active?.channel??channel)=>onPreview(build(value,ch))
 const restore=()=>onPreview(active?build(active.value,active.channel):null)
 const change=(value:CreativeFrameOverlay,ch:Channel=active?.channel??channel)=>{setDraft({page,key:target.key,value,channel:ch});preview(value,ch)}
 const reset=()=>{setDraft(null);setHex(null);onPreview(null)}
 const select=(p:CreativeFramePreset)=>{setChannel('primary');setHex(null);change(presetCreativeFrame(p),'primary')}
 const withColor=(value:string):CreativeFrameOverlay=>{
  const other=channel==='primary'?'accent':'primary'
  return {...frame,[channel]:value,...(mode==='theme'?{[other]:harmonyColor(resolveColor(frame[other],tokens),value)}:{})}
 }
 const tint=(value:string)=>{setHex(value);const normalized=normalizeColor(value);if(normalized)change(withColor(normalized.slice(0,7)),channel)}
 const harmonious=(seed:string)=>({...frame,primary:harmonyColor(resolveColor(frame.primary,tokens),seed),accent:harmonyColor(resolveColor(frame.accent,tokens),seed)})
 const apply=()=>{onPreview(null);onApply(build(frame));setDraft(null);setHex(null)}
 const range=(label:string,value:number,min:number,max:number,step:number,update:(v:number)=>void,unit='')=><label>{label} · {value}{unit}<input aria-label={label} type="range" value={value} min={min} max={max} step={step} onChange={e=>update(Number(e.target.value))}/></label>
 return <div className="sg-colors sg-gradient-editor sg-frame-editor" data-testid="creative-frame-editor" onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerEnter={()=>{if(active)onPreview(build(active.value,active.channel))}} onPointerLeave={()=>onPreview(null)}>
  <div className="sg-gradient-top"><strong>Creative borders & frames</strong><button type="button" onClick={()=>{reset();onClose()}} aria-label="Close frames">×</button></div>
  <label>Apply to<select aria-label="Frame target" value={target.key} onChange={e=>{setKey(e.target.value);setChannel('primary');setCategory('All');reset()}}>{targets.map(t=><option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
  <div className="sg-color-scope" role="group" aria-label="Frame scope">
   <button type="button" aria-pressed={mode==='theme'} onClick={()=>{setMode('theme');if(active)onPreview(build(frame,active.channel,'theme'))}}>Whole design</button>
   <button type="button" aria-pressed={mode==='element'} onClick={()=>{setMode('element');if(active)onPreview(build(frame,active.channel,'element'))}}>Only frame</button>
  </div>
  <small>{mode==='theme'?'Coordinate the design colours with the selected frame pigment.':'Keep existing artwork, photos and colours unchanged.'}</small>
  <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" onClick={apply}>Apply frame</button><button type="button" onClick={reset}>Reset</button></div>
  {target.frame&&<button type="button" onClick={()=>{onPreview(null);onApply(build(undefined,'primary','element'));setDraft(null)}}>Remove frame</button>}
  <label>Collection<select aria-label="Frame collection" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
  <small>{surface.kind==='rect'?'Hover to preview · 30 vector designs':'Contour styles follow the mask. Ornamental styles are available on rectangular frames.'}</small>
  <div className="sg-texture-library sg-frame-library" aria-label="Frame library">
   {CREATIVE_FRAMES.filter(p=>(category==='All'||p.category===category)&&(surface.kind==='rect'||p.contour)).map(p=><button type="button" key={p.id} aria-label={'Frame '+p.name} aria-pressed={frame.id===p.id} onPointerEnter={()=>preview(presetCreativeFrame(p),'primary')} onPointerLeave={restore} onFocus={()=>preview(presetCreativeFrame(p),'primary')} onBlur={restore} onClick={()=>select(p)}>
    <i><FrameSvg frame={presetCreativeFrame(p)} width={120} height={92} surface={surface} preview/></i><span>{p.name}</span>
   </button>)}
  </div>
  <div className="sg-gradient-section">
   <div className="sg-font-title"><strong>{current.name}</strong><small>{current.category}</small></div>
   <div className="sg-frame-sample"><FrameSvg frame={frame} width={180} height={140} surface={surface} tokens={tokens} preview/></div>
   {surface.kind!=='rect'&&!current.contour&&<small>Artwork is clipped to the mask; a double contour is used on this shape.</small>}
   <label>Coordinated palettes</label>
   <div className="sg-texture-harmonies">{HARMONIES.map(h=><button type="button" key={h.name} style={{background:h.seed}} aria-label={'Frame palette '+h.name} title={h.name} onPointerEnter={()=>preview(harmonious(h.seed),'primary')} onPointerLeave={restore} onFocus={()=>preview(harmonious(h.seed),'primary')} onBlur={restore} onClick={()=>change(harmonious(h.seed),'primary')}/>)}</div>
   <div className="sg-pattern-channels" aria-label="Frame colour channels">{(['primary','accent'] as const).filter(c=>c==='primary'||!['hairline','bold','rounded','dashed','crop'].includes(current.id)).map(c=><button key={c} type="button" aria-pressed={channel===c} onClick={()=>{setChannel(c);setHex(null)}}><i style={{background:resolveColor(frame[c],tokens)}}/>{c==='primary'?'Primary':'Accent'}</button>)}</div>
   <div className="sg-color-custom"><input type="color" aria-label="Frame colour" value={color} onChange={e=>tint(e.target.value)}/><input aria-label="Frame hex" value={hex??color} maxLength={7} onChange={e=>tint(e.target.value)} onBlur={()=>setHex(null)}/><button type="button" aria-expanded={wheel} onClick={()=>setWheel(v=>!v)}>Wheel</button></div>
   {wheel&&<ColorWheel key={target.key+':'+channel} value={color} onChange={tint}/>}
   {range('Frame opacity',Math.round(frame.opacity*100),0,100,1,v=>change({...frame,opacity:v/100}),'%')}
   {range('Thickness',Math.round(frame.thickness*1000)/10,.1,3.5,.1,v=>change({...frame,thickness:v/100}),'%')}
   {range('Inset / margin',Math.round(frame.inset*1000)/10,0,18,.5,v=>change({...frame,inset:v/100}),'%')}
   {range('Detail spacing',Math.round(frame.gap*1000)/10,.3,7,.1,v=>change({...frame,gap:v/100}),'%')}
   {range('Corner size',Math.round(frame.corner*1000)/10,1.5,20,.5,v=>change({...frame,corner:v/100}),'%')}
   <small>Photos remain replaceable. Frames are vector artwork, independent of the image and underlying fill.</small>
   <button type="button" className="sg-gradient-primary" onClick={apply}>Apply changes</button>
  </div>
 </div>
}
