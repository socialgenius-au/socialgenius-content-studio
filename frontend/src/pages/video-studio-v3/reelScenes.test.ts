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
