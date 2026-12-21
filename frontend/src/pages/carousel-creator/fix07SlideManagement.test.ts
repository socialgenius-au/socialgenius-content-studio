import { describe, expect, it } from 'vitest'
import { createCarouselDocument } from '../../lib/carousel/document'
import { makeText, makeImage, makeShape, type OpContext } from '../../lib/carousel/ops'
import { defaultAnimation } from '../../lib/carousel/animation'
import { validatePostDocument, type PostPage, type PostElement } from '../../lib/postDocument'
import { editorReducer, initialState, type EditorAction, type EditorState } from './editorState'

const context = (): OpContext => { let id = 0; return {newId:p=>p+'_'+(++id)} }
const run = (s:EditorState,c:OpContext,...actions:EditorAction[])=>actions.reduce((state,a)=>editorReducer(state,a,c),s)
const ids=(elements:PostElement[]):string[]=>elements.flatMap(e=>[e.id,...(e.type==='group'?ids(e.children):[])])
const fixture=(c:OpContext)=>{
 const doc=createCarouselDocument({layouts:['cover','title_body','cta']},c)
 const title=makeText(doc.format,{content:'Original headline',composition:{mode:'independent',readability:{kind:'soft',color:'#101010',opacity:.5,spread:1,feather:.4}}},c)
 const photo=makeImage({source:{kind:'asset',url:'/photo.jpg'},fit:'cover',opacity:.7},c)
 const shape=makeShape({opacity:.2},c)
 const group:PostElement={id:'group-example',type:'group',role:'other',name:'Group',x:.1,y:.1,width:.5,height:.3,opacity:1,rotation:0,visible:true,locked:false,children:[shape,photo]}
 const source:PostPage={...doc.pages[0],elements:[{...title,animations:[defaultAnimation('entrance','fade','fixture-animation')]},group],durationMs:4000,
  background:{kind:'gradient',angle:45,stops:[{offset:0,color:'#111111'},{offset:1,color:'#FFFFFF'}]},
  subjectLayers:[{id:'mask-layer',name:'Subject',sourceUrl:'/photo.jpg',sourceWidth:400,sourceHeight:400,points:[{x:.1,y:.1},{x:.3,y:.1},{x:.2,y:.4}],afterElementId:title.id,opacity:.3,feather:.2,blend:'normal',visible:true}]}
 return {...doc,pages:[source,...doc.pages.slice(1)],context:{...doc.context,brand:{brandKitId:'7',clientName:'Isolated brand'}}}
}
function stripIds(page:PostPage){
 const scrub=(el:PostElement):unknown=>el.type==='group'?{...el,id:'',children:el.children.map(scrub)}:{...el,id:''}
 return {...page,id:'',name:'',elements:page.elements.map(scrub),subjectLayers:page.subjectLayers?.map(layer=>({...layer,id:'',afterElementId:''}))}
}
describe('FIX-07 slide management',()=>{
 it('duplicates and repeatedly pastes independent full-design snapshots below the selected slide',()=>{
  const c=context(),doc=fixture(c),source=doc.pages[0],snapshot=structuredClone(source)
  let s=run(initialState(doc,'forest'),c,{type:'duplicateSlide',id:source.id})
  expect(s.activeSlideId).toBe(s.doc.pages[1].id)
  expect(stripIds(s.doc.pages[1])).toEqual(stripIds(source))
  s=run(s,c,{type:'selectSlide',id:s.doc.pages[s.doc.pages.length-1].id},{type:'pasteSlide',afterId:s.doc.pages[s.doc.pages.length-1].id,source:snapshot})
  const firstPaste=s.activeSlideId
  s=run(s,c,{type:'pasteSlide',afterId:firstPaste,source:snapshot})
  expect(s.activeSlideId).toBe(s.doc.pages[s.doc.pages.length-1].id)
  const last=s.doc.pages[s.doc.pages.length-1]
  expect(stripIds(last)).toEqual(stripIds(source))
  expect(last.subjectLayers![0].afterElementId).toBe(last.elements[0].id)
  const all=s.doc.pages.flatMap(p=>[p.id,...ids(p.elements),...(p.subjectLayers??[]).map(m=>m.id)])
  expect(new Set(all).size).toBe(all.length)
  expect(s.doc.context.brand).toEqual(doc.context.brand)
  expect(validatePostDocument(s.doc).ok).toBe(true)
  s=run(s,c,{type:'updateElement',id:last.elements[0].id,patch:{content:'Edited copy'} as never})
  expect(s.doc.pages[0]).toEqual(source)
  expect(snapshot).toEqual(source)
  expect(s.doc.pages[s.doc.pages.length-1].elements[0]).toMatchObject({content:'Edited copy'})
 })
 it('cuts using a detached snapshot, restores deleted slides with undo/redo, and protects the last slide',()=>{
  const c=context(),doc=fixture(c),source=structuredClone(doc.pages[1])
  let s=run(initialState(doc,'forest'),c,{type:'selectSlide',id:source.id},{type:'deleteSlide',id:source.id})
  expect(s.doc.pages.map(p=>p.id)).not.toContain(source.id)
  expect(s.activeSlideId).toBe(doc.pages[2].id)
  s=run(s,c,{type:'pasteSlide',afterId:s.activeSlideId,source})
  expect(stripIds(s.doc.pages[s.doc.pages.length-1])).toEqual(stripIds(source))
  s=run(s,c,{type:'undo'},{type:'undo'})
  expect(s.doc.pages.map(p=>p.id)).toEqual(doc.pages.map(p=>p.id))
  s=run(s,c,{type:'redo'},{type:'redo'})
  expect(s.doc.pages.map(p=>p.id)).not.toContain(source.id)
  s=run(s,c,{type:'deleteSlide',id:s.doc.pages[1].id})
  s=run(s,c,{type:'deleteSlide',id:s.doc.pages[1].id})
  const last=s.doc
  s=run(s,c,{type:'deleteSlide',id:s.doc.pages[0].id})
  expect(s.doc).toBe(last)
  expect(s.notice).toMatch(/at least one slide/)
 })
 it('reorders without changing the slide identity, with undo and redo',()=>{
  const c=context(),doc=fixture(c),[a,b,d]=doc.pages.map(p=>p.id)
  let s=run(initialState(doc,'forest'),c,{type:'selectSlide',id:d},{type:'moveSlide',id:d,to:0})
  expect(s.doc.pages.map(p=>p.id)).toEqual([d,a,b]);expect(s.activeSlideId).toBe(d)
  s=run(s,c,{type:'undo'});expect(s.doc.pages.map(p=>p.id)).toEqual([a,b,d])
  s=run(s,c,{type:'redo'});expect(s.doc.pages.map(p=>p.id)).toEqual([d,a,b])
 })
})
