import { describe, expect, it } from 'vitest'
import { validatePostDocument } from '../../lib/postDocument'
import { customFormat } from '../../lib/carousel/formats'
import { textSlots } from '../../lib/carousel/textRoles'
import { AI_LAYOUTS, buildAiPost, type AiLayout, type AiPlan } from './aiPostDesign'

const plan:AiPlan={layout:'editorial',palette:'olive',header:'WELLNESS',headline:'Confidence is timeless',supporting:'Make space for the things that matter. Discover your own path.',cta:'Book a consultation',caption:'Celebrate this chapter.',hashtags:['#Wellness'],image_prompt:'Premium editorial portrait'}
describe('one-click native post design',()=>{
  for(const layout of Object.keys(AI_LAYOUTS) as AiLayout[])for(const [w,h] of [[1080,1080],[1080,1350],[1920,1080],[1080,1920]]){
    it(layout+' '+w+'x'+h+' creates valid independent layers',()=>{
      const source={kind:'asset' as const,assetId:42,url:'/uploads/7/asset.png'}
      const doc=buildAiPost({...plan,layout},customFormat(w,h),source,'Flourish Wellness','Women 45+',null,'ai_generated')
      expect(validatePostDocument(doc).errors).toEqual([])
      expect(doc.context.message?.socialCaption).toBe(plan.caption)
      expect(doc.context.message?.hashtags).toEqual(plan.hashtags)
      expect(textSlots(doc.pages[0]).map(s=>s.code).sort()).toEqual(['B','C','CTA','H','HERO'])
      const image=doc.pages[0].elements.find(e=>e.type==='image')!
      expect(image.type==='image'&&image.source).toEqual(source)
      expect(image.type==='image'&&image.mask).toBe('rounded')
      expect(doc.pages[0].elements.every(e=>!e.locked)).toBe(true)
      expect(doc.pages[0].elements.filter(e=>e.type==='shape').length).toBeGreaterThan(1)
      expect(doc.pages[0].background.kind).toBe('solid')
      expect(buildAiPost(plan,doc.format,undefined,'','').id).not.toBe(doc.id)
    })
  }
  it('uses a genuine replaceable placeholder on image failure',()=>{
    const p=buildAiPost(plan,customFormat(1080,1080),undefined,'','')
    expect(p.pages[0].elements.find(e=>e.type==='image')).toMatchObject({source:{kind:'placeholder'}})
    expect(validatePostDocument(p).errors).toEqual([])
  })
  it('rejects invalid plans instead of importing arbitrary layout data',()=>{
    expect(()=>buildAiPost({...plan,layout:'__proto__' as AiLayout},customFormat(1080,1080),undefined,'','')).toThrow()
    expect(()=>buildAiPost({...plan,headline:'x'.repeat(55)},customFormat(1080,1080),undefined,'','')).toThrow()
  })
})
