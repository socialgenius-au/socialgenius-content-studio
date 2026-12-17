import {useMemo,useState} from 'react'
import {resolveColor,type PostPage,type ArtisticPatternOverlay} from '../../../lib/postDocument'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {HARMONIES,harmonyColor,normalizeColor,type ColorMode} from '../../../lib/carousel/creativeColors'
import {ARTISTIC_PATTERNS,artisticPatternPreset,type ArtisticPatternPreset} from '../../../lib/carousel/artisticPatternCatalog'
import {applyArtisticPattern,presetArtisticPattern,artisticPatternTargets} from '../../../lib/carousel/artisticPatternDesign'
import {patternTileCss} from '../../../lib/carousel/artisticPatternPaint'
import ColorWheel from './ColorWheel'
const categories=['All',...new Set(ARTISTIC_PATTERNS.map(p=>p.category))]
const thumbnails=new Map(ARTISTIC_PATTERNS.map(p=>[p.id,patternTileCss(presetArtisticPattern(p))]))
type Channel=number|'ground'
export default function PatternEditor({page,owner,onClose,onPreview,onApply}:{page:PostPage;owner:string|null;onClose:()=>void;onPreview:(p:PostPage|null)=>void;onApply:(p:PostPage)=>void}){
 const tokens=useBrandTokens(),targets=useMemo(()=>artisticPatternTargets(page),[page])
 const [key,setKey]=useState(()=>targets.find(t=>t.owner===owner&&owner!==null)?.key??'background')
 const target=targets.find(t=>t.key===key)??targets[0]
 const [category,setCategory]=useState('All'),[mode,setMode]=useState<ColorMode>('element')
 const [draft,setDraft]=useState<{page:PostPage;key:string;value:ArtisticPatternOverlay;channel:Channel}|null>(null)
 const [channel,setChannel]=useState<Channel>(0),[wheel,setWheel]=useState(false),[hex,setHex]=useState<string|null>(null)
 const active=draft?.page===page&&draft.key===target.key?draft:null
 const pattern=active?.value??target.pattern??presetArtisticPattern(ARTISTIC_PATTERNS[0])
 const current=artisticPatternPreset(pattern.id)!
 const slot:Channel=channel==='ground'&&pattern.ground===undefined?0:typeof channel==='number'&&channel>=pattern.colors.length?0:channel
 const color=normalizeColor(resolveColor(slot==='ground'?pattern.ground!:pattern.colors[slot],tokens))?.slice(0,7)??'#777777'
 const build=(value:ArtisticPatternOverlay|undefined,ch:Channel=active?.channel??slot,scope=mode)=>applyArtisticPattern(page,target.key,value,scope,tokens,ch)
 const preview=(value:ArtisticPatternOverlay,ch:Channel=active?.channel??slot)=>onPreview(build(value,ch))
 const restore=()=>onPreview(active?build(active.value,active.channel):null)
 const change=(value:ArtisticPatternOverlay,ch:Channel=active?.channel??slot)=>{setDraft({page,key:target.key,value,channel:ch});preview(value,ch)}
 const reset=()=>{setDraft(null);setHex(null);onPreview(null)}
 const select=(p:ArtisticPatternPreset)=>{setChannel(0);setHex(null);change(presetArtisticPattern(p),0)}
 const withColor=(value:string):ArtisticPatternOverlay=>slot==='ground'?{...pattern,ground:value}:{...pattern,colors:pattern.colors.map((c,i)=>i===slot?value:mode==='theme'?harmonyColor(resolveColor(c,tokens),value):c)}
 const tint=(value:string)=>{setHex(value);const normalized=normalizeColor(value);if(normalized)change(withColor(normalized.slice(0,7)),slot)}
 const harmonious=(seed:string)=>({...pattern,colors:pattern.colors.map(c=>harmonyColor(resolveColor(c,tokens),seed))})
 const apply=()=>{onPreview(null);onApply(build(pattern));setDraft(null);setHex(null)}
 const range=(label:string,value:number,min:number,max:number,step:number,update:(v:number)=>void,unit='')=><label>{label} · {value}{unit}<input aria-label={label} type="range" value={value} min={min} max={max} step={step} onChange={e=>update(Number(e.target.value))}/></label>
 return <div className="sg-colors sg-gradient-editor sg-artistic-pattern-editor" data-testid="artistic-pattern-editor" onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerEnter={()=>{if(active)onPreview(build(active.value,active.channel))}} onPointerLeave={()=>onPreview(null)}>
  <div className="sg-gradient-top"><strong>Artistic patterns</strong><button type="button" onClick={()=>{reset();onClose()}} aria-label="Close patterns">×</button></div>
  <label>Apply to<select aria-label="Pattern target" value={target.key} onChange={e=>{setKey(e.target.value);setChannel(0);reset()}}>{targets.map(t=><option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
  <div className="sg-color-scope" role="group" aria-label="Pattern scope">
   <button type="button" aria-pressed={mode==='theme'} onClick={()=>{setMode('theme');if(active)onPreview(build(pattern,active.channel,'theme'))}}>Whole design</button>
   <button type="button" aria-pressed={mode==='element'} onClick={()=>{setMode('element');if(active)onPreview(build(pattern,active.channel,'element'))}}>Only pattern</button>
  </div>
  <small>{mode==='theme'?'Coordinate editable colours with the chosen motif colour.':'Keep all other colours and the underlying artwork unchanged.'}</small>
  <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" onClick={apply}>Apply pattern</button><button type="button" onClick={reset}>Reset</button></div>
  {target.pattern&&<button type="button" onClick={()=>{onPreview(null);onApply(build(undefined,0,'element'));setDraft(null)}}>Remove pattern</button>}
  <label>Collection<select aria-label="Pattern collection" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
  <small>Hover to preview · {ARTISTIC_PATTERNS.length} curated vector motifs</small>
  <div className="sg-texture-library sg-artistic-pattern-library" aria-label="Pattern library">
   {ARTISTIC_PATTERNS.filter(p=>category==='All'||p.category===category).map(p=><button type="button" key={p.id} aria-label={'Pattern '+p.name} aria-pressed={pattern.id===p.id} onPointerEnter={()=>preview(presetArtisticPattern(p),0)} onPointerLeave={restore} onFocus={()=>preview(presetArtisticPattern(p),0)} onBlur={restore} onClick={()=>select(p)}>
    <i style={{backgroundColor:'#f6eee2',backgroundImage:thumbnails.get(p.id),backgroundSize:'46px auto'}}/><span>{p.name}</span>
   </button>)}
  </div>
  <div className="sg-gradient-section">
   <div className="sg-font-title"><strong>{current.name}</strong><small>{current.category}</small></div>
   <div className="sg-texture-surface" style={{background:'#f4eadb'}}><b style={{backgroundImage:patternTileCss(pattern,tokens),backgroundSize:`${pattern.scale*160*(1+pattern.spacing)}px auto`,opacity:pattern.opacity}}/></div>
   <label>Motif palette</label>
   <div className="sg-texture-harmonies">{HARMONIES.map(h=><button type="button" key={h.name} style={{background:h.seed}} aria-label={'Pattern palette '+h.name} title={h.name} onPointerEnter={()=>preview(harmonious(h.seed),0)} onPointerLeave={restore} onFocus={()=>preview(harmonious(h.seed),0)} onBlur={restore} onClick={()=>change(harmonious(h.seed),0)}/>)}</div>
   <div className="sg-pattern-channels" aria-label="Motif colour channels">
    {pattern.colors.map((c,i)=><button key={i} type="button" aria-pressed={slot===i} onClick={()=>{setChannel(i);setHex(null)}}><i style={{background:resolveColor(c,tokens)}}/>Motif {i+1}</button>)}
    {pattern.ground!==undefined&&<button type="button" aria-pressed={slot==='ground'} onClick={()=>{setChannel('ground');setHex(null)}}><i style={{background:resolveColor(pattern.ground!,tokens)}}/>Ground</button>}
   </div>
   <label>{slot==='ground'?'Ground':'Motif '+(slot+1)} colour</label>
   <div className="sg-color-custom"><input type="color" aria-label="Pattern colour" value={color} onChange={e=>tint(e.target.value)}/><input aria-label="Pattern hex" value={hex??color} maxLength={7} onChange={e=>tint(e.target.value)} onBlur={()=>setHex(null)}/><button type="button" aria-expanded={wheel} onClick={()=>setWheel(v=>!v)}>Wheel</button></div>
   {wheel&&<ColorWheel key={target.key+':'+slot} value={color} onChange={tint}/>}
   <label className="sg-gradient-check"><input type="checkbox" checked={pattern.ground!==undefined} onChange={e=>{if(e.target.checked){setChannel('ground');change({...pattern,ground:'#f4eadb'},'ground')}else{const {ground:_,...rest}=pattern;setChannel(0);change(rest,0)}}}/> Coloured pattern ground</label>
   {range('Pattern opacity',Math.round(pattern.opacity*100),0,100,1,v=>change({...pattern,opacity:v/100}),'%')}
   {range('Pattern scale',Math.round(pattern.scale*100),5,150,1,v=>change({...pattern,scale:v/100}),'%')}
   {range('Pattern spacing',Math.round(pattern.spacing*100),0,50,1,v=>change({...pattern,spacing:v/100}),'%')}
   {range('Pattern rotation',pattern.rotation,0,360,1,v=>change({...pattern,rotation:v}),'°')}
   {current.mode!=='fill'&&range('Pattern stroke',Math.round(pattern.strokeWidth*1000)/10,.5,12,.1,v=>change({...pattern,strokeWidth:v/100}),'%')}
   {range('Horizontal position',Math.round(pattern.position.x*100),-100,100,1,v=>change({...pattern,position:{...pattern.position,x:v/100}}),'%')}
   {range('Vertical position',Math.round(pattern.position.y*100),-100,100,1,v=>change({...pattern,position:{...pattern.position,y:v/100}}),'%')}
   <small>Patterns remain separate from photos, gradients and textures. Keep text readable at the final size.</small>
   <button type="button" className="sg-gradient-primary" onClick={apply}>Apply changes</button>
   <small>Source: <a href="https://github.com/catchspider2002/svelte-svg-patterns" target="_blank" rel="noreferrer">Pattern Monster · MIT</a></small>
  </div>
 </div>
}
