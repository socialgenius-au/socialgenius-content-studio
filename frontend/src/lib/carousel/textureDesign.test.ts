import {describe,it,expect} from 'vitest'
import {TEXTURES,textureUrl} from './textureCatalog'
import {applyTexture,presetTexture,textureTargets} from './textureDesign'
import {colorFields} from './creativeColors'
import {createCarouselDocument} from './document'
import {makeShape,makeText,makeImage} from './ops'
import {parsePostDocument,serializePostDocument} from '../postDocument'
import {collectImageUrls,drawSlide} from './rasterize'
import {SvgContext} from './svgExport'
const doc=()=>{
 const d=createCarouselDocument({layouts:['cover']})
 d.pages[0].background={kind:'gradient',angle:30,stops:[{offset:0,color:'#f5e6cd'},{offset:1,color:'#9b7d51'}]}
 d.pages[0].elements=[makeShape({name:'Editable circle',shape:'ellipse',fill:'#cebb8e'}),makeShape({name:'Locked',locked:true,fill:'#373b25'}),makeText(d.format,{content:'Hero',style:{color:'#26372c',fontFamily:'Georgia',fontSize:.08,fontWeight:400,lineHeight:1.15,align:'left'}}),makeImage({source:{kind:'asset',url:'/portrait.webp'}})]
 return d
}
const texture=presetTexture(TEXTURES[0])
describe('artistic textures',()=>{
 it('provides at least 30 distinct licensed, local source textures',()=>{expect(TEXTURES.length).toBeGreaterThanOrEqual(30);expect(new Set(TEXTURES.map(t=>t.id)).size).toBe(TEXTURES.length);expect(TEXTURES.every(t=>t.source.startsWith('https://')&&textureUrl(t.id))).toBe(true)})
 it('preserves the gradient, all elements, and the original page in individual mode',()=>{
  const d=doc(),p=d.pages[0],next=applyTexture(p,'background',texture,'element')
  expect(next.background).toEqual(p.background);expect(next.elements).toEqual(p.elements);expect(next.texture).toEqual(texture);expect(p.texture).toBeUndefined()
  expect(applyTexture(next,'background',undefined,'element')).toEqual(p)
 })
 it('coordinates colours but never geometry, photos or locked elements; adjustments are non-destructive',()=>{
  const p=doc().pages[0],next=applyTexture(p,'background',{...texture,tint:'#a84f6c'},'theme')
  expect(next.background).not.toEqual(p.background);expect(next.elements[2]).not.toEqual(p.elements[2]);expect(next.elements[1]).toEqual(p.elements[1]);expect(next.elements[3]).toEqual(p.elements[3])
  const a=applyTexture(next,'background',{...next.texture!,opacity:.22,rotation:45},'theme')
  expect(a.elements).toEqual(next.elements);expect(a.background).toEqual(next.background)
 })
 it('clips to editable shapes and excludes locked surfaces',()=>{
  const p=doc().pages[0],id=p.elements[0].id
  expect(textureTargets(p).map(t=>t.key)).toEqual(['background',id])
  expect(applyTexture(p,p.elements[1].id,texture,'element')).toBe(p)
  const next=applyTexture(p,id,texture,'element')
  expect(next.elements[0]).toMatchObject({texture})
  expect(next.elements.slice(1)).toEqual(p.elements.slice(1));expect(next.background).toEqual(p.background)
  expect(colorFields(next).map(f=>f.label)).toContain('Editable circle · texture tint')
 })
 it('round trips and rejects arbitrary paths or malformed values',()=>{
  const d=doc();d.pages[0]=applyTexture(d.pages[0],'background',texture,'element')
  expect(parsePostDocument(serializePostDocument(d))).toEqual({ok:true,document:d})
  d.pages[0].texture={...texture,id:'https://example.com/asset'};expect(parsePostDocument(serializePostDocument(d)).ok).toBe(false)
  d.pages[0].texture={...texture,scale:0};expect(parsePostDocument(serializePostDocument(d)).ok).toBe(false)
 })
 it('includes textures in image loading and embeds a clipped SVG mask pattern',async()=>{
  const d=doc();d.pages[0]=applyTexture(d.pages[0],d.pages[0].elements[0].id,{...texture,rotation:30,blend:'overlay',intensity:3},'element')
  expect(collectImageUrls(d,0)).toContain(textureUrl(texture.id))
  const ctx=new SvgContext({measure:()=>20})
  await drawSlide(ctx,d,0,{width:500,height:500,loadImage:async()=>({width:512,height:512,href:'data:image/webp;base64,YQ=='})})
  const svg=ctx.toSvg(500,500)
  expect(svg).toContain('mask-type:alpha');expect(svg).toContain('mix-blend-mode:overlay');expect(svg).toContain('<pattern');expect(svg).toContain('clip-path')
 })
})
