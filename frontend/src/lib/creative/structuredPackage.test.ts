import {describe,it,expect,vi} from 'vitest'
import {buildStructuredPage} from './structuredPackage'
import {customFormat} from '../carousel/formats'
import {updateElement} from '../carousel/ops'
import {createCarouselDocument} from '../carousel/document'
import {validatePostDocument} from '../postDocument'
import type {ImageSource} from '../postDocument'

const format=customFormat(1080,1350)
const src=(n:string):ImageSource=>({kind:'asset',url:'blob:'+n})
const layers=[
 {id:'background',type:'shape',x:0,y:0,width:1080,height:1350,zIndex:0,fill:'#F7F1E5'},
 {id:'background-image',type:'image',x:0,y:0,width:1080,height:1350,zIndex:1,src:'bg.png',fit:'cover'},
 {id:'curve',type:'shape',x:0,y:0,width:1080,height:200,zIndex:2,fill:'#12304F'},
 {id:'product-shadow',type:'shape',x:110,y:990,width:860,height:110,zIndex:3,fill:'#12304F',opacity:.16},
 ...['bag','cup','burger','clamshell','salad','box'].map((n,i)=>({id:'product-'+n,type:'image',x:100+i*100,y:780,width:180,height:240,zIndex:10+i,src:n+'.png',fit:'contain'})),
 {id:'logo',type:'image',x:390,y:35,width:300,height:300,zIndex:20,src:'logo.png',fit:'contain'},
 {id:'headline',type:'text',x:140,y:320,width:800,height:240,zIndex:21,text:'Be Recognised.\nBe Remembered.\nBe Chosen.',fontFamily:'Georgia, serif',fontSize:72,fontWeight:700,lineSpacing:82,align:'center',fill:'#12304F'},
 {id:'cta-background',type:'shape',x:365,y:1165,width:350,height:72,zIndex:22,fill:'#C9A86A',border:{radius:36}},
 {id:'cta-text',type:'text',x:365,y:1175,width:350,height:52,zIndex:23,text:'Contact us today.',fontSize:32,fontWeight:700,align:'center',fill:'#12304F'},
]
const svg='<svg xmlns="http://www.w3.org/2000/svg"><path id="curve" d="M0,0 L1080,0 L1080,120 C760,210 420,40 0,150 Z"/><ellipse id="product-shadow"/><rect id="cta-background"/></svg>'
const json=(v:unknown=layers)=>JSON.stringify({canvas:{width:1080,height:1350,unit:'px'},layers:v})
const assets=new Map(['bag','cup','burger','clamshell','salad','box','logo','bg'].map(n=>[n+'.png',src(n)]))
const run=(p:Partial<Parameters<typeof buildStructuredPage>[0]>={})=>buildStructuredPage({json:json(),svg,format,assets,rasterPath:vi.fn(async p=>src(p.id)),...p})
describe('structured design package pilot',()=>{
 it('maps six products, text, solid backdrop and CTA into separate native elements, with isolated arbitrary path warnings',async()=>{
  const {page,warnings}=await run()
  expect(page.background).toEqual({kind:'solid',color:'#F7F1E5'})
  expect(page.elements.filter(e=>e.role==='product_image')).toHaveLength(6)
  const text=page.elements.find(e=>e.name==='headline')
  expect(text).toMatchObject({type:'text',locked:false,style:{fontSize:72/1080,lineHeight:82/72,align:'center',color:'#12304F'},content:'Be Recognised.\nBe Remembered.\nBe Chosen.'})
  expect(page.elements.find(e=>e.name==='cta background')).toMatchObject({type:'shape',shape:'rect',fill:'#C9A86A',cornerRadius:36/1080})
  expect(page.elements.find(e=>e.name==='product shadow')).toMatchObject({type:'shape',shape:'ellipse'})
  expect(page.elements.find(e=>e.name==='curve (isolated graphic)')).toMatchObject({type:'image',source:src('curve')})
  expect(page.elements.some(e=>e.name==='background image')).toBe(false)
  expect(warnings.join(' ')).toMatch(/not natively editable/)
  const doc={...createCarouselDocument({title:'Package test'}),format,pages:[page]}
  expect(validatePostDocument(doc)).toEqual({ok:true,errors:[]})
 })
 it('replaces the burger image with a clamshell independently and retains geometry and other layers',async()=>{
  const {page}=await run()
  const doc={...createCarouselDocument({title:'Swap test'}),format,pages:[page]}
  const burger=page.elements.find(e=>e.name==='product burger')!
  const changed=updateElement(doc,page.id,burger.id,{source:src('clamshell')} as Parameters<typeof updateElement>[3])
  expect(changed.pages[0].elements.find(e=>e.id===burger.id)).toMatchObject({...burger,source:src('clamshell')})
  expect(changed.pages[0].elements.filter(e=>e.id!==burger.id)).toEqual(page.elements.filter(e=>e.id!==burger.id))
  expect(validatePostDocument(JSON.parse(JSON.stringify(changed))).ok).toBe(true)
 })
 it('explicitly includes a separate photo only when selected',async()=>{
  const {page,warnings}=await run({includePhotoBackground:true})
  expect(page.elements[0]).toMatchObject({type:'image',source:src('bg'),role:'background_graphic'})
  expect(warnings.join(' ')).toMatch(/cover the editable/)
 })
 it('requires each referenced image, never silently drops missing product assets or fetches external sources',async()=>{
  const missing=new Map(assets);missing.delete('clamshell.png')
  await expect(run({assets:missing})).rejects.toThrow('clamshell.png')
  await expect(run({json:json(layers.map(v=>v.id==='logo'?{...v,src:'https://evil.example/logo.png'}:v))})).rejects.toThrow('local image filenames')
 })
 it('rejects mismatched canvases and duplicate IDs',async()=>{
  await expect(run({format:customFormat(1080,1080)})).rejects.toThrow('original design size')
  await expect(run({json:json([...layers,layers[0]])})).rejects.toThrow('unique simple ID')
 })
 it('does not execute untrusted SVG or silently replace missing path geometry with a rectangle',async()=>{
  await expect(run({svg:'<svg><script>alert(1)</script></svg>'})).rejects.toThrow('without scripts')
  await expect(run({svg:''})).rejects.toThrow('paste the matching SVG')
  const raster=vi.fn(async()=>src('graphic'))
  await run({rasterPath:raster})
  expect(raster).toHaveBeenCalledTimes(1)
  const markup=(raster.mock.calls as unknown as [{svg:string}][])[0][0].svg
  expect(markup).toContain('M0,0 L1080,0')
  expect(markup).not.toContain('href')
 })
})
