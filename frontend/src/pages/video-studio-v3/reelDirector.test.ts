import {describe,it,expect} from 'vitest'
import {emptyKit} from '../../lib/carousel/brandKit'
import {validatePostDocument} from '../../lib/postDocument'
import {newReelDesign,reelSize,reelDesignDuration} from './reelScenes'
import {proposeReelPlan,approveReelPlan,previewNativeLogoPlacement} from './reelProduction'
import {buildReelPrompt,buildReelPromptPack,directorSettings,enhanceDirectorScene,nativeLogoBox,reelBrandDirection,reelFieldContext,reelReferences,reelTiming,referenceImageExtension,resolvedCinematicScene,safeReelFile} from './reelDirector'
import type {ReelMetadata} from './reelMaster'
const meta:ReelMetadata={version:1,master_key:'private-master',pathway:'independent',brief:{topic:'Premium packaging',purpose:'Product demonstration',duration:10,objective:'Show how packaging presents products',audience:'Cafe owners',message:'Elevate the takeaway experience',cta:'Ask about your packaging',visual:'Black paper bag, gold details and a clean studio',platform:'Instagram Reels',voice:'Professional',creativeDNA:'Premium simplicity'},brandMode:'respect',brand:{id:1,name:'Test Packaging',version:'frozen-only',updatedAt:'2026-12-25',kit:{...emptyKit(),colors:{primary:'#111111',accent:'#C6A353'},identity:{industry:'Packaging',tone:'Professional',imagery:'Actual products'},font_roles:{heading:'Inter'},logos:[{id:'primary-logo',label:'Primary logo',asset_id:123,url:'/uploads/1/logo.png?mt=secret'}],assets:[{id:'bag',label:'Bag reference',asset_id:124,url:'/uploads/1/bag.png?mt=secret'}]}},status:'draft',revision:1}
const format=reelSize('9:16')
const make=()=>proposeReelPlan(meta)
const prompt=(over:Partial<Parameters<typeof buildReelPrompt>[0]>={})=>buildReelPrompt({plan:make(),meta,format,provider:'meta',...over})
const fixturePNG=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])
describe('hybrid Reel Director',()=>{
 it('uses the numerical 10-second brief rather than fallback duration and constructs cumulative timecodes',()=>{
  const p=make(),timing=reelTiming(p)
  expect(timing.total).toBe(10)
  expect(timing.scenes[0].start).toBe(0)
  expect(timing.scenes[2].end).toBe(10)
  expect(timing.scenes[1].start).toBe(timing.scenes[0].end)
  expect(prompt()).toContain('Target: 10 seconds')
 })
 it('makes distinct provider-specific instructions without automatic generation claims',()=>{
  const m=prompt(),g=prompt({provider:'gemini'})
  expect(m).toContain('META VIDEO GENERATION');expect(g).toContain('GEMINI VIDEO GENERATION')
  for(const p of [m,g]){expect(p).toContain('1080 × 1920 (9:16)');expect(p).toContain('Camera:');expect(p).toContain('Lighting:');expect(p).toContain('Continuity:');expect(p).toContain('Elevate the takeaway experience')}
 })
 it('scopes a separate scene with local zero-based timing and retains the master context',()=>{
  const p=make(),s=p.scenes[1],txt=prompt({plan:p,sceneId:s.id})
  expect(txt).toContain('Target: '+s.seconds+' seconds; master 10 seconds')
  expect(txt).toContain('Scene 2 · message · 0–'+s.seconds+'s')
  expect(txt).not.toContain('Scene 1 · hook')
  expect(()=>prompt({sceneId:'missing'})).toThrow()
 })
 it('does not include private media paths, tokens, internal IDs or frozen snapshot version',()=>{
  const txt=prompt({references:reelReferences(meta)})
  for(const s of ['?mt=secret','/uploads/','private-master','frozen-only','asset_id','primary-logo'])expect(txt).not.toContain(s)
  expect(txt).toContain('Primary logo')
  expect(txt).toContain('#C6A353')
  const ai=JSON.stringify(reelFieldContext(make(),meta,make().scenes[0],format))
  expect(ai).not.toContain('/uploads/');expect(ai).not.toContain('secret')
 })
 it('does not inherit brand data or reference images in Creative Freedom mode',()=>{
  const freedom={...meta,brandMode:'freedom' as const}
  expect(reelReferences(freedom)).toEqual([])
  const txt=prompt({plan:proposeReelPlan(freedom),meta:freedom,references:reelReferences(meta)})
  expect(txt).not.toContain('Test Packaging');expect(txt).not.toContain('#C6A353')
  expect(reelBrandDirection(freedom)).toMatchObject({mode:'Creative Freedom'})
 })
 it('uses clean editable branding unless an exact authorised logo reference is selected in integrated mode',()=>{
  const p=make();p.director={...directorSettings(p,meta),logoTreatment:'integrated'}
  expect(prompt({plan:p})).toContain('Generate clean footage')
  const txt=prompt({plan:p,references:reelReferences(meta)})
  expect(txt).toContain('attached exact logo "Primary logo"');expect(txt).toContain('not an editable layer')
  expect(prompt({plan:p,references:[{key:'logo:primary-logo',id:999,label:'Foreign logo',kind:'logo'}]})).not.toContain('attached exact logo')
 })
 it('preserves protected edits and supports purpose-specific offline directions',()=>{
  const p=make(),s=p.scenes[0];s.approved=true;s.lighting='My reviewed lighting'
  expect(enhanceDirectorScene(s,p,meta)).toBe(s)
  expect(resolvedCinematicScene(s,p,meta).lighting).toBe('My reviewed lighting')
  const tutorial={...meta,brief:{...meta.brief,purpose:'Screen-recorded tutorial'}}
  const t=proposeReelPlan(tutorial)
  expect(resolvedCinematicScene(t.scenes[0],t,tutorial).camera).toContain('actual application')
 })
 it('honours audio choice without asking for unrequested music or dialogue',()=>{
  const p=make();p.director={...directorSettings(p,meta),audioMode:'silent'}
  expect(prompt({plan:p})).toContain('Return silent footage')
  expect(prompt({plan:p})).toContain('Audio direction: No generated audio')
  p.director.audioMode='dialogue'
  expect(prompt({plan:p})).toContain('only the reviewed spoken lines')
 })
 it('checks invalid timing and 180 second upper limit',()=>{
  const p=make();p.scenes[0].seconds=0;expect(()=>reelTiming(p)).toThrow()
  p.scenes[0].seconds=NaN;expect(()=>reelTiming(p)).toThrow()
  p.scenes=Array.from({length:4},(_,i)=>({...make().scenes[0],id:String(i),seconds:60}));expect(()=>reelTiming(p)).toThrow()
 })
 it('creates a valid native exact-duration design and avoids overlap from page dissolves',()=>{
  const p=make();p.style='Cinematic Commercials';p.director=directorSettings(p,meta)
  const old=newReelDesign(meta,1080,1920),next=approveReelPlan(old,p,meta)
  expect(reelDesignDuration(next)).toBe(10);expect(validatePostDocument(next).ok).toBe(true)
  expect(old.pages).toHaveLength(1);expect(next.pages.every(pg=>pg.elements.some(el=>el.role==='brand_logo'))).toBe(true)
 })
 it('avoids adding baked-in logo duplicates on newly approved graphics in integrated mode',()=>{
  const p=make();p.director={...directorSettings(p,meta),logoTreatment:'integrated'}
  const doc=approveReelPlan(newReelDesign(meta,1080,1920),p,meta)
  expect(doc.pages.every(pg=>!pg.elements.some(el=>el.role==='brand_logo'))).toBe(true)
 })
 it('previews original logo geometry without changing the master or duplicating the existing mark',()=>{
  const p=make();p.director={...directorSettings(p,meta),logoPosition:'lower-centre'}
  const source=newReelDesign(meta,1080,1920),before=structuredClone(source),out=previewNativeLogoPlacement(source,source.pages[0].id,p,meta)
  const logos=out.pages[0].elements.filter(e=>e.role==='brand_logo')
  expect(logos).toHaveLength(1);expect(logos[0]).toMatchObject(nativeLogoBox(format,'lower-centre',p.platform));expect(source).toEqual(before)
  expect(validatePostDocument(out).ok).toBe(true)
  const box=nativeLogoBox(format,'lower-centre','TikTok');expect(box.y+box.height).toBeLessThanOrEqual(.75)
  const logo=source.pages[0].elements.find(e=>e.role==='brand_logo')!;logo.locked=true
  expect(()=>previewNativeLogoPlacement(source,source.pages[0].id,p,meta)).toThrow()
 })
 it('exports both providers and scene prompts, exact selected attachments and no internal metadata',async()=>{
  const seen:number[]=[]
  const zip=await buildReelPromptPack({plan:make(),meta,format,references:[reelReferences(meta)[0]],download:async id=>{seen.push(id);return new Blob([fixturePNG])}})
  expect(seen).toEqual([123]);const str=new TextDecoder().decode(zip)
  for(const name of ['START-HERE.txt','meta/full-reel.txt','gemini/full-reel.txt','meta/scene-01.txt','gemini/scene-03.txt','references/01-primary-logo.png'])expect(str).toContain(name)
  expect(str).not.toContain('/uploads/');expect(str).not.toContain('?mt=secret')
  expect(zip.slice(0,4)).toEqual(new Uint8Array([80,75,3,4]))
 })
 it('rejects failed unsupported reference downloads, and refuses unowned attachment identifiers',async()=>{
  const refs=reelReferences(meta);await expect(buildReelPromptPack({plan:make(),meta,format,references:refs,download:async()=>new Blob(['<html>oops</html>'])})).rejects.toThrow(/not a PNG/)
  let called=false
  await buildReelPromptPack({plan:make(),meta,format,references:[{...refs[0],id:999}],download:async()=>{called=true;return new Blob([fixturePNG])}})
  expect(called).toBe(false)
  expect(referenceImageExtension(new Uint8Array([0,1]))).toBeNull();expect(safeReelFile('../../evil.zip')).toBe('evil-zip')
 })
})

import {applyReelStoryboardSuggestion,parseReelStoryboardSuggestion,reelStoryboardRequest} from './reelDirector'
describe('one-request storyboard alternatives',()=>{
 const suggestion=(id:string)=>({sceneId:id,heading:'Verified headline',script:'Reviewed short line',visual:'Owned product detail',camera:'Slow push',lighting:'Soft key',composition:'Clear focal subject'})
 it('reuses exact scene IDs without disclosing internal brand asset paths',()=>{
  const p=make();p.scenes[0].approved=true;const request=reelStoryboardRequest(p,meta,format)
  expect(request.context).not.toContain('/uploads/');expect(JSON.parse(request.context).editableSceneIds).toEqual(p.scenes.slice(1).map(s=>s.id))
  expect(request.max_chars).toBe(3500)
 })
 it('applies reviewed option only to unlocked scenes, leaving timing and previous content unchanged',()=>{
  const plan=make();plan.scenes[0].approved=true
  const before=structuredClone(plan),entries=parseReelStoryboardSuggestion(JSON.stringify({scenes:plan.scenes.slice(1).map(s=>suggestion(s.id))}),plan)
  const result=applyReelStoryboardSuggestion(plan,entries)
  expect(result.scenes[0]).toEqual(before.scenes[0]);expect(result.scenes[1].script).toBe('Reviewed short line')
  expect(result.scenes.map(s=>s.seconds)).toEqual(before.scenes.map(s=>s.seconds));expect(plan).toEqual(before)
 })
 it('fails closed for partial, foreign, duplicate and timing-changing model output',()=>{
  const p=make(),good=p.scenes.map(s=>suggestion(s.id))
  for(const scenes of [good.slice(1),[good[0],good[0],good[2]],[{...good[0],seconds:20},good[1],good[2]],[{...good[0],sceneId:'foreign'},good[1],good[2]]])expect(()=>parseReelStoryboardSuggestion(JSON.stringify({scenes}),p)).toThrow()
  expect(()=>parseReelStoryboardSuggestion('not JSON',p)).toThrow()
 })
})
