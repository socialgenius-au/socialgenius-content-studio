import { describe,it,expect } from 'vitest'
import { adaptPreview, compositionBounds, fitPlatformDocument, platformSafeArea, previewPlatforms, previewFormat, platformDocumentForFormat } from './platformPreview'
import { buildAiPost, type AiLayout, type AiPlan } from './aiPostDesign'
import { customFormat } from '../../lib/carousel/formats'
import { validatePostDocument, type PostElement } from '../../lib/postDocument'
import { makeImage, makeShape, makeText, groupElements } from '../../lib/carousel/ops'

const plan:AiPlan={
  layout:'editorial',palette:'olive',header:'Flourish Wellness',headline:'Confidence at Every Age',
  supporting:'Make space for a wellness conversation that centers on you.',cta:'Book a Consultation',
  caption:'Make space for yourself.',hashtags:['#Wellness'],image_prompt:'Portrait',
}
const source={kind:'asset' as const,assetId:42,url:'/uploads/7/portrait.png'}
const height=(e:PostElement)=>typeof e.height==='number'?e.height:0
const platforms=previewPlatforms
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
  it('same aspect with safe margins gives a pixel-faithful preview without changing text or shape geometry',()=>{
    const master=buildAiPost(plan,customFormat(1080,1350),source,'','Women 45+')
    master.pages[0].elements=[makeShape({x:.15,y:.15,width:.7,height:.7,fill:'#ADDADD'})]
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

function checkSafe(doc:ReturnType<typeof adaptPreview>){
  const area=platformSafeArea(doc.format),{width:w,height:h}=doc.format
  for(const page of doc.pages){
    const b=compositionBounds(page,doc.format)
    if(!b)continue
    expect(b.left).toBeGreaterThanOrEqual(area.left*w-.001)
    expect(b.right).toBeLessThanOrEqual((1-area.right)*w+.001)
    expect(b.top).toBeGreaterThanOrEqual(area.top*h-.001)
    expect(b.bottom).toBeLessThanOrEqual((1-area.bottom)*h+.001)
  }
  expect(validatePostDocument(doc).errors).toEqual([])
}
describe('platform-safe uniform composition fitting',()=>{
  for(const [w,h] of [[1080,1080],[1080,1920],[1920,1080],[1080,1350]]) for(const platform of platforms){
    it(`${w}×${h} → ${platform}: every visible layer stays in the safe area, with one uniform scale`,()=>{
      const master=buildAiPost({...plan,layout:'gallery'},customFormat(w,h),source,'Flourish Wellness','Women 45+')
      const first=makeShape({name:'Rotated border',x:.88,y:.04,width:.11,height:.20,rotation:34,stroke:{color:'#222222',width:.01},fill:'#aabbcc'})
      const second=makeText(master.format,{name:'Edge label',x:.82,y:.86,width:.16,height:'auto',autoSize:'auto-height',content:'Text near edge, with multiple words and lines',style:{fontFamily:'Arial',fontSize:.03,lineHeight:1.2,fontWeight:400,color:'#ffffff',align:'left',shadow:{color:'#111111',offsetX:.01,offsetY:.01,blur:.005}}})
      master.pages[0].elements.push(first,second)
      const snapshot=JSON.stringify(master)
      const d=adaptPreview(master,platform)
      checkSafe(d)
      expect(JSON.stringify(master)).toBe(snapshot)
      const ratio=d.pages[0].elements[0].width*d.format.width/(master.pages[0].elements[0].width*w)
      for(const [i,e] of master.pages[0].elements.entries()){
        const f=d.pages[0].elements[i]
        expect(f.id).toBe(e.id)
        expect(f.rotation).toBe(e.rotation)
        expect(f.width*d.format.width/(e.width*w)).toBeCloseTo(ratio,8)
        if(typeof e.height==='number'&&typeof f.height==='number')expect(f.height*d.format.height/(e.height*h)).toBeCloseTo(ratio,8)
        if(f.type==='text'&&e.type==='text') expect(f.style.fontSize*Math.min(d.format.width,d.format.height)/(e.style.fontSize*Math.min(w,h))).toBeCloseTo(ratio,8)
        const anchor=master.pages[0].elements[0],anchor2=d.pages[0].elements[0]
        expect((f.x-anchor2.x)*d.format.width).toBeCloseTo((e.x-anchor.x)*w*ratio,6)
        expect((f.y-anchor2.y)*d.format.height).toBeCloseTo((e.y-anchor.y)*h*ratio,6)
      }
    })
  }
  it('also fits same-aspect posts when their text or shapes are close to a boundary',()=>{
    const doc=buildAiPost(plan,previewFormat('TikTok'),source,'Flourish Wellness','')
    const d=adaptPreview(doc,'TikTok')
    checkSafe(d)
    expect(d.pages[0].elements[0].width).toBeLessThan(doc.pages[0].elements[0].width)
    const again=adaptPreview(d,'TikTok')
    expect(again.pages).toEqual(d.pages)
  })
  it('preserves editable groups, masks, shadows and locks under the uniform transform',()=>{
    const master=buildAiPost(plan,customFormat(1080,1080),source,'Flourish Wellness','')
    const photo=master.pages[0].elements.find(e=>e.type==='image')!
    const back=master.pages[0].elements[0]
    const {doc:grouped,groupId}=groupElements(master,master.pages[0].id,[back.id,photo.id])
    const group=grouped.pages[0].elements.find(e=>e.id===groupId)!
    if(group.type!=='group')throw Error('Expected group')
    group.rotation=27
    group.locked=true
    group.depthEffect={style:'layered',color:'#111111',direction:45,distance:.04,blur:.015,spread:.005,opacity:.5,mode:'independent',linked:false}
    const d=adaptPreview(grouped,'TikTok')
    checkSafe(d)
    const out=d.pages[0].elements.find(e=>e.id===groupId)!
    if(out.type!=='group')throw Error('Expected group')
    expect(out.children.map(c=>[c.id,c.x,c.y,c.width,c.height])).toEqual(group.children.map(c=>[c.id,c.x,c.y,c.width,c.height]))
    expect(out.children.find(c=>c.type==='image')).toMatchObject({source,mask:'rounded'})
    expect(out.locked).toBe(true)
    expect(out.depthEffect!.distance).toBeLessThan(group.depthEffect.distance)
    expect(out.depthEffect!.color).toBe(group.depthEffect.color)
  })
  it('fits individual pages and retains a previously saved manual version without mutating it',()=>{
    const master=buildAiPost(plan,customFormat(1080,1080),source,'Flourish Wellness','')
    const saved=adaptPreview(master,'Instagram')
    const caption=saved.pages[0].elements.find(e=>e.type==='text'&&e.textSlot==='CTA')!
    if(caption.type!=='text')throw Error('Expected text')
    caption.content='Reserve a place'
    caption.x=.91
    saved.pages.push({...structuredClone(saved.pages[0]),id:'other-page',elements:saved.pages[0].elements.map(e=>({...structuredClone(e),id:e.id+'-other'}))})
    const {format,pages}=saved
    master.context={...master.context,platformVersions:{Instagram:{format,pages}}} as typeof master.context
    const snapshot=JSON.stringify(master)
    const d=platformDocumentForFormat(master,format)
    checkSafe(d)
    expect(d.pages.length).toBe(2)
    expect(d.pages[0].elements.find(e=>e.id===caption.id)).toMatchObject({content:'Reserve a place'})
    expect(JSON.stringify(master)).toBe(snapshot)
    expect(adaptPreview(master,'Instagram').pages).toHaveLength(1)
  })
  it('fits alternative portrait and landscape placements, not just the default platform presets',()=>{
    const master=buildAiPost(plan,customFormat(1080,1080),source,'Flourish Wellness','')
    for(const f of [
      {platformKey:'instagram',formatKey:'reel_story',width:1080,height:1920,ratio:'9:16'},
      {platformKey:'linkedin',formatKey:'link_post',width:1200,height:627,ratio:'1.91:1'},
      {platformKey:'facebook',formatKey:'reel_story',width:1080,height:1920,ratio:'9:16'},
    ]){
      const d=fitPlatformDocument(master,f)
      checkSafe(d)
      expect(d.format).toEqual(f)
    }
  })
})
