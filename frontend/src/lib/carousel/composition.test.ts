import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeImage,makeText,duplicateSlide,updateElement,makeShape} from './ops'
import {analysePixels,compositionAlternatives,convertImageMode,convertTextMode,DEFAULT_SUBJECT_OPACITY,depthGlyphOpacity,depthRevealStops,effectiveTextBox,fittedTextFont,imageMode,insertImageMode,projectedSubject,rearrangeLayout,scaleTextStyle,setTextFit,recommendReadability,subjectForText,validSubjectPolygon} from './composition'
import {parsePostDocument,serializePostDocument,type PostDocument,type PostPage,type ImageElement,type TextElement} from '../postDocument'
import {themeById,LAYOUTS} from './layouts'

import {mapMediaUrls,remapMedia} from './projectFile'
import {gradientTargets} from './gradientDesign'
import {textureTargets} from './textureDesign'
import {artisticPatternTargets} from './artisticPatternDesign'
import {applyScopedDesign} from '../../pages/carousel-creator/designScope'
const d=createCarouselDocument({title:'Paper bag fixture',layouts:['cover']})
const image=makeImage({id:'photo',name:'Original photo',source:{kind:'asset',assetId:1,url:'/photo.jpg'},x:.12,y:.23,width:.53,height:.44,zoom:1.8,focal:{x:.4,y:.6},rotation:12})
const text=makeText(d.format,{id:'headline',role:'primary_headline',content:'How a Paper Bag Is Made',x:.12,y:.2,width:.7,height:.25,style:{fontFamily:'Montserrat',fontSize:.085,fontWeight:700,lineHeight:1.1,color:'#FFFFFF',align:'left'},autoSize:'fixed'})
const page:PostPage={...d.pages[0],background:{kind:'solid',color:'#101010'},elements:[image,text]}
const document=(p=page):PostDocument=>({...d,pages:[p]})
const photo=(p:PostPage)=>p.elements.find(e=>e.id==='photo') as ImageElement
describe('COMMON composition modes and persistence',()=>{
 it('background uses the identical source, full bleed, independent layer, and reversible geometry',()=>{
  const p=convertImageMode(page,image.id,'background'),b=photo(p)
  expect(b).toMatchObject({id:image.id,source:image.source,x:0,y:0,width:1,height:1,zoom:image.zoom,dimensionsLocked:true,rotation:0})
  expect(p.background).toEqual(page.background);expect(p.elements[0].id).toBe(image.id)
  const restored=photo(convertImageMode(p,image.id,'independent'))
  expect(restored).toMatchObject({x:image.x,y:image.y,width:image.width,height:image.height,rotation:image.rotation,source:image.source,zoom:image.zoom,focal:image.focal})
 })
 it('a transparent shape clips independently and retains original asset',()=>{
  const p=convertImageMode(page,image.id,'shape'),i=photo(p)
  expect(i.mask).toBe('rounded');expect(i.composition?.container?.fillOpacity).toBe(0)
  expect(i.composition?.container?.border).toBeUndefined();expect(i.composition?.imageOpacity??1).toBe(1)
  expect(imageMode(i)).toBe('shape')
  const o=updateElement(document(p),p.id,i.id,{composition:{...i.composition!,imageOpacity:.42}} as any)
  expect(photo(o.pages[0]).composition?.container?.fillOpacity).toBe(0)
  expect(photo(o.pages[0]).composition?.imageOpacity).toBe(.42)
 })
 it('one existing asset can be inserted as each mode',()=>{
  for(const mode of ['background','independent','shape'] as const){
   const p=insertImageMode({...page,elements:[text]},image,mode)
   expect(imageMode(photo(p))).toBe(mode);expect(photo(p).source).toEqual(image.source)
  }
 })
 it('locked objects are not converted',()=>{const p={...page,elements:[{...image,locked:true},text]};expect(convertImageMode(p,image.id,'shape')).toBe(p)})
 it('three text modes preserve content, typography and IDs; transparent text chip default',()=>{
  for(const mode of ['background','independent','shape'] as const){
   const t=convertTextMode(text,mode)
   expect(t.content).toBe(text.content);expect(t.style).toEqual(text.style);expect(t.id).toBe(text.id);expect(t.composition?.mode).toBe(mode)
   if(mode==='shape')expect(t.composition?.boxOpacity).toBe(0)
  }
 })
 it('a visible text shape can be hidden by conversion and restored without losing its paint',()=>{
  const t=convertTextMode(text,'shape')
  const chip={...t,composition:{...t.composition!,boxOpacity:.6}}
  const independent=convertTextMode(chip,'independent')
  expect(effectiveTextBox(independent)).toBeUndefined()
  expect(effectiveTextBox(convertTextMode(independent,'shape'))).toEqual(chip.box)
 })
 it('gradient reveal interpolates masked glyph alpha without changing its default opacity',()=>{
  expect(depthRevealStops({subjectOpacity:.3,intensity:1,feather:1})).toEqual([[0,0],[0,0],[1,1],[1,1]])
  expect(depthRevealStops({subjectOpacity:.3,intensity:0,feather:1}).every(v=>v[1]===1)).toBe(true)
 })
 it('validates new optional properties and rejects invalid opacity',()=>{
  const p=convertImageMode(page,image.id,'shape')
  expect(parsePostDocument(serializePostDocument(document(p))).ok).toBe(true)
  const i=photo(p);const invalid={...p,elements:[{...i,composition:{...i.composition!,imageOpacity:1.1}},text]}
  expect(parsePostDocument(serializePostDocument(document(invalid))).ok).toBe(false)
 })
 it('retains properties on duplicate slide and serialization',()=>{
  const p=convertImageMode(page,image.id,'shape'),next=duplicateSlide(document(p),p.id).doc
  expect(next.pages[1].elements[0].id).not.toBe(image.id)
  expect((next.pages[1].elements[0] as ImageElement).composition).toEqual(photo(p).composition)
  expect(parsePostDocument(serializePostDocument(next)).ok).toBe(true)
 })
 it('exposes existing gradients, textures and patterns to the image container',()=>{
  const p=convertImageMode(page,image.id,'shape')
  for(const list of [gradientTargets(p),textureTargets(p),artisticPatternTargets(p)])expect(list.find(v=>v.owner===image.id)?.path).toContain('container')
 })
 it('text proportional resize preserves ratios including line height',()=>{
  const patch=scaleTextStyle(text,1.5)
  expect(patch.style?.fontSize).toBeCloseTo(text.style.fontSize*1.5)
  expect(patch.style?.lineHeight).toBe(text.style.lineHeight)
 })
 it('auto-fit computes a smaller font but never changes stored content',()=>{
  const t=setTextFit({...text,width:.15,height:.06,content:'Long headline text, with a second line too'},'auto-fit',d.format)
  expect(fittedTextFont(t,.15*1080,.06*1350,1080)).toBeLessThan(t.style.fontSize)
  expect(t.content).toContain('Long headline')
 })
 it('layout change retains every content object and background, locked items and styles',()=>{
  const p={...page,elements:[image,text,makeShape({id:'locked',locked:true})]}
  for(const {id} of LAYOUTS){
   const next=rearrangeLayout(p,d.format,id,themeById('ink'))
   expect(next.background).toEqual(p.background)
   expect(next.elements.map(e=>e.id)).toEqual(p.elements.map(e=>e.id))
   expect((next.elements[1] as TextElement).content).toBe(text.content)
   expect((next.elements[1] as TextElement).style).toEqual(text.style)
   expect(next.elements[2]).toBe(p.elements[2])
  }
 })
 it('four placement alternatives never mutate the original or rewrite text',()=>{
  const original=JSON.stringify(page)
  const a=compositionAlternatives(page,d.format,text.id)
  expect(a).toHaveLength(4);expect(a.map(v=>v.score)).toEqual(a.map(v=>v.score).sort((a,b)=>a-b))
  expect(a.every(v=>(v.page.elements[1] as TextElement).content===text.content)).toBe(true)
  expect(JSON.stringify(page)).toBe(original)
 })
 it('offers four source-preserving crop alternatives for background images',()=>{
  const p=convertImageMode(page,image.id,'background')
  const options=compositionAlternatives(p,d.format,image.id)
  expect(options).toHaveLength(4);expect(options.every(a=>photo(a.page).source===image.source)).toBe(true)
  expect(new Set(options.map(v=>photo(v.page).zoom)).size).toBeGreaterThan(1)
 })
 it('contrast recommends local lightening or darkening, never rewriting the text',()=>{
  const samples=[{x:.4,y:.3,detail:.18,luminance:.85}]
  expect(recommendReadability(text,d.format,samples,'#FFFFFF')?.color).toBe('#000000')
  expect(recommendReadability(text,d.format,[{...samples[0],luminance:.05}],'#000000')?.color).toBe('#FFFFFF')
 })
 it('preserves original layer index and chooses newest background as the active picture',()=>{
  const p={...page,elements:[text,image]}
  const bg=convertImageMode(p,image.id,'background')
  expect(convertImageMode(bg,image.id,'independent').elements.map(e=>e.id)).toEqual([text.id,image.id])
  const newer=insertImageMode(bg,{...image,id:'newer'},'background')
  expect(newer.elements.map(e=>e.id)).toEqual([image.id,'newer',text.id])
 })
 it('ranks detail by actual pixels',()=>{
  const px=new Uint8ClampedArray(12*12*4)
  for(let y=0;y<12;y++)for(let x=0;x<12;x++){const i=(y*12+x)*4;px[i]=px[i+1]=px[i+2]=x<6?100:(x+y)%2===0?255:0;px[i+3]=255}
  const s=analysePixels(px,12,12,2)
  expect(s[1].detail).toBeGreaterThan(s[0].detail)
 })
 it('scope copies image opacity without touching media or explicit overrides unless approved',()=>{
  const src=photo(convertImageMode(page,image.id,'shape'))
  const t={...src,id:'other_photo',source:{kind:'asset' as const,url:'/other.jpg'},composition:{...src.composition!,imageOpacity:.9}}
  const doc={...document({...page,elements:[{...src,composition:{...src.composition!,imageOpacity:.4}}]}),pages:[{...page,elements:[{...src,composition:{...src.composition!,imageOpacity:.4}}]},{...page,id:'other_page',elements:[t]}]}
  const req={pageId:page.id,elementId:src.id,scope:'all' as const,pageIds:[],property:'imageOpacity' as const,textTarget:'corresponding' as const}
  expect(applyScopedDesign(doc,{...req,replaceOverrides:false}).doc).toBe(doc)
  const n=applyScopedDesign(doc,{...req,replaceOverrides:true}).doc.pages[1].elements[0] as ImageElement
  expect(n.composition?.imageOpacity).toBe(.4);expect(n.source).toEqual(t.source)
 })
})
describe('manual still-photo subject mask and selective reveal',()=>{
 const background=convertImageMode(page,image.id,'background')
 const points=[{x:.2,y:.2},{x:.8,y:.2},{x:.8,y:.8},{x:.2,y:.8}]
 const masked:PostPage={...background,subjectMask:{sourceUrl:'/photo.jpg',sourceWidth:800,sourceHeight:800,points}}
 it('30% remaining subject opacity means a 70% glyph contribution inside the outline',()=>{expect(DEFAULT_SUBJECT_OPACITY).toBe(.3);expect(depthGlyphOpacity(.3)).toBeCloseTo(.7);expect(depthGlyphOpacity(1)).toBe(0);expect(depthGlyphOpacity(0)).toBe(1)})
 it('transforms source outline after crop and zoom and maps it to text coordinates after movement',()=>{
  const a=projectedSubject(masked,1080,1350)!
  const moved={...masked,elements:masked.elements.map(e=>e.id===image.id?{...e,zoom:2.5}:e)} as PostPage
  const b=projectedSubject(moved,1080,1350)!
  expect(b).not.toEqual(a)
  expect(subjectForText(a,200,50,400,200,0)[0].x).toBeCloseTo(a[0].x-200)
  expect(subjectForText(a,300,50,400,200,0)[0].x).toBeCloseTo(a[0].x-300)
 })
 it('mask is ignored when the background source changes and invalid points are rejected',()=>{
  expect(projectedSubject({...masked,elements:masked.elements.map(e=>e.id===image.id?{...e,source:{kind:'asset',url:'/changed.jpg'}}:e)} as PostPage,500,500)).toBeNull()
  expect(validSubjectPolygon([{x:1.1,y:0},...points])).toBe(false)
 })
 it('mask follows exported project URL cleaning and media re-import',()=>{
  const clean=mapMediaUrls(document(masked),u=>u+'?clean')
  expect(clean.pages[0].subjectMask?.sourceUrl).toBe('/photo.jpg?clean')
  const result=remapMedia(document(masked),()=>({assetId:12,url:'/new.jpg'}))
  expect(result.doc.pages[0].subjectMask?.sourceUrl).toBe('/new.jpg')
  expect(projectedSubject(result.doc.pages[0],500,500)).not.toBeNull()
 })
})
