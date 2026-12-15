import {useMemo,useState} from 'react'
import type {PostPage} from '../../../lib/postDocument'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {colorFields,colorLightnessChange,HARMONIES,harmonyColor,normalizeColor,pageColors,recolorPage,type ColorMode} from '../../../lib/carousel/creativeColors'

export default function ColorPreviewPicker({page,owner,compact,onExpand,onPreview,onApply}:{page:PostPage;owner:string|null;compact:boolean;onExpand:()=>void;onPreview:(page:PostPage|null)=>void;onApply:(page:PostPage)=>void}){
  const tokens=useBrandTokens()
  const fields=useMemo(()=>colorFields(page,tokens),[page,tokens])
  const [choice,setChoice]=useState<{owner:string|null;key:string}|null>(null)
  const [mode,setMode]=useState<ColorMode>('theme')
  const [custom,setCustom]=useState<{key:string;value:string}|null>(null)
  const field=(choice?.owner===owner?fields.find(f=>f.key===choice.key):undefined)??fields.find(f=>f.owner===owner)??fields[0]
  const current=field?.color.slice(0,7)??'#ffffff'
  const hex=custom&&field&&custom.key===field.key?custom.value:current
  const valid=normalizeColor(hex??'')
  const variants=useMemo(()=>field?HARMONIES.map(h=>{
    const color=harmonyColor(field.color,h.seed),preview=recolorPage(page,field.key,color,mode,tokens)
    return {...h,color,preview,colors:pageColors(preview,tokens,6)}
  }):[],[field,page,mode,tokens])
  const apply=(p:PostPage)=>{onPreview(null);if(p!==page)onApply(p);setCustom(null)}
  if(!field)return compact?null:<div className="sg-colors"><strong>Colours</strong><small>No editable paints on this canvas. Unlock a layer or add a coloured element.</small></div>
  return <div className={'sg-colors'+(compact?' sg-colors-compact':'')} data-color-picker onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerLeave={()=>onPreview(null)}>
    <div className="sg-font-title"><strong>{compact?'Colours':'Colour harmony'}</strong>{compact&&<button type="button" onClick={()=>{onPreview(null);onExpand()}}>All 16</button>}</div>
    {!compact&&<>
      <label>Colour to change<select aria-label="Colour to change" value={field.key} onChange={e=>{onPreview(null);setChoice({owner,key:e.target.value});setCustom(null)}}>{fields.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
      <div role="group" aria-label="Colour change scope" className="sg-color-scope">
        <button type="button" aria-pressed={mode==='theme'} onClick={()=>{onPreview(null);setMode('theme')}}>Whole design</button>
        <button type="button" aria-pressed={mode==='element'} onClick={()=>{onPreview(null);setMode('element')}}>Only this colour</button>
      </div>
      <small>{mode==='theme'?'Related colours coordinate automatically.':'Only the selected paint will change.'} Hover to preview; click to apply.</small>
    </>}
    <div className={compact?'sg-color-swatches':'sg-color-variants'}>
      {(compact?variants.slice(0,6):variants).map(v=><button type="button" key={v.name} aria-label={'Use '+v.name+' colours'} title={v.name+' · '+v.color} aria-pressed={v.color===current} onPointerEnter={()=>onPreview(v.preview)} onPointerLeave={()=>onPreview(null)} onFocus={()=>onPreview(v.preview)} onBlur={()=>onPreview(null)} onClick={()=>apply(v.preview)}>
        {compact?<span style={{background:v.color}}/>:<><span className="sg-color-variant-label">{v.name}<i style={{background:v.color}}/></span><span className="sg-color-palette">{v.colors.map(c=><i key={c} style={{background:c}}/>)}</span></>}
      </button>)}
    </div>
    {!compact&&<>
      <label>Custom colour<div className="sg-color-custom">
        <input type="color" aria-label="Custom colour picker" value={valid?.slice(0,7)??current} onChange={e=>{const value=e.target.value;setCustom({key:field.key,value});onPreview(recolorPage(page,field.key,value,mode,tokens))}}/>
        <input aria-label="Custom hex colour" value={hex??current} maxLength={9} onChange={e=>{const value=e.target.value;setCustom({key:field.key,value});onPreview(normalizeColor(value)?recolorPage(page,field.key,value,mode,tokens):null)}}/>
        <button type="button" disabled={!valid} onClick={()=>valid&&apply(recolorPage(page,field.key,valid,mode,tokens))}>Apply</button>
      </div></label>
      {valid&&colorLightnessChange(current,valid)>.16&&<small role="status" style={{color:'#f4c787'}}>This custom colour changes the tonal contrast. Check text readability before applying.</small>}
      <small>Current palette</small><div className="sg-color-palette sg-current-palette">{pageColors(page,tokens,10).map(c=><i key={c} style={{background:c}} title={c}/>)}</div>
    </>}
    {compact&&<small>Hover to coordinate the post.</small>}
  </div>
}
