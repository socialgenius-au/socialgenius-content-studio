import {describe,it,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {CREATIVE_FRAMES,creativeFramePreset} from './creativeFrameCatalog'
import {applyCreativeFrame,presetCreativeFrame,frameTargets} from './creativeFrameDesign'
import {frameArtwork,frameSurface,RECT_FRAME} from './creativeFramePaint'
import {createCarouselDocument} from './document'
import {makeShape,makeText,makeImage,updateElement} from './ops'
import {colorFields,recolorPage} from './creativeColors'
import {presetTexture} from './textureDesign'
import {TEXTURES} from './textureCatalog'
import {ARTISTIC_PATTERNS} from './artisticPatternCatalog'
import {presetArtisticPattern} from './artisticPatternDesign'
import {parsePostDocument,serializePostDocument,type ImageElement} from '../postDocument'
import {collectImageUrls,drawSlide} from './rasterize'
import {SvgContext} from './svgExport'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import PostRenderer from '../../pages/post-creator-v2/canvas/PostRenderer'
import FrameEditor from '../../pages/carousel-creator/components/FrameEditor'
const deco=presetCreativeFrame(creativeFramePreset('deco-chamfer')!)
const photo=makeImage({id:'photo',name:'Portrait',mask:'circle',source:{kind:'asset',url:'/portrait.webp'},frameFill:'#d4c3a6'})
const fixture=()=>{
 const d=createCarouselDocument({layouts:['cover']})
 d.pages[0].background={kind:'gradient',angle:35,stops:[{offset:0,color:'#f5e6cd'},{offset:1,color:'#987e56'}]}
 d.pages[0].texture=presetTexture(TEXTURES[0]);d.pages[0].artisticPattern=presetArtisticPattern(ARTISTIC_PATTERNS[0])
 d.pages[0].elements=[makeShape({id:'rect',name:'Rectangle',shape:'rect',fill:'#cebb8e'}),makeShape({id:'locked',locked:true,fill:'#373b25'}),structuredClone(photo),makeText(d.format,{content:'Hero',style:{color:'#26372c',fontFamily:'Georgia',fontSize:.08,fontWeight:400,lineHeight:1.15,align:'left'}})]
 return d
}
describe('Creative borders and frames',()=>{
 it('offers 30 different vector artworks, each with geometry and a valid preset',()=>{
  expect(CREATIVE_FRAMES).toHaveLength(30);expect(new Set(CREATIVE_FRAMES.map(p=>p.id)).size).toBe(30)
  const pictures=CREATIVE_FRAMES.map(p=>frameArtwork(presetCreativeFrame(p),1080,1350)!)
  expect(new Set(pictures.map(a=>JSON.stringify(a.items))).size).toBe(30)
  for(const a of pictures){expect(a.items.length).toBeGreaterThan(0);expect(a.items.every(p=>!p.d.includes('NaN')&&!p.d.includes('Infinity'))).toBe(true)}
 })
 it('preserves the gradient, patterns, texture, text and photo when adding and removing canvas frames',()=>{
  const p=fixture().pages[0],next=applyCreativeFrame(p,'canvas',deco,'element')
  expect(next.background).toEqual(p.background);expect(next.artisticPattern).toEqual(p.artisticPattern);expect(next.texture).toEqual(p.texture);expect(next.elements).toEqual(p.elements);expect(next.creativeFrame).toEqual(deco);expect(p.creativeFrame).toBeUndefined()
  expect(applyCreativeFrame(next,'canvas',undefined,'theme')).toEqual(p)
 })
 it('allows independent primary and accent colours and global coordination without moving artwork',()=>{
  const p=fixture().pages[0],a=applyCreativeFrame(p,'canvas',deco,'element')
  const field=colorFields(a).find(f=>f.label==='Canvas · frame accent')!
  const b=recolorPage(a,field.key,'#ff0033','element')
  expect(b.creativeFrame?.accent).toBe('#ff0033');expect(b.creativeFrame?.primary).toBe(a.creativeFrame?.primary);expect(b.elements).toEqual(a.elements)
  const c=applyCreativeFrame(b,'canvas',{...deco,primary:'#9f417e'},'theme')
  expect(c.background).not.toEqual(p.background);expect(c.elements[1]).toEqual(p.elements[1]);expect(c.elements[2]).toMatchObject({source:photo.source,mask:photo.mask,x:photo.x,y:photo.y})
  const d=applyCreativeFrame(c,'canvas',{...c.creativeFrame!,thickness:.012,inset:.1,corner:.08},'theme')
  expect(d.elements).toEqual(c.elements);expect(d.background).toEqual(c.background)
 })
 it('targets unlocked surfaces and preserves frames when replacing an image or changing its mask',()=>{
  const d=fixture(),p=d.pages[0]
  expect(frameTargets(p).map(t=>t.key)).toEqual(['canvas','rect','photo'])
  expect(applyCreativeFrame(p,'locked',deco,'element')).toBe(p)
  d.pages[0]=applyCreativeFrame(p,'photo',deco,'element')
  const patch:Partial<ImageElement>={source:{kind:'asset',url:'/new.webp'},mask:'rounded'}
  const changed=updateElement(d,p.id,'photo',patch)
  expect(changed.pages[0].elements[2]).toMatchObject({creativeFrame:deco,source:{kind:'asset',url:'/new.webp'},mask:'rounded'})
  expect(collectImageUrls(changed,0)).toContain('/new.webp')
  const oval=frameArtwork(deco,400,600,frameSurface(photo,1080))!
  expect(oval.clip).toContain(' A ');expect(oval.items).toHaveLength(2)
  expect(frameArtwork(deco,400,600,RECT_FRAME)!.items[0].d).not.toBe(oval.items[0].d)
 })
 it('keeps overlay paths visible on screen and exports editable vectors with clipping and paint order',async()=>{
  const d=fixture(),p=d.pages[0]
  d.pages[0]=applyCreativeFrame(applyCreativeFrame(p,'photo',deco,'element'),'canvas',presetCreativeFrame(creativeFramePreset('heritage-rosette')!),'element')
  const html=renderToStaticMarkup(<PostRenderer document={d}/>)
  expect(html).toContain('data-creative-frame="deco-chamfer"');expect(html).toContain('data-creative-frame="heritage-rosette"');expect(html).toContain('pointer-events:none');expect(html).toContain('/portrait.webp')
  const ctx=new SvgContext({measure:()=>20})
  await drawSlide(ctx,d,0,{width:500,height:625,loadImage:async()=>null})
  const svg=ctx.toSvg(500,625)
  expect(svg).toContain('id="creative-frame-');expect(svg.match(/data-creative-frame=""/g)).toHaveLength(2);expect(svg).toContain('clip-path="url(#creative-frame-');expect(svg.lastIndexOf('data-creative-frame=""')).toBeGreaterThan(svg.lastIndexOf('</text>'))
 })
 it('round trips & rejects invalid or unsafe values',()=>{
  const d=fixture();d.pages[0]=applyCreativeFrame(d.pages[0],'canvas',deco,'element')
  expect(parsePostDocument(serializePostDocument(d))).toEqual({ok:true,document:d})
  for(const changed of [{id:'https://bad.com/f.svg'},{thickness:0},{gap:0},{corner:1},{inset:-1},{opacity:1.1},{primary:'url(evil)'},{markup:'<path/>'}]){
   d.pages[0].creativeFrame={...deco,...changed};expect(parsePostDocument(serializePostDocument(d)).ok).toBe(false)
  }
 })
 it('uses a single undoable history entry and restores the exact prior design',()=>{
  const d=fixture(),page=d.pages[0],initial=initialState(d,'default')
  const updated={...d,pages:[applyCreativeFrame(page,'canvas',deco,'element')]}
  const applied=editorReducer(initial,{type:'commitDoc',doc:updated,activeSlideId:page.id})
  expect(applied.doc.pages[0].creativeFrame).toEqual(deco)
  expect(editorReducer(applied,{type:'undo'}).doc).toEqual(d)
 })
 it('renders the live-preview controls, styles, channel controls and sliders',()=>{
  const p=fixture().pages[0],noop=()=>{}
  const html=renderToStaticMarkup(<FrameEditor page={p} owner={null} onClose={noop} onPreview={noop} onApply={noop}/>)
  expect(html).toContain('Creative borders &amp; frames');expect(html).toContain('Frame library');expect(html).toContain('Frame Chamfered gold');expect(html).toContain('Frame Corner flourishes');expect(html).toContain('Frame opacity');expect(html).toContain('Thickness');expect(html).toContain('Inset / margin');expect(html).toContain('Detail spacing');expect(html).toContain('Only frame');expect(html).toContain('Whole design')
 })
 it('keeps geometry finite even with extreme valid values and very narrow or wide formats',()=>{
   for(const p of CREATIVE_FRAMES){for(const [w,h] of [[12,900],[2000,130],[1080,1920]]){const a=frameArtwork({...presetCreativeFrame(p),thickness:.035,gap:.07,inset:.18,corner:.2},w,h)!;expect(a.items.every(x=>!x.d.includes('NaN')&&!x.d.includes('Infinity')&&x.d.length>0)).toBe(true)}}
 })
})
