import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeImage,makeText,setSlideBackground} from './ops'
import {isImportedBackdrop,revealCanvasPaint} from './importedBackdrop'
import {replaceCompositionBackground} from './composition'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import {parsePostDocument,serializePostDocument} from '../postDocument'

const doc=createCarouselDocument({title:'Imported test'})
const back=makeImage({id:'photo',name:'background image',origin:'imported',role:'background_graphic',visible:true,x:0,y:0,width:1,height:1,rotation:0,composition:{mode:'independent'},source:{kind:'asset',assetId:1,url:'/photo.png'}})
const product=makeImage({id:'product',role:'product_image',origin:'imported',x:0,y:0,width:1,height:1,composition:{mode:'independent'}})
const text=makeText(doc.format,{id:'words',content:'Headline'})
const page={...doc.pages[0],elements:[back,product,text]}
const actual={...doc,pages:[page]}
const paint={kind:'solid' as const,color:'#445566'}
describe('editable imported canvas backdrop',()=>{
 it('recognizes only imported full-canvas designated backgrounds and hides rather than deletes them',()=>{
  expect(isImportedBackdrop(back)).toBe(true);expect(isImportedBackdrop(product)).toBe(false)
  for(const result of [revealCanvasPaint(page,paint),replaceCompositionBackground(page,paint),setSlideBackground(actual,page.id,paint).pages[0]]){
   expect(result.background).toEqual(paint)
   expect(result.elements).toEqual([{...back,visible:false},product,text])
   expect(parsePostDocument(serializePostDocument({...actual,pages:[result]}))).toMatchObject({ok:true})
  }
 })
 it('preserves a locked backdrop and allows undo and restoration in a single history step',()=>{
  const locked={...page,elements:[{...back,locked:true},product,text]}
  expect(replaceCompositionBackground(locked,paint)).toBe(locked)
  const state=initialState(actual,'forest',page.id)
  const changed=editorReducer(state,{type:'replaceBackground',background:paint,pageIds:[page.id]})
  expect(changed.doc.pages[0].elements[0].visible).toBe(false)
  expect(changed.doc.pages[0].elements[0]).toMatchObject({source:back.source})
  const undone=editorReducer(changed,{type:'undo'})
  expect(undone.doc.pages[0]).toEqual(page)
  const restored=editorReducer(changed,{type:'updateElement',id:back.id,patch:{visible:true}})
  expect(restored.doc.pages[0].elements[0].visible).toBe(true)
 })
})
