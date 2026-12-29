import {useLayoutEffect,useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronLeft,ChevronRight,Download,Maximize2,MoveHorizontal,X,ZoomIn,ZoomOut} from 'lucide-react'
import {useResearchPage,type ResearchPage} from './ResearchPageImage'
import type {DownloadAccess} from '../../services/commercialIntelligence'
import './ResearchLightbox.css'

type Fit='screen'|'width'|'custom'
export function fittedWidth(natural:{width:number;height:number},viewport:{width:number;height:number},fit:'screen'|'width'){
 if(!natural.width||!natural.height||!viewport.width||!viewport.height)return 0
 const w=Math.max(1,viewport.width-24),h=Math.max(1,viewport.height-24)
 return fit==='width'?w:Math.min(w,h*natural.width/natural.height)
}
export function clampZoom(multiplier:number){return Math.min(8,Math.max(.5,multiplier))}

type Props={reportId:string;title:string;pages:ResearchPage[];initialPage:number;owner?:number|null;access:DownloadAccess|null;busy:boolean;message:string;onClose:()=>void;onDownload:(index:number)=>void;onSubscribe:()=>void;onRequest:()=>void;onCheckAccess:()=>void}

export default function ResearchLightbox({reportId,title,pages,initialPage,owner,access,busy,message,onClose,onDownload,onSubscribe,onRequest,onCheckAccess}:Props){
 const [index,setIndex]=useState(initialPage)
 const [fit,setFit]=useState<Fit>('screen'),[baseFit,setBaseFit]=useState<'screen'|'width'>('screen'),[multiplier,setMultiplier]=useState(1)
 const [natural,setNatural]=useState({width:0,height:0}),[viewport,setViewport]=useState({width:0,height:0})
 const dialog=useRef<HTMLDialogElement>(null),stage=useRef<HTMLDivElement>(null),closeButton=useRef<HTMLButtonElement>(null),backdropDown=useRef(false)
 const page=pages[index],image=useResearchPage(reportId,page,4800,owner)
 const width=fittedWidth(natural,viewport,fit==='custom'?baseFit:fit)*(fit==='custom'?multiplier:1)
 const changeFit=(f:'screen'|'width')=>{setFit(f);setBaseFit(f);setMultiplier(1);stage.current?.scrollTo({left:0,top:0})}
 const changeZoom=(factor:number)=>{if(fit!=='custom')setBaseFit(fit);setFit('custom');setMultiplier(m=>clampZoom((fit==='custom'?m:1)*factor))}
 const changePage=(next:number)=>{setNatural({width:0,height:0});setIndex(Math.max(0,Math.min(pages.length-1,next)));stage.current?.scrollTo({left:0,top:0})}
 useLayoutEffect(()=>{
  const el=dialog.current;if(!el)return
  const focused=document.activeElement instanceof HTMLElement?document.activeElement:null
  const positions:{el:HTMLElement;left:number;top:number}[]=[]
  for(let p=focused;p;p=p.parentElement)positions.push({el:p,left:p.scrollLeft,top:p.scrollTop})
  const root=document.documentElement,body=document.body
  const rootOverflow=root.style.overflow,bodyOverflow=body.style.overflow
  const wx=window.scrollX,wy=window.scrollY
  el.showModal()
  root.style.overflow='hidden';body.style.overflow='hidden'
  closeButton.current?.focus({preventScroll:true})
  return()=>{
   if(el.open)el.close()
   root.style.overflow=rootOverflow;body.style.overflow=bodyOverflow
   if(focused?.isConnected){
    focused.focus({preventScroll:true})
    for(const pos of positions){pos.el.scrollLeft=pos.left;pos.el.scrollTop=pos.top}
    window.scrollTo(wx,wy)
   }
  }
 },[])
 useLayoutEffect(()=>{
  const el=stage.current;if(!el)return
  const measure=()=>setViewport({width:el.clientWidth,height:el.clientHeight})
  measure();const observer=new ResizeObserver(measure);observer.observe(el)
  return()=>observer.disconnect()
 },[])
 useEffect(()=>{stage.current?.scrollTo({left:0,top:0})},[index])
 const outside=(e:React.PointerEvent<HTMLDialogElement>|React.MouseEvent<HTMLDialogElement>)=>{
  const r=e.currentTarget.getBoundingClientRect()
  return e.target===e.currentTarget&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)
 }
 return createPortal(<dialog ref={dialog} className="ci-lightbox sg-ui-portal" aria-labelledby="ci-lightbox-title" onCancel={e=>{e.preventDefault();onClose()}} onPointerDown={e=>{backdropDown.current=outside(e)}} onClick={e=>{if(backdropDown.current&&outside(e))onClose();backdropDown.current=false}}>
  <header className="ci-lightbox-head"><div><h2 id="ci-lightbox-title">{title}</h2><span>{page.file.name} · Original page {page.page+1}</span></div><button ref={closeButton} type="button" onClick={onClose} className="ci-lightbox-close" aria-label="Close full page"><X size={19}/> Close</button></header>
  <div className="ci-lightbox-toolbar" aria-label="Full page controls">
   <div className="ci-lightbox-group"><button type="button" aria-label="Previous page" disabled={index===0} onClick={()=>changePage(index-1)}><ChevronLeft size={19}/></button><output aria-live="polite">Page {index+1} / {pages.length}</output><button type="button" aria-label="Next page" disabled={index===pages.length-1} onClick={()=>changePage(index+1)}><ChevronRight size={19}/></button></div>
   <div className="ci-lightbox-group"><button type="button" aria-pressed={fit==='screen'} onClick={()=>changeFit('screen')}><Maximize2 size={17}/> Fit to screen</button><button type="button" aria-pressed={fit==='width'} onClick={()=>changeFit('width')}><MoveHorizontal size={17}/> Fit to width</button></div>
   <div className="ci-lightbox-group"><button type="button" aria-label="Zoom out" disabled={fit==='custom'&&multiplier<=.5} onClick={()=>changeZoom(1/1.25)}><ZoomOut size={19}/></button><output aria-label="Zoom level">{fit==='custom'?Math.round(multiplier*100)+'%':fit==='screen'?'Fit':'Width'}</output><button type="button" aria-label="Zoom in" disabled={fit==='custom'&&multiplier>=8} onClick={()=>changeZoom(1.25)}><ZoomIn size={19}/></button></div>
   <div className="ci-lightbox-group ci-lightbox-download">{access?.mode==='subscribe'?<button type="button" className="ci-lightbox-primary" onClick={onSubscribe}>Subscribe to Download</button>:access?.mode==='paid'&&!access.can_download?<button type="button" disabled={busy||access.request_status==='requested'} onClick={onRequest}>{access.request_status==='requested'?'Approval requested':'Request additional download'}</button>:<button type="button" className="ci-lightbox-primary" disabled={busy||!access?.can_download} onClick={()=>onDownload(page.index)}><Download size={17}/> Download original</button>}{access?.mode==='paid'&&<span>{access.remaining} remaining</span>}{access?.request_status==='requested'&&<button type="button" disabled={busy} onClick={onCheckAccess}>Check allowance</button>}</div>
  </div>
  <div ref={stage} className="ci-lightbox-stage" aria-label="Enlarged research page" tabIndex={0}>
   <div className="ci-lightbox-paper">{image.error?<p role="alert">{image.error}</p>:image.url?<img key={image.url} src={image.url} alt={page.file.name+' · page '+(page.page+1)} draggable={false} onLoad={e=>setNatural({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})} style={{width:width||undefined,visibility:width?'visible':'hidden'}}/>:<p role="status">Loading high-resolution page…</p>}</div>
  </div>
  <footer className="ci-lightbox-footer"><span>{message||'Original page rendition · scroll to inspect enlarged details'}</span><span>Escape to close</span></footer>
 </dialog>,document.body)
}
