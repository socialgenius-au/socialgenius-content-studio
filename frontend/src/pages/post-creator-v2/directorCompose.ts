import { resolveColor, resolveFont, validatePostDocument, type PostDocument, type PostElement, type ImageSource } from '../../lib/postDocument'
import { carouselFromTemplate } from '../../lib/carousel/templates'
import { compositionQuality, compositionTextHeight } from '../../lib/carousel/composition'
import { kitTokens } from '../../lib/carousel/brandKit'
import { themeById } from '../../lib/carousel/layouts'
import { emptyBrief, emptyInsights, postTitle, withWorkflow } from './workflow'
import { choiceSource, resolvedSample, type CreativeResource } from './creativeMix'
import { visualContrast } from './directorContrast'
import type { DirectorSession } from './directorSession'
import type { PickedImage } from '../carousel-creator/components/ImagePicker'

export interface DirectorContent {headline:string;secondary:string;body:string;cta:string;caption:string;brand:string;instructions:string}
export function inheritedContent(session:DirectorSession):DirectorContent{
 const c=session.context,b=c.brief,k=c.kit
 return {headline:b?.keyMessage||b?.title||'',secondary:'',body:b?.product||'',cta:b?.cta||'',caption:'',brand:c.brandName||k?.kit.brand_names[0]?.text||k?.name||'',instructions:b?.instructions||c.instructions||''}
}
/** Ground suggestions in customer-approved words; no invented proof, offers or professional credentials. */
export function suggestContent(session:DirectorSession,current:DirectorContent):DirectorContent{
 const c=session.context,identity=c.kit?.kit.identity
 const headline=current.headline.trim()||c.brief?.keyMessage||identity?.tagline||c.brief?.title||''
 const body=current.body.trim()||c.brief?.product||identity?.promise||''
 const cta=current.cta.trim()||c.brief?.cta||(session.selectedPurpose==='education'?'Learn more':session.selectedPurpose==='call_to_action'?'Get in touch':'Find out more')
 return {...current,headline,body,cta,caption:current.caption||[headline,body,cta].filter(Boolean).join('\n\n')}
}
export async function composeDirectorPost(session:DirectorSession,resources:CreativeResource[],content:DirectorContent,photos:PickedImage[],useSourcePhotos:boolean):Promise<{document:PostDocument;notes:string[]}>{
 const resolved=resolvedSample(session.creativeChoices,resources,session.context,session.contrastApproved)
 const source=choiceSource(resources,session.creativeChoices.layout)
 if(!resolved||!source)throw Error('Choose accessible native creative resources first.')
 if(!content.headline.trim())throw Error('Enter the message or headline for your post.')
 const context=session.context,kit=context.kit
 const brief={...emptyBrief(),...context.brief,title:content.headline.slice(0,80),keyMessage:content.headline,product:content.body,cta:content.cta,instructions:content.instructions,brandKitId:kit?.id??null,audience:context.brief?.audience||context.audience||'',goal:context.brief?.goal||context.objective||emptyBrief().goal}
 let document=carouselFromTemplate({id:source.ref.libraryTemplateId,name:source.name,description:'',kind:'layout',slideCount:1,platformKey:source.document.format.platformKey,formatKey:source.document.format.formatKey,brandKitId:null,updatedAt:source.document.updatedAt,document:resolved.document},postTitle(brief))
 const page=document.pages[0],notes=[...resolved.notes],tokens=kit?kitTokens(kit.kit,themeById(brief.themeId)):undefined
 const used=new Set<string>();let photoIndex=0,changedPhoto=false
 const nextPhoto=(original:ImageSource):ImageSource=>{
  const photo=photos[photoIndex++]
  if(photo){changedPhoto=true;return {kind:'asset',assetId:photo.assetId,url:photo.url}}
  if(useSourcePhotos&&original.kind==='asset')return original
  changedPhoto=true;notes.push('A photograph is missing. Select a replacement in the editor.')
  return {kind:'placeholder',label:'Add your photograph'}
 }
 if(page.background.kind==='image'){
  const old=page.background.source,replacement=nextPhoto(old)
  page.background={...page.background,source:replacement,...(replacement!==old?{focal:{x:.5,y:.5},adjust:undefined}:{})}
 }
 const take=(key:keyof DirectorContent)=>{if(used.has(key))return '';const value=content[key].trim();if(value)used.add(key);return value}
 // Prefer the actual body role over decorative secondary headings.
 const flatten=(elements:PostElement[]):PostElement[]=>elements.flatMap(e=>e.type==='group'?flatten(e.children):[e])
 const all=flatten(page.elements)
 const hasBody=all.some(e=>e.visible&&e.role==='body_text'&&(e.type==='text'||e.type==='shape'&&e.text))
 const hasSupporting=all.some(e=>e.visible&&e.role==='supporting_text'&&(e.type==='text'||e.type==='shape'&&e.text))
 const walk=(elements:PostElement[])=>elements.forEach(e=>{
  if(e.type==='group'){e.link=undefined;walk(e.children);return}
  e.link=undefined
  if(e.type==='image'){
   if(e.role==='brand_logo'){
    const logo=kit?.kit.logos[0]
    if(logo){e.source={kind:'asset',assetId:logo.asset_id,url:logo.url};e.fit='contain';e.focal={x:.5,y:.5};e.crop=undefined;e.trim=undefined;e.zoom=undefined;e.alt=content.brand}
    else e.visible=false
   }else if(e.visible){const old=e.source;e.source=nextPhoto(old);if(old!==e.source){e.focal={x:.5,y:.5};e.trim=undefined;e.crop=undefined;e.zoom=undefined;e.adjust=undefined;e.alt=photos[photoIndex-1]?.name||'Photograph placeholder'}}
   return
  }
  if(e.type!=='text'&&!(e.type==='shape'&&e.text))return
  const t=e.type==='text'?e:e.text!
  if(session.creativeChoices.fonts?.mode==='manual')t.style.fontFamily=resolveFont(t.style.fontFamily)
  if(session.creativeChoices.fontColors?.mode==='manual')t.style.color=resolveColor(t.style.color)
  let value=''
  if(e.role==='primary_headline')value=take('headline')
  else if(e.role==='secondary_headline')value=take('secondary')||(!hasBody&&!hasSupporting?take('body'):'')
  else if(e.role==='body_text'||e.role==='supporting_text'&&!hasBody)value=take('body')
  else if(e.role==='primary_cta'||e.role==='secondary_cta')value=take('cta')
  else if(e.role==='brand_logo'||/brand (text|footer|name)|wordmark/i.test(e.name))value=take('brand')
  // Sample headings, factual claims, captions, numbering and contact details must not survive.
  t.content=value
  if(e.type==='text'){e.originalContent=undefined;e.action=undefined;e.dynamic=undefined;if(!value)e.visible=false}
  else if(!value)e.text=undefined
  if(value&&e.type==='text'&&!e.locked&&typeof e.height==='number'&&!e.dimensionsLocked){
   const required=compositionTextHeight(e,e.width,document.format,tokens)
   // Preserve layout and readable font sizes. Expand only into currently available space.
   const bottom=e.y+e.height
   const nextY=page.elements.filter(a=>a!==e&&a.visible&&a.y>=bottom&&a.x<e.x+e.width&&a.x+a.width>e.x).reduce((y,a)=>Math.min(y,a.y),1)
   if(required>e.height&&required<=nextY-e.y-.01)e.height=required
  }
 })
 walk(page.elements)
 if(content.cta.trim()&&!used.has('cta')){
  // A CTA can occupy an unused native footer or subheading slot; retain its geometry and style.
  const candidates=page.elements.filter(e=>e.type==='text'&&!e.visible&&!e.locked&&e.role!=='brand_logo'&&(/footer/i.test(e.name)||e.role==='secondary_headline'))
  for(const slot of candidates){
   if(slot.type!=='text')continue
   const proposed={...slot,visible:true,role:'primary_cta' as const,content:content.cta.trim(),name:'Call to action'}
   const height=compositionTextHeight(proposed,proposed.width,document.format,tokens)
   if(typeof slot.height==='number'&&height>slot.height+.005)continue
   const h=typeof slot.height==='number'?slot.height:height
   if(slot.y+h>1)continue
   const clash=page.elements.some(e=>e!==slot&&e.visible&&e.type==='text'&&e.x<slot.x+slot.width&&e.x+e.width>slot.x&&e.y<slot.y+h&&e.y+(typeof e.height==='number'?e.height:compositionTextHeight(e,e.width,document.format,tokens))>slot.y)
   if(clash)continue
   Object.assign(slot,proposed);used.add('cta');notes.push('Used an unused native text slot for the supplied CTA.');break
  }
 }
 if(changedPhoto){page.subjectMask=undefined;page.subjectLayers=undefined;for(const e of all)if(e.type==='text'&&e.composition?.depthReveal)e.composition.depthReveal=undefined}
 for(const key of ['headline','secondary','body','cta','brand'] as const)if(content[key].trim()&&!used.has(key))notes.push('No matching '+key+' text slot was available; the content is retained in the brief or caption for editing.')
 document=withWorkflow({...document,context:{brand:{brandKitId:kit?String(kit.id):undefined,clientName:content.brand||undefined},message:{socialCaption:content.caption||undefined}}},{brief,insights:emptyInsights(),references:photos.map(p=>({id:String(p.assetId),assetId:p.assetId,url:p.url,name:p.name,note:''}))})
 document.context.workflow={...document.context.workflow,creativeDirector:{styles:session.selectedStyles,purpose:session.selectedPurpose,choices:session.creativeChoices,content},...(context.calendar?{strategyLink:context.calendar}:{})}
 if(context.calendar)document.id=context.calendar.projectId
 const review=await visualContrast(document,session.creativeChoices.fontColors?.mode==='ai'||!!session.contrastApproved,tokens)
 document=review.document;notes.push(...review.notes,...compositionQuality(document.pages[0],document.format,tokens))
 if(!validatePostDocument(document).ok)throw Error('The native composition is invalid; please change the creative combination.')
 return {document,notes:[...new Set(notes)]}
}
