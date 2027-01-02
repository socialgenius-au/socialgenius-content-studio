// SR-14: the existing Strategy Room is the source of truth. No second project store.
import type { Entry, Approved, StrategyData } from '../post-creator-v2/strategyRoom'
import { uid, plannedProjectId } from '../post-creator-v2/strategyRoom'
import { previewFormat } from '../post-creator-v2/platformPreview'
import { applyBrandKit, makeBrandLogo, makeBrandName, BRAND, type BrandKit } from '../../lib/carousel/brandKit'
import { createCarouselDocument, formatFromRegistry } from '../../lib/carousel/document'
import { buildLayout, themeById, type LayoutId } from '../../lib/carousel/layouts'
import { limitsFor } from '../../lib/carousel/platformLimits'
import { makeShape, makeText, touch } from '../../lib/carousel/ops'
import type { PostDocument, PostElement, PostPage } from '../../lib/postDocument'
import type { CarouselServer, ServerCarousel } from '../../lib/carousel/serverStore'
import { stripMediaToken } from '../../api/mediaAccess'

export const ARTWORK_SOURCES = ['Free resources first','Pexels','Pixabay','Unsplash','My Media Library','Upload Image','Native Editable Graphics','Generate AI Artwork','Text Only'] as const
export type ArtworkSource = typeof ARTWORK_SOURCES[number]
export const PRODUCTION_LAYOUTS = ['cover','title_body','statement','image_caption','cta'] as const
export type ProductionLayout = typeof PRODUCTION_LAYOUTS[number]
export type Artwork = {assetId:number;url:string;name:string;provider?:string;source?:string;creator?:string;licence?:string;licenceUrl?:string}
export type StorySlide = {id:string;purpose:string;headline:string;supporting:string;visual:string;source:ArtworkSource;keywords:string;layout:ProductionLayout;verification:string;cta:string;artwork?:Artwork}
export type Storyboard = {focusedCreative?:unknown;narrative:string;knowledgeReward:string;creativeDirection:string;slides:StorySlide[];approved:boolean;preference:'Free resources first'|'Intelligent mix'|'Original AI artwork'|'Manual selection'}
export type ProductionBrief = {topic:Omit<Entry,'storyboard'>;strategy:Approved;monthlyObjective?:string;brandKit:BrandKit|null}

export const productionLabel = (entry:Entry) => entry.format === 'Carousel' ? (entry.carouselProjectId ? 'Open editable carousel' : 'Create My Carousel') : entry.format === 'Post' ? (entry.projectId ? 'Open linked post' : 'Create My Post') : (entry.reelProjectId ? 'Open editable Reel' : 'Create My Reel')
export const carouselProjectId = (entryId:string) => 'sg_carousel_'+entryId
export const canProduce = (data:StrategyData,entry:Entry) => entry.approved && data.calendarVersions.includes(entry.version) && data.versions.some(v=>v.version===entry.version)
export function productionBrief(entry:Entry,version:Approved,kit:BrandKit|null):ProductionBrief {
  const {storyboard:_,...topic}=entry
  return {topic,strategy:version,monthlyObjective:version.months.find(m=>m.month===entry.month)?.objective,brandKit:kit ? {...kit,kit:{...kit.kit,logos:kit.kit.logos.map(l=>({...l,url:stripMediaToken(l.url)})),assets:kit.kit.assets.map(a=>({...a,url:stripMediaToken(a.url)})),fonts:kit.kit.fonts.map(f=>({...f,url:stripMediaToken(f.url)}))}} : null}
}
export function productionFormat(platform:string) {
  return platform.toLowerCase()==='instagram' ? formatFromRegistry('instagram','carousel') : previewFormat(platform)
}
export function slideLimit(platform:string) {
  const f=productionFormat(platform)
  return limitsFor(f.platformKey,f.formatKey).maxSlides??300
}
export const blankSlide=(layout:ProductionLayout='title_body'):StorySlide=>({id:uid(),purpose:'',headline:'',supporting:'',visual:'',source:'Free resources first',keywords:'',layout,verification:'',cta:''})
export const blankStoryboard=():Storyboard=>({narrative:'',knowledgeReward:'',creativeDirection:'',slides:[blankSlide('cover'),blankSlide(),blankSlide('cta')],approved:false,preference:'Free resources first'})
export function validStoryboard(s:Storyboard,limit:number):boolean {
  return !!s.narrative.trim() && !!s.knowledgeReward.trim() && !!s.creativeDirection.trim() && s.slides.length>=2 && s.slides.length<=limit
    && new Set(s.slides.map(x=>x.id)).size===s.slides.length
    && s.slides.every(x=>x.headline.trim() && x.purpose.trim() && PRODUCTION_LAYOUTS.includes(x.layout) && ARTWORK_SOURCES.includes(x.source))
}
export function fromProvider(raw:unknown,limit:number):Storyboard {
  const p=raw as {narrative?:unknown;knowledgeReward?:unknown;creativeDirection?:unknown;slides?:unknown}
  if(!p||typeof p.narrative!=='string'||typeof p.knowledgeReward!=='string'||typeof p.creativeDirection!=='string'||!Array.isArray(p.slides)) throw Error('Invalid storyboard response.')
  const keys=['purpose','headline','supporting','visual','source','keywords','layout','verification','cta'] as const
  const slides=p.slides.map((v:unknown) => {
    if(!v||typeof v!=='object'||!keys.every(k=>typeof (v as Record<string,unknown>)[k]==='string')) throw Error('Incomplete storyboard slide.')
    return {...Object.fromEntries(keys.map(k=>[k,(v as Record<string,unknown>)[k]])) as Omit<StorySlide,'id'|'artwork'>,id:uid()}
  })
  const result:Storyboard={narrative:p.narrative,knowledgeReward:p.knowledgeReward,creativeDirection:p.creativeDirection,slides,approved:false,preference:'Free resources first'}
  if(!validStoryboard(result,limit))throw Error('Storyboard did not meet the slide and content requirements. Your current draft is unchanged.')
  return result
}
export function linkCarousel(data:StrategyData,entryId:string,id:string,legacyId?:string):StrategyData {
  return {...data,entries:data.entries.map(e=>e.id===entryId?{...e,projectId:id,carouselProjectId:id,legacyCoverProjectId:legacyId??e.legacyCoverProjectId,status:e.carouselProjectId===id&&e.status!=='planned'?e.status:'created'}:e)}
}
export const isCarouselProject=(project:ServerCarousel)=>project.document.context.workflow?.productionFormat==='Carousel'||project.slideCount>1
export async function findProject(server:CarouselServer,id?:string) {
  if(!id)return null
  try{return await server.get(id)}catch(e){if((e as {kind?:string})?.kind==='not_found')return null;throw e}
}
export async function existingProduction(server:CarouselServer,entry:Entry) {
  const legacy=await findProject(server,entry.legacyCoverProjectId??entry.projectId??plannedProjectId(entry.id))
  if(legacy&&isCarouselProject(legacy))return {carousel:legacy,legacy:null}
  const made=await findProject(server,entry.carouselProjectId??carouselProjectId(entry.id))
  if(made&&(!isCarouselProject(made)||(made.document.context.workflow?.strategyLink as {entryId?:string}|undefined)?.entryId!==entry.id))throw Error('The reserved carousel project ID contains a different design. It was not overwritten.')
  if(entry.carouselProjectId&&!made)throw Error('The linked carousel is missing. Recover it before creating another.')
  if(entry.projectId&&!legacy&&!made)throw Error('The linked project is missing. Recover it before creating another.')
  return {carousel:made,legacy}
}
export function buildProductionPage(doc:PostDocument,slide:StorySlide,index:number,kit:BrandKit|null,keepImageSlot=false):PostPage {
  const theme=themeById('forest')
  const hasImage=!!slide.artwork && slide.source!=='Text Only' && slide.source!=='Native Editable Graphics'
  const requested=hasImage?'image_caption':slide.layout==='image_caption'&&!keepImageSlot?'title_body':slide.layout
  const layout:LayoutId=requested==='statement'&&slide.supporting.trim()?'title_body':requested==='cta'&&!slide.cta.trim()?'title_body':requested
  const built=buildLayout(layout,doc.format,theme,{headline:slide.headline,body:slide.supporting||' ',caption:slide.supporting||' ',cta:slide.cta||' ',kicker:slide.purpose})
  let elements=built.elements.filter(e=>e.type!=='text'||e.content.trim()).map(e=>e.type==='image'&&hasImage?{...e,source:{kind:'asset' as const,assetId:slide.artwork!.assetId,url:stripMediaToken(slide.artwork!.url)},alt:slide.artwork!.name}:e)
  // Keep title and copy editable, and avoid sample text or unsupported automatically drawn factual diagrams.
  // Leave space for the original Brand Kit logo, tagline and pagination.
  elements=elements.map(e=>({...e,y:e.y*.78+.025,height:typeof e.height==='number'?e.height*.78:e.height,...(e.type==='text'?{style:{...e.style,fontSize:e.style.fontSize*.84}}:{})} as typeof e))
  if(slide.source==='Native Editable Graphics')elements.push(makeShape({name:'Editable accent',x:.075,y:.83,width:.2,height:.018,fill:theme.accent,role:'decorative'}))
  if(slide.cta.trim()&&layout!=='cta'&&layout!=='cover')elements.push(makeText(doc.format,{name:'Call to action',role:'primary_cta',x:.075,y:.84,width:.75,content:slide.cta,style:{fontFamily:theme.fontFamily,fontSize:.027,fontWeight:700,lineHeight:1.15,align:'left',color:theme.accent}}))
  // Use a small footer, not a reconstructed logo. Brand tokens remain editable in the native inspector.
  if(kit?.kit.logos[0]) elements.push(makeBrandLogo(kit.kit.logos[0],{x:.075,y:.91,width:.22,height:.065}))
  else if(kit?.kit.brand_names[0])elements.push(makeBrandName(kit.kit.brand_names[0],doc.format,theme,{x:.075,y:.93,width:.62}))
  const tagline=kit?.kit.identity?.tagline
  if(tagline&&kit?.kit.logos[0]&&(index===0||slide.layout==='cta'))elements.push(makeText(doc.format,{name:'Brand tagline',role:'supporting_text',x:.32,y:.93,width:.49,content:tagline,style:{fontFamily:theme.fontFamily,fontSize:.022,fontWeight:500,lineHeight:1.1,align:'left',color:theme.foreground}}))
  elements.push(makeText(doc.format,{name:'Slide number',role:'decorative',x:.83,y:.93,width:.095,content:String(index+1),style:{fontFamily:theme.fontFamily,fontSize:.025,fontWeight:500,lineHeight:1.1,align:'right',color:theme.foreground}}))
  const page={...doc.pages[0],id:slide.id,name:(slide.purpose||'Slide').slice(0,80),background:built.background,elements}
  const applied=kit?applyBrandKit({...doc,pages:[page]},kit,theme).doc.pages[0]:page
  // Text use actual text colour (rather than contrast-reducing muted colours); primary and secondary remain available as brand tokens.
  return {...applied,elements:applied.elements.map(e=>e.type==='shape'&&e.name==='Accent bar'&&kit?{...e,fill:{token:index%2===0?BRAND.primary:BRAND.secondary,fallback:theme.accent}}:e.type==='text'&&e.style.color&&typeof e.style.color==='object'&&e.style.color.token===BRAND.muted?{...e,style:{...e.style,color:{token:BRAND.text,fallback:theme.foreground}}}:e)}
}
export function assembleCarousel(brief:ProductionBrief,storyboard:Storyboard,legacy?:ServerCarousel|null):PostDocument {
  if(!storyboard.approved||!validStoryboard(storyboard,slideLimit(brief.topic.platform)))throw Error('Approve a complete storyboard before creating the carousel.')
  const f=productionFormat(brief.topic.platform)
  const shell={...createCarouselDocument({title:brief.topic.title.slice(0,80),layouts:['statement']}),format:f}
  const doc={...shell,id:carouselProjectId(brief.topic.id),context:{brand:{clientName:brief.strategy.brand,brandKitId:brief.brandKit?String(brief.brandKit.id):undefined},message:{keyMessage:brief.topic.message,audience:brief.topic.audience,objective:brief.topic.objective,cta:brief.topic.cta},workflow:{productionFormat:'Carousel',strategyLink:{entryId:brief.topic.id,strategyVersion:brief.topic.version,creationDate:brief.topic.createDate,publicationDate:brief.topic.publishDate,legacyCoverId:legacy?.id},approvedBrief:brief,storyboard,productionStatus:'created'}}}
  return touch({...doc,pages:storyboard.slides.map((slide,index)=>buildProductionPage(doc,slide,index,brief.brandKit))})
}
export function coverArtwork(legacy:ServerCarousel|null) {
  if(!legacy)return []
  const collect=(elements:PostElement[]):Artwork[]=>elements.flatMap(e=>e.type==='group'?collect(e.children):e.type==='image'&&e.role!=='brand_logo'&&e.source.kind==='asset'&&e.source.assetId&&e.source.url?[{assetId:e.source.assetId,url:stripMediaToken(e.source.url),name:e.name,provider:'Legacy cover artwork'}]:[])
  const page=legacy.document.pages[0],bg=page.background
  return [...collect(page.elements),...(bg.kind==='image'&&bg.source.kind==='asset'&&bg.source.assetId&&bg.source.url?[{assetId:bg.source.assetId,url:stripMediaToken(bg.source.url),name:'Cover background',provider:'Legacy cover artwork'}]:[])]
}
export function replaceProductionPage(doc:PostDocument,slide:StorySlide,kit:BrandKit|null):PostDocument {
  const index=doc.pages.findIndex(p=>p.id===slide.id)
  if(index<0)throw Error('The selected storyboard slide is not part of this project.')
  return touch({...doc,pages:doc.pages.map((p,i)=>i===index?buildProductionPage(doc,slide,i,kit):p)})
}
