import {describe,it,expect} from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {alphaRegions,blockingCompositionIssues,compareArtworkPixels,nativeBackground,nativeBackgroundPhoto,recomposeSeparated,reviewedTextLayouts,recommendedText,rasterFrame,approvedBriefLayouts} from './staticLayerTools'
import {blankCreativeBrief,buildExternalDocument,nativeImportPage,selectedFormat,externalAlternatives,importExternalScene,type Detection} from './externalCreative'
import {emptyKit,type BrandKit} from '../carousel/brandKit'
import {customFormat, resizeDocument} from '../carousel/formats'
import {validatePostDocument,type ImageSource,type PostDocument} from '../postDocument'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import {compositionQuality} from '../carousel/composition'
import {slideToSvg,type SvgBackend} from '../carousel/svgExport'
import {createCarouselDocument} from '../carousel/document'

const kit:BrandKit={id:71,name:'Diagnostic packaging',kit:{...emptyKit(),colors:{primary:'#6C213C',secondary:'#E8D5AE',accent:'#D8AA70',background:'#6C213C',text:'#FFFFFF'},font_roles:{heading:'Arial',body:'Arial'}}}
const original:ImageSource={kind:'asset',url:'/original.png',assetId:1}
const art:ImageSource={kind:'asset',url:'/alpha.png',assetId:2}
const brief={...blankCreativeBrief('post'),topic:'Packaging diagnostic',headline:'PAPER BAG\nOPTIONS',copy:'Choose your packaging'}
const f=customFormat(1080,1920),target=selectedFormat(brief)
const line=(partial:Partial<Detection>):Detection=>({text:'PAPER BAG',x:.09,y:.08,width:.48,height:.043,confidence:.96,color:'#43252c',flatFill:'#f8f0df',restoration:'flat',patch:{x:.08,y:.07,width:.51,height:.06},...partial})
const lines=[line({}),line({text:'OPTIONS',y:.137,width:.36,patch:{x:.08,y:.13,width:.39,height:.06}}),line({text:'Choose your packaging',y:.226,height:.023,width:.5,patch:{x:.08,y:.21,width:.55,height:.06}}),line({text:'||',suspect:true,confidence:.95,y:.5})]
const texts=()=>reviewedTextLayouts(lines,[0,1,2],{},f,brief,kit.kit.font_roles,true).map(t=>({...t,color:'#FFFFFF'}))
const page=()=>nativeImportPage(f,{original,name:'Fixture',separated:[{source:art,rect:{x:.17,y:.36,width:.66,height:.43},name:'Separated foreground (reviewed group)'}],texts:texts(),foreground:true,nativeBackground:nativeBackground({kind:'solid',color:'#6C213C',second:'#E8D5AE',opacity:1})},kit)
describe('SG-META-02 native static layers',()=>{
 it('flags a possible false detection even with high OCR confidence and groups compatible multiline copy',()=>{
  expect(recommendedText(lines[3])).toBe(false)
  expect(recommendedText(lines[0])).toBe(true)
  const t=texts()
  expect(t).toHaveLength(2)
  expect(t[0]).toMatchObject({text:'PAPER BAG\nOPTIONS',role:'primary_headline',fontFamily:'Arial'})
  expect(t[1].role).toBe('supporting_text')
  expect(reviewedTextLayouts(lines,[0,1,2],{2:'Reviewed replacement'},f,brief,{},false)).toHaveLength(3)
 })
 it('uses exact approved brief only and produces independently editable text',()=>{
  const t=approvedBriefLayouts(brief,f,kit.kit.font_roles,'#FFFFFF')
  expect(t.map(i=>i.text)).toEqual([brief.headline,brief.copy])
  expect(t[0].fontFamily).toBe('Arial')
 })
 it('tests actual geometry match outside selected text rather than assuming same aspect equals match',()=>{
  const w=16,h=16,a=new Uint8ClampedArray(w*h*4),b=new Uint8ClampedArray(w*h*4)
  for(let i=0;i<w*h;i++){const value=i%w>6&&i%w<10?95:240;for(let c=0;c<3;c++)a[i*4+c]=b[i*4+c]=value;a[i*4+3]=b[i*4+3]=255}
  expect(compareArtworkPixels(a,b,w,h,.5625,.5625,[]).likelyMatch).toBe(true)
  const shifted=new Uint8ClampedArray(b);for(let i=0;i<w*h;i++)for(let c=0;c<3;c++)shifted[i*4+c]=i%w<4?95:240
  expect(compareArtworkPixels(a,shifted,w,h,.5625,.5625,[]).likelyMatch).toBe(false)
  expect(compareArtworkPixels(a,b,w,h,.5625,.8,[]).likelyMatch).toBe(false)
 })
 it('derives actual alpha bounds, splits disconnected regions without clipping, and rejects opaque raster',()=>{
  const w=100,h=100,a=new Uint8ClampedArray(w*h*4)
  for(let y=20;y<75;y++)for(let x=10;x<40;x++)a[(y*w+x)*4+3]=255
  for(let y=25;y<80;y++)for(let x=60;x<90;x++)a[(y*w+x)*4+3]=255
  expect(alphaRegions(a,w,h,false)).toEqual([{x:10,y:20,w:80,h:60}])
  expect(alphaRegions(a,w,h,true)).toHaveLength(2)
  expect(()=>alphaRegions(new Uint8ClampedArray(w*h*4).fill(255),w,h,false)).toThrow('transparent')
  for(let x=39;x<61;x++)a[(40*w+x)*4+3]=255
  expect(alphaRegions(a,w,h,true)).toHaveLength(1)
 })
 it('creates native solid, gradient, pattern and independently opaque replacement image layers',()=>{
  const input={color:'#6C213C',second:'#E8D5AE',opacity:.5}
  expect(nativeBackground({...input,kind:'solid'})).toEqual({kind:'solid',color:'#6C213C80'})
  expect(nativeBackground({...input,kind:'gradient'})).toMatchObject({kind:'gradient',stops:[{offset:0,color:'#6C213C80'},{offset:1,color:'#E8D5AE80'}]})
  expect(nativeBackground({...input,kind:'pattern'})).toMatchObject({kind:'pattern',pattern:'grain',background:'#6C213C80'})
  expect(nativeBackgroundPhoto({...input,kind:'image',image:art})).toMatchObject({type:'image',opacity:.5,source:art,width:1,height:1,fit:'cover'})
 })
 it('preserves source, actual geometry and integrated branding with no overlay; supports real CDE edit and undo',()=>{
  const p=page(),doc=buildExternalDocument(brief,kit,[p])
  expect(validatePostDocument(doc).ok).toBe(true)
  expect(p.elements.filter(e=>e.role==='brand_logo')).toHaveLength(0)
  expect(p.elements.find(e=>!e.visible)).toMatchObject({source:original,locked:true})
  const foreground=p.elements.find(e=>e.name.startsWith('Separated'))!
  expect(foreground).toMatchObject({x:.17,y:.36,width:.66,height:.43,fit:'contain',source:art,lockAspect:true})
  const s=editorReducer(initialState(doc,'forest',p.id),{type:'updateElement',id:foreground.id,patch:{x:.2,opacity:.8,rotation:5}})
  expect(s.doc.pages[0].elements.find(e=>e.id===foreground.id)).toMatchObject({x:.2,opacity:.8,rotation:5})
  expect(editorReducer(s,{type:'undo'}).doc.pages[0].elements.find(e=>e.id===foreground.id)).toMatchObject({x:.17,opacity:1,rotation:0})
 })
 it('uses actual CIQE whole-canvas allocation without stretching products for a 9:16 to 4:5 and other formats',()=>{
  const p=page(),base={...buildExternalDocument(brief,kit,[p]),format:f}
  for(const [w,h] of [[1080,1350],[1080,1080],[1080,1920],[1920,1080]]){
   const to=customFormat(w,h),fitted=resizeDocument(base,to,'fit').pages[0],options=recomposeSeparated(fitted,to)
   expect(options.length).toBeGreaterThan(0)
   expect(options.every(c=>!blockingCompositionIssues(c.page,to).length)).toBe(true)
   for(const c of options){
    const e=c.page.elements.find(e=>e.name.startsWith('Separated'))!
    expect(e).toMatchObject({type:'image',fit:'contain',source:art})
    expect(validatePostDocument({...base,format:to,pages:[c.page]}).ok).toBe(true)
   }
  }
  const fit=rasterFrame(f,target,'fit');expect(fit.width).toBeLessThan(1);expect(fit.height).toBe(1)
  expect(rasterFrame(f,target,'crop')).toEqual({x:0,y:0,width:1,height:1})
  expect(JSON.stringify(base.pages[0])).toBe(JSON.stringify(p))
 })
 it('retains separately editable carousel slides and native reel artwork references; variants remain temporary',()=>{
  const p=page(),c=buildExternalDocument({...brief,target:'carousel'},kit,[p,page()])
  expect(c.pages).toHaveLength(2)
  expect(validatePostDocument(c).ok).toBe(true)
  const fdoc=buildExternalDocument(brief,kit,[p])
  const v=externalAlternatives(fdoc,kit,'respect')
  expect(v.length).toBeLessThanOrEqual(4)
  const reel=createCarouselDocument({title:'Test reel',layouts:['statement']})
  const copy=importExternalScene(reel,reel.pages[0].id,fdoc,kit.id)
  expect(copy.pages[0].elements.some(e=>e.visible&&e.name.startsWith('Separated'))).toBe(true)
  expect(validatePostDocument(copy).ok).toBe(true)
 })
})

// Optional actual exported evidence: generated diagnostic and OCR results from
// the local backend tests. No customer data, browser or provider required.
const evidence=process.env.SG_META_02_EVIDENCE
it.skipIf(!evidence)('exports the actual locally separated foreground and native text through the existing CDE SVG renderer',async()=>{
 const dir=evidence!,meta=JSON.parse(readFileSync(join(dir,'meta.json'),'utf8'))
 const mask=readFileSync(join(dir,'alpha.rgba')),data=new Uint8ClampedArray(mask.buffer,mask.byteOffset,mask.byteLength)
 const region=alphaRegions(data,1080,1920,false)[0]
 expect(region).toEqual(meta.crop)
 const rect={x:region.x/1080,y:region.y/1920,width:region.w/1080,height:region.h/1920}
 const layerTexts=reviewedTextLayouts(meta.lines,meta.selected,{},f,brief,kit.kit.font_roles,true).map(t=>({...t,color:'#FFFFFF'}))
 const p=nativeImportPage(f,{original,name:'Diagnostic',separated:[{source:art,rect,name:'Separated foreground (reviewed group)'}],texts:layerTexts,foreground:true,nativeBackground:{kind:'solid',color:'#6C213C'}},kit)
 const base={...buildExternalDocument(brief,kit,[p]),format:f}
 const adapted=resizeDocument(base,target,'fit'),alternatives=recomposeSeparated(adapted.pages[0],target)
 expect(alternatives.length).toBeGreaterThan(0)
 const native:PostDocument={...adapted,pages:[alternatives[0].page]}
 expect(validatePostDocument(native).ok).toBe(true)
 const cropped=readFileSync(join(dir,'foreground.png'))
 const backend:SvgBackend={measure:(font,text)=>text.length*parseFloat(/([\d.]+)px/.exec(font)?.[1]??'10')*.52,loadImage:async url=>url==='/alpha.png'?{width:region.w,height:region.h,href:'data:image/png;base64,'+cropped.toString('base64')}:null}
 const svg=await slideToSvg(native,0,backend)
 expect(svg.svg).toContain('PAPER BAG');expect(svg.svg).toContain('OPTIONS');expect(svg.svg).toContain('Choose your packaging');expect(svg.svg).toContain('data:image/png;base64,');expect(svg.svg).toContain('#6c213c')
 writeFileSync(join(dir,'native-4x5.svg'),svg.svg)
 writeFileSync(join(dir,'native-4x5.json'),JSON.stringify(native,null,2))
 writeFileSync(join(dir,'composition.json'),JSON.stringify({alternatives:alternatives.map(a=>a.name),quality:compositionQuality(native.pages[0],target),warnings:svg.warnings,region},null,2))
})
