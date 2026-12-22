import {describe,it,expect} from 'vitest'
import {paletteSuggestions,paletteAnchors,paletteDocument,type PaletteLocks,type PaletteMode} from './paletteIntelligence'
import {createCarouselDocument} from './document'
import {makeImage,makeText,makeShape} from './ops'
import {compositionQuality,proportionalCompositionAlternatives,displayedTextSize,compositionTextHeight,type VisualSamples} from './composition'
import {localCompression,acceptCompression,restoreCompression,parseCompression} from './contentCompression'
import {parsePostDocument,serializePostDocument,type PostPage,type TextElement} from '../postDocument'
import {semanticTextRole} from './textRoles'
import {platformDocumentForFormat,keepTemporaryPlatform,hasTemporaryPlatform,releaseTemporaryPlatform,previewFormat} from '../../pages/post-creator-v2/platformPreview'
const brand={primary:'#193b68',secondary:'#2b987c',accent:'#b6822f'}
const anchors=paletteAnchors(brand)
const modes:PaletteMode[]=['respect','inspired','freedom']
const locks:PaletteLocks[]=[[false,false,false],[true,false,false],[false,true,false],[false,false,true],[true,true,false],[true,false,true],[false,true,true]]
describe('shared selective palettes',()=>{
 it.each(modes)('%s gives four recommended and sixteen distinct alternatives for every unlocked selection',mode=>{
  for(const locked of locks){
   const ps=paletteSuggestions(mode,brand,'industrial packaging business',{anchors,locked})
   expect(ps.length,mode+locked.join(',')).toBe(20)
   expect(new Set(ps.map(p=>p.colors.join('/'))).size).toBe(20)
   for(const p of ps)locked.forEach((v,i)=>{if(v)expect(p.colors[i]).toBe(anchors[i])})
  }
 })
 it('expands the initial library, supports no kit and retains all locked roles',()=>{
  expect(paletteSuggestions('freedom',{},'',{count:36})).toHaveLength(36)
  expect(paletteSuggestions('freedom',{},'',{locked:[true,true,true]})).toEqual([])
  for(const locked of locks)expect(paletteSuggestions('respect',{primary:'#000000'},'',{anchors:['#000000','#222222','#333333'],locked}).length).toBeGreaterThanOrEqual(20)
 })
 it('applies semantic paints without mutation, photo/logo replacement or locked element changes',()=>{
  const d=createCarouselDocument({layouts:['cover','cover']})
  const logo=makeImage({role:'brand_logo',lockAspect:true,frameFill:'#f2ede2'}),lock=makeText(d.format,{locked:true}),photo=makeImage({source:{kind:'asset',url:'/studio-showcase/product.jpg'}})
  const title=makeText(d.format,{role:'primary_headline',content:'Headline'})
  d.pages[0].elements=[title,photo,logo,lock]
  const before=structuredClone(d)
  const p=paletteSuggestions('freedom')[0],out=paletteDocument(d,d.pages[0].id,[],p,'slide',null,false)
  expect(d).toEqual(before);expect(out.pages[1]).toEqual(before.pages[1]);expect(out.pages[0].elements.slice(1)).toEqual(before.pages[0].elements.slice(1))
  expect(out.pages[0].elements[0]).not.toEqual(title)
 })
})
describe('proportional reading order and recovery',()=>{
 const d=createCarouselDocument({layouts:['cover']})
 const photo=makeImage({id:'photo',source:{kind:'asset',url:'/studio-showcase/workspace.jpg'},x:.08,y:.08,width:.35,height:.23})
 const title=makeText(d.format,{id:'headline',name:'Headline',role:'supporting_text',content:'How paper bags are made',x:.14,y:.64,width:.72,height:.13})
 const body=makeText(d.format,{id:'paragraph',name:'Paragraph',role:'primary_headline',content:'Paper fibres are shaped and folded in order to produce sturdy bags. Handles are then attached prior to final quality inspection.',x:.08,y:.10,width:.21,height:.10})
 const line=makeShape({id:'rule',name:'Heading rule',shape:'rect',x:.14,y:.775,width:.34,height:.008})
 const page:PostPage={...d.pages[0],background:{kind:'solid',color:'#f5efe4'},elements:[body,photo,line,title]}
 it('moves headline before its paragraph and rule with it without changing wording or source',()=>{
  expect(semanticTextRole(title)).toBe('hero');expect(semanticTextRole(body)).toBe('paragraph')
  const samples:VisualSamples=[];samples.imageAspect=1.4
  const options=proportionalCompositionAlternatives(page,d.format,samples)
  expect(options.length).toBeGreaterThanOrEqual(3)
  const choice=options.find(p=>p.id==='proportion-top-image')??options.find(p=>p.id.startsWith('proportion-split'))!
  const a=choice.page.elements.find(e=>e.id==='headline') as TextElement,b=choice.page.elements.find(e=>e.id==='paragraph') as TextElement,r=choice.page.elements.find(e=>e.id==='rule')!
  expect(a.y).toBeLessThan(b.y);expect(r.y).toBeGreaterThan(a.y);expect(r.y).toBeLessThan(b.y)
  expect(a.content).toBe(title.content);expect(b.content).toBe(body.content)
  expect(choice.page.elements.find(e=>e.id==='photo')).toMatchObject({source:photo.source})
  expect(compositionTextHeight(b,b.width,d.format)).toBeLessThanOrEqual(Number(b.height)+.00001)
  expect(displayedTextSize(b,d.format,390)).toBeGreaterThanOrEqual(11.9)
  expect(compositionQuality(page,d.format)).toContain('Paragraph: supporting message precedes the headline')
  expect(parsePostDocument(serializePostDocument({...d,pages:[choice.page]})).ok).toBe(true)
 })
 it('shortens safe local phrases only and retains original even after serialisation',()=>{
  const next=localCompression(body)!
  expect(next).toContain('to produce');expect(next).toContain('before final')
  const changed=acceptCompression(body,next)
  expect(changed.originalContent).toBe(body.content);expect(restoreCompression(changed).content).toBe(body.content)
  expect(localCompression({...body,locked:true})).toBeNull()
  const numeric={...body,content:'At this point in time we supply 100 paper bags.'}
  expect(()=>parseCompression(numeric,JSON.stringify({text:'We supply 50 paper bags.',requiresVerification:false}))).toThrow()
  expect(parsePostDocument(serializePostDocument({...d,pages:[{...page,elements:[changed]}]})).ok).toBe(true)
 })
})
describe('temporary platform versions',()=>{
 it('keeps edited adaptations in memory only, ignores outdated saved snapshots and cleans on release',()=>{
  const d=createCarouselDocument({layouts:['cover']})
  const f=previewFormat('Facebook')
  const original=structuredClone(d)
  const adapted=platformDocumentForFormat(d,f)
  const snapshot={...adapted,pages:adapted.pages.map(p=>({...p,name:'Edited temporary'}))}
  keepTemporaryPlatform(d,snapshot)
  expect(hasTemporaryPlatform(d,f)).toBe(true)
  expect(platformDocumentForFormat(d,f).pages[0].name).toBe('Edited temporary')
  expect(d).toEqual(original)
  const newer={...d,revision:d.revision+1}
  expect(hasTemporaryPlatform(newer,f)).toBe(false)
  releaseTemporaryPlatform(d,f)
  expect(hasTemporaryPlatform(d,f)).toBe(false)
  expect(platformDocumentForFormat(d,f).pages[0].name).not.toBe('Edited temporary')
 })
})
