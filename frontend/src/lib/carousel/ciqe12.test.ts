import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeText,makeShape,makeImage} from './ops'
import {paletteSuggestions,paletteDocument} from './paletteIntelligence'
import {applyMatchingLogo,logoVariantPixels} from './logoVariants'
import {recommendAdaptiveContrast} from './composition'
const kit={primary:'#193b68',secondary:'#2b987c',accent:'#b6822f'}
describe('CIQE-12 targeted refinements',()=>{
 it('offers all spectrum families and reflects saved brand colours rather than a legacy palette',()=>{
  expect(paletteSuggestions('freedom',kit,'food organic')[0].name).toBe('Natural / organic')
  expect(paletteSuggestions('freedom',kit).length).toBe(13)
  expect(paletteSuggestions('respect',kit)[0].colors[0]).toBe(kit.primary)
  expect(paletteSuggestions('respect',{})).toEqual([])
  expect(paletteSuggestions('inspired',kit)).not.toEqual(paletteSuggestions('inspired',{...kit,primary:'#bc2541'}))
 })
 it('previews without mutation, preserves locked and explicit override fields, scopes selected slides',()=>{
  const d=createCarouselDocument({layouts:['cover','cover']})
  const t=makeText(d.format,{id:'token',style:{...makeText(d.format).style,color:{token:'brand.primary',fallback:kit.primary}}})
  const locked=makeShape({locked:true,fill:'#193b68'}),override=makeShape({fill:'#bc2541'})
  d.pages.forEach(p=>p.elements=[t,locked,override])
  const original=structuredClone(d)
  const out=paletteDocument(d,d.pages[0].id,[d.pages[1].id],paletteSuggestions('freedom',kit)[0],'selected',null,true)
  expect(d).toEqual(original)
  expect(out.pages[0]).toEqual(original.pages[0])
  expect(out.pages[1].elements[0]).not.toEqual(t)
  expect(out.pages[1].elements.slice(1)).toEqual([locked,override])
 })
 it('locally preserves alpha, letter holes, geometric bounds and current colour roles',()=>{
  const w=9,h=7,p=new Uint8ClampedArray(w*h*4)
  for(let i=0;i<p.length;i+=4)p.set([245,235,215,255],i)
  const pixel=(x:number,y:number,rgba:number[])=>p.set(rgba,(y*w+x)*4)
  for(let y=1;y<=5;y++)for(let x=1;x<=7;x++)if(!(x===4&&y===3))pixel(x,y,x<3?[20,30,50,255]:x<6?[20,110,100,255]:[185,135,35,255])
  const a=logoVariantPixels(p,w,h,kit,10)
  expect([a.width,a.height]).toEqual([7,5])
  expect(a.variants.brand[(2*7+3)*4+3]).toBe(0)
  expect(Array.from(a.variants.brand.slice(0,4))).toEqual([25,59,104,255])
  expect(a.variants.white.filter((_,i)=>i%4===3)).toEqual(a.variants.black.filter((_,i)=>i%4===3))
  expect(a.sourceMatte).toBe(true)
 })
 it('applies approved logo to matching source only, leaving locked and unrelated images untouched',()=>{
  const d=createCarouselDocument({layouts:['cover','cover']})
  const original=makeImage({source:{kind:'asset',url:'/old.png',assetId:5},frameFill:'#f8e6c5'})
  const locked={...original,id:'locked',locked:true},different=makeImage({source:{kind:'asset',url:'/other.png',assetId:6}})
  d.pages[0].elements=[original,different];d.pages[1].elements=[{...original,id:'copy'},locked]
  const next=applyMatchingLogo(d,original,{id:'new',label:'Approved',asset_id:7,url:'/new.png'})
  expect(next.pages[0].elements[0]).toMatchObject({source:{assetId:7},fit:'contain'})
  expect(next.pages[1].elements[0]).toMatchObject({source:{assetId:7}})
  expect(next.pages[1].elements[1]).toEqual(locked);expect(next.pages[0].elements[1]).toEqual(different)
 })
 it('uses minimum local light/dark treatment and leaves clear text untreated',()=>{
  const d=createCarouselDocument({layouts:['cover']}),t=makeText(d.format,{x:.1,y:.1,width:.8,height:.8})
  const sample=(luminance:number)=>[{x:.3,y:.3,luminance,detail:0}]
  expect(recommendAdaptiveContrast(t,d.format,sample(.05),'#FFFFFF')).toBeNull()
  expect(recommendAdaptiveContrast(t,d.format,sample(.9),'#FFFFFF')?.color).toBe('#000000')
  expect(recommendAdaptiveContrast(t,d.format,sample(.05),'#000000')?.color).toBe('#FFFFFF')
 })
})
