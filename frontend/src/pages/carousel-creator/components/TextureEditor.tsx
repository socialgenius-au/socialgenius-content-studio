import {useMemo,useState} from 'react'
import {resolveColor,type PostPage,type TextureOverlay} from '../../../lib/postDocument'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {HARMONIES,normalizeColor,type ColorMode} from '../../../lib/carousel/creativeColors'
import {TEXTURES,texturePreset,textureUrl,type TexturePreset} from '../../../lib/carousel/textureCatalog'
import {applyTexture,presetTexture,textureTargets} from '../../../lib/carousel/textureDesign'
import ColorWheel from './ColorWheel'
const categories=['All',...new Set(TEXTURES.map(t=>t.category))]
export default function TextureEditor({page,owner,onClose,onPreview,onApply}:{page:PostPage;owner:string|null;onClose:()=>void;onPreview:(p:PostPage|null)=>void;onApply:(p:PostPage)=>void}){
 const tokens=useBrandTokens(),targets=useMemo(()=>textureTargets(page),[page])
 const [key,setKey]=useState(()=>targets.find(t=>t.owner===owner&&owner!==null)?.key??'background')
 const target=targets.find(t=>t.key===key)??targets[0]
 const [category,setCategory]=useState('All')
 const [mode,setMode]=useState<ColorMode>('element')
 const [draft,setDraft]=useState<{page:PostPage;key:string;value:TextureOverlay}|null>(null)
 const [wheel,setWheel]=useState(false)
 const [hex,setHex]=useState<string|null>(null)
 const active=draft?.page===page&&draft.key===target.key?draft:null
 const texture=active?.value??target.texture??presetTexture(TEXTURES[0])
 const color=normalizeColor(resolveColor(texture.tint,tokens))?.slice(0,7)??'#786a58'
 const build=(value:TextureOverlay|undefined,scope=mode)=>applyTexture(page,target.key,value,scope,tokens)
 const preview=(value:TextureOverlay)=>onPreview(build(value))
 const restore=()=>onPreview(active?build(active.value):null)
 const change=(value:TextureOverlay)=>{setDraft({page,key:target.key,value});preview(value)}
 const select=(p:TexturePreset)=>{setHex(null);change(presetTexture(p))}
 const tint=(value:string)=>{setHex(value);const normalized=normalizeColor(value);if(normalized)change({...texture,tint:normalized.slice(0,7)})}
 const apply=()=>{onPreview(null);onApply(build(texture));setDraft(null);setHex(null)}
 const reset=()=>{setDraft(null);setHex(null);onPreview(null)}
 const current=texturePreset(texture.id)
 const range=(label:string,value:number,min:number,max:number,step:number,update:(v:number)=>void,unit='')=><label>{label} · {value}{unit}<input aria-label={label} type="range" value={value} min={min} max={max} step={step} onChange={e=>update(Number(e.target.value))}/></label>
 return <div className="sg-colors sg-gradient-editor sg-texture-editor" data-testid="texture-editor" onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerEnter={()=>{if(active)onPreview(build(active.value))}} onPointerLeave={()=>onPreview(null)}>
  <div className="sg-gradient-top"><strong>Artistic textures</strong><button type="button" onClick={()=>{reset();onClose()}} aria-label="Close textures">×</button></div>
  <label>Apply to<select aria-label="Texture target" value={target.key} onChange={e=>{setKey(e.target.value);reset()}}>{targets.map(t=><option key={t.key} value={t.key}>{t.name}</option>)}</select></label>
  <div className="sg-color-scope" role="group" aria-label="Texture scope">
    <button type="button" aria-pressed={mode==='theme'} onClick={()=>{setMode('theme');if(active)onPreview(build(texture,'theme'))}}>Whole design</button>
    <button type="button" aria-pressed={mode==='element'} onClick={()=>{setMode('element');if(active)onPreview(build(texture,'element'))}}>Only texture</button>
  </div>
  <small>{mode==='theme'?'Coordinate editable colours, including text and gradient stops, with the texture tint.':'Keep every other colour and the underlying fill unchanged.'}</small>
  <div className="sg-gradient-apply"><button type="button" className="sg-gradient-primary" onClick={apply}>Apply texture</button><button type="button" onClick={reset}>Reset</button></div>
  {target.texture&&<button type="button" onClick={()=>{onPreview(null);onApply(build(undefined,'element'));setDraft(null)}}>Remove texture</button>}
  <label>Collection<select aria-label="Texture collection" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
  <small>Hover to preview · {TEXTURES.length} CC0 source textures</small>
  <div className="sg-texture-library" aria-label="Texture library">
    {TEXTURES.filter(t=>category==='All'||category===t.category).map(p=><button type="button" key={p.id} aria-label={'Texture '+p.name} aria-pressed={texture.id===p.id} onPointerEnter={()=>preview(presetTexture(p))} onPointerLeave={restore} onFocus={()=>preview(presetTexture(p))} onBlur={restore} onClick={()=>select(p)}>
     <i style={{background:'#f4eadb'}}><b style={{backgroundColor:p.tint,maskImage:`url("${textureUrl(p.id)}")`,maskSize:'cover',maskPosition:'center',maskRepeat:'no-repeat'}}/></i><span>{p.name}</span>
    </button>)}
  </div>
  <div className="sg-gradient-section">
    <div className="sg-font-title"><strong>{current?.name??'Texture'}</strong><small>{current?.category}</small></div>
    <div className="sg-texture-surface" style={{background:'#f3e9d7'}}><b style={{backgroundColor:color,maskImage:`url("${textureUrl(texture.id)}")`,maskSize:'cover',maskPosition:'center',opacity:texture.opacity}}/></div>
    <label>Tint colour</label>
    <div className="sg-texture-harmonies">{HARMONIES.map(h=><button type="button" key={h.name} style={{background:h.seed}} aria-label={'Texture tint '+h.name} title={h.name} onPointerEnter={()=>preview({...texture,tint:h.seed})} onPointerLeave={restore} onFocus={()=>preview({...texture,tint:h.seed})} onBlur={restore} onClick={()=>tint(h.seed)}/>)}</div>
    <div className="sg-color-custom"><input type="color" aria-label="Texture tint" value={color} onChange={e=>tint(e.target.value)}/><input aria-label="Texture hex" value={hex??color} maxLength={7} onChange={e=>tint(e.target.value)} onBlur={()=>setHex(null)}/><button type="button" aria-expanded={wheel} onClick={()=>setWheel(v=>!v)}>Wheel</button></div>
    {wheel&&<ColorWheel key={target.key} value={color} onChange={tint}/>}
    {range('Texture opacity',Math.round(texture.opacity*100),0,100,1,v=>change({...texture,opacity:v/100}),'%')}
    <label>Texture depth<select aria-label="Texture depth" value={texture.intensity} onChange={e=>change({...texture,intensity:Number(e.target.value) as TextureOverlay['intensity']})}><option value="1">Soft</option><option value="2">Balanced</option><option value="3">Rich</option></select></label>
    <label>Blend mode<select aria-label="Texture blend" value={texture.blend} onChange={e=>change({...texture,blend:e.target.value as TextureOverlay['blend']})}><option value="multiply">Multiply · printed</option><option value="soft-light">Soft light · subtle</option><option value="overlay">Overlay · luminous</option><option value="normal">Normal · pigment</option></select></label>
    {range('Texture scale',Math.round(texture.scale*100),20,250,1,v=>change({...texture,scale:v/100}),'%')}
    {range('Texture rotation',texture.rotation,0,360,1,v=>change({...texture,rotation:v}),'°')}
    {range('Texture horizontal position',Math.round(texture.position.x*100),-100,100,1,v=>change({...texture,position:{...texture.position,x:v/100}}),'%')}
    {range('Texture vertical position',Math.round(texture.position.y*100),-100,100,1,v=>change({...texture,position:{...texture.position,y:v/100}}),'%')}
    <small>Review readability over rich textures. Photos, locked layers, typography and composition are preserved.</small>
    <button type="button" className="sg-gradient-primary" onClick={apply}>Apply changes</button>
    {current&&<small>Source: <a href={current.source} target="_blank" rel="noreferrer">{current.author} · CC0</a></small>}
  </div>
 </div>
}
