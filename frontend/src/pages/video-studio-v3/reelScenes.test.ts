import {describe,it,expect} from 'vitest'
import {newReelDesign,readReelDesign,reelFramesFor,reelDesignDuration,sameBytes,reelSize} from './reelScenes'
import {proposeReelPlan,approveReelPlan} from './reelProduction'
import {emptyKit} from '../../lib/carousel/brandKit'
import {reelContentKey,type ReelMetadata} from './reelMaster'
const meta:ReelMetadata={version:1,master_key:'request:fixture',pathway:'independent',brief:{topic:'A useful introduction',message:'A practical demonstration',cta:'Ask us a question'},brand:{id:3,name:'Fixture',updatedAt:'2026-12-24',version:'frozen',kit:{...emptyKit(),colors:{text:'#F0AA33'},font_roles:{heading:'Georgia'}}},brandMode:'respect',status:'draft',revision:1}
describe('native timed Reel graphics',()=>{
 it('keeps a native transparent source with actual master proportions and frozen colour',()=>{
  const doc=newReelDesign(meta,1080,1920)
  expect(readReelDesign(doc)).toBe(doc)
  expect(doc.pages[0].background).toEqual({kind:'solid',color:'#00000000'})
  expect(doc.pages[0].elements[0]).toMatchObject({type:'text',style:{color:'#F0AA33'}})
  expect(reelDesignDuration(doc)).toBe(3)
  expect(reelFramesFor(3.01)).toBe(91)
  expect(reelSize('16:9')).toMatchObject({width:1920,height:1080,formatKey:'landscape'})
  expect(doc.format.formatKey).toBe('reel_story')
 })
 it('uses reviewed original brief wording, builds a canonical storyboard, never a flattened image',()=>{
  const plan=proposeReelPlan(meta),doc=newReelDesign(meta,1080,1920)
  plan.style='Cinematic Commercials'
  const result=approveReelPlan(doc,plan,meta)
  expect(result.pages).toHaveLength(3)
  expect(result.pages.every(p=>p.elements[0].type==='text')).toBe(true)
  expect(readReelDesign(result)).toBe(result)
  expect(result.context.workflow?.reelProduction).toMatchObject({approved:true})
  expect(result.pages[0].elements[0]).toMatchObject({content:meta.brief.topic})
  expect(doc.pages).toHaveLength(1)
  plan.scenes[0].heading=''
  expect(()=>approveReelPlan(doc,plan,meta)).toThrow()
 })
 it('binds approval to content, ignoring only playback position, scene selection and refreshed media token',()=>{
  const snapshot={position:0,scenes:[{selected:false,content:'Test'}],reelDesign:{pages:[{elements:[{x:.1,source:{url:'/uploads/1/photo.png?mt=old'}}]}]}}
  const changed=JSON.parse(JSON.stringify(snapshot))
  changed.position=2;changed.scenes[0].selected=true;changed.reelDesign.pages[0].elements[0].source.url='/uploads/1/photo.png?mt=new'
  expect(reelContentKey(snapshot)).toBe(reelContentKey(changed))
  changed.reelDesign.pages[0].elements[0].x=.2
  expect(reelContentKey(snapshot)).not.toBe(reelContentKey(changed))
 })
 it('only marks genuinely identical PNG bytes as repeated',()=>{
  expect(sameBytes(new Uint8Array([1,2]),new Uint8Array([1,2]))).toBe(true)
  expect(sameBytes(new Uint8Array([1,2]),new Uint8Array([1,3]))).toBe(false)
  expect(sameBytes(null,new Uint8Array([1]))).toBe(false)
 })
})

import {adaptReelGraphics} from './reelAdaptation'
import {applyStyleDirection,refreshSceneSuggestion,styleReelDesign} from './reelProduction'
import {keyframeMotion,hasMotion} from '../../lib/carousel/animation'
import {validatePostDocument} from '../../lib/postDocument'
describe('reversible native Reel proposals',()=>{
 it('interpolates bounded motion and retains the final pose, validating keyframes',()=>{
  const k={timeMs:1000,dx:.4,dy:-.2,scale:2,rotation:90,opacity:.5,easing:'linear' as const}
  expect(keyframeMotion([k],500)).toMatchObject({dx:.2,dy:-.1,scale:1.5,rotation:45,opacity:.75})
  expect(keyframeMotion([k],1500)).toMatchObject({dx:.4,opacity:.5})
  const doc=newReelDesign(meta,1080,1920)
  doc.pages[0].elements[0].keyframes=[k]
  expect(hasMotion(doc)).toBe(true)
  expect(validatePostDocument(doc).ok).toBe(true)
  doc.pages[0].elements[0].keyframes=[k,k]
  expect(validatePostDocument(doc).errors.length).toBeGreaterThan(0)
 })
 it('adapts a cloned transparent design without changing the native master',()=>{
  const doc=newReelDesign(meta,1080,1920),before=structuredClone(doc)
  const out=adaptReelGraphics(doc,{platformKey:'instagram',width:1080,height:1080,safe:{top:7,right:7,bottom:9,left:7}},meta)
  expect(out.format).toMatchObject({width:1080,height:1080})
  expect(out.pages[0].background).toEqual(before.pages[0].background)
  expect(out.pages[0].elements[0].id).toBe(before.pages[0].elements[0].id)
  expect(doc).toEqual(before)
 })
 it('does not change approved scenes or original source during style comparison',()=>{
  const doc=newReelDesign(meta,1080,1920),before=structuredClone(doc),plan=proposeReelPlan(meta)
  plan.scenes[0].approved=true
  const family={name:'Documentary',accent:'#333333',direction:'Evidence',variations:[['Opening','Details','Close']]}
  const candidate=applyStyleDirection(plan,family,0)
  expect(candidate.scenes[0]).toEqual(plan.scenes[0])
  expect(refreshSceneSuggestion(candidate,plan.scenes[0].id,meta,'script')).toBe(candidate)
  const preview=styleReelDesign(doc,candidate,meta,family)
  expect(preview.pages[0].elements[0].id).toBe(doc.pages[0].elements[0].id)
  expect(doc).toEqual(before)
 })
 it('allocates the requested duration without overlong scenes or inventing extra message copy',()=>{
  const plan=proposeReelPlan({...meta,brief:{...meta.brief,duration:'180'}})
  expect(plan.scenes.reduce((n,s)=>n+s.seconds,0)).toBe(180)
  expect(plan.scenes.every(s=>s.seconds<=60)).toBe(true)
  expect(plan.scenes.filter(s=>s.role==='message').slice(1).every(s=>!s.script)).toBe(true)
 })
})

import {proposeReferencePlan} from './reelProduction'
describe('managed Reel revision safety and original reference planning',()=>{
 it('keeps the scene and native element identities, including custom artwork, during reapproval',()=>{
  const plan=proposeReelPlan(meta),doc=approveReelPlan(newReelDesign(meta,1080,1920),plan,meta)
  const approved=structuredClone(doc.context.workflow!.reelProduction) as ReturnType<typeof proposeReelPlan>
  const target=doc.pages[0].elements[0]
  if(target.type!=='text')throw Error('Expected editable headline')
  target.content='My individually edited heading';target.locked=true
  const before=structuredClone(doc)
  approved.scenes[0].heading='Different script heading';approved.scenes[0].seconds=5
  approved.scenes.reverse()
  const revised=approveReelPlan(doc,approved,meta)
  expect(revised.pages[revised.pages.length-1]?.id).toBe(doc.pages[0].id)
  expect(revised.pages[revised.pages.length-1]?.elements[0]).toEqual(target)
  expect(revised.pages[revised.pages.length-1]?.durationMs).toBe(5000)
  expect(doc).toEqual(before)
 })
 it('updates an unchanged generated headline without changing geometry or identity',()=>{
  const doc=approveReelPlan(newReelDesign(meta,1080,1920),proposeReelPlan(meta),meta)
  const plan=structuredClone(doc.context.workflow!.reelProduction) as ReturnType<typeof proposeReelPlan>
  plan.scenes[0].heading='New original wording'
  const revised=approveReelPlan(doc,plan,meta)
  expect(revised.pages[0].elements[0]).toEqual({...doc.pages[0].elements[0],content:'New original wording'})
  expect(revised.pages[1]).toEqual(doc.pages[1])
 })
 it('retains original brief wording and reviewed timing without injecting reference copy',()=>{
  const plan=proposeReferencePlan({...meta,pathway:'reference'},[2,5.5,2,4])
  expect(plan.scenes.map(s=>s.seconds)).toEqual([2,5.5,2,4])
  expect(plan.scenes[0].script).toBe(meta.brief.topic)
  expect(plan.scenes[1].script).toBe(meta.brief.message)
  expect(plan.scenes[2].script).toBe('')
  expect(plan.scenes[3].script).toBe(meta.brief.cta)
  expect(()=>proposeReferencePlan(meta,[0.5,3])).toThrow()
  expect(()=>proposeReferencePlan(meta,[60,60,60,1])).toThrow()
 })
 it('uses purpose-specific production guidance without inventing business copy',()=>{
  const p=proposeReelPlan({...meta,brief:{...meta.brief,purpose:'Screen-recorded tutorial'}})
  expect(p.scenes[1].shot).toMatch(/screen or tab/)
  expect(p.scenes[1].script).toBe(meta.brief.message)
 })
 it('ignores duplicate playback-derived legacy text only when native text layers are present',()=>{
  const first={text:'Active title',style:'opacity:0.2',textLayers:[{text:'Title',style:'color:red'}]}
  const second={...first,text:'Other selected title',style:'opacity:1'}
  expect(reelContentKey(first)).toBe(reelContentKey(second))
  expect(reelContentKey(first)).not.toBe(reelContentKey({...first,textLayers:[{text:'New text',style:'color:red'}]}))
  expect(reelContentKey({text:'Original'})).not.toBe(reelContentKey({text:'Changed'}))
 })
})
