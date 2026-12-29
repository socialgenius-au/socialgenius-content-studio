import {Component,type ReactNode} from 'react'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import {BrandTokensContext} from '../../lib/carousel/brandContext'
import {withMediaToken} from '../../api/mediaAccess'
import type {JourneyVisual} from './visualJourneyPreview'

class NativePreviewBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<span>Preview unavailable</span>:this.props.children}
}
export default function JourneyVisualPreview({visual}:{visual:JourneyVisual}){
 const doc=visual.document
 const primary=doc?.pages.find(p=>p.id===visual.pageId)??doc?.pages[0]
 const pages=primary?[primary,...(visual.sequence?(doc?.pages.filter(p=>p.id!==primary.id).slice(0,1)??[]):[])]:[]
 const status=visual.source==='live'?'Live · current work':'Projected · indicative'
 return <div className="sg-vj-live-art" data-preview-source={visual.source}>
  <div className="sg-vj-preview-badge">{status}</div>
  {doc&&pages.length?<div className={'sg-vj-native-preview'+(pages.length>1?' sg-vj-sequence':'')}>
   <NativePreviewBoundary key={doc.title+':'+pages.map(p=>p.id).join(',')}><BrandTokensContext.Provider value={visual.tokens}>{pages.map(p=><SlideView key={p.id} doc={doc} pageId={p.id} style={{width:'min('+(pages.length>1?46:100)+'cqw, '+(doc.format.width/doc.format.height*100)+'cqh)'}}/>)}</BrandTokensContext.Provider></NativePreviewBoundary>
  </div>:<div className="sg-vj-preview-summary">
   {visual.image&&<img src={withMediaToken(visual.image)} alt="" loading="lazy" onError={e=>{e.currentTarget.hidden=true}}/>}
   {visual.heading&&<strong style={visual.font?{fontFamily:visual.font}:undefined}>{visual.heading}</strong>}
   {visual.lines?.map((line,i)=><span key={i}>{line}</span>)}
   {!!visual.colors?.length&&<div className="sg-vj-swatches">{visual.colors.map((color,i)=><i key={i} style={{backgroundColor:color}} title={color}/>)}</div>}
  </div>}
  {doc&&<div className="sg-vj-preview-foot">{visual.heading}<small>{visual.lines?.[0]}</small></div>}
 </div>
}
