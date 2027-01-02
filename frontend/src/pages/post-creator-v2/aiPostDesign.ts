import type { DocumentFormat, ImageSource, PostDocument, PostElement, TextElement, TextSlotCode } from '../../lib/postDocument'
import { makeImage, makeShape, makeText, newSlide } from '../../lib/carousel/ops'
import { creativeFontStack } from '../../lib/carousel/creativeFonts'
import { contrastRatio, makeBrandLogo, mixHex, type BrandKit } from '../../lib/carousel/brandKit'
import { createPostDocument, emptyBrief } from './workflow'

export const AI_LAYOUTS = { editorial: 'Luxury editorial', gallery: 'Gallery story', modern: 'Modern feature' } as const
export type AiLayout = keyof typeof AI_LAYOUTS
export const AI_PALETTES = {
  olive: ['#F4EFE3','#26382C','#B28D57'],
  rose: ['#F9EEE9','#582C42','#B66F78'],
  midnight: ['#14252D','#F8F1E4','#C8A568'],
  terracotta: ['#F6E7D6','#542D22','#B46F51'],
  ocean: ['#E4F1EE','#153C45','#357F81'],
} as const
export type AiPlan = { layout: AiLayout; palette: keyof typeof AI_PALETTES; header: string; headline: string; supporting: string; cta: string; caption: string; hashtags: string[]; image_prompt: string }
export type AiQuota = Record<'text_month'|'text_day'|'image_month'|'image_day', { used: number; limit: number }>
export interface AiResult { plan: AiPlan; asset: {id:number;file_path:string}|null; image_error: string|null; quota: AiQuota; positioning?:Record<string,unknown> }

export const assertPlan = (v: AiPlan): AiPlan => {
  if (!v || !Object.prototype.hasOwnProperty.call(AI_LAYOUTS, v.layout) || !Object.prototype.hasOwnProperty.call(AI_PALETTES, v.palette)) throw Error('Unknown AI design selection.')
  for (const [key, max] of [['header',26],['headline',54],['supporting',115],['cta',25],['caption',1500],['image_prompt',1400]] as const)
    if (typeof v[key] !== 'string' || !v[key].trim() || v[key].length > max) throw Error('Invalid AI design text: '+key)
  if (!Array.isArray(v.hashtags) || v.hashtags.length > 8 || v.hashtags.some(h=>typeof h!=='string'||h.length>55||!h.startsWith('#'))) throw Error('Invalid AI hashtags.')
  return v
}
const validHex = (v: string|undefined): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v)
/** Fixed design system; AI supplies copy, a layout and palette, never executable markup or unchecked geometry. */
export function buildAiPost(raw: AiPlan, format: DocumentFormat, source: ImageSource | undefined, brand: string, audience: string, kit?: BrandKit|null, artworkOrigin: "ai_generated"|"manual" = "manual"): PostDocument {
  const plan = assertPlan(raw)
  const [base, ink, accent] = AI_PALETTES[plan.palette]
  const colors = kit?.kit.colors
  const bg = validHex(colors?.background) ? colors.background : base
  const candidate = validHex(colors?.text) ? colors.text : ink
  const fg = contrastRatio(bg,candidate)>=4.5?candidate:contrastRatio(bg,'#111111')>=4.5?'#111111':'#FFFFFF'
  const ac = validHex(colors?.accent) ? colors.accent : validHex(colors?.primary) ? colors.primary : accent
  const acText = contrastRatio(ac,'#111111')>=4.5?'#111111':'#FFFFFF'
  const frame = mixHex(bg,ac,.22)
  const heading = kit?.kit.font_roles.heading || (plan.layout==='modern'?'Manrope':'Cormorant Garamond')
  const body = kit?.kit.font_roles.body || 'Montserrat'
  const brandName = brand.trim().slice(0,200)
  // An extreme landscape aspect uses the split design to maintain legibility.
  const layout = format.width / format.height > 1.25 ? 'editorial' : plan.layout
  const elements: PostElement[] = []
  const sf = Math.min(format.width,format.height)
  const text = (slot: TextSlotCode, content: string, x:number,y:number,w:number,h:number, size:number, align: 'left'|'center'|'right'='left', color=fg, font=body, weight=500) => {
    const safe = content.replace(/[\r\n]+/g,' ').trim()
    // Conservative font fitting with deterministic worst-case line estimates. Keeps editable text native.
    let fs=size
    const fits = (s:number) => {
      const capacity = Math.max(1,Math.floor(w*format.width/(s*sf*.63)))
      let lines=1, line=0
      for(const word of safe.split(/\s+/)){if(word.length>capacity){return false} else if(line&&line+1+word.length>capacity){lines++;line=word.length}else line+=word.length+(line?1:0)}
      return lines*s*sf*1.17 <= h*format.height*.92
    }
    while(fs>.014&&!fits(fs))fs*=.94
    const role = slot==='HERO'?'primary_headline':slot==='CTA'?'primary_cta':slot==='H'?'secondary_headline':slot==='C'?'supporting_text':'other'
    elements.push(makeText(format,{name:slot==='HERO'?'Hero headline':slot==='H'?'Header':slot==='C'?'Supporting text':slot==='B'?'Brand name':'Call to action',textSlot:slot,role,content:safe,x,y,width:w,height:h,autoSize:'fixed',origin:'ai_generated',style:{fontFamily:creativeFontStack(font),fontSize:fs,fontWeight:weight,lineHeight:1.12,align,color}}))
  }
  const shape = (name:string,x:number,y:number,w:number,h:number,fill:string,radius=0) => elements.push(makeShape({name,x,y,width:w,height:h,fill,cornerRadius:radius}))
  const photo = (x:number,y:number,w:number,h:number,mask:'rounded'|'circle'|'none') => {
    elements.push(makeImage({name:'Replaceable editorial artwork',source:source ?? {kind:'placeholder',label:'Replace image',glyph:'none'},x,y,width:w,height:h,fit:'cover',mask,frameFill:frame,cornerRadius:mask==='rounded'?.055:0,origin:source?artworkOrigin:'manual',focal:{x:.5,y:.45},alt:'Editable subject image'}))
  }
  const cta = (x:number,y:number,w:number,h:number) => {shape('CTA background',x,y,w,h,ac,.012);text('CTA',plan.cta,x+.015,y+h*.29,w-.03,h*.65,.037,'center',acText,body,700)}
  const logo = kit?.kit.logos[0]
  if (layout==='editorial') {
    shape('Photo backing',.555,.105,.40,.78,frame,.055)
    photo(.53,.09,.405,.78,'rounded')
    shape('Accent rule',.065,.162,.115,.006,ac)
    text('H',plan.header.toUpperCase(),.065,.092,.425,.065,.032,'left',fg,body,700)
    text('HERO',plan.headline,.065,.205,.44,.32,.112,'left',fg,heading,600)
    text('C',plan.supporting,.065,.56,.425,.19,.038,'left',fg,body,500)
    cta(.065,.785,.415,.095)
    if (logo) elements.push(makeBrandLogo(logo,{x:.065,y:.91,width:.10,height:.06}))
    if (brandName) text('B',brandName,logo ? .19:.065,.922,logo ? .30:.43,.05,.03,'left',fg,body,600)
  } else if (layout==='gallery') {
    shape('Artwork mount',.065,.11,.87,.43,frame,.025)
    photo(.082,.09,.836,.43,'rounded')
    text('H',plan.header.toUpperCase(),.12,.025,.76,.06,.032,'center',fg,body,700)
    text('HERO',plan.headline,.085,.55,.83,.17,.095,'center',fg,heading,600)
    text('C',plan.supporting,.12,.73,.76,.115,.036,'center',fg,body,500)
    cta(.31,.855,.38,.084)
    if (logo) elements.push(makeBrandLogo(logo,{x:.065,y:.91,width:.105,height:.065}))
    if (brandName) text('B',brandName,.22,.948,.56,.045,.028,'center',fg,body,600)
  } else {
    shape('Background accent',.50,.08,.445,.56,frame,.045)
    photo(.53,.075,.405,.55,'rounded')
    shape('Accent rule',.065,.155,.13,.006,ac)
    text('H',plan.header.toUpperCase(),.065,.075,.44,.072,.031,'left',fg,body,700)
    text('HERO',plan.headline,.065,.22,.445,.37,.09,'left',fg,heading,800)
    shape('Footer band',.055,.66,.89,.275,frame,.025)
    text('C',plan.supporting,.085,.692,.81,.13,.041,'left',fg,body,500)
    cta(.085,.84,.405,.074)
    if (logo) elements.push(makeBrandLogo(logo,{x:.52,y:.84,width:.11,height:.07}))
    if (brandName) text('B',brandName,logo ? .65:.54,.85,logo ? .25:.36,.07,.029,'right',fg,body,600)
  }
  const brief = {...emptyBrief(), title: plan.headline, audience, keyMessage: plan.headline, cta: plan.cta, brandKitId:kit?.id??null}
  const doc = createPostDocument(brief,format)
  return {...doc, format, pages:[newSlide({kind:'solid',color:bg},elements,AI_LAYOUTS[layout])],
    provenance:{origin:'ai_generated',note:'Dedicated OpenAI Post Creator; native editable layers'},
    context:{...doc.context,brand:{...doc.context.brand,clientName:brandName||undefined,brandKitId:kit?String(kit.id):undefined},
      message:{...doc.context.message,socialCaption:plan.caption,hashtags:plan.hashtags}}}
}
