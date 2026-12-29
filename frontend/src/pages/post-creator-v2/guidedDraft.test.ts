import { describe, expect, it } from 'vitest'
import { memoryStorage } from '../../lib/carousel/storage'
import { clearGuidedDraft, guidedDraftKey, initialGuidedDraft, readGuidedDraft, writeGuidedDraft, transferableGuidedDraft, type GuidedDraftState } from './guidedDraft'
const key=guidedDraftKey(42,null)
const state:GuidedDraftState={...initialGuidedDraft(),step:5,kitId:19,styleId:'premium',input:{topic:'Packaging That Builds Brand Recognition',goal:'Get leads',audience:'Sydney cafés and restaurants',painPoint:'Customer recognition',headline:'Be Recognised. Be Remembered. Be Chosen.',supporting:'Turn everyday packaging into a powerful brand experience.',cta:'Contact us',tone:'Confident',caption:'Build your brand.',logoId:'approved-logo'}}
describe('pre-generation wizard draft',()=>{
  it('restores every brief field, exact step, style, platform, size and brand choice after reopening',()=>{
    const s=memoryStorage()
    const written=writeGuidedDraft(s,key,state)
    expect(written).not.toBeNull()
    expect(readGuidedDraft(memoryStorage(s.dump()),key)).toEqual(written)
    expect(readGuidedDraft(s,key)).toMatchObject(state)
  })
  it('updates one brief without creating a second record or a creative master',()=>{
    const s=memoryStorage()
    writeGuidedDraft(s,key,state)
    writeGuidedDraft(s,key,{...state,step:3,input:{...state.input,headline:'Updated headline'}})
    expect(Object.keys(s.dump())).toEqual([key])
    expect(readGuidedDraft(s,key)).toMatchObject({step:3,input:{headline:'Updated headline',logoId:'approved-logo'}})
  })
  it('isolates accounts and managed workspaces',()=>{
    const s=memoryStorage()
    writeGuidedDraft(s,key,state)
    expect(readGuidedDraft(s,guidedDraftKey(43,null))).toBeNull()
    expect(readGuidedDraft(s,guidedDraftKey(42,'team-1'))).toBeNull()
    writeGuidedDraft(s,guidedDraftKey(42,'team-1'),{...state,input:{...state.input,topic:'Other workspace'}})
    expect(readGuidedDraft(s,key)?.input.topic).toBe(state.input.topic)
    expect(readGuidedDraft(s,guidedDraftKey(42,'team-2'))).toBeNull()
  })
  it('clears only the selected draft after start-over or successful creation',()=>{
    const s=memoryStorage()
    const other=guidedDraftKey(43,null)
    writeGuidedDraft(s,key,state);writeGuidedDraft(s,other,state)
    expect(clearGuidedDraft(s,key)).toBe(true)
    expect(readGuidedDraft(s,key)).toBeNull()
    expect(readGuidedDraft(s,other)).not.toBeNull()
  })
  it('does not store credentials, consent, media or unknown properties',()=>{
    const s=memoryStorage()
    writeGuidedDraft(s,key,{...state,input:{...state.input,apiKey:'secret',approved:true,logoUrl:'private-url'},media:'image-data'} as GuidedDraftState)
    const raw=s.getItem(key)!
    for(const v of ['secret','apiKey','approved":true','private-url','image-data','logoUrl'])expect(raw).not.toContain(v)
  })
  it('handles corrupted or unsupported records and blocked storage safely',()=>{
    const corrupt=memoryStorage({[key]:'{invalid'})
    expect(readGuidedDraft(corrupt,key)).toBeNull()
    const broken={getItem:()=>{throw Error('blocked')},setItem:()=>{throw Error('blocked')},removeItem:()=>{throw Error('blocked')}}
    expect(readGuidedDraft(broken,key)).toBeNull()
    expect(writeGuidedDraft(broken,key,state)).toBeNull()
    expect(clearGuidedDraft(broken,key)).toBe(false)
    expect(writeGuidedDraft(null,key,state)).toBeNull()
  })
  it('returns an incomplete brief to the first required step and validates saved choices',()=>{
    const s=memoryStorage()
    writeGuidedDraft(s,key,{...state,step:99,platform:'removed',formatKey:'removed',styleId:'removed',kitId:null,input:{...state.input,audience:'',tone:'Unknown'}})
    expect(readGuidedDraft(s,key)).toMatchObject({step:2,platform:'instagram',formatKey:'feed_portrait',styleId:'minimal',input:{audience:'',tone:'Professional',logoId:''}})
  })
})


it("preserves compatible fields and strips cross-workspace brand/research associations",()=>{
 const transfer=transferableGuidedDraft({...state,audienceFromResearch:true})
 expect(transfer).toMatchObject({step:2,kitId:null,input:{audience:'',logoId:'',goal:state.input.goal,headline:state.input.headline}})
 const manual=transferableGuidedDraft(state)
 expect(manual).toMatchObject({step:4,kitId:null,input:{audience:state.input.audience,logoId:''}})
})
