import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from '../../lib/carousel/document'
import {makeText,makeImage,makeShape,updateElement} from '../../lib/carousel/ops'
import {validatePostDocument} from '../../lib/postDocument'
import {editorReducer,initialState} from '../carousel-creator/editorState'
import {proposeRefinement} from './directorRefinement'
import {contrastIssues} from './directorContrast'
function fixture(){
 const doc=createCarouselDocument({layouts:['cover']})
 doc.pages[0].background={kind:'solid',color:'#F9F0E1'}
 const text=(id:string,role:'primary_headline'|'body_text'|'primary_cta',y:number,colour='#222222')=>makeText(doc.format,{id,name:id,role,content:'Short '+id,x:.1,y,width:.6,height:.12,style:{fontFamily:'Georgia',fontSize:.037,fontWeight:400,lineHeight:1.1,align:'left',color:colour}})
 doc.pages[0].elements=[text('headline','primary_headline',.08),text('body','body_text',.23,'#eee4ce'),makeImage({id:'photo',name:'Photograph',role:'hero_image',x:.1,y:.45,width:.5,height:.3,source:{kind:'asset',url:'/photo.png'},mask:'circle'}),text('cta','primary_cta',.8),makeShape({id:'locked',name:'Locked decoration',locked:true,x:.9,y:.8,width:.05,height:.1})]
 return doc
}
describe('AICD-06 local native conversational operations',()=>{
 it('headline size changes only headline typography; preview and rejection do not mutate original',async()=>{
  const doc=fixture(),p=doc.pages[0],before=JSON.stringify(doc)
  const proposal=await proposeRefinement(doc,p.id,[],'Make the headline bigger')
  expect(proposal.document.pages[0].elements[0]).toMatchObject({style:{fontFamily:'Georgia',color:'#222222',fontSize:.037*1.15}})
  expect(proposal.document.pages[0].elements.slice(1)).toEqual(p.elements.slice(1))
  expect(proposal.document.pages[0].background).toEqual(p.background)
  expect(JSON.stringify(doc)).toBe(before)
  expect(validatePostDocument(proposal.document).ok).toBe(true)
 })
 it('supports colour, compound conversational context, upward photo movement, and CTA prominence',async()=>{
  const doc=fixture(),p=doc.pages[0]
  const bigger=await proposeRefinement(doc,p.id,[],'Make the headline bigger')
  const softer=await proposeRefinement(bigger.document,p.id,[],'A little smaller and use dark green',bigger.lastTarget)
  expect(softer.document.pages[0].elements[0]).toMatchObject({style:{fontSize:.037*1.15*.94,color:'#174D38'}})
  expect(softer.document.pages[0].elements.slice(1)).toEqual(p.elements.slice(1))
  const move=await proposeRefinement(softer.document,p.id,[],'Move the photograph slightly upwards',softer.lastTarget)
  expect(move.document.pages[0].elements[2]).toMatchObject({y:.425,width:.5,height:.3,mask:'circle'})
  expect(move.document.pages[0].elements[0]).toEqual(softer.document.pages[0].elements[0])
  const cta=await proposeRefinement(move.document,p.id,[],'Make the CTA more prominent')
  expect(cta.document.pages[0].elements[3]).toMatchObject({style:{fontWeight:700}})
  expect(cta.document.pages[0].elements.slice(0,3)).toEqual(move.document.pages[0].elements.slice(0,3))
 })
 it('uses actual selection, requests clarification for ambiguous elements and refuses locked operations',async()=>{
  const doc=fixture(),p=doc.pages[0]
  const proposal=await proposeRefinement(doc,p.id,['photo'],'Make this bigger')
  expect(proposal.document.pages[0].elements[2]).toMatchObject({width:.575,height:.345})
  await expect(proposeRefinement(doc,p.id,['locked'],'Remove this shape')).rejects.toThrow(/locked/i)
  const duplicate=structuredClone(doc);duplicate.pages[0].elements.push({...p.elements[0],id:'second-headline'})
  await expect(proposeRefinement(duplicate,p.id,[],'Make the headline bigger')).rejects.toThrow(/Which element/)
 })
 it('improves inadequate solid-surface text contrast without changing other elements',async()=>{
  const doc=fixture(),p=doc.pages[0]
  expect(contrastIssues(doc).some(i=>i.id==='body'&&i.ratio!==null)).toBe(true)
  const result=await proposeRefinement(doc,p.id,[],'Improve the overall readability')
  expect(contrastIssues(result.document).filter(i=>i.ratio!==null)).toEqual([])
  expect(result.document.pages[0].elements.filter(e=>e.id!=='body')).toEqual(p.elements.filter(e=>e.id!=='body'))
 })
 it('reuses actual asset selection and existing editor undo/redo, including manual edits as current state',async()=>{
  const doc=fixture(),p=doc.pages[0]
  await expect(proposeRefinement(doc,p.id,[],'Replace the photograph')).rejects.toMatchObject({needsPhoto:true})
  const manual=updateElement(doc,p.id,'headline',{style:{color:'#244566'}})
  const proposal=await proposeRefinement(manual,p.id,[],'Replace the photograph',null,{photo:{assetId:77,url:'/owned.jpg',name:'Owned photo'}})
  expect(proposal.document.pages[0].elements[2]).toMatchObject({source:{assetId:77,url:'/owned.jpg'},mask:'circle'})
  expect(proposal.document.pages[0].elements[0]).toEqual(manual.pages[0].elements[0])
  const initial=initialState(manual,'default'),applied=editorReducer(initial,{type:'commitDoc',doc:proposal.document,selectIds:proposal.affected})
  expect(applied.past).toHaveLength(1)
  const undone=editorReducer(applied,{type:'undo'});expect(undone.doc).toEqual(manual)
  expect(editorReducer(undone,{type:'redo'}).doc).toEqual(proposal.document)
 })
})
