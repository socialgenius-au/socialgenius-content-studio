import type {BrandTokens,PostDocument} from '../../lib/postDocument'
import type {JourneyStep} from './visualJourneyModel'

export type JourneyVisual={source:'live'|'projected';heading?:string;lines?:readonly string[];colors?:readonly string[];image?:string;font?:string;document?:PostDocument;pageId?:string;tokens?:BrandTokens;sequence?:boolean}
export type JourneyPreviewFor=(step:JourneyStep,index:number)=>JourneyVisual|undefined
export function stageSource(index:number,current:number):JourneyVisual['source']{return current>=0&&index<=current?'live':'projected'}
export function summaryVisual(source:JourneyVisual['source'],heading:unknown,lines:readonly unknown[]=[],extras:Pick<JourneyVisual,'colors'|'image'|'font'>={}):JourneyVisual|undefined{
 const clean=(v:unknown)=>typeof v==='string'?v.trim().slice(0,180):typeof v==='number'?String(v):''
 const title=clean(heading),copy=lines.map(clean).filter(Boolean).slice(0,4)
 const colors=extras.colors?.filter(c=>/^#[0-9a-f]{3,8}$/i.test(c)).slice(0,6)
 if(!title&&!copy.length&&!colors?.length&&!extras.image)return undefined
 return {source,heading:title,lines:copy,...extras,colors}
}
export function artVisual(source:JourneyVisual['source'],doc:PostDocument|null|undefined,heading:string,pageId?:string,tokens?:BrandTokens,sequence=false):JourneyVisual|undefined{
 if(!doc?.pages.length||!doc.format.width||!doc.format.height)return undefined
 return {source,heading,document:doc,pageId,tokens,sequence,lines:[doc.format.width+' × '+doc.format.height]}
}
export function documentJourneyPreview(options:{doc:PostDocument;active:string;pageId?:string;tokens?:BrandTokens;brief?:readonly unknown[];brand?:string;adaptation?:PostDocument;reviewed?:boolean;approved?:boolean;saved?:boolean}):JourneyPreviewFor{
 const {doc,active,pageId,tokens,brief=[],brand,adaptation}=options
 return (step)=>{
  const stage=step.id
  // Artwork previews always use the current editable master, not a historical screenshot.
  if(stage==='start')return summaryVisual('live',doc.title,[brand,doc.format.width+' × '+doc.format.height])
  if(stage==='brief')return summaryVisual(brief.some(v=>typeof v==='string'&&v.trim())?'live':'projected',doc.title,brief)
  if(stage==='story')return summaryVisual('live',doc.pages.length+' slides',doc.pages.map(p=>p.name))
  if(stage==='design'||stage==='edit')return artVisual('live',doc,'Current editable artwork',pageId,tokens,doc.pages.length>1)
  if(stage==='review'||stage==='preview')return artVisual(active===stage||options.reviewed?'live':'projected',doc,active===stage||options.reviewed?'Artwork under review':'Review your artwork',pageId,tokens,doc.pages.length>1)
  if(stage==='approve')return artVisual(options.approved?'live':'projected',doc,options.approved?'Approved artwork':'Approval preview',pageId,tokens)
  if(stage==='save')return artVisual(options.saved?'live':'projected',doc,options.saved?'Saved master':'Master to save',pageId,tokens)
  if(stage==='adapt')return artVisual('projected',adaptation??doc,adaptation?'Destination preview':'Master · format to be chosen',pageId,tokens)
  if(stage==='export'||stage==='deliver')return artVisual('projected',adaptation??doc,'Expected output · not exported',pageId,tokens,doc.pages.length>1)
  return undefined
 }
}
