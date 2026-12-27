import { describe,it,expect } from 'vitest'
import { emptyKit,type BrandKit } from '../../lib/carousel/brandKit'
import { brandBrief,buildExternalDocument } from '../../lib/creative/externalCreative'
import { formatFromRegistry } from '../../lib/carousel/document'
import { makeImage,makeText,touch } from '../../lib/carousel/ops'
import { CarouselServerError } from '../../lib/carousel/serverStore'
import { createFakeBackend } from '../../lib/carousel/serverStore.fake'
import { parsePostDocument } from '../../lib/postDocument'
import { makeMeta,draftBoard,buildWizardMaster,readWizard,persistWizardMaster,mergeWizardImport,slidePrompt,recommendCount,slideWarnings } from './carouselWizard'
const kit:BrandKit={id:7,name:'Isolated packaging fixture',kit:{...emptyKit(),colors:{primary:'#111111',accent:'#D4AA00',background:'#FFFFFF',text:'#111111'},font_roles:{heading:'Montserrat',body:'Inter'}}}
const f=formatFromRegistry('instagram','carousel')
function fixture(){
 const brief={...brandBrief('carousel',kit),topic:'Turn your packaging into your brand ambassador',message:'Consider how packaging communicates your brand',cta:'Discuss your packaging',audience:'Retail businesses'}
 const meta=makeMeta(kit,brief,{kind:'manual'},'icw-fixture')
 meta.board={...draftBoard(brief,'Problem → Solution',5),approved:true};meta.directionApproved=true
 return {meta,doc:buildWizardMaster(meta,kit,f)}
}
function imported(doc:ReturnType<typeof fixture>['doc'],native=false){
 const p=doc.pages[0],original=makeImage({name:native?'Original external creative · hidden for comparison':'Original raster',source:{kind:'asset',assetId:14,url:'/uploads/test/image.png'},visible:!native,locked:native,fit:'contain',x:0,y:0,width:1,height:1})
 return buildExternalDocument(brandBrief('carousel',kit),kit,[{...p,elements:native?[original,makeText(f,{content:'Editable headline',x:.1,y:.1,width:.8})]:[original]}],undefined,undefined,f)
}
describe('ICW-01 one native master',()=>{
 it('gates approval, stores ordered five pages, exact format and approved brand',()=>{
  const {doc,meta}=fixture();expect(doc.pages).toHaveLength(5);expect(doc.pages.map(p=>p.id)).toEqual(meta.board.slides.map(s=>s.id));expect(doc.context.brand?.brandKitId).toBe('7');expect(doc.format).toEqual(f);expect(parsePostDocument(JSON.stringify(doc)).ok).toBe(true)
  expect(()=>buildWizardMaster({...meta,directionApproved:false},kit,f)).toThrow(/Approve/)
  expect(readWizard(doc)?.slides[doc.pages[2].id].status).toBe('Prompt Ready')
 })
 it('prompts are independent, preserve exact approved wording and actual dimensions',()=>{
  const {meta}=fixture(),s=meta.board.slides[2];s.headline='Approved unique text';s.supporting='Exact supporting copy';const p=slidePrompt(meta,f,s.id)
  for(const v of ['3 of 5','Approved unique text','Exact supporting copy','Isolated packaging fixture','1080 × 1350','Never invent logos'])expect(p).toContain(v)
  expect(recommendCount({...meta.brief,copy:'word '.repeat(120)},f,'Step-by-step tutorial')).toBeGreaterThan(5)
 })
 it('assigns a single import without changing other pages or creating a new master',()=>{
  const {doc}=fixture(),id=doc.pages[2].id;const source=imported(doc);const merged=mergeWizardImport(doc,doc,source,[id]);expect(mergeWizardImport(doc,merged,source,[id])).toBe(merged);expect(merged.id).toBe(doc.id);expect(merged.pages.map(p=>p.id)).toEqual(doc.pages.map(p=>p.id));expect(merged.pages.filter(p=>p.id!==id)).toEqual(doc.pages.filter(p=>p.id!==id));expect(readWizard(merged)?.slides[id].status).toBe('Creative Imported');expect(slideWarnings(merged,merged.pages[2])).toContain('Original is raster artwork; embedded elements are not independently editable.')
 })
 it('supports native reconstruction, unique batch assignment, and preserves source reference',()=>{
  const {doc}=fixture(),source=imported(doc,true),a=doc.pages[3].id,b=doc.pages[0].id
  const multi={...source,pages:[source.pages[0],{...source.pages[0],id:'another',elements:source.pages[0].elements.map(e=>({...e,id:e.id+'x'}))}]}
  expect(()=>mergeWizardImport(doc,doc,multi,[a,a])).toThrow(/different slide/)
  const result=mergeWizardImport(doc,doc,multi,[a,b]);expect(result.pages[3].elements[0]).toMatchObject({visible:false,locked:true});expect(readWizard(result)?.slides[a].importKind).toBe('native');expect(result.pages[1]).toEqual(doc.pages[1])
 })
 it('rejects cross-brand input and concurrent edits only on targeted pages',()=>{
  const {doc}=fixture(),id=doc.pages[2].id,source=imported(doc)
  expect(()=>mergeWizardImport(doc,doc,{...source,context:{...source.context,brand:{brandKitId:'999'}}},[id])).toThrow(/Brand Kit/)
  const changed=touch({...doc,pages:doc.pages.map(p=>p.id===id?{...p,name:'Concurrent edit'}:p)});expect(()=>mergeWizardImport(doc,changed,source,[id])).toThrow(/changed/)
  const other=touch({...doc,pages:doc.pages.map((p,i)=>i===0?{...p,name:'Concurrent untouched edit'}:p)});expect(mergeWizardImport(doc,other,source,[id]).pages[0].name).toBe('Concurrent untouched edit')
  expect(()=>mergeWizardImport(doc,doc,source,['missing'])).toThrow(/changed/)
 })
 it('persists and retries the same stable id, reopens ordered slides and rejects a stale save',async()=>{
  const {doc}=fixture(),backend=createFakeBackend(),server=backend.serverFor(1)
  const first=await persistWizardMaster(server,doc,kit),retry=await persistWizardMaster(server,doc,kit)
  expect(first.id).toBe(retry.id);expect(await server.list()).toHaveLength(1)
  const next=mergeWizardImport(first.document,first.document,imported(doc),[doc.pages[2].id])
  backend.failNext(new CarouselServerError('network','fixture interruption'));await expect(server.update(first.id,next,{expectedVersion:first.version,themeId:first.themeId})).rejects.toMatchObject({kind:'network'});expect((await server.get(first.id)).document).toEqual(first.document);await server.update(first.id,next,{expectedVersion:first.version,themeId:first.themeId})
  await expect(server.update(first.id,doc,{expectedVersion:first.version,themeId:first.themeId})).rejects.toMatchObject({kind:'conflict'})
  expect((await server.get(first.id)).document.pages.map(p=>p.id)).toEqual(doc.pages.map(p=>p.id));expect(await server.list()).toHaveLength(1);await expect(backend.serverFor(2).get(first.id)).rejects.toMatchObject({kind:'not_found'})
 })
})
