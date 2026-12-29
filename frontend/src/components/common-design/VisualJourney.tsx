import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Check,ChevronDown,ChevronUp,Map,X} from 'lucide-react'
import {journeyProgress,spritePosition,type JourneyStep} from './visualJourneyModel'
import './VisualJourney.css'
import {useJourneyRegistry} from './JourneyScope'
import JourneyVisualPreview from './JourneyVisualPreview'
import type {JourneyPreviewFor} from './visualJourneyPreview'

export type VisualJourneyProps={title:string;steps:readonly JourneyStep[];active:string;completed?:readonly string[];onSelect?:(id:string)=>void;canSelect?:(id:string)=>boolean;previewFor?:JourneyPreviewFor;preferContextual?:boolean;universal?:boolean}
function JourneyView({title,steps,active,completed=[],onSelect,canSelect,previewFor,preferContextual=false}:VisualJourneyProps){
 const id=useId()
 const anchor=useRef<HTMLButtonElement>(null)
 const panelRef=useRef<HTMLElement>(null)
 const [open,setOpen]=useState(false)
 const [position,setPosition]=useState({top:64,right:12,width:1120,limit:500})
 const {position:index,total,status}=journeyProgress(steps,active,completed)
 const close=()=>{setOpen(false);anchor.current?.focus()}
 useLayoutEffect(()=>{
  if(!open)return
  const place=()=>{
   const rect=anchor.current?.getBoundingClientRect()
   if(!rect)return
   const width=Math.min(1160,window.innerWidth-24)
   const top=Math.max(8,rect.bottom+8)
   setPosition({top,right:Math.max(12,Math.min(window.innerWidth-rect.right,window.innerWidth-width-12)),width,limit:Math.max(120,window.innerHeight-top-12)})
  }
  place();window.addEventListener('resize',place);window.addEventListener('scroll',place,true)
  return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)}
 },[open])
 useEffect(()=>{
  if(!open)return
  const track=panelRef.current?.querySelector<HTMLOListElement>('.sg-vj-track')
  const current=track?.querySelector<HTMLElement>('[aria-current="step"]')
  if(track&&current){
   const area=track.getBoundingClientRect(),card=current.getBoundingClientRect()
   if(card.left<area.left)track.scrollLeft+=card.left-area.left
   else if(card.right>area.right)track.scrollLeft+=card.right-area.right
  }
 },[open,active])
 if(!total)return null
 const panel=open&&anchor.current&&createPortal(
  <section ref={panelRef} id={id} className="sg-vj-panel" aria-label={title+' visual journey'} style={{top:position.top,right:position.right,width:position.width,maxHeight:position.limit}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();close()}}}>
   <div className="sg-vj-heading"><div><strong>{title} journey</strong><p>{index>=0?'Step '+(index+1)+' of '+total+' · '+steps[index].label:'Choose your next step'}</p></div><button type="button" className="sg-vj-close" aria-label="Close journey" onClick={close}><X size={18}/></button></div>
   <ol className="sg-vj-track">{steps.map((step,i)=>{
    const state=status(step.id),selectable=!!onSelect&&(canSelect?.(step.id)??true)
    let visual:ReturnType<JourneyPreviewFor>
    try{visual=previewFor?.(step,i)}catch{visual=undefined}
    const contents=<>{visual?<JourneyVisualPreview visual={visual}/>:<div className="sg-vj-art" style={{backgroundPosition:spritePosition(step.image)}}><span className="sg-vj-static-note">Projected guide</span></div>}<div className="sg-vj-card-copy"><span className="sg-vj-state">{state==='complete'?<Check size={13}/>:<span>{i+1}</span>}{state==='current'?'You are here':state==='complete'?'Completed':index<0?'Available':i<index?'Not confirmed':'Upcoming'}</span><strong>{step.label}</strong><small>{step.description}</small></div></>
    const cls='sg-vj-card sg-vj-'+state+(step.delivery?' sg-vj-delivery':'')
    return <li key={step.id}>{selectable?<button type="button" className={cls} aria-current={state==='current'?'step':undefined} onClick={()=>onSelect?.(step.id)}>{contents}</button>:<div className={cls} aria-current={state==='current'?'step':undefined}>{contents}</div>}</li>
   })}</ol>
  </section>,anchor.current.closest('dialog')??document.body)
 return <div className="sg-vj-anchor"><button ref={anchor} type="button" className="sg-vj-toggle" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>{if(preferContextual){const others=[...document.querySelectorAll<HTMLButtonElement>('.sg-vj-toggle')].filter(b=>b!==anchor.current&&!b.closest('.sg-universal-header')&&b.getBoundingClientRect().width>0&&b.getBoundingClientRect().bottom>0&&b.getBoundingClientRect().top<window.innerHeight&&(!anchor.current?.closest('dialog')||b.closest('dialog')===anchor.current?.closest('dialog')));const contextual=others[others.length-1];if(contextual){contextual.click();return}}setOpen(v=>!v)}} onKeyDown={e=>{if(open&&e.key==='Escape'){e.stopPropagation();e.preventDefault();close()}}}><Map size={17}/><span>My Journey</span><span className="sg-vj-count">{index>=0?index+1+'/':''}{total}</span>{open?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>{panel}</div>
}

/** Contextual routes contribute their real preview/model to the one shared
 * toolbar. Standalone renders and modal dialogs without a universal toolbar
 * retain their local control so the roadmap stays reachable. */
export default function VisualJourney(props:VisualJourneyProps){
 const registry=useJourneyRegistry(),id=useId(),marker=useRef<HTMLSpanElement>(null)
 const [shared,setShared]=useState(false)
 useLayoutEffect(()=>{
  if(!registry||props.universal){setShared(false);return}
  const dialog=marker.current?.closest('dialog,[role="dialog"]')
  setShared(!dialog||!!dialog.querySelector('.sg-universal-header'))
 },[registry,props.universal])
 useLayoutEffect(()=>{if(shared&&registry)registry.register(id,props)},[shared,registry,id,props])
 useLayoutEffect(()=>()=>registry?.remove(id),[registry,id])
 if(props.universal||!registry)return <JourneyView {...props}/>
 return <span ref={marker} style={{display:'contents'}}>{!shared&&<JourneyView {...props}/>}</span>
}
