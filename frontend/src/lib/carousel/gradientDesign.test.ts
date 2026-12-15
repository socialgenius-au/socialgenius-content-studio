import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeImage,makeShape,makeText,touch} from './ops'
import {parsePostDocument,serializePostDocument,type Gradient,type PostDocument,type PostPage} from '../postDocument'
import {applyGradient,changeGradientStop,gradientPreset,gradientTargets,GRADIENT_PALETTES,GRADIENT_STYLES,improveGradientContrast,reviewGradientContrast} from './gradientDesign'
import {gradientCss,gradientLayers,radialGeometry,rgba,samplePaint} from './gradientPaint'
import {drawSlide,type Ctx2D} from './rasterize'
import {SvgContext} from './svgExport'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
const seed=():PostDocument=>{
 const d=createCarouselDocument({layouts:['cover']})
 const style=makeText(d.format).style
 d.pages[0].background={kind:'solid',color:'#fbf8f1'}
 d.pages[0].elements=[
  makeShape({id:'column',name:'Column',fill:'#d7c5af',x:.5,y:0,width:.5,height:1}),
  makeText(d.format,{id:'hero',name:'Hero',content:'KELLY',x:.05,y:.2,width:.4,style:{...style,color:'#29372f'}}),
  makeText(d.format,{id:'caption',name:'Caption',content:'Your health is my priority',x:.05,y:.45,width:.4,style:{...style,color:'#9a8050'}}),
  makeImage({id:'photo',name:'Photo',source:{kind:'asset',url:'/portrait.webp'},mask:'circle',frameFill:'#c5b49e',x:.58,y:.1,width:.35,height:.7}),
  makeShape({id:'locked',name:'Locked',locked:true,fill:'#d7c5af',x:.9,y:.9,width:.05,height:.05}),
 ]
 return d
}
const palette=GRADIENT_PALETTES[1]
describe('editable gradient paint',()=>{
 it('creates every palette and style as valid serializable data',()=>{
  expect(GRADIENT_PALETTES).toHaveLength(12)
  expect(GRADIENT_STYLES).toHaveLength(6)
  for(const p of GRADIENT_PALETTES)for(const style of GRADIENT_STYLES){
   const d=seed();d.pages[0].background=gradientPreset(p,style)
   expect(parsePostDocument(serializePostDocument(d)).ok).toBe(true)
   expect(gradientCss(d.pages[0].background)).toMatch(/gradient\(/)
  }
 })
 it('keeps the original, legacy linear CSS and supports radial geometry and opacity',()=>{
  const old:Gradient={kind:'gradient',angle:90,stops:[{offset:0,color:'#ffffff'},{offset:1,color:'#000000'}]}
  expect(gradientCss(old)).toBe('linear-gradient(90deg, #ffffff 0%, #000000 100%)')
  expect(samplePaint(old,0,50,100,100)).toEqual([255,255,255,1])
  expect(samplePaint(old,100,50,100,100)).toEqual([0,0,0,1])
  const radial:Gradient={...old,mode:'radial',center:{x:.2,y:.3},opacity:.5}
  expect(gradientCss(radial)).toContain('circle farthest-corner at 20% 30%')
  expect(gradientCss(radial)).toContain('#ffffff80')
  expect(radialGeometry({x:.2,y:.3},100,200)).toMatchObject({x:20,y:60})
  expect(samplePaint(radial,20,60,100,200)[3]).toBeCloseTo(.5,2)
 })
 it('supports native editable multi-radial mesh without image assets',()=>{
  const g=gradientPreset(palette,'Soft mesh')
  const layers=gradientLayers(g)
  expect(layers).toHaveLength(3)
  expect(layers.map(x=>x.type)).toEqual(['solid','radial','radial'])
  expect(gradientCss(g).match(/radial-gradient/g)).toHaveLength(2)
  expect(samplePaint({...g,opacity:0},20,20,100,200)[3]).toBe(0)
  expect(samplePaint(g,20,20,100,200)).not.toEqual(samplePaint(g,80,170,100,200))
 })
 it('keeps legacy documents valid and rejects invalid new controls',()=>{
  const d=seed();const base=gradientPreset(palette,'Radial')
  for(const extra of [{mode:'bad'},{center:{x:-1,y:.5}},{spread:0},{opacity:1.5}]){
   d.pages[0].background={...base,...extra} as Gradient
   expect(parsePostDocument(serializePostDocument(d)).ok).toBe(false)
  }
 })
})
describe('gradient harmony and isolation',()=>{
 it('changes only the target in independent mode and protects locked layers',()=>{
  const p=seed().pages[0],original=structuredClone(p),g=gradientPreset(palette,'Radial')
  const next=applyGradient(p,'background',g,'element')
  expect(next).toEqual({...p,background:g})
  const shape=applyGradient(p,'column',g,'element')
  expect(shape.elements[0]).toEqual({...p.elements[0],fill:g})
  expect(shape.elements.slice(1)).toEqual(p.elements.slice(1))
  expect(shape.background).toEqual(p.background)
  expect(p).toEqual(original)
  expect(gradientTargets(p).some(t=>t.key==='locked')).toBe(false)
  expect(applyGradient(p,'locked',g,'theme')).toBe(p)
 })
 it('coordinates existing paints with the chosen gradient, leaving typography geometry sources and locked artwork intact',()=>{
  const p=seed().pages[0],g=gradientPreset(palette,'Linear')
  const next=applyGradient(p,'background',g,'theme',undefined,palette.seed)
  expect(next.background).toEqual(g)
  expect((next.elements[1] as any).style.color).not.toBe((p.elements[1] as any).style.color)
  expect((next.elements[0] as any).fill).not.toBe((p.elements[0] as any).fill)
  expect({...next.elements[3],frameFill:(p.elements[3] as any).frameFill}).toEqual(p.elements[3])
  expect(next.elements[4]).toEqual(p.elements[4])
  for(const [i,e] of p.elements.entries()){expect(next.elements[i].x).toBe(e.x);expect(next.elements[i].width).toBe(e.width);expect(next.elements[i].role).toBe(e.role)}
 })
 it('edits a single stop exactly or coordinates the other stop pigments without moving them',()=>{
  const g=gradientPreset(palette,'Metallic'),only=changeGradientStop(g,1,'#0080ff',false),linked=changeGradientStop(g,1,'#0080ff',true)
  expect(only.stops[1].color).toBe('#0080ff')
  expect(only.stops[0]).toEqual(g.stops[0])
  expect(linked.stops[1].color).toBe('#0080ff')
  expect(linked.stops[0].color).not.toBe(g.stops[0].color)
  expect(linked.stops.map(x=>x.offset)).toEqual(g.stops.map(x=>x.offset))
 })
 it('detects text on a dark gradient and improves it without touching locked layers or photos',()=>{
  const d=seed(),p=d.pages[0],g=gradientPreset(GRADIENT_PALETTES[6],'Linear')
  const draft=applyGradient(p,'background',g,'theme')
  const before=reviewGradientContrast(draft,d.format)
  expect(before.low.length).toBeGreaterThan(0)
  const next=improveGradientContrast(draft,d.format)
  expect(reviewGradientContrast(next,d.format).low.length).toBeLessThan(before.low.length)
  expect(next.elements[3]).toEqual(draft.elements[3])
  expect(next.elements[4]).toEqual(draft.elements[4])
 })
 it('saves all gradient changes in a single undo operation',()=>{
  const d=seed(),next=applyGradient(d.pages[0],'background',gradientPreset(palette,'Soft mesh'),'theme')
  const state=editorReducer(initialState(d,'ink'),{type:'commitDoc',doc:touch({...d,pages:[next]})})
  expect(state.past).toHaveLength(1)
  expect(state.doc.revision).toBe(d.revision+1)
  expect(editorReducer(state,{type:'undo'}).doc.pages[0]).toEqual(d.pages[0])
 })
})
describe('export parity',()=>{
 it('exports radial and soft mesh backgrounds and shape fills as native SVG gradients',async()=>{
  const d=seed(),g=gradientPreset(palette,'Soft mesh')
  d.pages[0].background=g
  ;(d.pages[0].elements[0] as ReturnType<typeof makeShape>).fill=gradientPreset(palette,'Radial')
  const svg=new SvgContext({measure:(_font,text)=>text.length*10})
  await drawSlide(svg,d,0,{width:1080,height:1350,loadImage:async()=>null})
  const text=svg.toSvg(1080,1350)
  expect(text.match(/<radialGradient /g)).toHaveLength(3)
  expect(text).toContain('stop-opacity="0"')
  expect(text).toContain('KELLY')
 })
 it('uses the shared gradient definitions when drawing to a real-compatible 2D context',async()=>{
  let radial=0,fills=0;const d=seed();d.pages[0].background=gradientPreset(palette,'Soft mesh');d.pages[0].elements=[]
  const c=new Proxy({fillStyle:'',globalAlpha:1},{get(t,k){if(k==='createRadialGradient')return()=>{radial++;return {addColorStop(){}}};if(k==='fillRect')return()=>{fills++};return k in t?t[k as keyof typeof t]:()=>{}},set(t,k,v){(t as any)[k]=v;return true}}) as unknown as Ctx2D
  await drawSlide(c,d,0,{width:1080,height:1350,loadImage:async()=>null})
  expect(radial).toBe(2);expect(fills).toBe(3)
 })
})
