import {describe,it,expect} from 'vitest'
import {editableBox,snapMove,defaultSnapOptions,proportionalDragScale} from './geometry'
import {makeText,makeShape,newSlide,nudgeElements,groupElements,ungroupElement,findElementDeep,updateElement,hasDimensionLock,moveElementTo} from './ops'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import type {PostDocument} from '../postDocument'
const format={width:1000,height:1000,platformKey:'instagram',formatKey:'square'} as PostDocument['format']
const cta=makeText(format,{content:'Swipe →',autoSize:'auto-width',x:.1,y:.7,width:.8,style:{...makeText(format).style,fontSize:.035},box:{fill:'#ffffff',paddingX:.03,paddingY:.01}})
const shape=makeShape({x:.3,y:.2,width:.15,height:.1})
const doc={id:'qa',title:'QA',revision:1,createdAt:'2026-12-16',updatedAt:'2026-12-16',format,pages:[newSlide({kind:'solid',color:'#223344'},[cta,shape],'QA slide')]} as PostDocument
const page=doc.pages[0].id
describe('professional canvas geometry',()=>{
 it('moves shrink-wrapped CTA past its maximum-width boundary using exact bounds without changing its width',()=>{
   const next=nudgeElements(doc,page,[cta.id],.7,0,undefined,{[cta.id]:{x:.1,y:.7,w:.16,h:.06}})
   expect(next.pages[0].elements[0].x).toBeCloseTo(.8)
   expect(next.pages[0].elements[0].width).toBe(.8)
   expect(editableBox(cta,format).w).toBeLessThan(.8)
 })
 it('clamps multi-selection as one translation so members retain relative spacing',()=>{
   const next=nudgeElements(doc,page,[cta.id,shape.id],1,.1,undefined,{[cta.id]:{x:.1,y:.7,w:.16,h:.06},[shape.id]:{x:.3,y:.2,w:.15,h:.1}})
   const [a,b]=next.pages[0].elements
   expect(b.x-a.x).toBeCloseTo(.2)
   expect(a.y-b.y).toBeCloseTo(.5)
   expect(b.x+b.width).toBeCloseTo(1)
 })
 it('supports disabled snapping, 5% grid and equal spacing guides',()=>{
   const disabled={edges:false,centre:false,objects:false,grid:false}
   expect(snapMove({x:.497,y:.1,w:.11,h:.1},[],{x:.01,y:.01},disabled).dx).toBe(0)
   expect(snapMove({x:.497,y:.1,w:.1,h:.1},[],{x:.01,y:.01},{...disabled,grid:true}).dx).toBeCloseTo(.003)
   const r=snapMove({x:.402,y:.2,w:.1,h:.1},[{x:.1,y:.2,w:.1,h:.1},{x:.7,y:.2,w:.1,h:.1}],{x:.01,y:.01},{...defaultSnapOptions,edges:false,centre:false,smartSpacing:true})
   expect(r.dx).toBeCloseTo(-.002);expect(r.guides.v.length).toBeGreaterThan(0)
 })
 it('groups a moved CTA without exceeding slide geometry; nested edits persist and undo works',()=>{
   let d=nudgeElements(doc,page,[cta.id],.7,0,undefined,{[cta.id]:{x:.1,y:.7,w:.16,h:.06}})
   const r=groupElements(d,page,[cta.id,shape.id],undefined,{[cta.id]:{x:.8,y:.7,w:.16,h:.06}})
   const g=r.doc.pages[0].elements[0];expect(g.width).toBeLessThanOrEqual(1)
   let state=editorReducer(initialState(r.doc,'ink'),{type:'selectElement',id:cta.id})
   expect(state.selectedElementId).toBe(cta.id)
   state=editorReducer(state,{type:'updateElement',id:cta.id,patch:{name:'Renamed'}})
   expect(findElementDeep(state.doc.pages[0].elements,cta.id)?.name).toBe('Renamed')
   state=editorReducer(state,{type:'undo'});expect(findElementDeep(state.doc.pages[0].elements,cta.id)?.name).toBe(cta.name)
   expect(ungroupElement(state.doc,page,r.groupId).doc.pages[0].elements.length).toBe(2)
 })
 it('records one undo step for a continuous drag and restores the original document',()=>{
   let s=editorReducer(initialState(doc,'ink'),{type:'selectElement',id:cta.id})
   s=editorReducer(s,{type:'dragStart'})
   for(const dx of [.05,.1,.3,.5])s=editorReducer(s,{type:'dragDelta',dx,dy:0})
   s=editorReducer(s,{type:'dragEnd'});expect(s.past.length).toBe(1)
   s=editorReducer(s,{type:'undo'});expect(s.doc).toEqual(doc)
 })
})

describe('remaining professional editing acceptance',()=>{
 it('stores dimension and ratio constraints on the element, permits movement, and prevents resizing until unlocked',()=>{
   let s=editorReducer(initialState(doc,'ink'),{type:'selectElement',id:shape.id})
   s=editorReducer(s,{type:'updateSelected',patch:{dimensionsLocked:true,maintainAspectRatio:true}})
   const persisted=JSON.parse(JSON.stringify(s.doc)) as PostDocument
   s=editorReducer(initialState(persisted,'ink'),{type:'selectElement',id:shape.id})
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)).toMatchObject({dimensionsLocked:true,maintainAspectRatio:true})
   s=editorReducer(s,{type:'updateElement',id:shape.id,patch:{width:.3}})
   expect(s.notice).toMatch(/Unlock dimensions/)
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)?.width).toBe(.15)
   s=editorReducer(s,{type:'nudge',dx:.1,dy:0})
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)?.x).toBeCloseTo(.4)
   s=editorReducer(s,{type:'updateSelected',patch:{dimensionsLocked:false}})
   s=editorReducer(s,{type:'updateElement',id:shape.id,patch:{width:.3}})
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)).toMatchObject({width:.3,height:.2})
   s=editorReducer(s,{type:'undo'})
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)?.width).toBe(.15)
 })
 it('uses vertical and horizontal corner drags to resize a non-square selection proportionally',()=>{
   const b={x:.1,y:.1,w:.3,h:.4}
   expect(proportionalDragScale(b,0,.1,1000,800)).toBeGreaterThan(1)
   expect(proportionalDragScale(b,.15,.2,1000,800)).toBeCloseTo(1.5)
   expect(proportionalDragScale(b,5,5,1000,800)).toBeCloseTo(2.25)
 })
 it('scales a group and its text proportionally using numeric width',()=>{
   const grouped=groupElements(doc,page,[cta.id,shape.id])
   const group=findElementDeep(grouped.doc.pages[0].elements,grouped.groupId)!
   const resized=updateElement(grouped.doc,page,grouped.groupId,{width:group.width*.5})
   const next=findElementDeep(resized.pages[0].elements,grouped.groupId)!
   expect(next.width).toBeCloseTo(group.width*.5)
   expect(next.height).toBeCloseTo(Number(group.height)*.5)
   const text=findElementDeep(resized.pages[0].elements,cta.id)
   expect(text?.type==='text'&&text.style.fontSize).toBeCloseTo(cta.style.fontSize*.5)
 })
 it('moves a child by one canvas pixel even inside a rotated group',()=>{
   const r=groupElements(doc,page,[cta.id,shape.id])
   const rotated=updateElement(r.doc,page,r.groupId,{rotation:90})
   const g=findElementDeep(rotated.pages[0].elements,r.groupId)!
   const before=findElementDeep(rotated.pages[0].elements,shape.id)!
   const moved=nudgeElements(rotated,page,[shape.id],0,-.001)
   const after=findElementDeep(moved.pages[0].elements,shape.id)!
   expect(after.x-before.x).toBeCloseTo(-.001/g.width)
   expect(after.y).toBeCloseTo(before.y)
 })
 it('supports nested sibling reordering and protects locked child dimensions and deletion',()=>{
   const r=groupElements(doc,page,[cta.id,shape.id])
   let d=moveElementTo(r.doc,page,cta.id,1)
   const g=findElementDeep(d.pages[0].elements,r.groupId)!
   expect(g.type==='group'&&g.children.map(c=>c.id)).toEqual([shape.id,cta.id])
   d=updateElement(d,page,shape.id,{locked:true})
   expect(hasDimensionLock(findElementDeep(d.pages[0].elements,r.groupId)!)).toBe(true)
   expect(()=>updateElement(d,page,r.groupId,{width:g.width*.5})).toThrow(/Unlock dimensions/)
   let s=editorReducer(initialState(d,'ink'),{type:'selectElement',id:shape.id})
   s=editorReducer(s,{type:'deleteSelected'})
   expect(s.notice).toMatch(/locked/)
   expect(findElementDeep(s.doc.pages[0].elements,shape.id)).toBeDefined()
   const ungrouped=ungroupElement(d,page,r.groupId)
   expect(findElementDeep(ungrouped.doc.pages[0].elements,shape.id)?.locked).toBe(true)
 })
})
