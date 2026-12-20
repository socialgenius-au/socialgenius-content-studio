import {useMemo,useState} from 'react'
import {resolveColor,type DocumentFormat,type Gradient,type PostPage} from '../../../lib/postDocument'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {normalizeColor,type ColorMode} from '../../../lib/carousel/creativeColors'
import {gradientCss,rgba,rgbHex} from '../../../lib/carousel/gradientPaint'
import {applyGradient,changeGradientStop,gradientPreset,gradientSeed,gradientTargets,GRADIENT_PALETTES,GRADIENT_STYLES,improveGradientContrast,initialGradient,reviewGradientContrast,type GradientStyle} from '../../../lib/carousel/gradientDesign'
import ColorWheel from './ColorWheel'

const pc=(n:number)=>Math.round(n*100)
export default function GradientEditor({page,format,owner,defaultMode,onClose,onPreview,onApply}:{page:PostPage;format:DocumentFormat;owner:string|null;defaultMode?:ColorMode;onClose:()=>void;onPreview:(p:PostPage|null)=>void;onApply:(p:PostPage)=>void}){
 const tokens=useBrandTokens()
 const targets=useMemo(()=>gradientTargets(page),[page])
 const [targetKey,setTargetKey]=useState(()=>targets.find(t=>t.owner===owner&&owner!==null)?.key??'background')
 const target=targets.find(t=>t.key===targetKey)??targets[0]
 const [mode,setMode]=useState<ColorMode>(defaultMode??'theme')
 const [linked,setLinked]=useState(true)
 const [autoContrast,setAutoContrast]=useState(true)
 const [palette,setPalette]=useState<string|null>(null)
 const [style,setStyle]=useState<GradientStyle>('Linear')
 const [draft,setDraft]=useState<{base:PostPage;key:string;gradient:Gradient;seed:string}|null>(null)
 const [selectedStop,setSelectedStop]=useState(0)
 const [showWheel,setShowWheel]=useState(false)
 const [hexInput,setHexInput]=useState<string|null>(null)
 const [showGeometry,setShowGeometry]=useState(true)
 const base=useMemo(()=>initialGradient(target,tokens),[target,tokens])
 const active=draft?.base===page&&draft.key===target.key?draft:null
 const g=active?.gradient??base
 const seed=active?.seed??gradientSeed(g,tokens)
 const stopIndex=Math.min(selectedStop,g.stops.length-1)
 const stop=g.stops[stopIndex],color=normalizeColor(resolveColor(stop.color,tokens))?.slice(0,7)??'#ffffff'
 const p=GRADIENT_PALETTES.find(p=>p.name===palette)??GRADIENT_PALETTES[0]
 const build=(gradient:Gradient,seedColor:string=gradientSeed(gradient,tokens),scope:ColorMode=mode,fix:boolean=autoContrast)=>{
  let result=applyGradient(page,target.key,gradient,scope,tokens,seedColor)
  if(scope==='theme'&&fix)result=improveGradientContrast(result,format,tokens)
  return result
 }
 const previewPage=useMemo(()=>build(g,seed),[page,target.key,g,seed,mode,autoContrast,format,tokens])
 const review=useMemo(()=>reviewGradientContrast(previewPage,format,tokens),[previewPage,format,tokens])
 const restore=()=>onPreview(active?previewPage:null)
 const change=(gradient:Gradient,seedColor=seed)=>{
  setDraft({base:page,key:target.key,gradient,seed:seedColor})
  onPreview(build(gradient,seedColor))
 }
 const selectPreset=(gradient:Gradient,seedColor:string)=>{
  setSelectedStop(0);setHexInput(null);change(gradient,seedColor)
 }
 const changeStop=(value:string)=>{
  setHexInput(value)
  if(!normalizeColor(value))return
  const changed=changeGradientStop(g,stopIndex,value,linked,tokens)
  change(changed,normalizeColor(value)!.slice(0,7))
 }
 const addStop=()=>{
  if(g.stops.length>=10)return
  const sorted=[...g.stops].sort((a,b)=>a.offset-b.offset)
  let best=0
  for(let i=1;i<sorted.length-1;i++)if(sorted[i+1].offset-sorted[i].offset>sorted[best+1].offset-sorted[best].offset)best=i
  const a=sorted[best],b=sorted[best+1],left=rgba(resolveColor(a.color,tokens)),right=rgba(resolveColor(b.color,tokens))
  const c=rgbHex([(left[0]+right[0])/2,(left[1]+right[1])/2,(left[2]+right[2])/2,1])
  change({...g,stops:[...g.stops,{offset:(a.offset+b.offset)/2,color:c}]});setSelectedStop(g.stops.length);setHexInput(null)
 }
 const removeStop=()=>{if(g.stops.length<=2)return;change({...g,stops:g.stops.filter((_,i)=>i!==stopIndex)});setSelectedStop(Math.max(0,stopIndex-1));setHexInput(null)}
 const apply=()=>{onPreview(null);onApply(previewPage);setDraft(null);setHexInput(null)}
 return <div className="sg-colors sg-gradient-editor" data-testid="gradient-editor" onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerEnter={()=>{if(active)onPreview(previewPage)}} onPointerLeave={()=>onPreview(null)}>
  <div className="sg-gradient-top"><strong>Gradient intelligence</strong><button type="button" onClick={()=>{onPreview(null);onClose()}} aria-label="Close gradients">×</button></div>
  <label>Apply to<select aria-label="Gradient target" value={target.key} onChange={e=>{setTargetKey(e.target.value);setDraft(null);setSelectedStop(0);setHexInput(null);onPreview(null)}}>{targets.map(t=><option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
  {target.key==='background'&&page.background.kind==='image'&&<small style={{color:'#f4c787'}}>Applying replaces the canvas background picture, not separate image layers.</small>}
  <div role="group" aria-label="Gradient scope" className="sg-color-scope">
   <button type="button" aria-pressed={mode==='theme'} onClick={()=>{setMode('theme');onPreview(build(g,seed,'theme'))}}>Whole design</button>
   <button type="button" aria-pressed={mode==='element'} onClick={()=>{setMode('element');setLinked(false);onPreview(build(g,seed,'element'))}}>Only gradient</button>
  </div>
  <div className="sg-gradient-preview" style={{background:gradientCss(g,tokens)}} aria-label="Current gradient"/>
  <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" onClick={apply}>Apply gradient</button><button type="button" onClick={()=>{setDraft(null);setHexInput(null);setSelectedStop(0);onPreview(null)}}>Reset</button></div>
  {mode==='theme'&&<label className="sg-gradient-check"><input type="checkbox" checked={autoContrast} onChange={e=>{setAutoContrast(e.target.checked);onPreview(build(g,seed,mode,e.target.checked))}}/> Improve text contrast</label>}
  {review.low.length>0&&<small role="status" style={{color:'#f4c787'}}>Readability review: {review.low.join(', ')}. Adjust their colours or soften the gradient.</small>}
  {review.unknown&&<small>Check text over photos, textured surfaces or grouped artwork manually.</small>}
  <small>Hover to preview. Choose a palette and style, then apply.</small>
  <div className="sg-gradient-palettes" aria-label="Gradient palettes">
   {GRADIENT_PALETTES.map(item=>{
    const preset=gradientPreset(item,style)
    return <button type="button" key={item.name} aria-label={'Gradient palette '+item.name} aria-pressed={palette===item.name} onPointerEnter={()=>onPreview(build(preset,item.seed))} onPointerLeave={restore} onFocus={()=>onPreview(build(preset,item.seed))} onBlur={restore} onClick={()=>{setPalette(item.name);selectPreset(preset,item.seed)}}><i style={{background:gradientCss(preset)}}/>{item.name}</button>
   })}
  </div>
  <div className="sg-gradient-styles" aria-label="Gradient styles">
   {GRADIENT_STYLES.map(kind=>{
    const preset=gradientPreset(p,kind)
    return <button type="button" key={kind} aria-label={'Gradient style '+kind} aria-pressed={style===kind} onPointerEnter={()=>onPreview(build(preset,p.seed))} onPointerLeave={restore} onFocus={()=>onPreview(build(preset,p.seed))} onBlur={restore} onClick={()=>{setStyle(kind);selectPreset(preset,p.seed)}}><i style={{background:gradientCss(preset)}}/>{kind}</button>
   })}
  </div>
  <div className="sg-gradient-section"><div className="sg-font-title"><strong>Colour stops</strong><div><button type="button" aria-label="Add gradient stop" disabled={g.stops.length>=10} onClick={addStop}>+</button> <button type="button" aria-label="Remove gradient stop" disabled={g.stops.length<=2} onClick={removeStop}>−</button></div></div>
   <div className="sg-gradient-stops">{g.stops.map((s,i)=><button type="button" aria-label={'Edit gradient stop '+(i+1)} key={i} aria-pressed={i===stopIndex} onClick={()=>{setSelectedStop(i);setHexInput(null)}}><i style={{background:resolveColor(s.color,tokens)}}/><small>{pc(s.offset)}%</small></button>)}</div>
   <label>Stop position · {pc(stop.offset)}%<input type="range" aria-label="Gradient stop position" min="0" max="100" value={pc(stop.offset)} onChange={e=>change({...g,stops:g.stops.map((s,i)=>i===stopIndex?{...s,offset:Number(e.target.value)/100}:s)})}/></label>
   <label className="sg-gradient-check"><input type="checkbox" checked={linked} onChange={e=>setLinked(e.target.checked)}/> Coordinate the other stops</label>
   <div className="sg-color-custom"><input type="color" aria-label="Gradient stop colour" value={color} onChange={e=>{setHexInput(null);changeStop(e.target.value)}}/><input aria-label="Gradient stop hex" value={hexInput??color} maxLength={9} onChange={e=>changeStop(e.target.value)} onBlur={()=>setHexInput(null)}/><button type="button" aria-expanded={showWheel} onClick={()=>setShowWheel(v=>!v)}>Wheel</button></div>
   {showWheel&&<ColorWheel key={target.key+':'+stopIndex} value={color} onChange={changeStop}/>}
  </div>
  <div className="sg-gradient-section">
   <button type="button" aria-expanded={showGeometry} onClick={()=>setShowGeometry(v=>!v)}>{showGeometry?'Hide gradient controls':'Show gradient controls'}</button>
   {showGeometry&&<>
    <label>Gradient type<select aria-label="Gradient type" value={g.mode??'linear'} onChange={e=>change({...g,mode:e.target.value as Gradient['mode']})}><option value="linear">Linear</option><option value="radial">Radial</option><option value="mesh">Soft mesh</option></select></label>
    {g.mode!=='radial'&&<label>Direction · {Math.round(g.angle)}°<input type="range" aria-label="Gradient angle" min="0" max="360" value={((g.angle%360)+360)%360} onChange={e=>change({...g,angle:Number(e.target.value)})}/></label>}
    {g.mode&&g.mode!=='linear'&&<><label>Focal X · {pc(g.center?.x??.5)}%<input type="range" aria-label="Gradient focal X" min="0" max="100" value={pc(g.center?.x??.5)} onChange={e=>change({...g,center:{x:Number(e.target.value)/100,y:g.center?.y??.5}})}/></label><label>Focal Y · {pc(g.center?.y??.5)}%<input type="range" aria-label="Gradient focal Y" min="0" max="100" value={pc(g.center?.y??.5)} onChange={e=>change({...g,center:{x:g.center?.x??.5,y:Number(e.target.value)/100}})}/></label></>}
    <label>Transition softness · {pc(g.spread??1)}%<input type="range" aria-label="Gradient softness" min="15" max="100" value={pc(g.spread??1)} onChange={e=>change({...g,spread:Number(e.target.value)/100})}/></label>
    <label>Gradient strength · {pc(g.opacity??1)}%<input type="range" aria-label="Gradient opacity" min="0" max="100" value={pc(g.opacity??1)} onChange={e=>change({...g,opacity:Number(e.target.value)/100})}/></label>
   </>}
  </div>

  <button type="button" className="sg-gradient-primary" onClick={apply}>Apply changes</button>
  <small>Locked layers and image pixels are preserved.</small>
 </div>
}
