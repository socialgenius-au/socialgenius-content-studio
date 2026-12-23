import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from '../../lib/carousel/document'
import {makeImage,makeText} from '../../lib/carousel/ops'
import {emptyKit} from '../../lib/carousel/brandKit'
import {validatePostDocument} from '../../lib/postDocument'
import {emptyDirectorSession,finishDirectorSession} from './directorSession'
import {emptyCreativeChoices,extractCreativeResource,resolveCombination,selectCreativeChoice,resolvedSample,completeCombination} from './creativeMix'
import {contrastIssues} from './directorContrast'
import {composeDirectorPost,inheritedContent,suggestContent} from './directorCompose'
function resource(id:number,background:string,color:string,font='Georgia'){
 const d=createCarouselDocument({layouts:['cover']})
 d.pages[0].background={kind:'solid',color:background}
 d.pages[0].elements=[
  makeText(d.format,{name:'Headline',role:'primary_headline',content:'Fictional sample headline',x:.1,y:.1,width:.8,height:.14,style:{fontFamily:font,fontWeight:700,fontSize:.07,lineHeight:1.1,align:'left',color}}),
  makeText(d.format,{name:'Body',role:'body_text',content:'Sample credentials',x:.1,y:.28,width:.8,height:.15,style:{fontFamily:font,fontWeight:400,fontSize:.04,lineHeight:1.1,align:'left',color}}),
  makeImage({name:'Photo',role:'hero_image',mask:'circle',source:{kind:'asset',assetId:1,url:'/sample.jpg'},x:.2,y:.5,width:.4,height:.35}),
  makeImage({name:'Sample logo',role:'brand_logo',lockAspect:true,source:{kind:'asset',assetId:2,url:'/samplelogo.jpg'},x:.8,y:.02,width:.1,height:.05}),
 ]
 return extractCreativeResource({libraryTemplateId:id,collectionId:'fixture',collectionVersion:1,templateId:String(id)},'Design '+id,d)
}
const sources=[resource(1,'#193128','#fdf6e5'),resource(2,'#fdf6e5','#cdb783'),resource(3,'#fdf6e5','#193128','Inter')]
const context={kit:null}
describe('AICD-04 corrections and AICD-05',()=>{
 it('resolves zero through four manual choices while retaining explicit source references',()=>{
  const categories=['layout','fonts','background','fontColors'] as const
  for(let count=0;count<=4;count++){
   let c=emptyCreativeChoices()
   categories.slice(0,count).forEach((cat,i)=>{c=selectCreativeChoice(c,cat,sources[i%3])})
   const resolved=resolveCombination(c,sources,context)
   expect(completeCombination(resolved,sources)).toBe(true)
   categories.slice(0,count).forEach(cat=>expect(resolved[cat]).toEqual(c[cat]))
   categories.slice(count).forEach(cat=>expect(resolved[cat]?.mode).toBe('ai'))
  }
 })
 it('preserves manual fonts and background and chooses compatible delegated colours',()=>{
  const c=selectCreativeChoice(selectCreativeChoice(emptyCreativeChoices(),'fonts',sources[0]),'background',sources[1])
  const resolved=resolveCombination(c,sources,context)
  expect(resolved.fonts).toEqual(c.fonts);expect(resolved.background).toEqual(c.background)
  expect(contrastIssues(resolvedSample(resolved,sources,context)!.document).filter(i=>i.ratio!==null)).toEqual([])
  expect(finishDirectorSession({...emptyDirectorSession(),stage:'mix',creativeChoices:c,shortlistedDesignRefs:sources.map(s=>s.ref)},sources).stage).toBe('complete')
 })
 it('does not change manually selected pale colours until approved',()=>{
  let c=emptyCreativeChoices()
  for(const cat of ['layout','fonts','background','fontColors'] as const)c=selectCreativeChoice(c,cat,sources[1])
  expect(contrastIssues(resolvedSample(c,sources,context)!.document).filter(i=>i.ratio!==null).length).toBeGreaterThan(0)
  expect(contrastIssues(resolvedSample(c,sources,context,true)!.document).filter(i=>i.ratio!==null)).toEqual([])
 })
 it('creates an editable copy from approved content, actual photos and Brand Kit logo without touching library sources',async()=>{
  const kit={id:9,name:'My Business',kit:{...emptyKit(),identity:{promise:'Your approved promise'},logos:[{id:'logo',label:'Logo',asset_id:12,url:'/logo.png'}]}}
  const session={...emptyDirectorSession({kit}),creativeChoices:resolveCombination(emptyCreativeChoices(),sources,{kit})}
  const content=suggestContent(session,{...inheritedContent(session),headline:'Our real message'})
  const original=JSON.stringify(sources)
  const result=await composeDirectorPost(session,sources,content,[{assetId:42,url:'/owned.png',name:'Own photograph'}],false)
  expect(validatePostDocument(result.document).ok).toBe(true)
  expect(sources.some(s=>s.document.id===result.document.id)).toBe(false)
  const elements=result.document.pages[0].elements
  expect(elements.find(e=>e.role==='primary_headline')).toMatchObject({type:'text',content:'Our real message'})
  expect(elements.find(e=>e.role==='body_text')).toMatchObject({content:'Your approved promise'})
  expect(elements.find(e=>e.role==='hero_image')).toMatchObject({type:'image',source:{assetId:42},mask:'circle'})
  expect(elements.find(e=>e.role==='brand_logo')).toMatchObject({source:{assetId:12}})
  expect(result.document.context.brand?.brandKitId).toBe('9')
  expect(JSON.stringify(sources)).toBe(original)
 })
 it('uses placeholders rather than unapproved template photos and hides sample logos',async()=>{
  const session={...emptyDirectorSession(),creativeChoices:resolveCombination(emptyCreativeChoices(),sources,context)}
  const {document}=await composeDirectorPost(session,sources,{...inheritedContent(session),headline:'Actual content'},[],false)
  expect(document.pages[0].elements.find(e=>e.role==='hero_image')).toMatchObject({source:{kind:'placeholder'}})
  expect(document.pages[0].elements.find(e=>e.role==='brand_logo')).toMatchObject({visible:false})
 })
})
