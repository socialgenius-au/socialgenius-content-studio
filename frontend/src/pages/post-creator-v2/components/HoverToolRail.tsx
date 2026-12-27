import {useEffect,useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import './HoverToolRail.css'

type Side='left'|'right'
type Bounds=Pick<DOMRect,'left'|'right'|'top'|'bottom'>
export const TOOL_CARD_SIZE=80
/** Keep the popout inside the viewport; prefer the canvas-facing side. */
export function toolCardPosition(rect:Bounds,viewport:{width:number;height:number},side:Side){
 const margin=4,gap=5,preferred=side==='right'?rect.right+gap:rect.left-TOOL_CARD_SIZE-gap
 const alternate=side==='right'?rect.left-TOOL_CARD_SIZE-gap:rect.right+gap
 const fits=(x:number)=>x>=margin&&x+TOOL_CARD_SIZE<=viewport.width-margin
 const x=fits(preferred)?preferred:fits(alternate)?alternate:preferred
 return {left:Math.max(margin,Math.min(x,viewport.width-TOOL_CARD_SIZE-margin)),top:Math.max(margin,Math.min((rect.top+rect.bottom-TOOL_CARD_SIZE)/2,viewport.height-96-margin))}
}
function railButton(target:EventTarget|null,rail:HTMLElement){
 if(!(target instanceof Element))return null
 const el=target.closest('button')
 return el&&rail.contains(el)?el:null
}
type Hover={button:HTMLButtonElement;label:string;left:number;top:number}

/** A genuine nav element: retain grid layout, scrolling, click targets and
 * accessibility labels. Only the visual preview lives outside the scroll rail. */
export default function HoverToolRail({className,label,side,children}:{className:string;label:string;side:Side;children:ReactNode}){
 const [hover,setHover]=useState<Hover|null>(null)
 const show=(button:HTMLButtonElement|null)=>{
  const name=button?.getAttribute('aria-label')||button?.getAttribute('title')
  if(!button||!name)return
  const position=toolCardPosition(button.getBoundingClientRect(),{width:window.innerWidth,height:window.innerHeight},side)
  setHover(old=>old?.button===button&&old.label===name&&old.left===position.left&&old.top===position.top?old:{button,label:name,...position})
 }
 useEffect(()=>{
  if(!hover)return
  const close=()=>setHover(null)
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
  window.addEventListener('scroll',close,true);window.addEventListener('resize',close);window.addEventListener('blur',close);window.addEventListener('keydown',key)
  return()=>{window.removeEventListener('scroll',close,true);window.removeEventListener('resize',close);window.removeEventListener('blur',close);window.removeEventListener('keydown',key)}
 },[hover])
 return <nav className={className} aria-label={label} data-tool-hover-rail
  onPointerOverCapture={e=>{if(e.pointerType!=='touch')show(railButton(e.target,e.currentTarget))}}
  onPointerOutCapture={e=>{const button=railButton(e.target,e.currentTarget);if(button&&!(e.relatedTarget instanceof Node&&button.contains(e.relatedTarget)))setHover(old=>old?.button===button?null:old)}}
  onPointerLeave={()=>setHover(null)}
  onFocusCapture={e=>{const button=railButton(e.target,e.currentTarget);if(button?.matches(':focus-visible'))show(button)}}
  onBlurCapture={e=>{const button=railButton(e.target,e.currentTarget);setHover(old=>old?.button===button?null:old)}}
  onClickCapture={()=>setHover(null)}>
  {children}
  {hover?.button.isConnected&&createPortal(<div className="sg-tool-hover-card" style={{left:hover.left,top:hover.top,width:TOOL_CARD_SIZE,minHeight:TOOL_CARD_SIZE}} aria-hidden="true" data-testid="tool-hover-card">
    <span className="sg-tool-hover-icon" ref={node=>{
     if(!node)return
     // Clone only the existing UI icon (or the colour swatch), never arbitrary
     // markup or user content. The card is visual and does not receive clicks.
     const icon=hover.button.querySelector('svg')??hover.button.querySelector('span[style*="conic-gradient"]')
     node.replaceChildren(...(icon?[icon.cloneNode(true)]:[]))
    }}/>
    <span className="sg-tool-hover-label">{hover.label}</span>
   </div>,document.body)}
 </nav>
}
