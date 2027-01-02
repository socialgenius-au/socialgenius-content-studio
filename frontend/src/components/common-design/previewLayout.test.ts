import {describe,expect,it} from 'vitest'
import {previewScale,previewBox,previewPresentation,previewAvailableHeight,previewArtworkHeight} from './previewLayout'
import {previewPlatformFor,previewPlacements,matchingPreviewPlacement,incompatibility} from './previewPlatforms'
import {previewPosition} from './previewDocument'
import type {PostDocument} from '../../lib/postDocument'

describe('ULP-FIX-03 native selection and proportional preview',()=>{
 const formats=[
  ['instagram','square','image',1080,1080],
  ['instagram','feed_portrait','image',1080,1350],
  ['instagram','carousel','carousel',1080,1350],
  ['instagram','reel_story','video',1080,1920],
  ['youtube','standard','video',1920,1080],
 ] as const
 it.each(formats)('automatically detects %s %s (%s) at %i × %i',(platformKey,formatKey,kind,width,height)=>{
  const platform=previewPlatformFor(platformKey)
  const options=previewPlacements(platform,kind)
  const p=matchingPreviewPlacement(platform,kind,{platformKey,formatKey,width,height},options)
  expect(p.width/p.height).toBeCloseTo(width/height,5)
  expect(p.kind).toBe(kind)
  expect(incompatibility(p,kind,kind==='carousel'?3:1,width,height)).toBe('')
  expect(previewPresentation(width/height,p.width/p.height,true,false,false)).toEqual({ratio:width/height,crop:false})
 })
 it('uses real dimensions if legacy format metadata disagrees',()=>{
  const instagram=previewPlatformFor('instagram')
  const p=matchingPreviewPlacement(instagram,'image',{platformKey:'instagram',formatKey:'square',width:1080,height:1350})
  expect(p.width/p.height).toBe(.8)
 })
 it('honours the registry platform key and video transports without a format key',()=>{
  expect(previewPlatformFor('google_business').key).toBe('google-business')
  for(const [width,height] of [[1080,1080],[1080,1350],[1080,1920]]){
   const p=matchingPreviewPlacement(previewPlatformFor('instagram'),'video',{width,height})
   expect(p.width/p.height).toBeCloseTo(width/height,5)
  }
 })
 it.each([[1080,1080],[1080,1350],[1080,1920],[1920,1080]])('fits %i × %i across narrow, wide, mobile, desktop and fullscreen available bounds',(width,height)=>{
  for(const [panelW,panelH,chromeH] of [[245,410,190],[370,620,230],[580,480,180],[590,930,220],[180,270,170]]){
   const availableHeight=previewAvailableHeight(panelH,chromeH)
   const scale=previewScale(width,height,panelW,availableHeight)
   const box=previewBox(width,height,panelW,availableHeight)
   expect(scale).toBe(Math.min(panelW/width,(panelH-chromeH)/height))
   expect(box.width).toBeLessThanOrEqual(panelW+.00001)
   expect(box.height+chromeH).toBeLessThanOrEqual(panelH+.00001)
   expect(box.width/box.height).toBeCloseTo(width/height,12)
   // The native SlideView's entire canvas is within the aperture, including
   // all four corners; its original normalized element positions are unchanged.
   expect(previewBox(width,height,box.width,box.height)).toEqual(box)
  }
 })
 it('prioritises the artwork on short screens and allows surrounding caption chrome to scroll',()=>{
  const short=previewArtworkHeight(245,229)
  expect(short).toBeGreaterThanOrEqual(176)
  const portrait=previewBox(1080,1350,310,short)
  expect(portrait.width).toBeGreaterThan(140)
  expect(portrait.width/portrait.height).toBeCloseTo(.8,10)
  expect(portrait.height).toBeLessThanOrEqual(245)
  expect(previewArtworkHeight(800,110)).toBe(690)
  expect(previewArtworkHeight(245,229,true)).toBe(16)
 })
 it('defaults to the complete original and only crops for explicit placement simulation',()=>{
  const whole=previewPresentation(.8,1,true,false,false)
  expect(whole).toEqual({ratio:.8,crop:false})
  const actual=previewPresentation(.8,1,false,false,false)
  expect(actual).toEqual({ratio:1,crop:true})
  expect(previewBox(.8,1,1,1,true).height).toBe(1.25)
  expect(previewBox(.8,1,1,1).width).toBe(.8)
  expect(previewPresentation(.8,.5625,true,false,true)).toEqual({ratio:.5625,crop:false})
  expect(previewPresentation(.8,1,false,true,false)).toEqual({ratio:.8,crop:false})
 })
 it('preserves a multi-slide document through page navigation and bounds recalculation',()=>{
  const doc={format:{platformKey:'instagram',formatKey:'carousel',width:1080,height:1350},pages:[{id:'one'},{id:'two'},{id:'three'}]} as PostDocument
  const before=JSON.stringify(doc)
  const placement=matchingPreviewPlacement(previewPlatformFor('instagram'),'carousel',doc.format)
  for(const [i,page] of doc.pages.entries()){
   expect(previewPosition(doc,i,page.id)).toEqual({index:i,pageId:page.id})
   const fitted=previewBox(doc.format.width,doc.format.height,330,400)
   expect(fitted.width/fitted.height).toBe(placement.width/placement.height)
  }
  expect(JSON.stringify(doc)).toBe(before)
 })
})
