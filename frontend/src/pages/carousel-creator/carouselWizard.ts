import {POSITIONING_RULE} from '../../lib/creative/masterPositioning'
/** ICW-01: orchestration and persisted workflow state; native PostDocument remains the master. */
import { blankSlide, buildProductionPage, carouselProjectId, canProduce, existingProduction, validStoryboard, type StorySlide, type Storyboard } from './carouselProduction'
import { publicBrandSummary, persistExternalMaster, FIELDS, type CreativeBrief } from '../../lib/creative/externalCreative'
import { createCarouselDocument } from '../../lib/carousel/document'
import { applyBrandKit, kitTokens, readableOn, contrastRatio, type BrandKit } from '../../lib/carousel/brandKit'
import { approvedLogoPatch } from '../../lib/carousel/logoVariants'
import { themeById } from '../../lib/carousel/layouts'
import { compositionQuality, displayedTextSize } from '../../lib/carousel/composition'
import { limitsFor } from '../../lib/carousel/platformLimits'
import { cloneElement, touch } from '../../lib/carousel/ops'
import { sameFormat } from '../../lib/carousel/formats'
import { STRATEGY_ID, readStrategy, type Entry } from '../post-creator-v2/strategyRoom'
import type { DocumentFormat, PostDocument, PostPage } from '../../lib/postDocument'
import type { CarouselServer, ServerCarousel } from '../../lib/carousel/serverStore'

export const FRAMEWORKS = {
 'Problem → Solution':['Hook','Problem','Realisation','Solution','Action'],
 'Hook → Education → Action':['Hook','Key insight','Explanation','Application','Action'],
 'Before → After':['Hook','Before','Turning point','After','Action'],
 'Step-by-step tutorial':['Hook','Preparation','Step','Step','Result','Action'],
 'Myth versus fact':['Hook','Myth','Fact','Evidence','Action'],
 'Mistakes and corrections':['Hook','Mistake','Correction','Mistake','Action'],
 'Product showcase':['Hook','Product','Feature','Benefit','Action'],
 'Comparison':['Hook','Option A','Option B','Comparison','Action'],
 'Brand storytelling':['Hook','Origin','Challenge','Belief','Action'],
 'Case study':['Hook','Situation','Approach','Verified result','Action'],
 'Customer transformation':['Hook','Starting point','Change','Outcome','Action'],
 'Educational list':['Hook','Point','Point','Point','Action'],
 'Frequently asked questions':['Hook','Question','Answer','Question','Action'],
} as const
export type Framework=keyof typeof FRAMEWORKS
export type Method='manual'|'external'|'integrated'
export type SourceKind='manual'|'calendar'|'strategy'|'repurpose'|'blueprint'|'template'
export type WizardSlide=StorySlide & {objective:string;keyMessage:string;emphasis:string;transition:string}
export type Direction=Record<'style'|'palette'|'rhythm'|'background'|'typography'|'image'|'product'|'lighting'|'composition'|'margins'|'decor'|'logo'|'numbering'|'cta'|'continuity'|'readability',string>
export const DIRECTION_FIELDS:Record<keyof Direction,string>={style:'Artistic style',palette:'Brand palette',rhythm:'Colour rhythm',background:'Background treatment',typography:'Typography hierarchy',image:'Image style',product:'Product photography',lighting:'Lighting',composition:'Composition',margins:'Margins and safe zones',decor:'Decorative elements',logo:'Logo treatment',numbering:'Slide numbering',cta:'CTA treatment',continuity:'Visual continuity',readability:'Mobile readability'}
export type SlideStatus='Planned'|'Prompt Ready'|'Awaiting Creative'|'Creative Imported'|'Reconstruction Pending'|'Reconstruction Completed'|'Requires Correction'|'Approved'
export type SlideProgress={method:Method;status:SlideStatus;prompt?:string;revisions?:string[];importKind?:'flat'|'native'|'partial';importRevision?:string}
export type WizardMeta={version:1;sessionId:string;source:{kind:SourceKind;entryId?:string;reference?:string};brief:CreativeBrief;strategic:{problem:string;aspiration:string;value:string;category:string;tone:string};framework:Framework;board:Omit<Storyboard,'slides'> & {slides:WizardSlide[]};direction:Direction;directionApproved:boolean;method:Method;slides:Record<string,SlideProgress>;brandSummary:string}
export function readWizard(doc:PostDocument):WizardMeta|null {
 const v=doc.context.workflow?.carouselWizard as WizardMeta|undefined
 return v?.version===1&&typeof v.sessionId==='string'&&Array.isArray(v.board?.slides)&&v.direction&&v.slides&&v.brief?v:null
}
export const maxSlides=(f:DocumentFormat)=>limitsFor(f.platformKey,f.formatKey).maxSlides??20
export function recommendCount(b:CreativeBrief,f:DocumentFormat,framework:Framework) {
 const complexity=[b.topic,b.message,b.copy,b.instructions].join(' ').split(/\s+/).length
 return Math.max(2,Math.min(maxSlides(f),FRAMEWORKS[framework].length+(complexity>100?2:complexity>45?1:0)))
}
export function suggestFramework(b:CreativeBrief):Framework {
 const s=[b.topic,b.objective,b.communication].join(' ').toLowerCase()
 return /tutorial|how to|step.by.step/.test(s)?'Step-by-step tutorial':/faq|frequently asked/.test(s)?'Frequently asked questions':/compar|versus/.test(s)?'Comparison':/product|showcase/.test(s)?'Product showcase':/problem|pain|solution/.test(s)?'Problem → Solution':'Hook → Education → Action'
}
export function draftSlide(b:CreativeBrief,framework:Framework,index:number,count:number):WizardSlide {
 const roles=FRAMEWORKS[framework],role=index===0?roles[0]:index===count-1?'Action':roles[Math.min(index,roles.length-2)]
 const hook=index===0,end=index===count-1
 return {...blankSlide(hook?'cover':end?'cta':index%2?'title_body':'image_caption'),purpose:role,headline:hook?b.headline||b.topic:end?b.cta||'Next step':role==='Problem'?'What is the challenge?':role==='Realisation'?'What could change?':role==='Solution'?'What is the way forward?':role==='Key insight'?'The key insight':role==='Application'?'Put the idea into practice':role==='Question'?'A question worth asking':role==='Step'?'Step '+index:role,
 supporting:hook?b.copy:end?b.action:role==='Problem'?b.psychology||'What challenge does your audience want to solve?':role==='Solution'?b.differentiation||b.message:role==='Realisation'||role==='Key insight'?b.message:index===1?b.message:b.copy||b.message,cta:end?b.cta:'',visual:[b.imagery||b.visual,hook?'Distinctive hero subject':end?'Clear brand-led action with negative space':index%2?'Detail or supporting context':'Authorised product or environment imagery'].filter(Boolean).join('. '),source:'Native Editable Graphics',
 objective:hook?'Earn attention':end?b.action||b.objective:'Develop '+role.toLowerCase(),keyMessage:hook||index===1?b.message:'',emphasis:hook?'Headline':end?'CTA':'Key insight',transition:end?'End of carousel':'Lead naturally into the next idea',verification:'Review and supply verified details; do not invent facts.'}
}
export function draftBoard(b:CreativeBrief,framework:Framework,count:number):WizardMeta['board'] {
 return {narrative:framework,knowledgeReward:b.message||b.objective||b.topic,creativeDirection:b.visual||'Consistent brand-led editorial direction',slides:Array.from({length:count},(_,i)=>draftSlide(b,framework,i,count)),approved:false,preference:'Manual selection'}
}
export function recommendDirection(kit:BrandKit,b:CreativeBrief):Direction {
 const k=kit.kit
 return {style:b.style||k.identity?.personality||'Premium brand-led editorial',palette:b.color,rhythm:'Alternate approved background and primary colours; reserve accent for emphasis',background:'Solid brand colours with purposeful negative space',typography:b.typography,image:b.imagery||'Original, realistic professional photography',product:'Use authorised product references; no invented products or claims',lighting:'Consistent natural directional light',composition:b.composition,margins:'Keep important content 7.5% from page edges; respect platform safe areas',decor:'Repeat a restrained brand accent; vary image and text balance',logo:b.logo,numbering:'Consistent footer numbering',cta:'Strong contrasting final action',continuity:'Consistent palette, type hierarchy, logo and visual treatment; vary composition',readability:'Clear hierarchy and comfortable mobile reading size; avoid dense copy'}
}
export function makeMeta(kit:BrandKit,brief:CreativeBrief,source:WizardMeta['source'],sessionId:string):WizardMeta {
 const framework=suggestFramework(brief)
 return {version:1,sessionId,source,brief,strategic:{problem:brief.psychology,aspiration:brief.action,value:brief.differentiation||kit.kit.identity?.promise||'',category:brief.communication||'Education / consideration',tone:kit.kit.identity?.tone||'Clear and helpful'},framework,board:draftBoard(brief,framework,5),direction:recommendDirection(kit,brief),directionApproved:false,method:'external',slides:{},brandSummary:publicBrandSummary(kit)}
}
export function masterPrompt(m:WizardMeta,f:DocumentFormat) {
 return ['Act as a professional commercial creative director. Create original individual carousel slides, never a collage. Do not copy reference artwork.',m.brandSummary,POSITIONING_RULE,m.brief.masterPositioning||'','Carousel: '+m.brief.topic,'Platform: '+m.brief.platform+' · '+f.width+' × '+f.height+' ('+f.ratio+')','Total slides: '+m.board.slides.length,'Narrative: '+m.framework,...FIELDS.filter(([k])=>!['headline','copy','cta'].includes(k)).flatMap(([k,label])=>m.brief[k]?[label+': '+m.brief[k]]:[]),...Object.entries(m.strategic).filter(([,v])=>v).map(([k,v])=>k+': '+v),...Object.entries(m.direction).map(([k,v])=>DIRECTION_FIELDS[k as keyof Direction]+': '+v),'Only use the approved copy below when supplied. Never invent logos, claims, prices, testimonials or product appearances. Use the actual approved logo or leave clear space for it. Offer separate clean artwork without embedded text if possible. Preserve proportions and mobile readability.'].join('\n')
}
export function slidePrompt(m:WizardMeta,f:DocumentFormat,id:string) {
 const i=m.board.slides.findIndex(s=>s.id===id),s=m.board.slides[i]
 if(!s)throw Error('Slide brief is unavailable.')
 return [masterPrompt(m,f),'Generate ONLY slide '+(i+1)+' of '+m.board.slides.length,'Role: '+s.purpose,'Objective: '+s.objective,'Exact headline: '+s.headline,'Exact supporting copy: '+(s.supporting||'(none)'),'Exact CTA: '+(s.cta||'(none)'),'Key message: '+s.keyMessage,'Imagery: '+s.visual,'Layout: '+s.layout,'Visual emphasis: '+s.emphasis,'Transition: '+s.transition,'Do not add any other text.'].join('\n\n')
}
export const completeBrief=(m:WizardMeta,f:DocumentFormat)=>[masterPrompt(m,f),...m.board.slides.map(s=>slidePrompt(m,f,s.id))].join('\n\n---\n\n')
export function buildWizardMaster(m:WizardMeta,kit:BrandKit,f:DocumentFormat,entry?:Entry):PostDocument {
 if(!m.board.approved||!m.directionApproved||!validStoryboard(m.board,maxSlides(f)))throw Error('Approve the complete narrative and master direction first.')
 const shell=createCarouselDocument({title:m.brief.topic.slice(0,80),layouts:['statement']})
 const meta={...m,slides:Object.fromEntries(m.board.slides.map(s=>[s.id,{method:m.method,status:m.method==='external'?'Prompt Ready':'Planned'} satisfies SlideProgress]))}
 const base:PostDocument={...shell,id:entry?carouselProjectId(entry.id):'sg_carousel_'+m.sessionId,format:f,context:{...shell.context,brand:{clientName:kit.name,brandKitId:String(kit.id)},message:{keyMessage:m.brief.message,audience:m.brief.audience,objective:m.brief.objective,cta:m.brief.cta},workflow:{productionFormat:'Carousel',carouselWizard:meta,productionStatus:'created',...(entry?{strategyLink:{entryId:entry.id,strategyVersion:entry.version,creationDate:entry.createDate,publicationDate:entry.publishDate}}:{})}}}
 const doc=applyBrandKit(base,kit,themeById('forest')).doc
 const p=kit.kit.colors, override=(key:string)=>m.direction.palette.match(new RegExp('(?:^|,|\\s)'+key+'\\s*:\\s*(#[0-9a-f]{6})(?![0-9a-f])','i'))?.[1], dark=override('primary')||p.primary||p.background||'#FFFFFF',light=override('background')||p.background||'#FFFFFF'
 const pages=m.board.slides.map((s,i)=>{
  const page=buildProductionPage(doc,s,i,kit,true),bg=/^dark only/i.test(m.direction.rhythm)?dark:/^light only/i.test(m.direction.rhythm)?light:i%2===0?dark:light
  const ink=contrastRatio(p.text??'#111111',bg)>=4.5?p.text??'#111111':readableOn(bg)
  const desired=readableOn(bg)==='#FFFFFF'?/white|light/i:/black|dark/i
  const logo=kit.kit.logos.find(l=>desired.test(l.label))??kit.kit.logos[0]
  return {...page,background:{kind:'solid' as const,color:bg},elements:page.elements.filter(e=>e.name!=='Kicker').map(e=>e.type==='text'?{...e,...(e.role==='primary_cta'&&s.cta?{content:s.cta}:{}),style:{...e.style,color:e.box?.fill?readableOn(p.accent||'#D4AA00'):ink}}:e.type==='image'&&e.role==='brand_logo'&&logo?{...e,...approvedLogoPatch(e,logo)}:e)}
 })
 return touch({...doc,pages})
}
export async function persistWizardMaster(server:CarouselServer,doc:PostDocument,kit:BrandKit,entry?:Entry) {
 if(entry){
  const data=readStrategy(await server.get(STRATEGY_ID)),current=data.entries.find(e=>e.id===entry.id)
  if(!current||current.format!=='Carousel'||!canProduce(data,current)||current.version!==entry.version||!data.versions.some(v=>v.version===current.version&&v.brandKitId===kit.id))throw Error('Calendar approval or Brand Kit has changed.')
  const existing=await existingProduction(server,current)
  if(existing.carousel&&existing.carousel.id!==doc.id)return existing.carousel
  return persistExternalMaster(server,doc,kit,current)
 }
 try{return await server.create(doc,{themeId:'forest',activeSlideId:doc.pages[0].id})}
 catch(e){try{const prior=await server.get(doc.id);if(readWizard(prior.document)?.sessionId===readWizard(doc)?.sessionId&&prior.document.context.brand?.brandKitId===String(kit.id))return prior}catch{/* retain original error */}throw e}
}
export function setWizardMeta(doc:PostDocument,m:WizardMeta):PostDocument {
 return touch({...doc,context:{...doc.context,workflow:{...doc.context.workflow,carouselWizard:m}}})
}
/** Replace only the explicitly assigned native pages. Compare the original snapshot
 * and use server expectedVersion to prevent lost edits on replacement. */
export function mergeWizardImport(baseline:PostDocument,latest:PostDocument,imported:PostDocument,slots:string[]):PostDocument {
 const m=readWizard(latest),old=readWizard(baseline)
 if(!m||!old||m.sessionId!==old.sessionId||baseline.id!==latest.id||latest.context.brand?.brandKitId!==imported.context.brand?.brandKitId||!sameFormat(latest.format,imported.format)||!sameFormat(latest.format,baseline.format))throw Error('Master, Brand Kit or format changed; reopen the import.')
 if(!slots.length||slots.length!==imported.pages.length||new Set(slots).size!==slots.length)throw Error('Assign each creative to a different slide.')
 if(slots.every(id=>m.slides[id]?.importRevision===imported.id))return latest
 const replacements=new Map<string,PostPage>(),progress={...m.slides}
 slots.forEach((id,i)=>{
  const before=baseline.pages.find(p=>p.id===id),current=latest.pages.find(p=>p.id===id)
  if(!before||!current||JSON.stringify(before)!==JSON.stringify(current))throw Error('A selected slide changed. Reopen it before replacing; no slides were changed.')
  const p=imported.pages[i],hasReference=p.elements.some(e=>!e.visible&&e.name.startsWith('Original external creative')),native=p.elements.some(e=>e.visible&&!e.locked&&e.type==='text')&&hasReference
  const original=p.elements.find(e=>e.type==='image'&&e.visible&&e.source.kind==='asset')
  const protectedElements=!native&&original&&!p.elements.some(e=>!e.visible&&e.name.startsWith('Original external creative'))?[...p.elements,{...cloneElement(original),name:'Original external creative · hidden for comparison',visible:false,locked:true}]:p.elements
  replacements.set(id,{...p,id,name:current.name,elements:protectedElements})
  progress[id]={...progress[id],method:'external',importRevision:imported.id,importKind:native?'native':hasReference?'partial':'flat',status:native?(compositionQuality(p,latest.format).length?'Requires Correction':'Reconstruction Completed'):hasReference?'Requires Correction':'Creative Imported'}
 })
 return setWizardMeta({...latest,pages:latest.pages.map(p=>replacements.get(p.id)??p)},{...m,slides:progress})
}
export function reconcileWizard(doc:PostDocument,m:WizardMeta):WizardMeta {
 const slides=doc.pages.map((p,i)=>{
  const s=m.board.slides.find(s=>s.id===p.id);if(s)return s
  const headline=p.elements.find(e=>e.type==='text'&&e.role==='primary_headline')
  const supporting=p.elements.find(e=>e.type==='text'&&['body_text','supporting_text','secondary_headline'].includes(e.role??''))
  return {...draftSlide(m.brief,m.framework,i,doc.pages.length),id:p.id,purpose:p.name||'Additional slide',headline:headline?.type==='text'?headline.content:'',supporting:supporting?.type==='text'?supporting.content:''}
 })
 const progress=Object.fromEntries(slides.map(s=>[s.id,m.slides[s.id]??{method:'manual' as const,status:'Planned' as const}]))
 return {...m,board:{...m.board,slides},slides:progress}
}
export function slideWarnings(doc:PostDocument,p:PostPage,kit?:BrandKit) {
 const m=readWizard(doc),s=m?.slides[p.id], warnings=compositionQuality(p,doc.format,kit?kitTokens(kit.kit,themeById('forest')):undefined)
 if(s?.importKind==='partial')warnings.push('Some artwork is separated, but no independent editable text was reconstructed. Review and correct.')
 if(s?.importKind==='native')warnings.push('Review reconstructed text and raster interiors against the protected original; not every object is editable.')
 if(s?.importKind==='flat')warnings.push('Original is raster artwork; embedded elements are not independently editable.')
 if(p.elements.some(e=>e.visible&&e.type==='text'&&displayedTextSize(e,doc.format,360)<11))warnings.push('Some text may be small on a mobile screen.')
 if(kit?.kit.logos.length&&!p.elements.some(e=>e.visible&&e.role==='brand_logo'))warnings.push('No independent approved logo layer; check artwork branding.')
 return [...new Set(warnings)]
}

export function carouselWarnings(doc:PostDocument,m:WizardMeta,kit:BrandKit):string[] {
 const warnings:string[]=[]
 if(doc.pages.length>maxSlides(doc.format))warnings.push('Slide count exceeds the selected platform limit.')
 const headlines=m.board.slides.map(s=>s.headline.trim().toLowerCase()).filter(Boolean)
 if(new Set(headlines).size<headlines.length)warnings.push('Some planned headlines repeat; consider a more varied narrative.')
 if(!m.board.slides[m.board.slides.length-1]?.cta)warnings.push('Check the final call to action.')
 const allowed=new Set(kit.kit.logos.map(l=>l.asset_id))
 if(doc.pages.some(p=>p.elements.some(e=>e.type==='image'&&e.role==='brand_logo'&&e.source.kind==='asset'&&e.source.assetId&&!allowed.has(e.source.assetId))))warnings.push('A native logo layer does not reference an approved logo in this Brand Kit.')
 const fonts=new Set(doc.pages.flatMap(p=>p.elements.filter(e=>e.type==='text'&&e.visible&&e.role==='primary_headline').map(e=>e.type==='text'?JSON.stringify(e.style.fontFamily):'')))
 if(fonts.size>1)warnings.push('Headline font families differ across slides; check visual continuity.')
 if(doc.pages.some(p=>p.elements.some(e=>e.type==='image'&&e.visible&&e.source.kind==='placeholder')))warnings.push('Some slides still have empty image placeholders.')
 return warnings
}
