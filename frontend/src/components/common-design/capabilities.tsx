// COMMON -- one registry for both creator workspaces. Register a panel here,
// not in each app. Contextual colours use the same canvas picker as hover.
import { Palette, SwatchBook, Blend, ScanLine, Grid3X3, Frame, Layers, LayoutDashboard, SlidersHorizontal } from 'lucide-react'
import type { ComponentType } from 'react'
import type { DocumentFormat, PostPage, PostDocument } from '../../lib/postDocument'
import GradientEditor from '../../pages/carousel-creator/components/GradientEditor'
import TextureEditor from '../../pages/carousel-creator/components/TextureEditor'
import PatternEditor from '../../pages/carousel-creator/components/PatternEditor'
import FrameEditor from '../../pages/carousel-creator/components/FrameEditor'
import CompositionPanel from './CompositionPanel'
import DepthEditor from '../../pages/carousel-creator/components/DepthEditor'

export interface ToolPanelProps {
  page: PostPage
  format: DocumentFormat
  owner: string|null
  allowRemoteAssistance?: boolean
  defaultMode?: 'theme'|'element'
  doc?: PostDocument
  onApplyDocument?: (doc:PostDocument)=>void
  onClose: () => void
  onPreview: (page: PostPage|null) => void
  onApply: (page: PostPage) => void
}
export interface CommonCapability {
  id: string
  label: string
  classification: 'COMMON'
  Panel?: ComponentType<ToolPanelProps>
}
export const COMMON_CAPABILITIES: readonly CommonCapability[] = [
  {id:'colour',label:'Colours',classification:'COMMON'},
  {id:'palette-intelligence',label:'Palette intelligence',classification:'COMMON'},
  {id:'gradient',label:'Gradients',classification:'COMMON',Panel:GradientEditor},
  {id:'texture',label:'Textures',classification:'COMMON',Panel:TextureEditor},
  {id:'pattern',label:'Patterns',classification:'COMMON',Panel:PatternEditor},
  {id:'frame',label:'Frames',classification:'COMMON',Panel:FrameEditor},
  {id:'depth',label:'Shadows',classification:'COMMON',Panel:DepthEditor},
  {id:'composition',label:'Composition',classification:'COMMON',Panel:CompositionPanel},
]
const CAPABILITY_ICONS: Record<string,typeof Palette> = {
  colour:Palette, 'palette-intelligence':SwatchBook, gradient:Blend, texture:ScanLine, pattern:Grid3X3, frame:Frame, depth:Layers, composition:LayoutDashboard,
}
export function CommonDesignToolbar({active,onChange,capabilities=COMMON_CAPABILITIES,iconOnly=false}:{active:string|null;onChange:(id:string|null)=>void;capabilities?:readonly CommonCapability[];iconOnly?:boolean}) {
  return <>{capabilities.map(c=>{const Icon=CAPABILITY_ICONS[c.id]??SlidersHorizontal;return <button key={c.id} type="button" title={iconOnly?undefined:c.label} aria-label={c.label} aria-pressed={active===c.id} data-common-capability={c.id} onClick={()=>onChange(active===c.id?null:c.id)}>{iconOnly?<Icon size={20}/>:c.label}</button>})}</>
}
/** Common canvas settings, including the existing precise-selection and hover tools. */
export const COMMON_STAGE_SETTINGS={professional:true,cornerHandles:true,fontTools:true,colourTools:true} as const
export function RegisteredDesignPanel({id,capabilities=COMMON_CAPABILITIES,...props}:ToolPanelProps&{id:string|null;capabilities?:readonly CommonCapability[]}) {
  const Panel=capabilities.find(c=>c.id===id)?.Panel
  return Panel?<Panel key={id+':'+props.page.id+':'+(props.owner??'canvas')} {...props}/>:null
}
