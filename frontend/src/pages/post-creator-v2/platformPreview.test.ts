import { describe,it,expect } from 'vitest'
import { adaptPreview } from './platformPreview'
import { buildAiPost, type AiLayout, type AiPlan } from './aiPostDesign'
import { customFormat } from '../../lib/carousel/formats'
import { validatePostDocument, type PostElement } from '../../lib/postDocument'
import { makeImage, makeShape } from '../../lib/carousel/ops'

const plan:AiPlan={
  layout:'editorial',palette:'olive',header:'Flourish Wellness',headline:'Confidence at Every Age',
  supporting:'Make space for a wellness conversation that centers on you.',cta:'Book a Consultation',
  caption:'Make space for yourself.',hashtags:['#Wellness'],image_prompt:'Portrait',
}
const source={kind:'asset' as const,assetId:42,url:'/uploads/7/portrait.png'}
const height=(e:PostElement)=>typeof e.height==='number'?e.height:0
const platforms=['Instagram','Facebook','TikTok','LinkedIn','X']
const relative=(e:PostElement,box:PostElement)=>[(e.x-box.x)/box.width,(e.y-box.y)/height(box),e.width/box.width,height(e)/height(box)]
describe('Platform preview preserves artwork and native CTA layers',()=>{
  for(const layout of ['editorial','gallery','modern'] as AiLayout[]) for(const platform of platforms){
    it(layout+' → '+platform+' keeps CTA text inside its frame with the same padding',()=>{
      const master=buildAiPost({...plan,layout},customFormat(1080,1010),source,'Flourish Wellness','Women 45+')
      const snapshot=JSON.stringify(master)
      const p=adaptPreview(master,platform)
      expect(validatePostDocument(p).errors).toEqual([])
      expect(JSON.stringify(master)).toBe(snapshot)
      const elements=master.pages[0].elements
      const next=p.pages[0].elements
      expect(next.map(e=>e.id)).toEqual(elements.map(e=>e.id))
      const bg=elements.find(e=>e.name==='CTA background')!
      const text=elements.find(e=>e.type==='text'&&e.textSlot==='CTA')!
      const bg2=next.find(e=>e.id===bg.id)!
      const text2=next.find(e=>e.id===text.id)!
      expect(text2.type==='text'&&text2.content).toBe('Book a Consultation')
      expect(text2.type==='text'&&text2.autoSize).toBe('fixed')
      const before=relative(text,bg),after=relative(text2,bg2)
      after.forEach((v,i)=>expect(v).toBeCloseTo(before[i],9))
      expect(after[0]).toBeGreaterThanOrEqual(0)
      expect(after[1]).toBeGreaterThanOrEqual(0)
      expect(after[0]+after[2]).toBeLessThanOrEqual(1.0000001)
      expect(after[1]+after[3]).toBeLessThanOrEqual(1.0000001)
      const image=next.find(e=>e.type==='image')
      expect(image?.type==='image'&&image.source).toEqual(source)
    })
  }
  it('same aspect gives a pixel-faithful preview without changing text or shape geometry',()=>{
    const master=buildAiPost(plan,customFormat(1080,1350),source,'Flourish Wellness','Women 45+')
    expect(adaptPreview(master,'Instagram').pages).toEqual(master.pages)
  })
  it('keeps a manually renamed shape and logo/image where the author placed them',()=>{
    const master=buildAiPost(plan,customFormat(1080,1010),source,'Flourish Wellness','Women 45+')
    const page=master.pages[0]
    page.elements=page.elements.map(e=>e.name==='CTA background'?{...e,name:'Gold button'}:e)
    page.elements.push(makeShape({name:'Custom decoration',x:.1,y:.03,width:.3,height:.035,fill:'#DDAA55'}))
    const p=adaptPreview(master,'Instagram')
    expect(p.pages[0].elements.find(e=>e.name==='Gold button')).toBeTruthy()
    const cta=p.pages[0].elements.find(e=>e.type==='text'&&e.textSlot==='CTA')!
    const button=p.pages[0].elements.find(e=>e.name==='Gold button')!
    expect(cta.y).toBeGreaterThan(button.y)
    expect(cta.y+height(cta)).toBeLessThan(button.y+height(button))
  })
  it('extends full-bleed artwork only on differing aspect and preserves authored image fit',()=>{
    const master=buildAiPost(plan,customFormat(1080,1010),source,'','')
    const hero=makeImage({name:'Full bleed',source,x:0,y:0,width:1,height:1,fit:'cover'})
    master.pages[0].elements.unshift(hero)
    const p=adaptPreview(master,'Instagram')
    expect(p.pages[0].background.kind).toBe('image')
    expect(p.pages[0].elements[0]).toMatchObject({id:hero.id,fit:'cover',source})
    expect(adaptPreview({...master,format:customFormat(1080,1350)},'Instagram').pages[0].background.kind).toBe(master.pages[0].background.kind)
  })
})
