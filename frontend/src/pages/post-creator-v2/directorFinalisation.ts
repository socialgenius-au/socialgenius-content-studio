// AICD-07 shared finalisation operations. Native documents remain the source of
// truth; approval data is small, versioned workflow metadata, not a second project.
import { validatePostDocument, resolveFont, type BrandTokens, type DocumentFormat, type PostDocument, type PostElement, type ImageSource } from '../../lib/postDocument'
import { touch, defaultId } from '../../lib/carousel/ops'
import { compositionQuality, proportionalCompositionAlternatives } from '../../lib/carousel/composition'
import { compositionBounds, fitPlatformDocument } from './platformPreview'
import { contrastIssues, visualContrast } from './directorContrast'
import { reviewChecks, workflowOf } from './workflow'
import { allFormatOptions, type FormatOption, sameFormat } from '../../lib/carousel/formats'
import { findPlacement } from '../../lib/platformFormats'
import { collectImageUrls, type DrawableImage } from '../../lib/carousel/rasterize'
import { exportSlide, slug, type RasterBackend, type ImageKind, type ExportFile } from '../../lib/carousel/exporter'
import { buildZip } from '../../lib/carousel/zip'
import { ensureCreativeFonts } from '../../lib/carousel/loadCreativeFonts'
import { CREATIVE_FONTS } from '../../lib/carousel/creativeFonts'
import { stripTokens } from '../../lib/carousel/storage'
import { stripMediaToken } from '../../api/mediaAccess'
import type { BrandKit } from '../../lib/carousel/brandKit'
import type { Entry, StrategyData } from './strategyRoom'
import { dateKey } from './strategyRoom'

export type Approval={digest:string;revision:number;approvedAt:string;projectId:string}
export type Caption={text:string;hashtags:string[]}
export type ApprovedCaption={caption:Caption;approval:Approval;coreDigest?:string}
export type DeliveryRecord={formatKey:string;digest:string;revision:number;status:'exported'|'failed';at:string;filename?:string;error?:string}
export type FinalisationRecord={artwork?:Approval;caption?:Approval;platformCaptions?:Record<string,ApprovedCaption>;deliveries?:DeliveryRecord[]}
const validApproval=(v:unknown):v is Approval=>{
 const a=v as Approval|undefined
 return !!a&&typeof a.digest==='string'&&/^[0-9a-f]{64}$/.test(a.digest)&&Number.isInteger(a.revision)&&typeof a.approvedAt==='string'&&typeof a.projectId==='string'
}
export function finalisationOf(doc:PostDocument):FinalisationRecord {
 const w=doc.context.workflow?.finalisation as FinalisationRecord|undefined
 if(!w||typeof w!=='object')return {}
 return {artwork:validApproval(w.artwork)?w.artwork:undefined,caption:validApproval(w.caption)?w.caption:undefined,
  platformCaptions:w.platformCaptions&&typeof w.platformCaptions==='object'?Object.fromEntries(Object.entries(w.platformCaptions).filter(([,c])=>c&&validApproval(c.approval)&&typeof c.caption?.text==='string'&&Array.isArray(c.caption.hashtags)&&c.caption.hashtags.every(t=>typeof t==='string'))):{},
  deliveries:Array.isArray(w.deliveries)?w.deliveries.filter(d=>d&&typeof d.formatKey==='string'&&(d.status==='exported'||d.status==='failed')).slice(-40):[]}
}
export function withFinalisation(doc:PostDocument,changes:Partial<FinalisationRecord>):PostDocument{
 return touch({...doc,context:{...doc.context,workflow:{...doc.context.workflow,finalisation:{...finalisationOf(doc),...changes}}}})
}
/** Canonical artwork identity excludes naming, approval, captions, workflow and
 * autosave metadata. Include rendered brand tokens, native format and every page. */
function canonical(v:unknown):unknown {
 if(Array.isArray(v))return v.map(canonical)
 if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)]))
 return v
}
export function artworkKey(doc:PostDocument,tokens?:BrandTokens):string {
 const clean=stripTokens(doc,stripMediaToken)
 return JSON.stringify(canonical({id:clean.id,format:clean.format,pages:clean.pages,brand:clean.context.brand??{},tokens:tokens??{}}))
}
export async function digest(key:string):Promise<string>{
 const b=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
 return Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
}
export function approvalFor(doc:PostDocument,hash:string,at=new Date().toISOString()):Approval{return {projectId:doc.id,digest:hash,revision:doc.revision,approvedAt:at}}
export function isApproved(version:Approval|undefined,doc:PostDocument,hash:string|undefined|null):boolean{return !!hash&&!!version&&version.projectId===doc.id&&version.digest===hash}
export const captionOf=(doc:PostDocument):Caption=>({text:doc.context.message?.socialCaption??'',hashtags:doc.context.message?.hashtags??[]})
export const captionKey=(c:Caption)=>JSON.stringify(canonical(c))
export const captionDigest=(c:Caption)=>digest(captionKey(c))
export function cleanHashtags(value:string):string[]{
 return [...new Set(value.split(/[\s,]+/).map(t=>t.replace(/^#+/,'').replace(/[^\p{L}\p{N}_]/gu,'')).filter(Boolean).map(t=>'#'+t))].slice(0,12)
}
export const captionString=(c:Caption)=>[c.text.trim(),c.hashtags.join(' ')].filter(Boolean).join('\n\n')
export function withApprovedCaption(doc:PostDocument,c:Caption,hash:string):PostDocument{
 return withFinalisation({...doc,context:{...doc.context,message:{...doc.context.message,socialCaption:c.text,hashtags:c.hashtags}}},{caption:approvalFor(doc,hash)})
}
const visibleElements=(elements:PostElement[]):PostElement[]=>elements.filter(e=>e.visible&&e.opacity>0).flatMap(e=>e.type==='group'?[e,...visibleElements(e.children)]:[e])
const contentOf=(e:PostElement)=>e.type==='text'?e.content:e.type==='shape'?e.text?.content??'':''
const uniqueLines=(lines:string[])=>[...new Set(lines.map(s=>s.trim()).filter(Boolean))]
/** Ground suggestions in the actual artwork and saved brief, not new claims. */
export function suggestCaption(doc:PostDocument,mode:'suggest'|'shorten'|'expand'|'professional'|'conversational',current:Caption,industry?:string):Caption {
 const w=workflowOf(doc),es=doc.pages.flatMap(p=>visibleElements(p.elements))
 const text=(roles:string[])=>es.filter(e=>roles.includes(e.role)).map(contentOf).filter(Boolean)
 const grounded=uniqueLines([...text(['primary_headline','secondary_headline']),...text(['body_text','supporting_text']),...text(['primary_cta','secondary_cta']),w.brief.keyMessage,w.brief.cta])
 const prior=current.text.split(/\n+/).map(s=>s.trim()).filter(Boolean)
 let lines=mode==='suggest'?grounded:mode==='expand'?uniqueLines([...prior,...grounded]):uniqueLines(prior)
 if(!lines.length)lines=grounded
 // Shorten only duplicate or whitespace content, not facts. Alternative tone is
 // paragraph structure rather than unsupported factual paraphrasing.
 const hashtags=current.hashtags.length?current.hashtags:cleanHashtags((industry||'').replace(/[^\p{L}\p{N}_]/gu,''))
 return {text:lines.join(mode==='shorten'?' ':mode==='professional'?'\n':'\n\n'),hashtags}
}
export function platformCaption(core:Caption,platformKey:string):Caption{
 const parts=core.text.split(/\n+/).map(s=>s.trim()).filter(Boolean)
 return {text:parts.join(platformKey==='linkedin'?'\n\n':platformKey==='facebook'?'\n\n':'\n'),hashtags:core.hashtags.slice(0,platformKey==='linkedin'?5:platformKey==='facebook'?3:12)}
}
export const placementKey=(f:DocumentFormat)=>f.platformKey+'/'+f.formatKey+'/'+f.width+'x'+f.height
export function destinationFormats():FormatOption[]{
 return allFormatOptions().filter(f=>{const p=findPlacement(f.platformKey,f.formatKey);return !!p&&p.mediaTypes.includes('image')&&p.kind!=='reel'&&p.kind!=='video'&&p.kind!=='carousel'})
}
export function destinationLabel(f:DocumentFormat):string{
 const row=allFormatOptions().find(o=>sameFormat(o,f))
 return row?row.platformLabel+' · '+(row.label==='Reel / Story'?'Story (image)':row.label):f.platformKey+' · '+f.formatKey
}
export function suggestedName(doc:PostDocument):string{
 const b=workflowOf(doc).brief,hero=doc.pages.flatMap(p=>visibleElements(p.elements)).find(e=>e.role==='primary_headline')
 const topic=b.keyMessage||(hero?contentOf(hero):'')||b.title
 const title=[doc.context.brand?.clientName,topic].filter(v=>v&&!/^untitled/i.test(v)).join(' – ').trim()
 return (title||'Creative post').slice(0,80)
}
export function independentCopy(doc:PostDocument,name:string,id=defaultId('car')):PostDocument{
 const {finalisation:_approval,strategyLink:_link,approvedBrief:_brief,...workflow}=doc.context.workflow??{}
 const {platformVersions:_versions,...context}=doc.context as PostDocument['context']&{platformVersions?:unknown}
 return {...structuredClone(doc),id,title:name.trim().slice(0,80),revision:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),variants:undefined,context:{...structuredClone(context),workflow:{...structuredClone(workflow),brief:{...workflowOf(doc).brief,title:name.trim().slice(0,80)}}}}
}

export type QualityFinding={id:string;category:'ready'|'recommendation'|'attention';message:string;verified:boolean;blocking?:boolean;instruction?:string}
const finding=(id:string,category:QualityFinding['category'],message:string,verified=false,blocking=false,instruction?:string):QualityFinding=>({id,category,message,verified,blocking,instruction})
function imageSourceFinding(source:ImageSource,name:string,id:string):QualityFinding|undefined{
 if(source.kind==='asset'&&source.url||source.kind==='qr')return
 return finding(id,'attention',name+': no renderable source is assigned. Replace it or remove the unused layer.',true,true,'Replace the photograph')
}
export function assessNativeQuality(doc:PostDocument,tokens?:BrandTokens,kit?:BrandKit|null):QualityFinding[]{
 const result:QualityFinding[]=[]
 const valid=validatePostDocument(doc)
 if(!valid.ok)return [finding('invalid','attention','The native document is invalid: '+valid.errors.slice(0,4).join('; '),true,true)]
 if(doc.pages.length!==1)result.push(finding('pages','attention','Finalisation supports a single static post. Open the appropriate creator for multi-page content.',true,true))
 if(!Number.isInteger(doc.format.width)||!Number.isInteger(doc.format.height)||doc.format.width>8192||doc.format.height>8192)result.push(finding('dimensions','attention','Unsupported export dimensions; choose a valid image canvas.',true,true))
 for(const page of doc.pages){
  const elements=visibleElements(page.elements)
  for(const m of compositionQuality(page,doc.format,tokens))result.push(finding('composition-'+page.id+'-'+m,/overflow|overlap|weak contrast|small at typical/.test(m)?'attention':'recommendation',m,false,false,/contrast|readability|small/.test(m)?'Improve the overall readability':'Improve this design'))
  const b=compositionBounds(page,doc.format,undefined,tokens)
  if(b&&(b.left<-.5||b.top<-.5||b.right>doc.format.width+.5||b.bottom>doc.format.height+.5))result.push(finding('bounds-'+page.id,'attention','Painted artwork may extend outside the canvas. Intentional full-bleed effects may be acceptable.',false,false,'Improve this design'))
  if(page.background.kind==='image'){const issue=imageSourceFinding(page.background.source,'Background photograph','bg-'+page.id);if(issue)result.push(issue)}
  const fonts=new Set<string>(),allText:string[]=[]
  for(const e of elements){
   if(e.type==='image'){const issue=imageSourceFinding(e.source,e.name,e.id);if(issue)result.push(issue)}
   const t=e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined
   if(t){
    const value=contentOf(e);allText.push(value)
    fonts.add(resolveFont(t.fontFamily,tokens).split(',')[0].trim().replace(/^['"]|['"]$/g,''))
    if(/\b(?:PLACEHOLDER|YOUR HEADLINE|ADD YOUR (?:TEXT|PHOTO)|LOREM IPSUM|INSERT TEXT)\b/i.test(value))result.push(finding('placeholder-'+e.id,'attention',e.name+': contains apparent placeholder text.',false))
    if(/\b(\p{L}{3,})\s+\1\b/iu.test(value))result.push(finding('repetition-'+e.id,'recommendation',e.name+': possible repeated word. Check spelling and grammar.',false))
    if(e.type==='text'&&e.dynamic)result.push(finding('dynamic-'+e.id,'attention',e.name+': dynamic text can change after approval. Replace with static text to export an exact approved revision.',true,true))
   }
  }
  if(fonts.size>3)result.push(finding('font-combinations','recommendation','More than three font families are visible. Review typographic consistency.',true))
  const words=allText.join(' ').trim().split(/\s+/).filter(Boolean).length
  if(words>65)result.push(finding('density','recommendation','The artwork contains '+words+' words. Review mobile reading density.',true))
  if(!elements.some(e=>e.role==='primary_headline'&&contentOf(e).trim()))result.push(finding('headline','recommendation','No semantic primary headline was identified. Review visual hierarchy.',false))
  if(page.background.kind==='image'||elements.some(e=>e.type==='image'))result.push(finding('photo-review','recommendation','Review photograph focal points, masks and subject visibility in Live Preview.',false))
  if(kit&&!elements.some(e=>e.role==='brand_logo'))result.push(finding('brand-logo','recommendation','No visible branded logo layer was identified. Check whether this is intentional.',false))
  const roleName=kit?.kit.brand_names[0]?.text
  if(roleName&&!allText.join(' ').toLowerCase().includes(roleName.toLowerCase())&&!elements.some(e=>e.role==='brand_logo'))result.push(finding('brand-name','recommendation','Check business-name visibility and the selected Brand Kit.',false))
  if(/\b(?:guarantee[ds]?|certified|award-winning|\d+\s*%|\d+\s+years|best in)\b/i.test(allText.join(' ')))result.push(finding('claims','recommendation','Potential marketing claim detected. Confirm accuracy and supporting evidence yourself.',false))
 }
 for(const i of contrastIssues(doc,tokens)){
  if(i.ratio!==null)result.push(finding('contrast-'+i.id,'attention',i.name+': sampled contrast '+i.ratio.toFixed(1)+':1 · target '+i.minimum+':1. Review layered artwork visually.',false,false,'Improve the overall readability'))
 }
 for(const c of reviewChecks(doc).filter(c=>c.status==='warn'&&['message','cta','placeholder','size'].includes(c.id)))result.push(finding('brief-'+c.id,'recommendation',c.label+(c.detail?' — '+c.detail:''),false))
 if(kit)result.push(finding('brand-variation','recommendation','Compare the approved creative colours, fonts and brand identity with the current Brand Kit. Intentional creative variations are allowed.'))
 result.push(finding('proofread','recommendation','Review spelling, grammar, factual claims and communication purpose. No factual or linguistic verification service is used.'))
 if(!result.some(r=>r.category==='attention'))result.unshift(finding('valid','ready','Native document and canvas checks passed.',true))
 return [...new Map(result.map(r=>[r.id,r])).values()]
}
export interface QualityResult{findings:QualityFinding[];images:Map<string,DrawableImage>}
/** Load the same authorized URLs and fonts the export renderer uses. A failed
 * image must never silently turn into a blank "successful" delivery. */
export async function assessQuality(doc:PostDocument,backend:RasterBackend,resolveUrl:(u:string)=>string,tokens?:BrandTokens,kit?:BrandKit|null,visual=true):Promise<QualityResult>{
 const findings=assessNativeQuality(doc,tokens,kit),images=new Map<string,DrawableImage>()
 if(findings.some(f=>f.id==='invalid'||f.id==='pages'||f.id==='dimensions'))return {findings,images}
 try{await ensureCreativeFonts(doc.pages,tokens)}
 catch(e){findings.push(finding('fonts','attention',e instanceof Error?e.message:'Required font loading failed.',true,true))}
 if(typeof document!=='undefined'){
  const installed=new Set([...CREATIVE_FONTS.map(f=>f.name),'Inter','Montserrat','Arial','Georgia','Times New Roman','sans-serif','serif','monospace','system-ui',...(kit?.kit.fonts.map(f=>f.family)??[])])
  const used=new Set(doc.pages.flatMap(p=>visibleElements(p.elements).flatMap(e=>{const t=e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined;return t?[resolveFont(t.fontFamily,tokens).split(',')[0].trim().replace(/^['"]|['"]$/g,'')]:[]})))
  for(const family of used)if(!installed.has(family))findings.push(finding('font-'+family,'recommendation','Availability of '+family+' is not confirmed; inspect the rendered typeface.',false))
 }
 const urls=[...new Set(doc.pages.flatMap((_,i)=>collectImageUrls(doc,i)))]
 let failures=0
 await Promise.all(urls.map(async url=>{
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const image=await Promise.race([backend.loadImage(resolveUrl(url)),new Promise<null>(r=>{timer=setTimeout(()=>r(null),12000)})])
   if(!image||!image.width||!image.height){failures++;return}
   images.set(resolveUrl(url),image)
  }catch{failures++}finally{if(timer)clearTimeout(timer)}
 }))
 if(failures)findings.push(finding('asset-load','attention',failures+' required image or texture asset(s) could not be loaded. Check the assets or retry.',true,true))
 else findings.push(finding('assets-ready','ready','All '+urls.length+' referenced image/texture URL(s) loaded successfully.',true))
 for(const p of doc.pages)for(const e of visibleElements(p.elements)){
  if(e.type!=='image'||e.source.kind!=='asset'||!e.source.url)continue
  const image=images.get(resolveUrl(e.source.url))
  if(image&&typeof e.height==='number'&&(image.width<e.width*doc.format.width*.75||image.height<e.height*doc.format.height*.75))findings.push(finding('resolution-'+e.id,'recommendation',e.name+': source image may be too small for its target frame. Inspect sharpness.',false))
 }
 if(visual&&!failures&&typeof document!=='undefined'){
  try{
   const r=await visualContrast(doc,false,tokens)
   r.notes.forEach((m,i)=>findings.push(finding('photo-contrast-'+i,/need attention|could not/.test(m)?'attention':'recommendation',m,false,false,'Improve the overall readability')))
  }catch{findings.push(finding('photo-contrast-unavailable','recommendation','Photographic contrast could not be assessed; inspect the preview.'))}
 }
 return {findings,images}
}

/** Use existing proportional composition alternatives where they genuinely improve
 * constraints, retaining the approved art, sources, masks and normal hierarchy.
 * Otherwise return the native proportional fit and disclose the limitation. */
export function adaptApprovedMaster(master:PostDocument,format:DocumentFormat,tokens?:BrandTokens):{document:PostDocument;method:string}{
 const fit=structuredClone(sameFormat(master.format,format)?master:fitPlatformDocument(master,format,tokens))
 if(sameFormat(master.format,format))return {document:fit,method:'Original artwork — no transformation needed.'}
 if(master.format.width*format.height===master.format.height*format.width)return {document:fit,method:'Proportional native fit (same aspect ratio).'}
 let changed=false
 fit.pages=fit.pages.map(page=>{
  const originalIssues=compositionQuality(page,format,tokens)
  const weights=(p:typeof page)=>compositionQuality(p,format,tokens).reduce((n,m)=>n+(/overflow|overlap|outside recommended/.test(m)?3:/small/.test(m)?2:1),0)
  const cost=weights(page)
  const eligible=proportionalCompositionAlternatives(page,format,[],tokens).flatMap(a=>{
   if(JSON.stringify(a.page.background)!==JSON.stringify(page.background)||a.page.elements.length!==page.elements.length)return []
   // Reuse only native geometry recommendations, never a substituted image
   // crop or style. Preserve photo-frame aspect and leave paired CTA and
   // decorative elements intact. Assess the resulting geometry again.
   const elements=page.elements.map(e=>{
    const n=a.page.elements.find(x=>x.id===e.id)
    if(!n||e.type!==n.type||e.locked||e.dimensionsLocked)return e
    if(e.type==='image'&&n.type==='image'&&e.role!=='brand_logo'&&typeof e.height==='number'&&typeof n.height==='number'){
     const scale=Math.min(n.width/e.width,n.height/e.height)
     if(!Number.isFinite(scale)||scale<=0)return e
     const width=e.width*scale,height=e.height*scale
     return {...e,x:n.x+(n.width-width)/2,y:n.y+(n.height-height)/2,width,height}
    }
    if(e.type==='text'&&n.type==='text'&&['primary_headline','secondary_headline','body_text','supporting_text'].includes(e.role)){
     // Associated shape backgrounds, lines or paired text may be intentional:
     // only move unpaired text when the existing engine can validate spacing.
     const intersects=page.elements.some(other=>other.id!==e.id&&other.visible&&other.type==='shape'&&other.x<e.x+e.width&&other.x+other.width>e.x&&typeof other.height==='number'&&other.y<e.y+(typeof e.height==='number'?e.height:.08)&&other.y+other.height>e.y)
     if(!intersects)return {...e,x:n.x,y:n.y,width:n.width,height:n.height,style:{...e.style,fontSize:n.style.fontSize}}
    }
    return e
   })
   const proposed={...page,elements}
   const bounds=compositionBounds(proposed,format,undefined,tokens)
   const newIssues=compositionQuality(proposed,format,tokens)
   if(bounds&&(bounds.left<-.5||bounds.top<-.5||bounds.right>format.width+.5||bounds.bottom>format.height+.5))return []
   if(newIssues.some(m=>/overflow|overlap|outside recommended/.test(m)&&!originalIssues.includes(m)))return []
   if(!validatePostDocument({...fit,pages:[proposed]}).ok||weights(proposed)>=cost)return []
   return [{page:proposed,score:a.score}]
  }).sort((a,b)=>weights(a.page)-weights(b.page)||a.score-b.score)
  if(eligible.length&&originalIssues.length){changed=true;return eligible[0].page}
  return page
 })
 return {document:fit,method:changed?'Native proportional recomposition improved measured layout findings; review the result.':'Conservative native proportional fit; no safe improved recomposition was found. Inspect margins and edit if needed.'}
}
export function outputName(title:string,format:DocumentFormat,kind:ImageKind):string{
 return slug(title)+'-'+format.platformKey+'-'+format.formatKey+'-'+format.width+'x'+format.height+'.'+(kind==='jpeg'?'jpg':'png')
}
export async function renderApprovedOutput(doc:PostDocument,approval:Approval,kind:ImageKind,backend:RasterBackend,resolveUrl:(u:string)=>string,tokens?:BrandTokens,kit?:BrandKit|null):Promise<ExportFile>{
 if(!isApproved(approval,doc,await digest(artworkKey(doc,tokens))))throw Error('Artwork approval is no longer current.')
 const review=await assessQuality(doc,backend,resolveUrl,tokens,kit,false)
 const blockers=review.findings.filter(f=>f.blocking)
 if(blockers.length)throw Error(blockers.map(f=>f.message).join(' '))
 // Reuse the assets verified by preflight; renderer must not silently substitute
 // a blank image due to a second network request.
 const cached={...backend,loadImage:async(u:string)=>review.images.get(u)??null}
 const file=await exportSlide(doc,0,kind,cached,{tokens,resolveUrl,quality:.94})
 if(!file.bytes.length)throw Error('Image export produced no data.')
 return {...file,name:outputName(doc.title,doc.format,kind)}
}
export function bundleOutputs(title:string,files:ExportFile[]):ExportFile{
 if(!files.length)throw Error('No outputs selected.')
 return {name:slug(title)+'-approved-platforms.zip',mime:'application/zip',bytes:buildZip(files.map(f=>({name:f.name,data:f.bytes})))}
}

export interface CalendarFinalisation{masterId:string;artwork:Approval;caption?:ApprovedCaption;destinations:{format:DocumentFormat;approval:Approval;caption?:ApprovedCaption;filename?:string}[];reviewedAt:string}
export function calendarLink(doc:PostDocument):string|undefined{
 const link=doc.context.workflow?.strategyLink as {entryId?:unknown}|undefined
 return typeof link?.entryId==='string'?link.entryId:undefined
}
export function linkFinalisedCalendar(data:StrategyData,doc:PostDocument,meta:CalendarFinalisation,request:{entryId?:string;newId?:string;newVersion?:number;date?:string;time?:string;timezone?:string;platform?:string}):{data:StrategyData;entry:Entry}{
 const linked=data.entries.filter(e=>e.projectId===doc.id||e.id===calendarLink(doc))
 if(linked.length>1)throw Error('More than one topic is linked to this project. Resolve the existing links before finalisation.')
 if(linked.length&&request.entryId&&request.entryId!==linked[0].id)throw Error('This master already belongs to another calendar topic.')
 if(linked.length&&request.newId)throw Error('This master already has a calendar topic. Update the existing topic instead.')
 const existing=linked[0]??data.entries.find(e=>e.id===request.entryId)
 if(calendarLink(doc)&&!existing)throw Error('The original calendar topic is missing. Restore it before creating another.')
 if(existing){
  if(existing.projectId&&existing.projectId!==doc.id)throw Error('The selected topic already has another project.')
  if(existing.format!=='Post'||!existing.approved||!data.calendarVersions.includes(existing.version))throw Error('Select an approved Post topic in an active calendar.')
  if(existing.status==='published')throw Error('This topic is already published. Its historical delivery record has not been changed.')
  const version=data.versions.find(v=>v.version===existing.version)
  if(version?.brandKitId&&String(version.brandKitId)!==doc.context.brand?.brandKitId)throw Error('The calendar topic belongs to a different Brand Kit.')
  const entry:Entry={...existing,projectId:doc.id,status:'reviewed',finalisation:meta}
  return {entry,data:{...data,entries:data.entries.map(e=>e.id===entry.id?entry:e)}}
 }
 const v=data.versions.find(v=>v.version===request.newVersion)
 if(!v||!data.calendarVersions.includes(v.version)||!request.newId||!request.date||!/^\d{4}-\d{2}-\d{2}$/.test(request.date)||request.date<dateKey()||!request.time||!/^([01]\d|2[0-3]):[0-5]\d$/.test(request.time)||!request.timezone||!request.platform)throw Error('Choose an active strategy calendar and a valid future publication date and time.')
 if(v.brandKitId&&String(v.brandKitId)!==doc.context.brand?.brandKitId)throw Error('The active calendar belongs to another Brand Kit.')
 if(data.entries.some(e=>e.id===request.newId||e.projectId===doc.id))throw Error('A calendar topic already exists for this post.')
 const brief=workflowOf(doc).brief,month=v.months.find(m=>m.month===1)?.month??1
 const entry:Entry={id:request.newId,version:v.version,month,title:doc.title,objective:brief.goal||v.decisions.objective,audience:brief.audience||v.decisions.audience,message:brief.keyMessage||meta.caption?.caption.text||doc.title,visual:'Approved master artwork',cta:brief.cta,platform:request.platform,format:'Post',approved:true,projectId:doc.id,createDate:dateKey(),publishDate:request.date,publicationTime:request.time,publicationTimezone:request.timezone,status:'reviewed',finalisation:meta}
 return {entry,data:{...data,entries:[...data.entries,entry]}}
}
