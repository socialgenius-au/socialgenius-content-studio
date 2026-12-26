import type { DocumentFormat, PostDocument } from '../../lib/postDocument'
import { applyBrandKit, makeBrandLogo, type BrandKit } from '../../lib/carousel/brandKit'
import { makeShape } from '../../lib/carousel/ops'
import { themeById } from '../../lib/carousel/layouts'
import { createPostDocument, emptyBrief, emptyInsights, withWorkflow } from './workflow'
import { postCreatorFormats, postCreatorPlatforms } from './format/formatState'
import { postLabel } from '../../lib/platformFormats'
import { formatFor } from '../../lib/carousel/formats'

export const GUIDED_POST_NOTE = 'guided-post-wizard'
export const GUIDED_STYLES = [
  { id: 'minimal', label: 'Minimal', description: 'Clean, spacious and understated.', theme: 'ivory' },
  { id: 'bold', label: 'Bold', description: 'Strong alignment and confident accents.', theme: 'ink' },
  { id: 'premium', label: 'Premium', description: 'Refined typography and elegant framing.', theme: 'forest' },
  { id: 'friendly', label: 'Friendly', description: 'Warm, approachable and rounded details.', theme: 'sunrise' },
] as const
export type GuidedStyle = typeof GUIDED_STYLES[number]
export const WIZARD_FORMATS = postCreatorPlatforms().flatMap(p => postCreatorFormats(p.key).flatMap(f => {
  const format = formatFor(p.key, f.key)
  return format && f.mediaTypes.includes('image') && f.kind!=='carousel' ? [{ ...format, label: postLabel(f), platformLabel: p.label }] : []
}))
export const WIZARD_GOALS = ['Get leads','Get bookings','Sell a product','Build Brand Power','Educate audience','Promote an offer'] as const
export interface GuidedInput { topic:string; audience:string; goal:string; painPoint:string; headline:string; supporting:string; cta:string; tone:string; caption:string; logoId:string }
export function guidedDocument(input: GuidedInput, format: DocumentFormat, style: GuidedStyle, kit: BrandKit|null): PostDocument {
  const theme = themeById(style.theme)
  const brief = {...emptyBrief(), title:input.topic, audience:input.audience, goal:input.goal, keyMessage:input.headline, product:input.supporting, cta:input.cta, instructions:'Tone: '+input.tone, themeId:theme.id, brandKitId:kit?.id??null}
  let doc = createPostDocument(brief, format)
  const page = doc.pages[0]
  const center = style.id === 'minimal' || style.id === 'premium'
  const elements = page.elements.filter(e => !(e.role==='supporting_text'&&!input.supporting.trim()) && !(e.role==='primary_cta'&&!input.cta.trim())).map(e => {
    if(e.type!=='text') return e
    return {...e, style:{...e.style, align:(center?'center':'left') as 'center'|'left'}, ...(e.role==='primary_cta' ? {autoSize:'auto-height' as const, box:e.box?{...e.box,radius:style.id==='friendly'?0.07:style.id==='bold'?0.005:0.025}:undefined} : {})}
  })
  const decoration = style.id === 'bold' ? makeShape({name:'Accent edge',x:0,y:0,width:.025,height:1,fill:theme.accent})
    : style.id === 'premium' ? makeShape({name:'Fine accent line',x:.09,y:.16,width:.82,height:.004,fill:theme.accent})
    : style.id === 'friendly' ? makeShape({name:'Rounded accent',x:.76,y:.04,width:.16,height:.075,fill:theme.accent,cornerRadius:.06})
    : makeShape({name:'Short accent line',x:.4,y:.16,width:.2,height:.006,fill:theme.accent})
  const logo = kit?.kit.logos.find(l=>l.id===input.logoId)
  doc = {...doc, provenance:{...doc.provenance,note:GUIDED_POST_NOTE}, pages:[{...page,elements:[decoration,...elements,...(logo?[makeBrandLogo(logo,{x:center ? .38 : .075,y:.035,width:.24,height:.1})]:[])]}]}
  if(kit) doc=applyBrandKit(doc,kit,theme).doc
  doc=withWorkflow(doc,{brief,insights:{...emptyInsights(),audience:input.audience,painPoints:input.painPoint},references:[]})
  return {...doc,context:{...doc.context,message:{...doc.context.message,socialCaption:input.caption}}}
}
