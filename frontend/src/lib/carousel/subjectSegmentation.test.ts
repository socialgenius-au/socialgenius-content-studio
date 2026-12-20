import {describe,it,expect} from 'vitest'
import {segmentSubjects} from './subjectSegmentation'
import {activeSubjectLayers,hasSubjectLayerModel,subjectLayerIndex,wholeCompositionAlternatives} from './composition'
import {createCarouselDocument} from './document'
import {makeText,makeImage,duplicateSlide} from './ops'
import {mapMediaUrls,remapMedia} from './projectFile'
import {validatePostDocument,type SubjectLayer} from '../postDocument'
describe('local subject cutouts',()=>{
 it('produces separate non-rectangular contours for two colour-distinct synthetic silhouettes',()=>{
  const w=100,h=80,p=new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,fg=Math.hypot(x-28,y-36)<16||Math.hypot(x-73,y-42)<13
   p.set(fg?[235,42,24,255]:[100,155,200,255],i)
  }
  const rows=segmentSubjects(p,w,h)
  expect(rows).toHaveLength(2);expect(rows.every(r=>r.points.length>8&&r.points.length<=128)).toBe(true)
  expect(rows.every(r=>r.coverage>.05&&r.coverage<.2)).toBe(true)
  expect(segmentSubjects(new Uint8ClampedArray(4),w,h)).toEqual([])
 })
 const fixture=()=>{
  const doc=createCarouselDocument({layouts:['cover']})
  const photo=makeImage({id:'source',source:{kind:'asset',url:'/a.jpg'},x:0,y:0,width:1,height:1,composition:{mode:'background'}})
  const title=makeText(doc.format,{id:'title',content:'Original title',x:.1,y:.1,width:.3,height:.2,autoSize:'fixed'})
  const layer:SubjectLayer={id:'masked',name:'Cutout',sourceUrl:'/a.jpg',sourceWidth:400,sourceHeight:400,points:[{x:.1,y:.1},{x:.4,y:.1},{x:.2,y:.4}],afterElementId:'title',opacity:1,feather:.2,blend:'normal',visible:true}
  doc.pages[0]={...doc.pages[0],elements:[photo,title],subjectLayers:[layer]}
  return doc
 }
 it('validates, remaps, duplicates, and anchors source URL and editable layer id',()=>{
  const doc=fixture(),page=doc.pages[0]
  expect(validatePostDocument(doc).ok).toBe(true)
  expect(activeSubjectLayers(page)).toHaveLength(1)
  const hidden={...page,subjectLayers:page.subjectLayers!.map(m=>({...m,visible:false}))};expect(activeSubjectLayers(hidden)).toHaveLength(0);expect(hasSubjectLayerModel(hidden)).toBe(true)
  expect(subjectLayerIndex(page,page.subjectLayers![0])).toBe(1)
  expect(mapMediaUrls(doc,u=>u+'?clean').pages[0].subjectLayers![0].sourceUrl).toBe('/a.jpg?clean')
  expect(remapMedia(doc,()=>({assetId:77,url:'/b.jpg'})).doc.pages[0].subjectLayers![0].sourceUrl).toBe('/b.jpg')
  const copy=duplicateSlide(doc,page.id).doc.pages[1]
  expect(copy.subjectLayers![0].afterElementId).toBe(copy.elements[1].id)
  expect(copy.subjectLayers![0].id).not.toBe(page.subjectLayers![0].id)
  expect(activeSubjectLayers({...page,elements:page.elements.slice(1)})).toHaveLength(0)
 })
 it('returns four whole-slide layouts while preserving the original content and source',()=>{
  const doc=fixture(),page=doc.pages[0]
  const more=makeText(doc.format,{id:'body',content:'Original body',x:.55,y:.55,width:.3,height:.2,autoSize:'fixed'})
  page.elements.push(more)
  const original=structuredClone(page)
  const alternatives=wholeCompositionAlternatives(page,doc.format)
  expect(alternatives).toHaveLength(4)
  expect(new Set(alternatives.map(a=>JSON.stringify(a.page.elements.map(e=>[e.x,e.y])))).size).toBe(4)
  for(const a of alternatives){expect(a.page.elements.map(e=>e.id)).toEqual(page.elements.map(e=>e.id));expect(a.page.elements[0]).toEqual(page.elements[0]);expect(a.page.subjectLayers).toEqual(page.subjectLayers);expect(a.page.elements.map(e=>e.type==='text'?[e.content,e.style]:null)).toEqual(page.elements.map(e=>e.type==='text'?[e.content,e.style]:null))}
  expect(page).toEqual(original)
 })
})
