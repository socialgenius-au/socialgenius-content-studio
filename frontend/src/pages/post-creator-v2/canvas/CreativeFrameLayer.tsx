import {useEffect,useId,useRef,useState} from 'react'
import type {BrandTokens,CreativeFrameOverlay,ImageElement,ShapeElement} from '../../../lib/postDocument'
import {frameArtwork,frameSurface,RECT_FRAME,type FrameSurface} from '../../../lib/carousel/creativeFramePaint'
export function FrameSvg({frame,width,height,surface=RECT_FRAME,tokens,preview=false}:{frame:CreativeFrameOverlay;width:number;height:number;surface?:FrameSurface;tokens?:BrandTokens;preview?:boolean}){
 const id='sg-frame-'+useId().replace(/[^a-zA-Z0-9_-]/g,'')
 const a=frameArtwork(frame,width,height,surface,tokens)
 if(!a)return null
 return <svg aria-hidden data-creative-frame={frame.id} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{width:'100%',height:'100%',position:preview?'relative':'absolute',inset:0,overflow:'hidden',pointerEvents:'none',display:'block'}}>
  <defs><clipPath id={id}><path d={a.clip}/></clipPath></defs>
  <g clipPath={`url(#${id})`}>{a.items.map((p,i)=><path key={i} d={p.d} fill={p.fill?p.color:'none'} stroke={p.fill?'none':p.color} strokeWidth={p.stroke} strokeLinejoin="round" strokeLinecap={p.cap??'round'} strokeDasharray={p.dash?.join(' ')} opacity={a.opacity}/>)}</g>
 </svg>
}
export default function CreativeFrameLayer({frame,element,canvasShort,tokens}:{frame:CreativeFrameOverlay;element?:ShapeElement|ImageElement;canvasShort:number;tokens?:BrandTokens}){
 const ref=useRef<HTMLDivElement>(null)
 const [size,setSize]=useState({w:120,h:150})
 useEffect(()=>{const el=ref.current;if(!el)return
  const measure=()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h)setSize(old=>old.w===w&&old.h===h?old:{w,h})}
  measure();if(typeof ResizeObserver==='undefined')return;const ro=new ResizeObserver(measure);ro.observe(el);return()=>ro.disconnect()
 },[])
 return <div ref={ref} aria-hidden style={{position:'absolute',inset:0,overflow:'hidden',pointerEvents:'none'}}><FrameSvg frame={frame} width={size.w} height={size.h} surface={element?frameSurface(element,canvasShort):RECT_FRAME} tokens={tokens}/></div>
}
