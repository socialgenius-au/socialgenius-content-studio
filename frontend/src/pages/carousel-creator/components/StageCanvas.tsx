import PaletteIntelligence from '../../../components/common-design/PaletteIntelligence'
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type KeyboardEvent, type PointerEvent, type MouseEvent } from 'react'
import type { PostDocument, PostElement, PostPage } from '../../../lib/postDocument'
import { fitCanvasBox } from '../../../lib/platformFormats'
import { editableBox, snapMove, unionBox, proportionalDragScale, defaultSnapOptions, type Box, type SnapGuides, type SnapOptions } from '../../../lib/carousel/geometry'
import { STACKED_QUERY, useMatchMedia } from '../useMatchMedia'
import type { EditorAction } from '../editorState'
import SlideView from './SlideView'
import FontPreviewPicker from './FontPreviewPicker'
import ColorPreviewPicker from './ColorPreviewPicker'
import GradientEditor from './GradientEditor'
import TextureEditor from './TextureEditor'
import PatternEditor from './PatternEditor'
import FrameEditor from './FrameEditor'
import DepthEditor from './DepthEditor'
import {touch,findElementDeep,elementAncestors,hasDimensionLock,type ElementPatch} from '../../../lib/carousel/ops'
import {colorFields} from '../../../lib/carousel/creativeColors'
import {useBrandTokens} from '../../../lib/carousel/brandContext'
import {polygonOf} from '../../../lib/carousel/shapes'
import {COMMON_CAPABILITIES, RegisteredDesignPanel, type CommonCapability} from '../../../components/common-design/capabilities'
import {imageMode, scaleTextStyle} from '../../../lib/carousel/composition'
import {textSlots} from '../../../lib/carousel/textRoles'

let copiedElements: PostElement[] = []
function freshElement(e: PostElement): PostElement {
  const copy = {...structuredClone(e), id: crypto.randomUUID()}
  return copy.type === 'group' ? {...copy, children: copy.children.map(freshElement)} : copy
}
const MARGIN = 12
/** How close (in screen pixels) an edge must come to a guide before it snaps. */
const SNAP_PX = 6

/** The id of the top-level element under `target` (a group's children select their group), or null when the click was on the bare slide. */
export function topLevelElementId(target: HTMLElement | null, root: HTMLElement): string | null {
  let node: HTMLElement | null = target
  let found: string | null = null
  while (node && node !== root) {
    const id = node.getAttribute('data-element-id')
    if (id && node.parentElement && node.parentElement.getAttribute('data-testid') === 'pcv2-post-page') found = id
    node = node.parentElement
  }
  return found
}

const alphaImages=new WeakMap<HTMLImageElement,{url:string;canvas:HTMLCanvasElement}>()
function imagePixelTransparent(frame:HTMLElement,el:Extract<PostElement,{type:'image'}>,x:number,y:number):boolean {
  const img=frame.querySelector('img')
  if(!img?.complete||!img.naturalWidth||!img.naturalHeight)return false
  // Inverse the frame rotation, then undo the inner flip and crop zoom in the
  // same order as the renderer. The rotated bounding rectangle is not the image size.
  const r=frame.getBoundingClientRect(),fw=frame.offsetWidth,fh=frame.offsetHeight
  if(!fw||!fh)return false
  const t=-el.rotation*Math.PI/180,dx=x-r.left-r.width/2,dy=y-r.top-r.height/2
  let lx=dx*Math.cos(t)-dy*Math.sin(t)+fw/2,ly=dx*Math.sin(t)+dy*Math.cos(t)+fh/2
  if(lx<0||ly<0||lx>=fw||ly>=fh)return true
  const trim=el.trim
  if(trim&&(lx<fw*trim.left||lx>fw*(1-trim.right)||ly<fh*trim.top||ly>fh*(1-trim.bottom)))return true
  if(el.flipX)lx=fw-lx
  if(el.flipY)ly=fh-ly
  const fx=el.focal?.x??.5,fy=el.focal?.y??.5,zoom=el.fit==='cover'?Math.max(1,el.zoom??1):1
  lx=(lx-fw*fx)/zoom+fw*fx;ly=(ly-fh*fy)/zoom+fh*fy
  const fit=el.fit==='cover'?Math.max(fw/img.naturalWidth,fh/img.naturalHeight):Math.min(fw/img.naturalWidth,fh/img.naturalHeight)
  const w=img.naturalWidth*fit,h=img.naturalHeight*fit
  const px=(lx-(fw-w)*fx)/w,py=(ly-(fh-h)*fy)/h
  if(px<0||px>=1||py<0||py>=1)return true
  try{
    let cache=alphaImages.get(img)
    if(!cache||cache.url!==img.currentSrc){
      const canvas=document.createElement('canvas');const scale=Math.min(1,512/Math.max(img.naturalWidth,img.naturalHeight))
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height)
      cache={url:img.currentSrc,canvas};alphaImages.set(img,cache)
    }
    const c=cache.canvas
    return c.getContext('2d')!.getImageData(Math.min(c.width-1,Math.floor(px*c.width)),Math.min(c.height-1,Math.floor(py*c.height)),1,1).data[3]<16
  }catch{return false}
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w'

type Drag =
  | { mode: 'move'; ids: string[]; startX: number; startY: number; base: Box; others: Box[]; measured?: Record<string, Box>; scaleW:number; scaleH:number }
  | { mode: 'resize'; id: string; corner: ResizeCorner; startX: number; startY: number; x: number; y: number; w: number; h: number | 'auto'; autoWidth:boolean;rotation:number; scaleW:number;scaleH:number; startElement:PostElement; measuredHeight:number }
  | { mode:'childMove';id:string;startX:number;startY:number;x:number;y:number;scaleW:number;scaleH:number;rotation:number }
  | { mode: 'marquee'; startX:number; startY:number; additive:boolean }
  | { mode: 'multiResize'; startX:number;startY:number; base:Box; members:PostElement[];scaleW:number;scaleH:number }
  | { mode: 'rotate'; id: string; cx: number; cy: number; startAngle: number; startRotation: number }

interface Outline { id: string; x: number; y: number; w: number; h: number; rotation:number }

export interface StageCanvasProps {
  doc: PostDocument
  pageId: string
  /** The primary selected element. */
  selectedId: string | null
  /** Every selected element (the primary is the last). Defaults to just the primary. */
  selectedIds?: string[]
  /** Snap to the canvas and to other elements while moving (hold Alt to bypass). Default on. */
  snap?: boolean
  professional?: boolean
  slideSelected?: boolean
  onSelectSlide?: () => void
  onSelectObject?: () => void
  onMeasure?:(measured:Record<string,Box>)=>void
  snapOptions?: SnapOptions
  aspectLocked?: boolean
  dimensionsLocked?: boolean
  zoomFactor?: number
  fitHeight?: boolean
  safeArea?: {top:number;bottom:number;left:number;right:number}
  cornerHandles?: boolean
  /** Contextual font preview is enabled by the Post Creator workspace. */
  fontTools?: boolean
  /** Design-wide and individual colour previews (Post Creator only). */
  colourTools?: boolean
  colourPanelOpen?: boolean
  gradientPanelOpen?: boolean
  texturePanelOpen?: boolean
  patternPanelOpen?: boolean
  framePanelOpen?: boolean
  onCloseFrames?:()=>void
  onClosePatterns?:()=>void
  depthPanelOpen?: boolean
  onCloseDepth?:()=>void
  onCloseTextures?:()=>void
  onCloseGradients?:()=>void
  /** Shared capability registry; old individual flags remain supported for legacy consumers. */
  activeDesignTool?: string|null
  defaultColorMode?: 'theme'|'element'
  onCloseDesignTool?: ()=>void
  onOpenDesignTool?: (id:string)=>void
  transparentUnderlay?:string
  allowRemoteAssistance?:boolean
  commonCapabilities?: readonly CommonCapability[]
  dispatch: Dispatch<EditorAction>
}

export default function StageCanvas({ doc, pageId, selectedId, selectedIds, snap = true, professional=false, slideSelected=false, onSelectSlide, onSelectObject, onMeasure, snapOptions=defaultSnapOptions, aspectLocked=false,dimensionsLocked=false, zoomFactor = 1, fitHeight = false, safeArea, cornerHandles = false, fontTools = false, colourTools = false, colourPanelOpen = false, gradientPanelOpen = false, texturePanelOpen = false, patternPanelOpen=false, onClosePatterns, framePanelOpen=false, onCloseFrames, depthPanelOpen = false, onCloseDepth, onCloseGradients, onCloseTextures, activeDesignTool=null,defaultColorMode,onCloseDesignTool,onOpenDesignTool,commonCapabilities=COMMON_CAPABILITIES, transparentUnderlay, allowRemoteAssistance=true, dispatch }: StageCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [hoverText,setHoverText]=useState<string|null>(null)
  const [hoverColour,setHoverColour]=useState<string|null>(null)
  const [palettePreview,setPalettePreview]=useState<{base:PostDocument;next:PostDocument}|null>(null)
  const [colourPreview,setColourPreview]=useState<{base:PostDocument;page:PostPage}|null>(null)
  const [expandedColours,setExpandedColours]=useState(false)
  const tokens=useBrandTokens()
  const [fontPreview,setFontPreview]=useState<{id:string;stack:string}|null>(null)
  const [editing, setEditing] = useState<string|null>(null)
  const [draft, setDraft] = useState('')
  const cancelEdit=useRef(false)
  const [stage, setStage] = useState({ w: 520, h: 640 })
  const [outlines, setOutlines] = useState<Outline[]>([])
  const [marquee,setMarquee]=useState<Box|null>(null)
  const [menu,setMenu]=useState<{x:number;y:number;ids:string[]}|null>(null)
  const [guides, setGuides] = useState<SnapGuides>({ v: [], h: [] })
  const page = doc.pages.find(p => p.id === pageId)!
  const ids = selectedIds ?? (selectedId ? [selectedId] : [])
  // When the editor is stacked (phones and tablets) the page scrolls, so the canvas is sized by the available WIDTH (the stage grows to fit it); on larger screens it is fitted inside the stage's fixed height.
  const narrow = useMatchMedia(STACKED_QUERY)
  const coarse = useMatchMedia('(pointer: coarse)')
  const availW = Math.max(stage.w - MARGIN * 2, 80)
  const availH = narrow && !fitHeight ? Math.max(availW * (doc.format.height / doc.format.width), 80) : Math.max(stage.h - MARGIN * 2, 80)
  const fit = fitCanvasBox(doc.format.width, doc.format.height, availW, availH)
  const box = { w: Math.round(fit.w * zoomFactor), h: Math.round(fit.h * zoomFactor) }
  const selected = selectedId ? findElementDeep(page.elements,selectedId) : undefined
  const ancestors=selectedId?elementAncestors(page.elements,selectedId)??[]:[]
  const parentLocked=ancestors.some(el=>el.locked)
  const nested=ancestors.length>0
  const paints=colourTools?colorFields(page,tokens):[]
  const colourOwner=slideSelected?null:selectedId&&paints.some(f=>f.owner===selectedId)?selectedId:!selectedId&&hoverColour&&paints.some(f=>f.owner===hoverColour)?hoverColour:null
  const hovered=fontTools&&hoverText?page.elements.find(e=>e.id===hoverText&&e.type==='text'&&!e.locked&&e.visible):undefined
  const paletteOpen=activeDesignTool==='palette-intelligence'
  const registeredPanel=paletteOpen||commonCapabilities.some(c=>c.id===activeDesignTool&&c.Panel)
  const commonColourOpen=activeDesignTool==='colour'||colourPanelOpen
  const colourTarget=colourTools&&!registeredPanel&&!gradientPanelOpen&&!texturePanelOpen&&!patternPanelOpen&&!framePanelOpen&&!depthPanelOpen&&!editing&&(commonColourOpen||!!colourOwner)
  const showColours=colourTarget&&(commonColourOpen||expandedColours||!page.elements.some(e=>e.id===colourOwner&&e.type==='text'))
  const fontTarget=fontTools&&!registeredPanel&&!slideSelected&&!gradientPanelOpen&&!texturePanelOpen&&!patternPanelOpen&&!framePanelOpen&&!depthPanelOpen&&!editing&&!showColours?(selected?.type==='text'&&!selected.locked&&!parentLocked&&selected.visible?selected:!selectedId&&hovered?.type==='text'?hovered:null):null
  const slot=fontTarget?textSlots(page).find(s=>s.id===fontTarget.id):undefined
  const previewFont=(elements:PostElement[],id:string,stack:string):PostElement[]=>elements.map(e=>e.type==='text'&&e.id===id?{...e,style:{...e.style,fontFamily:stack}}:e.type==='group'?{...e,children:previewFont(e.children,id,stack)}:e)
  const displayedDoc=paletteOpen&&palettePreview?.base===doc?palettePreview.next:colourPreview?.base===doc?{...doc,pages:doc.pages.map(p=>p.id===pageId?colourPreview.page:p)}:fontPreview&&fontTarget?.id===fontPreview.id?{...doc,pages:doc.pages.map(p=>p.id===pageId?{...p,elements:previewFont(p.elements,fontPreview.id,fontPreview.stack)}:p)}:doc
  const previewColours=(p:PostPage|null)=>{setFontPreview(null);setColourPreview(p?{base:doc,page:p}:null)}
  const applyColours=(p:PostPage)=>{setColourPreview(null);dispatch({type:'commitDoc',doc:touch({...doc,pages:doc.pages.map(pg=>pg.id===pageId?p:pg)}),activeSlideId:pageId,selectIds:ids})}
  const handle = coarse ? 22 : professional ? 8 : 16

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => { if (el.clientWidth > 0 && el.clientHeight > 0) setStage({ w: el.clientWidth, h: el.clientHeight }) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The selection outlines follow each element's REAL painted box (so auto-height text is outlined exactly).
  const idsKey = ids.join(',')
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || ids.length === 0) { setOutlines([]); return }
    const c = canvas.getBoundingClientRect()
    const out: Outline[] = []
    for (const id of ids) {
      const node = canvas.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(id)}"]`)
      if (!node) continue
      const r = node.getBoundingClientRect()
      const el=findElementDeep(page.elements,id)
      const rotation=(el?.rotation??0)+(elementAncestors(page.elements,id)??[]).reduce((n,g)=>n+g.rotation,0)
      const w=professional?node.offsetWidth:r.width, h=professional?node.offsetHeight:r.height
      out.push({ id, x: r.left+r.width/2-c.left-w/2, y:r.top+r.height/2-c.top-h/2,w,h,rotation:professional?rotation:0 })
    }
    setOutlines(out)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, doc, fontPreview, box.w, box.h, pageId, professional])

  useEffect(() => { drag.current = null; setGuides({ v: [], h: [] });setHoverText(null);setHoverColour(null);setFontPreview(null);setColourPreview(null);setExpandedColours(false) }, [pageId])
  useEffect(()=>setFontPreview(null),[fontTarget?.id])
  useEffect(()=>{if(!gradientPanelOpen&&!depthPanelOpen)setColourPreview(null)},[colourOwner,commonColourOpen,activeDesignTool,expandedColours,gradientPanelOpen,depthPanelOpen])
  useEffect(()=>setColourPreview(null),[doc,activeDesignTool,gradientPanelOpen,depthPanelOpen])

  /** Keep receiving the drag outside the canvas. Some synthetic or already-ended pointers cannot be captured; dragging still works without it. */
  const capture = (pointerId: number) => { try { canvasRef.current?.setPointerCapture(pointerId) } catch { /* not capturable */ } }
  // Measured layout bounds, excluding filters and glows. Rotated boxes use their true projected extent for movement/snapping.
  const measure = (el:PostElement):Box => {
    const canvas=canvasRef.current, node=canvas?.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(el.id)}"]`)
    if(!professional||!canvas||!node) return editableBox(el,doc.format)
    const r=node.getBoundingClientRect(), c=canvas.getBoundingClientRect()
    return {x:(r.left-c.left)/c.width,y:(r.top-c.top)/c.height,w:r.width/c.width,h:r.height/c.height}
  }
  const measurements=(els:PostElement[])=>Object.fromEntries(els.map(el=>[el.id,measure(el)]))
  const othersExcept = (skip: string[]): Box[] => page.elements.filter(e => e.visible && !skip.includes(e.id)).map(measure)
  useLayoutEffect(()=>{if(professional&&onMeasure){const results=measurements(page.elements);if(nested&&selected){const node=canvasRef.current?.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(selected.id)}"]`),parent=node?.parentElement?.closest<HTMLElement>('[data-element-id]');if(node&&parent?.offsetWidth&&parent.offsetHeight)results[selected.id]={x:selected.x,y:selected.y,w:node.offsetWidth/parent.offsetWidth,h:node.offsetHeight/parent.offsetHeight}}onMeasure(results)}},[doc,pageId,box.w,box.h,fontPreview,professional,idsKey])
  const point=(x:number,y:number)=>{const r=canvasRef.current!.getBoundingClientRect();return {x:(x-r.left)/r.width,y:(y-r.top)/r.height}}
  const contains=(r:DOMRect,x:number,y:number)=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom
  // Browser hit testing honours clipping and transforms. Skip an unpainted text-frame region
  // or a readable transparent image pixel; CORS-protected images retain their regular frame.
  const hits=(x:number,y:number,target:HTMLElement|null):string[]=>{
    const canvas=canvasRef.current!
    if(!professional) {const id=topLevelElementId(target,canvas);return id?[id]:[]}
    const list:string[]=[]
    const candidates=document.elementsFromPoint(x,y)
    if(!candidates.some(n=>canvas.contains(n))&&target&&canvas.contains(target))candidates.push(target)
    for(const node of candidates){
      if(!canvas.contains(node))continue
      const id=topLevelElementId(node as HTMLElement,canvas)
      if(!id||list.includes(id))continue
      const el=page.elements.find(e=>e.id===id), frame=canvas.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(id)}"]`)
      if(!el||!frame||!el.visible||el.opacity===0)continue
      if(el.type==='text'&&el.composition?.mode!=='shape'&&!el.box?.fill&&!el.box?.stroke&&!el.rotation){
        const range=document.createRange();range.selectNodeContents(frame)
        // A depth wrapper contains a block; only use the text node rectangles.
        const walker=document.createTreeWalker(frame,NodeFilter.SHOW_TEXT)
        let painted=false, hasText=false, child:Node|null
        while((child=walker.nextNode())){hasText=true;range.selectNodeContents(child);if(Array.from(range.getClientRects()).some(r=>contains(r,x,y))){painted=true;break}}
        if(hasText&&!painted)continue
      }
      if(el.type==='shape'&&!el.text?.content){
        const r=frame.getBoundingClientRect(),w=frame.offsetWidth,h=frame.offsetHeight,t=-el.rotation*Math.PI/180
        if(w>0&&h>0){
          const dx=x-(r.left+r.width/2),dy=y-(r.top+r.height/2)
          const px=(dx*Math.cos(t)-dy*Math.sin(t))/w+.5,py=(dx*Math.sin(t)+dy*Math.cos(t))/h+.5
          const border=Math.max(2,(el.stroke?.width??0)*Math.min(box.w,box.h)),bw=border/w,bh=border/h
          if(el.shape==='ellipse'){
            const radius=Math.hypot((px-.5)*2,(py-.5)*2)
            if(radius>1+Math.max(bw,bh)||(!el.fill&&!el.texture&&radius<1-2*Math.max(bw,bh)))continue
          }else if(el.shape==='rect'&&!el.fill&&!el.texture&&px>bw&&px<1-bw&&py>bh&&py<1-bh)continue
          else{
            const poly=polygonOf(el.shape)
            if(poly){
              let inside=false,near=false
              for(let i=0,j=poly.length-1;i<poly.length;j=i++){
                const [ax,ay]=poly[i],[bx,by]=poly[j]
                if((ay>py)!==(by>py)&&px<(bx-ax)*(py-ay)/(by-ay)+ax)inside=!inside
                const ux=(ax-bx)*w,uy=(ay-by)*h,vx=(px-bx)*w,vy=(py-by)*h,f=Math.max(0,Math.min(1,(vx*ux+vy*uy)/(ux*ux+uy*uy||1)))
                if(Math.hypot(vx-f*ux,vy-f*uy)<=border)near=true
              }
              if(!((el.fill||el.texture)&&inside)&&!(el.stroke&&near))continue
            }
          }
        }
      }
      if(el.type==='image'&&imageMode(el)!=='shape'&&!el.frameFill&&imagePixelTransparent(frame,el,x,y))continue
      list.push(id)
    }
    return list
  }
  const hit=(e:{clientX:number;clientY:number;target:EventTarget|null})=>hits(e.clientX,e.clientY,e.target as HTMLElement)[0]??null
  const selectSlide=()=>{dispatch({type:'selectElement',id:null});onSelectSlide?.()}


  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !canvasRef.current || (e.target as HTMLElement).closest('textarea')) return
    setMenu(null)
    const deep=(e.target as HTMLElement).closest<HTMLElement>('[data-element-id]')?.dataset.elementId
    const id = professional&&nested&&deep===selectedId?selectedId:hit(e)
    stageRef.current?.focus({ preventScroll: true })
    if (id && (e.shiftKey || e.ctrlKey || e.metaKey)) { onSelectObject?.();dispatch({ type: 'selectElement', id, mode: 'toggle' }); return }
    const keep = !!id && ids.includes(id) && ids.length > 1            // pressing on one of several selected elements drags them all
    if (!id) {
      if(professional){drag.current={mode:'marquee',startX:e.clientX,startY:e.clientY,additive:e.shiftKey};capture(e.pointerId)}
      else dispatch({type:'selectElement',id:null})
      return
    }
    onSelectObject?.()
    if (!keep) dispatch({ type: 'selectElement', id })
    if(professional&&nested&&id===selectedId&&selected&&!selected.locked&&!parentLocked){
      const node=canvasRef.current.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(id)}"]`), parent=node?.parentElement?.closest<HTMLElement>('[data-element-id]')
      if(parent){drag.current={mode:'childMove',id,startX:e.clientX,startY:e.clientY,x:selected.x,y:selected.y,scaleW:parent.offsetWidth,scaleH:parent.offsetHeight,rotation:ancestors.reduce((n,g)=>n+g.rotation,0)};capture(e.pointerId);dispatch({type:'dragStart'});return}
    }
    const moving = keep ? ids : [id]
    const els = page.elements.filter(x => moving.includes(x.id))
    if (els.length === 0 || els.every(x => x.locked)) return
    drag.current = { mode: 'move', ids: moving, startX: e.clientX, startY: e.clientY, base: unionBox(els.filter(x => !x.locked).map(measure)), others: othersExcept(moving), measured:professional?measurements(els):undefined, scaleW:box.w,scaleH:box.h }
    capture(e.pointerId)
    dispatch({ type: 'dragStart' })
  }

  const onHandleDown = (e: PointerEvent<HTMLButtonElement>, corner: ResizeCorner = 'se') => {
    e.stopPropagation()
    if (!selected || selected.locked || parentLocked || !canvasRef.current || dimensionsLocked || hasDimensionLock(selected)) return
    const node=canvasRef.current.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(selected.id)}"]`)
    const parent=nested?node?.parentElement?.closest<HTMLElement>('[data-element-id]'):null
    const scaleW=parent?.offsetWidth||box.w,scaleH=parent?.offsetHeight||box.h
    const renderedWidth=node?node.offsetWidth/scaleW:selected.width
    drag.current = { mode: 'resize', id: selected.id, corner, startX: e.clientX, startY: e.clientY, x: selected.x, y: selected.y, w: selected.type==='text'&&selected.autoSize==='auto-width'&&professional?renderedWidth:selected.width, h: selected.height,autoWidth:selected.type==='text'&&selected.autoSize==='auto-width',rotation:selected.rotation+ancestors.reduce((sum,g)=>sum+g.rotation,0),scaleW,scaleH,startElement:selected,measuredHeight:node?.offsetHeight?node.offsetHeight/scaleH:editableBox(selected,doc.format).h }
    capture(e.pointerId)
    dispatch({ type: 'dragStart' })
  }

  const onRotateDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const o = outlines.find(x => x.id === selected?.id)
    if (!selected || selected.locked || parentLocked || !canvasRef.current || !o) return
    const c = canvasRef.current.getBoundingClientRect()
    const cx = c.left + o.x + o.w / 2, cy = c.top + o.y + o.h / 2
    drag.current = { mode: 'rotate', id: selected.id, cx, cy, startAngle: Math.atan2(e.clientY - cy, e.clientX - cx), startRotation: selected.rotation }
    capture(e.pointerId)
    dispatch({ type: 'dragStart' })
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    if(d.mode==='childMove'){
      const t=-d.rotation*Math.PI/180,px=e.clientX-d.startX,py=e.clientY-d.startY
      dispatch({type:'dragMove',id:d.id,x:d.x+(px*Math.cos(t)-py*Math.sin(t))/d.scaleW,y:d.y+(px*Math.sin(t)+py*Math.cos(t))/d.scaleH});return
    }
    if(d.mode==='marquee'){
      if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<4)return
      const a=point(d.startX,d.startY),b=point(e.clientX,e.clientY)
      setMarquee({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
      return
    }
    if (d.mode === 'rotate') {
      let deg = d.startRotation + ((Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.startAngle) * 180) / Math.PI
      deg = ((((deg + 180) % 360) + 360) % 360) - 180
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      dispatch({ type: 'dragMove', id: d.id, rotation: Math.round(deg * 10) / 10 })
      return
    }
    let dx = (e.clientX - d.startX) / d.scaleW
    let dy = (e.clientY - d.startY) / d.scaleH
    const thr = { x: SNAP_PX / box.w, y: SNAP_PX / box.h }
    if (d.mode === 'move') {
      if (snap && !e.altKey) {
        const r = snapMove({ ...d.base, x: d.base.x + dx, y: d.base.y + dy }, d.others, thr, snapOptions)
        dx += r.dx; dy += r.dy; setGuides(r.guides)
      } else setGuides({ v: [], h: [] })
      dispatch({ type: 'dragDelta', dx, dy, measured:d.measured })
    } else if(d.mode==='multiResize'){
      const sx=proportionalDragScale(d.base,dx,dy,d.scaleW,d.scaleH)
      dispatch({type:'dragResizeMany',patches:d.members.map(el=>({id:el.id,patch:{x:d.base.x+(el.x-d.base.x)*sx,y:d.base.y+(el.y-d.base.y)*sx,width:el.width*sx,...(el.height==='auto'?{}:{height:el.height*sx}),...(el.type==='text'?{style:{fontSize:Math.min(1,el.style.fontSize*sx),...(el.style.letterSpacing===undefined?{}:{letterSpacing:el.style.letterSpacing*sx})},...(el.box?{box:{...el.box,paddingX:(el.box.paddingX??0)*sx,paddingY:(el.box.paddingY??0)*sx}}:{})}:{})} as ElementPatch}))})
    } else {
      if(professional&&d.rotation){const t=-d.rotation*Math.PI/180,px=dx*d.scaleW,py=dy*d.scaleH;dx=(px*Math.cos(t)-py*Math.sin(t))/d.scaleW;dy=(px*Math.sin(t)+py*Math.cos(t))/d.scaleH}
      const start=d.startElement,side=d.corner.length===1
      if(professional&&(start.type==='text'||start.type==='image'&&start.composition)){
        const west=d.corner.includes('w'),north=d.corner.includes('n'),horizontal=d.corner.includes('w')||d.corner.includes('e'),vertical=d.corner.includes('n')||d.corner.includes('s')
        const baseH=typeof d.h==='number'?d.h:d.measuredHeight
        if(snap&&!e.altKey&&!nested&&!d.rotation){
          const r=snapMove({x:d.x+(west?0:d.w)+dx,y:d.y+(north?0:baseH)+dy,w:0,h:0},othersExcept([d.id]),thr,snapOptions)
          if(horizontal)dx+=r.dx
          if(vertical)dy+=r.dy
          setGuides({v:horizontal?r.guides.v:[],h:vertical?r.guides.h:[]})
        }else setGuides({v:[],h:[]})
        const textFit=start.type==='text'?start.composition?.fit??'scale':undefined
        const proportional=!side&&(start.type==='image'||textFit==='scale'||e.shiftKey)
        let width=horizontal?Math.max(.04,d.w+dx*(west?-1:1)):d.w
        let height=vertical?Math.max(.02,baseH+dy*(north?-1:1)):baseH
        let factor=1
        if(proportional){
          factor=proportionalDragScale({x:0,y:0,w:d.w,h:baseH},dx*(west?-1:1),dy*(north?-1:1),d.scaleW,d.scaleH)
          factor=Math.max(.08,Math.min(factor,1/d.w,1/baseH))
          width=d.w*factor;height=baseH*factor
        }
        const patch:ElementPatch={width,...(west?{x:d.x+d.w-width}:{}),...(north?{y:d.y+baseH-height}:{})}
        if(start.type==='text'){
          if(proportional)Object.assign(patch,scaleTextStyle(start,factor))
          if(side&&horizontal&&start.autoSize==='auto-width')Object.assign(patch,{autoSize:'auto-height'})
          if(start.height!=='auto'||vertical&&side)Object.assign(patch,{height,autoSize:start.autoSize==='auto-height'&&vertical&&side?'fixed':start.autoSize})
          if(textFit==='auto-fit')Object.assign(patch,{height,autoSize:'shrink-to-fit'})
        }else Object.assign(patch,{height})
        dispatch({type:'dragResizeMany',patches:[{id:d.id,patch}]});return
      }
      const west = d.corner.endsWith('w')
      const north = d.corner.startsWith('n') && d.h !== 'auto'
      const horizontal = west ? -1 : 1
      const vertical = north ? -1 : 1
      if (snap && !e.altKey && !nested) {
        const r = snapMove({ x: d.x + (west ? 0 : d.w) + dx, y: d.y + (north || d.h === 'auto' ? 0 : d.h) + dy, w: 0, h: 0 }, othersExcept([d.id]), thr, snapOptions)
        dx += r.dx; dy += r.dy
        setGuides(r.guides)
      } else setGuides({ v: [], h: [] })
      const width = Math.max(0.04, d.w + dx * horizontal)
      const height = d.h === 'auto' ? undefined : Math.max(0.02, (aspectLocked||selected?.type==='group'||e.shiftKey)?d.h*width/d.w:d.h + dy * vertical)
      if(professional&&d.autoWidth){
        dispatch({type:'dragResizeMany',patches:[{id:d.id,patch:{width,autoSize:'auto-height',...(west?{x:d.x+d.w-width}:{})} as ElementPatch}]});return
      }
      dispatch({ type: 'dragMove', id: d.id, width, ...(west ? { x: d.x + d.w - width } : {}),
        ...(height === undefined || d.h === 'auto' ? {} : { height, ...(north ? { y: d.y + d.h - height } : {}) }) })
    }
  }

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const d=drag.current
    drag.current = null
    if(d.mode==='marquee'){
      const a=point(d.startX,d.startY),b=point(e.clientX,e.clientY)
      if(e.type!=='pointercancel'&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>=4){
        const r={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}
        const matched=page.elements.filter(el=>el.visible&&!el.locked).filter(el=>{const q=measure(el);return q.x>=r.x&&q.y>=r.y&&q.x+q.w<=r.x+r.w&&q.y+q.h<=r.y+r.h}).map(el=>el.id)
        if(matched.length){onSelectObject?.();dispatch({type:'selectMany',ids:Array.from(new Set([...(d.additive?ids:[]),...matched]))})}else selectSlide()
      }else if(e.type!=='pointercancel')selectSlide()
      setMarquee(null)
    }
    setGuides({ v: [], h: [] })
    try { canvasRef.current?.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    if(d.mode!=='marquee')dispatch({ type: 'dragEnd' })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('textarea,input,select,button,[contenteditable=true]')) return
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && k === 'c' && ids.length) { e.preventDefault(); copiedElements = structuredClone(page.elements.filter(el=>ids.includes(el.id))); return }
    if (mod && k === 'v' && copiedElements.length) {
      e.preventDefault()
      const pasted = copiedElements.map(el=>({...freshElement(el),x:Math.min(el.x+.02,1-editableBox(el,doc.format).w),y:Math.min(el.y+.02,1-(typeof el.height==='number'?el.height:.05)),locked:false}))
      dispatch({type:'commitDoc',doc:{...doc,pages:doc.pages.map(p=>p.id===pageId?{...p,elements:[...p.elements,...pasted]}:p)},selectIds:pasted.map(el=>el.id)})
      return
    }
    if (mod && k === 'z') { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }); return }
    if (mod && k === 'y') { e.preventDefault(); dispatch({ type: 'redo' }); return }
    if (mod && k === 'a') { e.preventDefault(); dispatch({ type: 'selectAll' }); return }
    if (e.key === 'Escape') { setMenu(null); if(professional)selectSlide();else dispatch({ type: 'selectElement', id: null }); return }
    if (e.key === 'Tab' && ids.length > 0 && page.elements.length > 0) {            // Tab steps through the elements while something is selected; Escape first to leave the canvas
      e.preventDefault()
      const eligible=professional?page.elements.filter(el=>el.visible&&!el.locked):page.elements
      const at = eligible.findIndex(x => x.id === selectedId)
      if(!eligible.length)return
      if(professional&&((e.shiftKey&&at===0)||(!e.shiftKey&&at===eligible.length-1))){selectSlide();return}
      const next = eligible[(at + (e.shiftKey ? -1 : 1) + eligible.length) % eligible.length]
      dispatch({ type: 'selectElement', id: next.id })
      return
    }
    if (ids.length === 0 || !selected) return
    if (mod && k === 'g') { e.preventDefault(); dispatch(e.shiftKey ? { type: 'ungroup' } : { type: 'group' }); return }
    if (mod && k === 'd') { e.preventDefault(); dispatch(ids.length>1?{type:'duplicateSelected'}:{ type: 'duplicateElement', id: selected.id }); return }
    if (mod && (e.key === ']' || e.key === '[')) { e.preventDefault(); dispatch({ type: 'layer', id: selected.id, move: e.key === ']' ? 'front' : 'back' }); return }
    if (!mod && (e.key === ']' || e.key === '[')) { e.preventDefault(); dispatch({ type: 'layer', id: selected.id, move: e.key === ']' ? 'forward' : 'backward' }); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); dispatch(ids.length > 1 ? { type: 'deleteSelected' } : { type: 'deleteElement', id: selected.id }); return }
    const step = e.shiftKey ? 0.02 : 0.005, sx=professional?(e.shiftKey?10:1)/doc.format.width:step,sy=professional?(e.shiftKey?10:1)/doc.format.height:step
    const move = { ArrowLeft: [-sx, 0], ArrowRight: [sx, 0], ArrowUp: [0, -sy], ArrowDown: [0, sy] }[e.key]
    if (move) { e.preventDefault(); dispatch({ type: 'nudge', dx: move[0], dy: move[1],measured:professional?measurements(page.elements.filter(el=>ids.includes(el.id))):undefined }) }
  }

  const primary = outlines.find(o => o.id === selected?.id)
  const groupBounds=professional&&outlines.length>1?unionBox(page.elements.filter(el=>ids.includes(el.id)&&el.visible).map(measure)):null
  const union = outlines.length > 1 ? groupBounds?{x:groupBounds.x*box.w,y:groupBounds.y*box.h,x2:(groupBounds.x+groupBounds.w)*box.w,y2:(groupBounds.y+groupBounds.h)*box.h}:{ x: Math.min(...outlines.map(o => o.x)), y: Math.min(...outlines.map(o => o.y)), x2: Math.max(...outlines.map(o => o.x + o.w)), y2: Math.max(...outlines.map(o => o.y + o.h)) } : null

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerLeave={()=>{setHoverText(null);setHoverColour(null);setFontPreview(null);setColourPreview(null)}}
      aria-label="Slide canvas. Click an element to select it; Shift-click adds to the selection; drag to move; arrow keys nudge; Ctrl+G groups; [ and ] change layer order; Delete removes; Tab steps through elements; Escape clears."
      data-testid="stage"
      className="relative flex min-h-[320px] flex-1 rounded-lg bg-muted/60 p-3 outline-none focus-visible:ring-2 focus-visible:ring-primary xl:min-h-0 xl:overflow-auto"
    >
      <div
        ref={canvasRef}
        data-testid="stage-canvas"
        data-slide-id={pageId}
        data-box-width={box.w}
        data-box-height={box.h}
        className="relative m-auto shrink-0 touch-none select-none shadow-lg"
        style={{ width: box.w, height: box.h }}
        onDoubleClick={e=>{const top=hit(e),deep=(e.target as HTMLElement).closest<HTMLElement>('[data-element-id]')?.dataset.elementId;const id=professional&&deep?deep:top;const el=findElementDeep(page.elements,id);if(!el||el.locked||(elementAncestors(page.elements,el.id)??[]).some(g=>g.locked))return;if(el.id!==top){onSelectObject?.();dispatch({type:'selectElement',id:el.id})}if(el.type==='image'){dispatch({type:'selectElement',id:el.id});onOpenDesignTool?.('composition')}else if(el.type==='text'){cancelEdit.current=false;setDraft(el.content);setEditing(el.id)}}}
        onPointerOver={e=>{if((!fontTools&&!colourTools)||coarse||drag.current||editing)return;const id=topLevelElementId(e.target as HTMLElement,canvasRef.current!);if(id&&paints.some(f=>f.owner===id)){setHoverColour(id);setHoverText(page.elements.some(v=>v.id===id&&v.type==='text')?id:null)}else if(page.elements.some(v=>v.id===id&&v.type==='text'&&!v.locked&&v.visible))setHoverText(id)}}
        onPointerDown={e=>{setFontPreview(null);setColourPreview(null);if(fontTools||colourTools){const id=topLevelElementId(e.target as HTMLElement,canvasRef.current!);setHoverColour(id&&paints.some(f=>f.owner===id)?id:null);setHoverText(page.elements.some(v=>v.id===id&&v.type==='text'&&!v.locked)?id:null)}onPointerDown(e)}}
        onContextMenu={(e:MouseEvent<HTMLDivElement>)=>{if(!professional)return;e.preventDefault();const list=hits(e.clientX,e.clientY,e.target as HTMLElement);if(list.length&&!ids.includes(list[0])){onSelectObject?.();dispatch({type:'selectElement',id:list[0]})}const r=canvasRef.current!.getBoundingClientRect();setMenu({x:Math.max(0,Math.min(e.clientX-r.left,box.w-156)),y:Math.max(0,Math.min(e.clientY-r.top,box.h-210)),ids:list})}}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <SlideView doc={displayedDoc} pageId={pageId} style={{ width: '100%', height: '100%', aspectRatio: 'auto', ...(transparentUnderlay?{background:transparentUnderlay}:{}) }} />
        {safeArea&&<div aria-hidden data-testid="platform-safe-area" style={{position:"absolute",inset:`${safeArea.top*100}% ${safeArea.right*100}% ${safeArea.bottom*100}% ${safeArea.left*100}%`,border:"1px dashed #E5B96B",pointerEvents:"none"}}/>}
        {editing && (()=>{const el=findElementDeep(page.elements,editing);if(el?.type!=='text')return null;return <textarea autoFocus aria-label="Edit text on canvas" value={draft} onChange={e=>setDraft(e.target.value)} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){cancelEdit.current=true;setEditing(null)}else if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.currentTarget.blur()}}} onBlur={()=>{if(!cancelEdit.current&&draft!==el.content)dispatch({type:'updateElement',id:el.id,patch:{content:draft} as ElementPatch});setEditing(null)}} style={{position:'absolute',zIndex:50,left:(outlines.find(o=>o.id===el.id)?.x??el.x*box.w),top:(outlines.find(o=>o.id===el.id)?.y??el.y*box.h),width:Math.max(50,outlines.find(o=>o.id===el.id)?.w??el.width*box.w),minHeight:Math.max(32,typeof el.height==='number'?el.height*box.h:el.style.fontSize*Math.min(box.w,box.h)*2),fontSize:el.style.fontSize*Math.min(box.w,box.h),fontWeight:el.style.fontWeight,textAlign:el.style.align,background:'#211d17',color:'#fff5e5',border:'2px solid #d6aa58',resize:'vertical',userSelect:'text'}}/>})()}
        {professional&&slideSelected&&<div data-testid="slide-selection" className="pointer-events-none absolute inset-0" style={{border:'1px solid #d6aa58'}}/>}
        {marquee&&<div data-testid="marquee" className="pointer-events-none absolute border border-sky-400 bg-sky-400/15" style={{left:marquee.x*box.w,top:marquee.y*box.h,width:marquee.w*box.w,height:marquee.h*box.h}}/>}
        {outlines.map(o => (
          <div key={o.id} data-testid={o.id === selected?.id ? 'selection' : 'selection-other'} className={`pointer-events-none absolute border-2 ${o.id === selected?.id ? 'border-sky-500' : 'border-sky-400/70 border-dashed'}`} style={{ left: o.x, top: o.y, width: o.w, height: o.h,transform:o.rotation?`rotate(${o.rotation}deg)`:undefined,borderWidth:professional?1:2 }} />
        ))}
        {union && <div data-testid="selection-union" className="pointer-events-none absolute border border-sky-500/60" style={{ left: union.x, top: union.y, width: union.x2 - union.x, height: union.y2 - union.y }} />}
        {professional&&union&&!dimensionsLocked&&!page.elements.some(el=>ids.includes(el.id)&&(el.locked||hasDimensionLock(el)))&&<button type="button" data-testid="multi-resize" aria-label="Resize selection proportionally" className="absolute rounded-full border border-sky-500 bg-white cursor-nwse-resize" style={{left:union.x2-handle/2,top:union.y2-handle/2,width:handle,height:handle}} onPointerDown={e=>{e.stopPropagation();const members=page.elements.filter(el=>ids.includes(el.id)&&!el.locked);if(!members.length)return;drag.current={mode:'multiResize',startX:e.clientX,startY:e.clientY,base:unionBox(members.map(measure)),members,scaleW:box.w,scaleH:box.h};capture(e.pointerId);dispatch({type:'dragStart'})}}/>}
        {primary && selected && !selected.locked && !parentLocked && outlines.length === 1 && (
          <div className="pointer-events-none absolute" style={{ left: primary.x, top: primary.y, width: primary.w, height: primary.h,transform:primary.rotation?`rotate(${primary.rotation}deg)`:undefined }}>
            {(!nested||professional)&&<button type="button" aria-label="Resize element" disabled={dimensionsLocked} data-testid="resize-handle" onPointerDown={e => onHandleDown(e)} className="pointer-events-auto absolute cursor-nwse-resize rounded-full border-2 border-sky-500 bg-white" style={{ pointerEvents:dimensionsLocked?'none':undefined,width: handle, height: handle, right: -handle / 2, bottom: -handle / 2 }} />}
            {(!nested||professional)&&cornerHandles && (selected.height !== 'auto'||professional&&selected.type==='text') ? (['nw', 'ne', 'sw'] as const).map(corner =>
              <button type="button" key={corner} aria-label={`Resize from ${{ nw: 'top left', ne: 'top right', sw: 'bottom left' }[corner]}`}
                disabled={dimensionsLocked} data-testid={`resize-handle-${corner}`} onPointerDown={e => onHandleDown(e, corner)}
                className="pointer-events-auto absolute rounded-full border-2 border-sky-500 bg-white"
                style={{ pointerEvents:dimensionsLocked?'none':undefined,width: handle, height: handle, cursor: corner + '-resize', [corner.startsWith('n') ? 'top' : 'bottom']: -handle / 2, [corner.endsWith('w') ? 'left' : 'right']: -handle / 2 }}/>
            ) : null}
            {professional&&(selected.type==='text'||selected.type==='image'&&selected.composition)&&(['n','s','e','w'] as const).map(side=><button type="button" key={side} aria-label={`Resize ${side==='n'?'top':side==='s'?'bottom':side==='e'?'right':'left'} edge`} disabled={dimensionsLocked} data-testid={`resize-handle-${side}`} onPointerDown={e=>onHandleDown(e,side)} className="pointer-events-auto absolute rounded border border-primary bg-background" style={{width:side==='n'||side==='s'?handle*2:handle,height:side==='n'||side==='s'?handle:handle*2,left:side==='w'?-handle/2:side==='e'?`calc(100% - ${handle/2}px)`:`calc(50% - ${handle}px)`,top:side==='n'?-handle/2:side==='s'?`calc(100% - ${handle/2}px)`:`calc(50% - ${handle}px)`,cursor:side==='n'||side==='s'?'ns-resize':'ew-resize'}}/>)}
            {(professional||!cornerHandles||selected.height==='auto')&&<>
              <button type="button" aria-label="Rotate element" data-testid="rotate-handle" onPointerDown={onRotateDown} className="pointer-events-auto absolute cursor-grab rounded-full border-2 border-sky-500 bg-white" style={{ width: handle, height: handle, left: `calc(50% - ${handle / 2}px)`, top: -(handle + (professional?6:14)) }} />
              <span className="absolute left-1/2 w-px -translate-x-1/2 bg-sky-500" style={{ top: professional?-6:-14, height: professional?6:14 }} />
            </>}
          </div>
        )}
        {menu&&<div role="menu" aria-label="Canvas actions" className="absolute z-50 rounded border border-border bg-card p-1 text-xs shadow-lg" style={{left:menu.x,top:menu.y,width:156}} onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()}>
          {menu.ids.map(id=><button key={id} type="button" role="menuitem" className="block w-full truncate p-1 text-left hover:bg-muted" onClick={()=>{onSelectObject?.();dispatch({type:'selectElement',id});setMenu(null)}}>Select {page.elements.find(el=>el.id===id)?.name}</button>)}
          <button type="button" role="menuitem" className="block w-full p-1 text-left hover:bg-muted" onClick={()=>{selectSlide();setMenu(null)}}>Select slide</button>
          {selectedId&&<>{([['front','Bring to front'],['forward','Bring forward'],['backward','Send backward'],['back','Send to back']] as const).map(([move,label])=><button key={move} type="button" role="menuitem" className="block w-full p-1 text-left hover:bg-muted" onClick={()=>{dispatch({type:'layer',id:selectedId,move});setMenu(null)}}>{label}</button>)}<button type="button" role="menuitem" className="block w-full p-1 text-left hover:bg-muted" onClick={()=>{dispatch({type:'duplicateSelected'});setMenu(null)}}>Duplicate</button></>}
        </div>}
        {guides.v.map(x => <div key={`v${x}`} data-testid="guide-v" className="pointer-events-none absolute top-0 h-full w-px bg-fuchsia-500" style={{ left: x * box.w }} />)}
        {guides.h.map(y => <div key={`h${y}`} data-testid="guide-h" className="pointer-events-none absolute left-0 h-px w-full bg-fuchsia-500" style={{ top: y * box.h }} />)}
      </div>
      {(registeredPanel||fontTarget||colourTarget||gradientPanelOpen||texturePanelOpen||patternPanelOpen||framePanelOpen||depthPanelOpen)&&<div className="sg-context-picker" onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onPointerLeave={()=>{setFontPreview(null);setColourPreview(null);setPalettePreview(null)}}>
        {paletteOpen&&<PaletteIntelligence key={pageId+':'+selectedId} doc={doc} pageId={pageId} owner={selectedId} tokens={tokens} onPreview={d=>setPalettePreview(d?{base:doc,next:d}:null)} onApply={d=>{setPalettePreview(null);dispatch({type:'commitDoc',doc:touch(d),activeSlideId:pageId,selectIds:ids})}} onClose={()=>{setPalettePreview(null);onCloseDesignTool?.()}}/>}
        {registeredPanel&&!paletteOpen&&<RegisteredDesignPanel allowRemoteAssistance={allowRemoteAssistance} id={activeDesignTool} capabilities={commonCapabilities} doc={doc} onApplyDocument={d=>{setColourPreview(null);dispatch({type:'commitDoc',doc:touch(d),activeSlideId:pageId,selectIds:ids})}} page={page} format={doc.format} defaultMode={defaultColorMode} owner={slideSelected?null:selectedId} onClose={()=>{previewColours(null);onCloseDesignTool?.()}} onPreview={previewColours} onApply={applyColours}/>}
        {depthPanelOpen&&<DepthEditor key={page.id} page={page} owner={selectedId} onClose={()=>onCloseDepth?.()} onPreview={previewColours} onApply={applyColours}/>}
        {framePanelOpen&&<FrameEditor key={page.id+':'+(slideSelected?'canvas':selectedId??'canvas')} page={page} owner={selectedId} onClose={()=>onCloseFrames?.()} onPreview={previewColours} onApply={applyColours}/>}
        {patternPanelOpen&&<PatternEditor key={page.id+':'+(slideSelected?'background':selectedId??'background')} page={page} owner={selectedId} onClose={()=>onClosePatterns?.()} onPreview={previewColours} onApply={applyColours}/>}
        {texturePanelOpen&&<TextureEditor key={page.id+':'+(slideSelected?'background':selectedId??'background')} page={page} owner={selectedId} onClose={()=>onCloseTextures?.()} onPreview={previewColours} onApply={applyColours}/>}
        {gradientPanelOpen&&<GradientEditor key={page.id+':'+(slideSelected?'background':selectedId??'background')} page={page} format={doc.format} owner={selectedId} onClose={()=>onCloseGradients?.()} onPreview={previewColours} onApply={applyColours}/>}
        {showColours&&expandedColours&&!commonColourOpen&&<button className="sg-context-back" type="button" onClick={()=>setExpandedColours(false)}>Back to quick tools</button>}
        {fontTarget&&<FontPreviewPicker key={fontTarget.id} element={fontTarget} slot={slot} onPreview={stack=>{setColourPreview(null);setFontPreview(stack?{id:fontTarget.id,stack}:null)}} onApply={stack=>{setFontPreview(null);dispatch({type:'selectElement',id:fontTarget.id});dispatch({type:'updateElement',id:fontTarget.id,patch:{style:{fontFamily:stack}}});}}/>}
        {colourTarget&&<ColorPreviewPicker key={slideSelected?'background':'element'} defaultMode={defaultColorMode} backgroundOnly={slideSelected} selectedIds={ids} page={page} owner={colourOwner} compact={!showColours} onExpand={()=>setExpandedColours(true)} onPreview={previewColours} onApply={applyColours}/>}
      </div>}
    </div>
  )
}

