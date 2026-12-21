import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeImage,makeText,makeShape} from './ops'
import {colorFields,recolorPage} from './creativeColors'
import {compositionTextHeight,convertImageMode,proportionalCompositionAlternatives,replaceCompositionBackground,compositionQuality} from './composition'
import {semanticTextRole} from './textRoles'
import {parsePostDocument,serializePostDocument,type PostPage,type TextElement} from '../postDocument'
const doc=createCarouselDocument({title:'Isolated photographic fixture',layouts:['cover']})
const photo=makeImage({id:'photo',source:{kind:'asset',assetId:1,url:'/studio-showcase/product.jpg'},x:.02,y:.01,width:.96,height:.85})
const headline=makeText(doc.format,{id:'hero',name:'Headline',role:'primary_headline',content:'How a paper bag is made',x:.03,y:.05,width:.9,height:.16})
const body=makeText(doc.format,{id:'body',name:'Paragraph',role:'supporting_text',content:'Paper fibres are processed into strong sheets, formed and folded, then finished with carefully attached handles.',x:.02,y:.35,width:.25,height:.1})
const logo=makeImage({id:'logo',role:'brand_logo',lockAspect:true,x:.07,y:.95,width:.18,height:.04,locked:true})
const page:PostPage={...doc.pages[0],background:{kind:'solid',color:'#f5f0e8'},elements:[photo,headline,body,logo]}
describe('controlled composition refinements',()=>{
 it('replaces the full bleed background without touching separate objects, retains original in previous page and skips locked backgrounds',()=>{
  const b=convertImageMode(page,photo.id,'background')
  const result=replaceCompositionBackground(b,{kind:'solid',color:'#00000000'})
  expect(result.background).toEqual({kind:'solid',color:'#00000000'})
  expect(result.elements).toEqual([headline,body,logo]);expect(b.elements[0].id).toBe('photo')
  const locked={...b,elements:b.elements.map(e=>e.id==='photo'?{...e,locked:true}:e)}
  expect(replaceCompositionBackground(locked,{kind:'solid',color:'#111111'})).toBe(locked)
  expect(parsePostDocument(serializePostDocument({...doc,pages:[result]}))).toMatchObject({ok:true})
 })
 it('includes text/shape paints with photographic background; scoped coordinated colours retain locked and unselected artwork',()=>{
  const shape=makeShape({id:'shape',fill:'#ccaa88'}),p={...page,background:{kind:'image' as const,source:photo.source,fit:'cover' as const},elements:[...page.elements,shape]}
  const fields=colorFields(p),f=fields.find(e=>e.owner===shape.id)!
  expect(fields.some(e=>e.owner==='hero')).toBe(true)
  const result=recolorPage(p,f.key,'#004aaa','theme',undefined,[shape.id])
  expect(result.elements.find(e=>e.id==='shape')).toMatchObject({fill:'#004aaa'})
  expect(result.elements.filter(e=>e.id!=='shape')).toEqual(p.elements.filter(e=>e.id!=='shape'));expect(result.background).toEqual(p.background)
 })
 it('proposes proportioned, independently editable text and image regions without cropping or changing wording',()=>{
  const options=proportionalCompositionAlternatives(page,doc.format)
  expect(options.length).toBeGreaterThanOrEqual(3)
  for(const option of options){
   const p=option.page,im=p.elements.find(e=>e.id==='photo')!
   expect(im).toMatchObject({source:photo.source,fit:'contain'})
   expect(p.elements.find(e=>e.id==='logo')).toEqual(logo)
   for(const original of [headline,body]){
    const el=p.elements.find(e=>e.id===original.id) as TextElement
    expect(el.content).toEqual(original.content);expect(el.style.fontFamily).toEqual(original.style.fontFamily)
    expect(el.x).toBeGreaterThanOrEqual(.06);expect(el.x+el.width).toBeLessThanOrEqual(.94)
    expect(compositionTextHeight(el,el.width,doc.format)).toBeLessThanOrEqual(Number(el.height)+.00001)
    expect(el.y+Number(el.height)).toBeLessThanOrEqual(.94)
   }
   expect(parsePostDocument(serializePostDocument({...doc,pages:[p]}))).toMatchObject({ok:true})
  }
  expect(compositionQuality(page,doc.format).length).toBeGreaterThan(0)
  expect(semanticTextRole(body)).toBe('paragraph')
 })
 it('keeps explicit depth, hidden or locked subject artwork out of automatic proportion changes',()=>{
   const p={...page,subjectMask:{sourceUrl:'/studio-showcase/product.jpg',points:[{x:.1,y:.1},{x:.6,y:.1},{x:.6,y:.7}],sourceWidth:100,sourceHeight:100}}
   expect(proportionalCompositionAlternatives(p,doc.format)).toEqual([])
 })
})
