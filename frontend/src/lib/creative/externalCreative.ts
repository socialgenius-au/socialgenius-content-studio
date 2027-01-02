import {positioningText,POSITIONING_RULE} from './masterPositioning'
import { stripMediaToken } from '../../api/mediaAccess'
import type { BrandKit } from '../carousel/brandKit'
import { makeBrandLogo } from '../carousel/brandKit'
import { createCarouselDocument } from '../carousel/document'
import { allFormatOptions, customFormat, resizeDocument } from '../carousel/formats'
import { cloneElement, makeImage, makeText, makeShape, newSlide, touch } from '../carousel/ops'
import { wholeCompositionAlternatives, compositionQuality, compositionTextHeight, compositionSafeArea, type DetailSample } from '../carousel/composition'
import { palettePage, paletteSuggestions, type PaletteMode } from '../carousel/paletteIntelligence'
import type { Background, DocumentFormat, ImageSource, PostDocument, PostElement, PostPage, TextElement } from '../postDocument'
import { emptyBrief, emptyInsights, withWorkflow } from '../../pages/post-creator-v2/workflow'
import type { Approved, Entry, StrategyData } from '../../pages/post-creator-v2/strategyRoom'
import { plannedProjectId, STRATEGY_ID, readStrategy } from '../../pages/post-creator-v2/strategyRoom'
import { canProduce, carouselProjectId, linkCarousel } from '../../pages/carousel-creator/carouselProduction'
import type { CarouselServer, ServerCarousel } from '../carousel/serverStore'

export type CreativeTarget = 'post' | 'carousel' | 'reel'
export type PromptMode = 'complete' | 'artwork' | 'alternatives'
export const FIELDS = [
 ['topic','Content topic'], ['objective','Business objective'], ['communication','Communication objective'], ['audience','Target audience'],
 ['awareness','Audience awareness'], ['psychology','Customer psychology'], ['journey','Sales journey stage'], ['message','Core message'],
 ['emotion','Intended emotion'], ['action','Desired audience action'], ['headline','Exact approved headline'], ['copy','Exact approved supporting copy'],
 ['cta','Exact approved CTA'], ['positioning','Positioning'], ['differentiation','Differentiation'], ['visual','Visual direction'],
 ['style','Artistic style'], ['composition','Composition'], ['typography','Typography direction'], ['color','Colour direction'],
 ['imagery','Imagery direction'], ['lighting','Lighting'], ['depth','Depth and perspective'], ['texture','Texture and atmosphere'],
 ['logo','Logo integration'], ['platform','Intended platform'], ['dna','Creative DNA'], ['instructions','Additional instructions'], ['reference','Authorised reference guidance'],
] as const
export type Field = typeof FIELDS[number][0]
export type CreativeBrief = Record<Field,string> & { target:CreativeTarget; brandMode:PaletteMode; format:string; masterPositioning?:string }
export const blankCreativeBrief = (target:CreativeTarget):CreativeBrief=>({
 ...Object.fromEntries(FIELDS.map(([k])=>[k,''])) as Record<Field,string>,
 target, brandMode:'respect', format:target==='reel'?'1080x1920':'1080x1350', platform:'Instagram',
 composition:'Use the whole canvas with deliberate negative space, clear visual hierarchy and proportional spacing.',
 typography:'Mobile-readable typography with a dominant headline and clear supporting copy.',
 logo:'Use the supplied original logo without distortion; maintain contrast and clear space.',
})
export const selectedFormat = (brief:CreativeBrief):DocumentFormat => {
 const [w,h]=brief.format.split('x').map(Number)
 if(![1080,1920].includes(w)||![1080,1350,1920].includes(h))throw Error('Unsupported creative format.')
 const matches=allFormatOptions().filter(f=>f.width===w&&f.height===h&&(f.platformKey.toLowerCase()===brief.platform.toLowerCase()||f.platformLabel.toLowerCase()===brief.platform.toLowerCase()))
 const match=matches.find(f=>brief.target==='carousel'?f.formatKey==='carousel':brief.target==='reel'?/reel|short|story/.test(f.formatKey):!/(carousel|reel|short|story)/.test(f.formatKey))??matches[0]
 return match?{platformKey:match.platformKey,formatKey:match.formatKey,width:w,height:h,ratio:match.ratio}:customFormat(w,h)
}
export function topicsFor(data:StrategyData|null, kitId:number, target:CreativeTarget):Entry[]{
 if(!data)return []
 const format={post:'Post',carousel:'Carousel',reel:'Reel'}[target]
 return data.entries.filter(e=>e.format===format&&canProduce(data,e)&&data.versions.some(v=>v.version===e.version&&v.brandKitId===kitId))
}
export function brandBrief(target:CreativeTarget,kit:BrandKit,approved?:Approved,entry?:Entry,data?:StrategyData|null):CreativeBrief{
 const d=approved?.decisions, i=kit.kit.identity, b=blankCreativeBrief(target)
 return {...b, masterPositioning:positioningText(data??(approved?{versions:[approved]}:null),kit.id), topic:entry?.title||'', objective:entry?.objective||d?.objective||'', communication:entry?.enrichment?.creativeApproach||'',
 audience:entry?.audience||d?.audience||'', psychology:entry?.enrichment?.motivations||'', action:entry?.enrichment?.desiredResponse||'',
 message:entry?.message||d?.message||i?.messages||i?.promise||'', cta:entry?.cta||'', positioning:d?.positioning||'',
 differentiation:d?.differentiation||'', visual:entry?.visual||d?.visual||i?.guidelines||'', imagery:i?.imagery||'', dna:d?.creative_dna||'',
 style:i?.personality||'', platform:entry?.platform||b.platform, typography:[kit.kit.font_roles.heading,kit.kit.font_roles.body].filter(Boolean).join(' / ')||b.typography,
 color:Object.entries(kit.kit.colors).filter(([,v])=>typeof v==='string').map(([k,v])=>k+': '+v).join(', '),
 instructions:[d?.voice||i?.tone,entry?.enrichment?.researchRequirements?'Research still to verify: '+entry.enrichment.researchRequirements:''].filter(Boolean).join('\n')
 }
}
/** Public-facing brand fields only: no IDs, media URLs, tokens, or account metadata. */
export function publicBrandSummary(kit:BrandKit):string{
 const k=kit.kit
 return [kit.name,...k.brand_names.map(n=>n.text),...Object.entries(k.identity??{}).filter(([,v])=>typeof v==='string'&&v.trim()).map(([k,v])=>k+': '+v),
 ...Object.entries(k.colors).filter(([,v])=>typeof v==='string').map(([k,v])=>k+': '+v),...(k.colors.extra??[]).map(v=>v.name+': '+v.hex),
 'Typography: '+[k.font_roles.heading,k.font_roles.body,...new Set(k.fonts.map(f=>f.family))].filter(Boolean).join(', '),
 'Use supplied approved logo and selected references; never redraw or invent identity.'].join('\n')
}
export function briefText(b:CreativeBrief):string {
 const {width,height,ratio}=selectedFormat(b)
 return [POSITIONING_RULE,b.masterPositioning||'', 'Content type: '+b.target,'Brand mode: '+b.brandMode,'Canvas: '+width+' × '+height+' ('+ratio+')',...FIELDS.flatMap(([key,label])=>b[key].trim()?[label+': '+b[key].trim()]:[])].join('\n')
}
export function generateExternalPrompt(b:CreativeBrief,kit:BrandKit,mode:PromptMode):string {
 const brandMode={respect:'Strictly preserve approved brand colours, fonts, logo and identity.',inspired:'Interpret the approved brand within recognisable boundaries; preserve identity.',freedom:'Explore artistic directions without misrepresenting the business or distorting its identity.'}[b.brandMode]
 const approach=mode==='artwork'?'Create text-free, logo-free photographic or artistic artwork. Leave purposeful negative space for the exact approved headline, supporting copy, CTA and original logo. Do not render the copy. If possible, supply a clean artwork-only asset and separate JSON with a layers array: text, x, y, width, fontSize (fraction of shorter canvas side), fontWeight, color (hex), align, fontFamily. All geometry is normalized 0–1.'
 :mode==='alternatives'?'Produce four genuinely different complete creative treatments, not four trivial colour swaps. Vary composition, typography, background, hierarchy, colour and artistic finish while retaining identical approved copy. Output each as a separate image at the requested size.'
 :'Produce one complete professionally finished design containing approved artwork, exact headline, supporting copy, CTA and selected original logo. If artwork permits, also supply a separate text-free artwork image and editable layout JSON: layers with text, x, y, width, fontSize (fraction of shorter canvas side), fontWeight, color (hex), align and fontFamily; geometry normalised 0–1.'
 return ['Act as a senior commercial creative director and professional graphic designer. Create original work from the approved brief; references are inspiration only, not permission to copy protected artwork.',approach,brandMode,
 'Brand context (approved for external sharing):',publicBrandSummary(kit),'Creative brief:',briefText(b),
 'Use premium commercial imagery, natural anatomy and realistic products; full-canvas proportional composition, deliberate hierarchy, consistent spacing and alignment, attractive mobile-readable type, legible contrast and correct logo proportions. Keep vital content away from crop/safe-zone edges.',
 'Render only the explicitly approved headline, supporting copy and call to action verbatim. Leave empty fields absent. Never invent prices, claims, certifications, testimonials, contact details, product appearances or brand marks. If facts are missing, ask for clarification instead of inventing them. Deliver the actual artwork, not captions or mockups.'].join('\n\n')
}
export type Rect = {x:number;y:number;width:number;height:number}
export type Detection = Rect & {text:string;confidence:number;color:string;flatFill:string|null;patch:Rect;suspect?:boolean;restoration?:'flat'|'smooth'|'complex';reviewReason?:string;estimatedWeight?:number}
export type StaticAnalysis = {width:number;height:number;palette:string[];lines:Detection[];visualRegions?:{kind:string;label:string;status:'approximate'|'unavailable';x:number;y:number;width:number;height:number;color?:string}[];limitations:string[]}
export type LayoutText = Rect & {text:string;fontSize:number;fontFamily:string;fontWeight:number;color:string;align:'left'|'center'|'right';role?:TextElement['role'];lineHeight?:number}
const hex=(c:unknown):c is string=>typeof c==='string'&&/^#[\da-f]{6}$/i.test(c)
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
export function ocrLayout(line:Detection,format:DocumentFormat,index:number):LayoutText{
 return {text:line.text,x:line.x,y:line.y,width:clamp(line.width+.018,.02,1-line.x),height:clamp(line.height*1.45,.01,1-line.y),
 fontSize:clamp(line.height*format.height/Math.min(format.width,format.height)*1.12,.012,.22),fontFamily:'Arial, sans-serif',fontWeight:600,
 color:hex(line.color)?line.color:'#111111',align:'left',role:index===0?'primary_headline':'supporting_text'}
}
/** Existing artwork + JSON contract. Reuse this parser in the Optional ChatGPT import. */
export function parseCreativeLayout(raw:string,format:DocumentFormat):LayoutText[]{
 const parsed=JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))
 if(!Array.isArray(parsed?.layers)||parsed.layers.length<1||parsed.layers.length>24)throw Error('Layout must contain 1–24 text layers.')
 return parsed.layers.map((v:Record<string,unknown>,index:number)=>{
  if(!v||typeof v.text!=='string'||!v.text.trim()||v.text.length>500)throw Error('Invalid text layer.')
  const n=(k:string,min:number,max:number)=>{const value=v[k];if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('Invalid layer '+k);return value}
  const x=n('x',0,.98),y=n('y',0,.98),width=n('width',.02,1),fontSize=n('fontSize',.012,.22)
  if(x+width>1.0001||!hex(v.color))throw Error('Invalid text bounds or colour.')
  const height=Math.min(1-y,typeof v.height==='number'?n('height',.01,1):fontSize*Math.min(format.width,format.height)/format.height*1.5)
  return {text:v.text,x,y,width,height,fontSize,fontFamily:typeof v.fontFamily==='string'&&v.fontFamily.length<=100?v.fontFamily:'Arial, sans-serif',fontWeight:n('fontWeight',100,900),color:v.color,align:v.align==='center'||v.align==='right'?v.align:'left',role:index===0?'primary_headline':'supporting_text'}
 })
}
export function nativeText(format:DocumentFormat,t:LayoutText):TextElement {
 return makeText(format,{name:'Reconstructed text',content:t.text,x:t.x,y:t.y,width:t.width,height:'auto',role:t.role??'supporting_text',origin:'imported',
  style:{fontFamily:t.fontFamily,fontSize:t.fontSize,fontWeight:t.fontWeight,lineHeight:t.lineHeight??1.12,align:t.align,color:t.color}})
}
export type ImportPage = { original:ImageSource; artwork?:ImageSource; texts:LayoutText[]; name:string; foreground?:boolean; background?:string; nativeBackground?:Background; backgroundLayer?:PostElement; separated?:{source:ImageSource;rect:Rect;name:string}[]; rasterFit?:'contain'|'cover'; logo?:{assetId:number;position:'auto'|'top-left'|'top-right'|'bottom-left'|'bottom-right'|'top-center'|'bottom-center';rect?:Rect} }
export function suggestLogoPlacement(format:DocumentFormat,texts:LayoutText[],samples:DetailSample[],logoInk?:number,foreground=false):Rect{
 const safe=compositionSafeArea(format),width=Math.min(.22,safe.w*.32),height=Math.min(.115,safe.h*.16)
 const xs=[safe.x+.02,safe.x+(safe.w-width)/2,safe.x+safe.w-width-.02]
 const ys=[safe.y+.015,safe.y+safe.h-height-.015,safe.y+(safe.h-height)/2]
 const rects=ys.flatMap(y=>xs.map(x=>({x,y,width,height})))
 const overlap=(a:Rect,b:Rect)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y))
 const textBoxes=texts.map(t=>{const n=nativeText(format,t);return {...t,height:Math.max(t.height,compositionTextHeight(n,t.width,format))}})
 const score=(r:Rect)=>{
  const expanded={x:r.x-.02,y:r.y-.018,width:r.width+.04,height:r.height+.036}
  const local=samples.filter(s=>s.x>=expanded.x&&s.x<=expanded.x+expanded.width&&s.y>=expanded.y&&s.y<=expanded.y+expanded.height)
  const detail=local.reduce((n,s)=>n+(s.importance??s.detail),0)/Math.max(1,local.length)
  const luminance=local.reduce((n,s)=>n+s.luminance,0)/Math.max(1,local.length)
  const contrast=logoInk===undefined||!local.length?0:Math.max(0,3-(Math.max(logoInk,luminance)+.05)/(Math.min(logoInk,luminance)+.05))
  return textBoxes.reduce((n,t)=>n+overlap(expanded,t)*150,0)+detail*5+contrast*2+(foreground?overlap(expanded,{x:.1,y:.25,width:.8,height:.6})*25:0)+(r.y>safe.y+safe.h*.4&&r.y<safe.y+safe.h*.6?.35:0)
 }
 return rects.sort((a,b)=>score(a)-score(b))[0]
}
export function nativeImportPage(format:DocumentFormat,source:ImportPage,kit:BrandKit):PostPage {
 const reconstructed=!!source.artwork||!!source.separated?.length
 const background=hex(source.background)?source.background:'#FFFFFF'
 const elements:PostElement[]=[]
 if(reconstructed)elements.push(makeImage({name:'Original external creative · hidden for comparison',source:source.original,visible:false,locked:true,fit:'contain',x:0,y:0,width:1,height:1,origin:'imported',role:'background_graphic'}))
 if(source.backgroundLayer)elements.push(source.backgroundLayer)
 if(source.separated?.length){for(const layer of source.separated)elements.push(makeImage({name:layer.name,source:layer.source,...layer.rect,fit:'contain',lockAspect:true,maintainAspectRatio:true,origin:'imported',composition:{mode:'independent'}}))}
 else elements.push(makeImage({name:reconstructed?(source.foreground?'Separated artwork':'Reconstructed raster artwork'):'Original flattened external creative',
  source:source.artwork??source.original,fit:source.rasterFit??'contain',x:source.foreground?.1:0,y:source.foreground?.25:0,width:source.foreground?.8:1,height:source.foreground?.6:1,lockAspect:true,maintainAspectRatio:true,origin:'imported'}))
 elements.push(...source.texts.map(t=>nativeText(format,t)))
 const logo=kit.kit.logos.find(l=>l.asset_id===source.logo?.assetId)
 if(logo&&source.logo){
  const position=source.logo.position,right=position.endsWith('right'),center=position.endsWith('center'),bottom=position.startsWith('bottom')
  const rect=source.logo.rect??(position==='auto'?suggestLogoPlacement(format,source.texts,[],undefined,source.foreground):{x:center?.39:right?.72:.06,y:bottom?.84:.05,width:.22,height:.11})
  elements.push(makeBrandLogo({...logo,url:stripMediaToken(logo.url)},{...rect,fit:'contain',maintainAspectRatio:true}))
 }
 return newSlide(source.nativeBackground??{kind:'solid',color:background},elements,source.name.slice(0,80))
}
export function buildExternalDocument(b:CreativeBrief,kit:BrandKit,pages:PostPage[],entry?:Entry,source="manual external creative",formatOverride?:DocumentFormat):PostDocument{
 const title=(b.topic.trim()||'External creative').slice(0,80)
 const doc=createCarouselDocument({title,layouts:['statement'],provenance:{origin:'imported',note:'External creative; original preserved; reviewed native layers are approximate.'}})
 const format=formatOverride??selectedFormat(b)
 const id=entry&&b.target!=='reel'?(b.target==='carousel'?carouselProjectId(entry.id):plannedProjectId(entry.id)):b.target==='carousel'?'sg_carousel_'+doc.id:doc.id
 const master=withWorkflow({...doc,id,format,pages,context:{brand:{brandKitId:String(kit.id),clientName:kit.name},workflow:{externalCreative:{brief:b,source,reconstruction:pages.every(p=>!p.elements.some(e=>!e.visible&&e.name.startsWith('Original external creative')))?'flattened original':pages.every(p=>p.elements.some(e=>!e.visible&&e.name.startsWith('Original external creative')))?'reviewed selective layers':'mixed flattened and selective layers'},...(b.target==='carousel'?{productionFormat:'Carousel'}:{}),...(entry?{strategyLink:{entryId:entry.id,strategyVersion:entry.version,creationDate:entry.createDate,publicationDate:entry.publishDate}}:{})}}}, {
  brief:{...emptyBrief(),title,brandKitId:kit.id,goal:b.objective,audience:b.audience,keyMessage:b.message,cta:b.cta,product:b.copy,instructions:formatOverride?FIELDS.map(([k,label])=>label+": "+b[k]).join("\n"):briefText(b)},insights:emptyInsights(),references:[]})
 return master
}
/** Use existing palette and composition engines; proposals stay in memory. */
export function externalAlternatives(doc:PostDocument,kit:BrandKit,mode:PaletteMode):{name:string;page:PostPage}[]{
 const page=doc.pages[0]
 if(!page.elements.some(e=>e.type==='text')||!page.elements.some(e=>e.type==='image'&&e.visible))return [{name:'Original master',page}]
 const result=[{name:'Original reconstruction',page}]
 const palette=paletteSuggestions(mode,kit.kit.colors,doc.title)[0]
 if(palette){
  let recolored=palettePage(page,palette,'slide',null,false,undefined,[],doc.format)
  recolored={...recolored,elements:recolored.elements.map(e=>e.type==='text'&&!e.locked?{...e,style:{...e.style,fontFamily:(e.role==='primary_headline'?kit.kit.font_roles.heading:kit.kit.font_roles.body)||(mode==='respect'?e.style.fontFamily:e.role==='primary_headline'?'Georgia, serif':'Arial, sans-serif')}}:e)}
  if(!compositionQuality(recolored,doc.format).length&&JSON.stringify(recolored)!==JSON.stringify(page))result.push({name:'Colour & typography',page:recolored})
 }
 for(const alt of wholeCompositionAlternatives(page,doc.format).filter(a=>!compositionQuality(a.page,doc.format).length).slice(0,2)){
  if(result.length>=3)break
  if(!result.some(v=>JSON.stringify(v.page.elements)===JSON.stringify(alt.page.elements)))result.push({name:alt.label,page:alt.page})
 }
 const secondPalette=paletteSuggestions(mode,kit.kit.colors,doc.title)[1]
 if(secondPalette&&result.length<4){
  const base=result.find(r=>r.name!=='Original reconstruction')?.page??page
  const artistic=palettePage(base,secondPalette,'slide',null,false,undefined,[],doc.format)
  if(!compositionQuality(artistic,doc.format).length&&!result.some(v=>JSON.stringify(v.page)===JSON.stringify(artistic)))result.push({name:'Alternative artistic colour treatment',page:artistic})
 }
 return result
}

/** Calendar handoff uses the existing reserved IDs and optimistic strategy write.
 * Existing linked projects are opened, never modified; retries recover only the
 * same reserved topic. The separate strategy write may be retried on conflict.
 */
export async function persistExternalMaster(server:CarouselServer,doc:PostDocument,kit:BrandKit,entry?:Entry):Promise<ServerCarousel>{
 if(!entry){
  try{return await server.create(doc,{themeId:'forest',activeSlideId:doc.pages[0].id})}
  catch(e){try{const existing=await server.get(doc.id);if(existing.document.context.brand?.brandKitId===String(kit.id)&&existing.document.context.workflow?.externalCreative)return existing}catch{/* propagate creation error */}throw e}
 }
 const record=await server.get(STRATEGY_ID),state=readStrategy(record)
 const current=state.entries.find(e=>e.id===entry.id)
 if(!current||current.version!==entry.version||!canProduce(state,current)||!state.versions.some(v=>v.version===current.version&&v.brandKitId===kit.id))throw Error('This Calendar topic is no longer approved for the selected Brand Kit.')
 if(current.format==='Reel')throw Error('Use Reel Creator to link the video master; static assets are independent.')
 const linked=current.carouselProjectId??current.projectId
 if(linked&&linked!==doc.id)throw Error('This Calendar topic already has a master. Open it from Calendar; nothing was overwritten.')
 let existing:ServerCarousel|null=null
 try{existing=await server.get(doc.id)}catch(e){if((e as {kind?:string}).kind!=='not_found')throw e}
 if(linked&&!existing)throw Error('Linked master missing; recover it from Calendar.')
 if(!existing){
  try{existing=await server.create(doc,{themeId:'forest',activeSlideId:doc.pages[0].id})}
  catch(e){try{existing=await server.get(doc.id)}catch{throw e}}
 }
 if(existing.document.context.brand?.brandKitId!==String(kit.id)||(existing.document.context.workflow?.strategyLink as {entryId?:string}|undefined)?.entryId!==entry.id)throw Error('Reserved project belongs to a different brief.')
 if(!linked){
  const latest=await server.get(STRATEGY_ID),data=readStrategy(latest),topic=data.entries.find(x=>x.id===entry.id)
  if(!topic||!canProduce(data,topic)||topic.version!==entry.version||!data.versions.some(v=>v.version===topic.version&&v.brandKitId===kit.id)||((topic.carouselProjectId??topic.projectId)&& (topic.carouselProjectId??topic.projectId)!==doc.id))throw Error('Master saved; Calendar changed. Reopen it safely before linking.')
  const next=topic.format==='Carousel'?linkCarousel(data,entry.id,doc.id):{...data,entries:data.entries.map(x=>x.id===entry.id?{...x,projectId:doc.id,status:'created' as const}:x)}
  await server.update(STRATEGY_ID,touch({...latest.document,context:{...latest.document.context,workflow:{...latest.document.context.workflow,strategyRoom:next}}}),{expectedVersion:latest.version,themeId:latest.themeId,activeSlideId:latest.document.pages[0].id})
 }
 return existing
}

/** Imported native artwork is inserted as independent editable layers into the
 * existing Reel scene. The timeline, page ID, duration and master identity stay intact. */
export function importExternalScene(master:PostDocument,sceneId:string,source:PostDocument,brandKitId:number):PostDocument {
 if(source.context.brand?.brandKitId!==String(brandKitId)||!source.context.workflow?.externalCreative||source.pages.length!==1)throw Error('Choose a single external creative master from this Reel Brand Kit.')
 const page=master.pages.find(p=>p.id===sceneId);if(!page)throw Error('Scene is no longer available.')
 const fitted=resizeDocument(source,master.format,'fit').pages[0]
 // Import as graphics rather than replacing the existing scene background/animation.
 // An explicit full-canvas native background shape carries the source solid fill.
 const elements=fitted.elements.filter(e=>e.visible).map(e=>cloneElement(e))
 if(fitted.background.kind==='solid')elements.unshift(makeShape({name:'Imported creative background',role:'background_graphic',x:0,y:0,width:1,height:1,fill:fitted.background.color}))
 return touch({...master,pages:master.pages.map(p=>p.id===sceneId?{...p,elements:[...p.elements,...elements]}:p)})
}

export type CreativeSuggestion={label:string;text:string;reason:string}
type GeminiStatus={gemini_configured?:boolean;gemini_quota?:unknown}
export async function requestCreativeSuggestions(prompt:string,api:{
 status:()=>Promise<{data:GeminiStatus}>;
 suggest:(body:{field:string;current:string;context:string;preference:string;max_chars:number})=>Promise<{data:{options:CreativeSuggestion[];quota?:unknown}}>
},confirm:()=>boolean):Promise<{options:CreativeSuggestion[];quota:unknown}> {
 if(!prompt.trim()||prompt.length>200000)throw Error('Review a prompt within the existing Gemini context limit.')
 const {data}=await api.status()
 if(!data.gemini_configured)throw Error('Gemini free-tier availability is not confirmed. Use manual transfer.')
 if(!confirm())return {options:[],quota:data.gemini_quota}
 const result=await api.suggest({field:'External creative direction',current:'',context:prompt,preference:'Suggest optional creative direction and brief enrichment; never invent factual claims or replace approved headline, copy or CTA.',max_chars:4000})
 if(!Array.isArray(result.data.options)||!result.data.options.length)throw Error('Gemini did not return usable suggestions.')
 return {options:result.data.options,quota:result.data.quota??data.gemini_quota}
}
