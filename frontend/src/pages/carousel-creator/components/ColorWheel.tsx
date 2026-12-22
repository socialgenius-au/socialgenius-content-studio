import QuickColourPencils from '../../../components/common-design/QuickColourPencils'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {useRef,useState,type PointerEvent} from 'react'
import {hexToHsv,hsvToHex,wheelMarker,wheelPosition,type Hsv} from '../../../lib/carousel/colorWheel'

/** An inline HSV wheel; sliders provide the equivalent keyboard controls.
 *  The parent owns the preview and confirms the edit, never the wheel itself. */
export default function ColorWheel({value,onChange,showPencils=true}:{value:string;onChange:(hex:string)=>void;showPencils?:boolean}){
  const [draft,setDraft]=useState<{hex:string;hsv:Hsv}|null>(null)
  const tokens=useBrandTokens()
  const original=useRef<string|null>(null)
  const activePointer=useRef<number|null>(null)
  const hsv=draft?.hex===value?draft.hsv:hexToHsv(value)
  const marker=wheelMarker(hsv)
  const update=(next:Hsv)=>{
    const hex=hsvToHex(next)
    setDraft({hex,hsv:next})
    onChange(hex)
  }
  const fromPointer=(e:PointerEvent<HTMLDivElement>)=>{
    const r=e.currentTarget.getBoundingClientRect(),radius=Math.min(r.width,r.height)/2
    if(radius>0)update(wheelPosition((e.clientX-r.left-r.width/2)/radius,(e.clientY-r.top-r.height/2)/radius,hsv))
  }
  return <div className="sg-color-wheel-editor" role="group" aria-label="Custom colour wheel">
    {showPencils&&<QuickColourPencils tokens={tokens} onPreview={c=>{if(c){original.current??=value;onChange(c)}else if(original.current!==null){const old=original.current;original.current=null;onChange(old)}}} onApply={c=>{original.current=null;onChange(c)}}/>}
    <div className="sg-color-wheel" data-testid="custom-color-wheel" aria-label="Drag to choose hue and saturation" style={{'--wheel-dark':1-hsv.v} as React.CSSProperties}
      onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();activePointer.current=e.pointerId;try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* pointer capture may be unavailable */}fromPointer(e)}}
      onPointerMove={e=>{if(activePointer.current===e.pointerId)fromPointer(e)}}
      onPointerUp={e=>{if(activePointer.current===e.pointerId){activePointer.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}}
      onPointerCancel={()=>{activePointer.current=null}} onLostPointerCapture={()=>{activePointer.current=null}}>
      <span className="sg-color-wheel-marker" style={{left:marker.x+'%',top:marker.y+'%',background:hsvToHex(hsv)}}/>
    </div>
    <label className="sg-color-wheel-slider"><span>Brightness <small>{Math.round(hsv.v*100)}%</small></span><input type="range" aria-label="Colour brightness" min="0" max="100" value={hsv.v*100} onChange={e=>update({...hsv,v:Number(e.target.value)/100})} style={{background:'linear-gradient(to right,#000,'+hsvToHex({...hsv,v:1})+')'}}/></label>
    <div className="sg-color-wheel-adjustments">
      <label>Hue<input type="range" aria-label="Colour hue" min="0" max="359" value={Math.min(359,Math.round(hsv.h))} onChange={e=>update({...hsv,h:Number(e.target.value)})} style={{background:'linear-gradient(to right,red,#ff0,#0f0,#0ff,#00f,#f0f,red)'}}/></label>
      <label>Saturation<input type="range" aria-label="Colour saturation" min="0" max="100" value={Math.round(hsv.s*100)} onChange={e=>update({...hsv,s:Number(e.target.value)/100})} style={{background:'linear-gradient(to right,'+hsvToHex({...hsv,s:0})+','+hsvToHex({...hsv,s:1})+')'}}/></label>
    </div>
  </div>
}
