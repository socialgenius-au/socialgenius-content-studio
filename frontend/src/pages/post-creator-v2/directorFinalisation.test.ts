import {describe,it,expect,vi,beforeAll} from 'vitest'
import {webcrypto} from 'node:crypto'
import {buildAiPost,type AiPlan} from './aiPostDesign'
import {customFormat} from '../../lib/carousel/formats'
import {validatePostDocument} from '../../lib/postDocument'
import {createFakeBackend} from '../../lib/carousel/serverStore.fake'
import {type RasterBackend} from '../../lib/carousel/exporter'
import {type Ctx2D} from '../../lib/carousel/rasterize'
import {blankStrategy,acceptStrategy,SECTIONS,buildEntries,type Decisions,type Topic} from './strategyRoom'
import {withWorkflow,workflowOf} from './workflow'
import {artworkKey,digest,approvalFor,isApproved,captionDigest,captionOf,withApprovedCaption,withFinalisation,finalisationOf,independentCopy,destinationFormats,adaptApprovedMaster,assessNativeQuality,renderApprovedOutput,bundleOutputs,linkFinalisedCalendar,type CalendarFinalisation} from './directorFinalisation'

beforeAll(()=>{if(!globalThis.crypto?.subtle)vi.stubGlobal('crypto',webcrypto)})
const plan:AiPlan={layout:'editorial',palette:'olive',header:'Flourish Wellness',headline:'Confidence at Every Age',supporting:'Make space for a conversation that centres on you.',cta:'Book a Consultation',caption:'Make space for yourself.',hashtags:['#Wellness'],image_prompt:'Portrait'}
const source={kind:'asset' as const,assetId:42,url:'/uploads/42/portrait.png'}
const master=()=>buildAiPost(plan,customFormat(1080,1350),source,'Flourish Wellness','Women 45+')
const approve=async(d:ReturnType<typeof master>)=>approvalFor(d,await digest(artworkKey(d)))
const outputs=()=>[
 destinationFormats().find(f=>f.platformKey==='instagram'&&f.width===1080&&f.height===1350)!,
 destinationFormats().find(f=>f.platformKey==='facebook'&&f.width===f.height)!,
 destinationFormats().find(f=>f.platformKey==='linkedin'&&f.height>f.width)!,
]
describe('AICD-07 approval, storage and delivery',()=>{
 it('fingerprints actual artwork independently of caption and naming; invalidates relevant edits',async()=>{
  const d=master(),approval=await approve(d)
  const cap={text:'Approved caption',hashtags:['#Wellness']}
  const saved=withApprovedCaption(withFinalisation(d,{artwork:approval}),cap,await captionDigest(cap))
  expect(isApproved(finalisationOf(saved).artwork,saved,await digest(artworkKey(saved)))).toBe(true)
  expect(isApproved(finalisationOf(saved).caption,saved,await captionDigest(captionOf(saved)))).toBe(true)
  expect(isApproved(finalisationOf(saved).caption,saved,await captionDigest({...cap,text:'Edited'}))).toBe(false)
  const edited=structuredClone(saved)
  const text=edited.pages[0].elements.find(e=>e.type==='text')!
  if(text.type==='text')text.content='Edited artwork'
  expect(isApproved(approval,edited,await digest(artworkKey(edited)))).toBe(false)
  expect(isApproved(approval,{...saved,title:'Renamed'},await digest(artworkKey({...saved,title:'Renamed'})))).toBe(true)
  expect(finalisationOf(withWorkflow(saved,workflowOf(saved))).artwork).toEqual(approval)
 })
 it('updates one approved master, recovers storage failure, and only explicit Save As creates another project',async()=>{
  const fake=createFakeBackend(),server=fake.serverFor(1),d=master()
  const created=await server.create(d,{themeId:'forest'})
  const approved=withFinalisation(d,{artwork:await approve(d)})
  fake.setOffline(true)
  await expect(server.update(d.id,approved,{themeId:'forest',expectedVersion:created.version})).rejects.toThrow()
  fake.setOffline(false)
  await server.update(d.id,approved,{themeId:'forest',expectedVersion:created.version})
  expect(fake.count(1)).toBe(1)
  expect(finalisationOf((await server.get(d.id)).document).artwork).toEqual(finalisationOf(approved).artwork)
  await expect(fake.serverFor(2).get(d.id)).rejects.toThrow()
  const duplicate=independentCopy(approved,'Independent')
  expect(duplicate.id).not.toBe(d.id)
  expect(finalisationOf(duplicate).artwork).toBeUndefined()
  await server.create(duplicate,{themeId:'forest'})
  expect(fake.count(1)).toBe(2)
 })
 it('retains native artwork and photographs on each supported destination, without mutating the master',async()=>{
  const d=master(),before=JSON.stringify(d),a=await approve(d)
  for(const f of outputs()){
   expect(f).toBeTruthy()
   const next=adaptApprovedMaster(d,f).document
   expect(validatePostDocument(next).ok).toBe(true)
   expect(next.format).toMatchObject({width:f.width,height:f.height})
   expect(next.pages[0].elements.map(e=>e.id)).toEqual(d.pages[0].elements.map(e=>e.id))
   const image=next.pages[0].elements.find(e=>e.type==='image')
   expect(image?.type==='image'&&image.source).toEqual(source)
   expect(isApproved(a,next,await digest(artworkKey(next)))).toBe(false)
  }
  expect(JSON.stringify(d)).toBe(before)
 })
 it('uses the native draw path at selected dimensions, rejects stale approvals and missing assets, and allows retry',async()=>{
  const dimensions:number[][]=[],drawCalls:string[]=[]
  let missing=false
  const backend:RasterBackend={
   loadImage:async()=>missing?null:{width:2000,height:2000,image:{}},
   createSurface(w,h){
    dimensions.push([w,h])
    const ctx=new Proxy({font:'10px Arial'} as Record<string,unknown>,{get(t,k:string){if(k in t)return t[k];if(k==='measureText')return (s:string)=>({width:s.length*10});if(k==='createLinearGradient')return ()=>({addColorStop:()=>{}});return ()=>{drawCalls.push(k)}},set(t,k:string,v){t[k]=v;return true}}) as unknown as Ctx2D
    return {ctx,toBytes:async()=>new Uint8Array([1,2,3])}
   },
  }
  const d=master(),initial=JSON.stringify(d),files=[]
  for(const f of outputs()){
   const next=adaptApprovedMaster(d,f).document,a=await approve(next)
   missing=true;await expect(renderApprovedOutput(next,a,'png',backend,u=>u)).rejects.toThrow(/asset/)
   missing=false;const file=await renderApprovedOutput(next,a,'png',backend,u=>u)
   files.push(file)
   expect(dimensions[dimensions.length-1]).toEqual([f.width,f.height])
   expect(file.name).toContain(f.width+'x'+f.height)
   const edited=structuredClone(next);edited.pages[0].elements[0].x+=.01
   await expect(renderApprovedOutput(edited,a,'png',backend,u=>u)).rejects.toThrow(/approval/)
  }
  expect(drawCalls).toContain('drawImage');expect(drawCalls).toContain('fillText')
  expect(bundleOutputs('Approved',files).bytes.slice(0,2)).toEqual(new Uint8Array([80,75]))
  expect(JSON.stringify(d)).toBe(initial)
 })
 it('flags missing image sources and dynamic or invalid geometry while leaving subjective review recommendations',()=>{
  const d=master()
  const image=d.pages[0].elements.find(e=>e.type==='image')!
  if(image.type==='image')image.source={kind:'asset',assetId:42,url:''}
  expect(assessNativeQuality(d).some(f=>f.blocking)).toBe(true)
  expect(assessNativeQuality(master()).some(f=>f.id==='proofread')).toBe(true)
 })
 it('updates existing calendar topic without duplication or date changes; refuses other project or published history',async()=>{
  const d=master(),a=await approve(d)
  const topic:Topic={month:1,title:'A conversation',objective:'Awareness',audience:'Customers',message:'Introduction',visual:'Portrait',cta:'Follow',platform:'Instagram',format:'Post'}
  const s=acceptStrategy({...blankStrategy(),brand:'Flourish',duration:1,decisions:Object.fromEntries(SECTIONS.map(k=>[k,k])) as Decisions,months:[{month:1,theme:'Intro',objective:'Awareness'}]})
  const entry={...buildEntries([topic],s.versions[0])[0],approved:true}
  const state={...s,entries:[entry],calendarVersions:[1]}
  const m:CalendarFinalisation={masterId:d.id,artwork:a,destinations:[],reviewedAt:a.approvedAt}
  const first=linkFinalisedCalendar(state,d,m,{entryId:entry.id})
  const second=linkFinalisedCalendar(first.data,d,m,{entryId:entry.id})
  expect(second.data.entries).toHaveLength(1);expect(second.entry.projectId).toBe(d.id);expect(second.entry.publishDate).toBe(entry.publishDate)
  expect(()=>linkFinalisedCalendar(second.data,d,m,{newId:'another'})).toThrow(/already/)
  expect(()=>linkFinalisedCalendar(first.data,independentCopy(d,'Other'),m,{entryId:entry.id})).toThrow(/another project/)
  expect(()=>linkFinalisedCalendar({...state,entries:[{...entry,status:'published'}]},d,m,{entryId:entry.id})).toThrow(/published/)
 })
})
