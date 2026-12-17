import {describe,it,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {ARTISTIC_PATTERNS} from './artisticPatternCatalog'
import {applyArtisticPattern,presetArtisticPattern,artisticPatternTargets} from './artisticPatternDesign'
import {patternGeometry,patternPaint,patternTileMarkup} from './artisticPatternPaint'
import {TEXTURES} from './textureCatalog'
import {presetTexture} from './textureDesign'
import {colorFields,recolorPage} from './creativeColors'
import {createCarouselDocument} from './document'
import {makeShape,makeText,makeImage} from './ops'
import {parsePostDocument,serializePostDocument} from '../postDocument'
import {drawSlide,collectImageUrls} from './rasterize'
import {SvgContext} from './svgExport'
import PostRenderer from '../../pages/post-creator-v2/canvas/PostRenderer'
const multi=ARTISTIC_PATTERNS.find(p=>p.paths.length>1)!
const pattern=presetArtisticPattern(multi)
const fixture=()=>{
 const d=createCarouselDocument({layouts:['cover']})
 d.pages[0].background={kind:'gradient',angle:30,stops:[{offset:0,color:'#f5e6cd'},{offset:1,color:'#9b7d51'}]}
 d.pages[0].texture=presetTexture(TEXTURES[0])
 d.pages[0].elements=[makeShape({name:'Editable emblem',shape:'ellipse',fill:'#cebb8e'}),makeShape({name:'Locked',locked:true,fill:'#373b25'}),makeText(d.format,{content:'Hero',style:{color:'#26372c',fontFamily:'Georgia',fontSize:.08,fontWeight:400,lineHeight:1.15,align:'left'}}),makeImage({source:{kind:'asset',url:'/portrait.webp'}})]
 return d
}
describe('Artistic Pattern Intelligence',()=>{
 it('curates 48 safe vector tiles in six collections with defined motif colours',()=>{
  expect(ARTISTIC_PATTERNS).toHaveLength(48);expect(new Set(ARTISTIC_PATTERNS.map(p=>p.id)).size).toBe(48);expect(new Set(ARTISTIC_PATTERNS.map(p=>p.category)).size).toBe(6)
  for(const p of ARTISTIC_PATTERNS){expect(p.paths.length).toBe(p.colors.length);expect(p.paths.every(group=>group.length&&group.every(d=>/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\sEe]+$/.test(d)))).toBe(true)}
 })
 it('adds and removes transparent patterns without replacing texture, gradient or photograph',()=>{
  const p=fixture().pages[0],next=applyArtisticPattern(p,'background',pattern,'element')
  expect(next.background).toEqual(p.background);expect(next.texture).toEqual(p.texture);expect(next.elements).toEqual(p.elements);expect(next.artisticPattern).toEqual(pattern);expect(p.artisticPattern).toBeUndefined()
  expect(applyArtisticPattern(next,'background',undefined,'theme')).toEqual(p)
 })
 it('supports independent motif groups and coordinated colours while protecting locked layers',()=>{
  const p=fixture().pages[0],next=applyArtisticPattern(p,'background',{...pattern,colors:pattern.colors.map((c,i)=>i===0?'#9b417e':c)},'theme')
  expect(next.background).not.toEqual(p.background);expect(next.elements[2]).not.toEqual(p.elements[2]);expect(next.elements[1]).toEqual(p.elements[1]);expect(next.elements[3]).toEqual(p.elements[3])
  const a=applyArtisticPattern(next,'background',{...next.artisticPattern!,opacity:.45,spacing:.2,rotation:45},'theme')
  expect(a.elements).toEqual(next.elements);expect(a.background).toEqual(next.background)
  const field=colorFields(a).find(f=>f.label==='Canvas pattern · motif 2')!
  const b=recolorPage(a,field.key,'#00aaff','element')
  expect(b.artisticPattern?.colors[1]).toBe('#00aaff');expect(b.artisticPattern?.colors[0]).toEqual(a.artisticPattern?.colors[0]);expect(b.elements).toEqual(a.elements)
 })
 it('targets unlocked shapes, keeps original fill and clips canvas and SVG',async()=>{
  const d=fixture(),p=d.pages[0],id=p.elements[0].id
  expect(artisticPatternTargets(p).map(t=>t.key)).toEqual(['background',id])
  expect(applyArtisticPattern(p,p.elements[1].id,pattern,'element')).toBe(p)
  d.pages[0]=applyArtisticPattern(p,id,pattern,'element')
  expect(d.pages[0].elements[0]).toMatchObject({artisticPattern:pattern,fill:'#cebb8e'})
  expect(d.pages[0].elements.slice(1)).toEqual(p.elements.slice(1))
  const html=renderToStaticMarkup(<PostRenderer document={d}/>)
  expect(html).toContain('data-artistic-pattern="'+pattern.id+'"');expect(html).toContain('border-radius:50%')
  const ctx=new SvgContext({measure:()=>20})
  await drawSlide(ctx,d,0,{width:500,height:500,loadImage:async()=>null})
  const svg=ctx.toSvg(500,500)
  expect(svg).toContain('<pattern id="art-pattern-');expect(svg).toContain('<path d="'+multi.paths[0][0]+'"');expect(svg).toContain('clip-path')
  expect(collectImageUrls(d,0)).toEqual(collectImageUrls({...d,pages:[p]},0))
 })
 it('round trips, rejects arbitrary asset IDs, malformed channels, geometry and markup',()=>{
  const d=fixture();d.pages[0]=applyArtisticPattern(d.pages[0],'background',pattern,'element')
  expect(parsePostDocument(serializePostDocument(d))).toEqual({ok:true,document:d})
  for(const changed of [{id:'https://example.com/asset'},{colors:[]},{rotation:Infinity},{spacing:2},{strokeWidth:0},{markup:'<script/>'}]){Object.assign(d.pages[0],{artisticPattern:{...pattern,...changed}});expect(parsePostDocument(serializePostDocument(d)).ok).toBe(false)}
 })
 it('generates a transparent, spaced tile with predictable ratio and positioning',()=>{
  const value={...pattern,scale:.2,spacing:.25,rotation:40,position:{x:.1,y:-.1}}
  const a=patternPaint(value)!
  expect(a.width).toBe(multi.width*1.25);expect(a.height).toBe(multi.height*1.25)
  expect(patternTileMarkup(a)).not.toContain('<rect')
  expect(patternTileMarkup(patternPaint({...value,ground:'#f3e0cc'})!)).toContain('<rect')
  const b=patternGeometry(multi,value,1000)
  expect(b.w).toBe(250);expect(b.h).toBe(250*multi.height/multi.width);expect(b.x).toBe(-25)
 })
})
