import {describe,it,expect,vi} from 'vitest'
import {emptyKit,type BrandKit} from '../carousel/brandKit'
import {createFakeBackend} from '../carousel/serverStore.fake'
import {createCarouselDocument} from '../carousel/document'
import {validatePostDocument,type ImageSource} from '../postDocument'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import {blankStrategy,emptyDecisions,STRATEGY_ID,type Approved,type Entry} from '../../pages/post-creator-v2/strategyRoom'
import {brandBrief,blankCreativeBrief,generateExternalPrompt,publicBrandSummary,selectedFormat,nativeImportPage,buildExternalDocument,parseCreativeLayout,ocrLayout,suggestLogoPlacement,externalAlternatives,persistExternalMaster,topicsFor,importExternalScene,requestCreativeSuggestions} from './externalCreative'
const kit:BrandKit={id:7,name:'Fixture Packaging',kit:{...emptyKit(),identity:{purpose:'Professional packaging',tone:'Plain and confident',promise:'Clear advice'},colors:{primary:'#123456',secondary:'#EAEAEA',accent:'#206030',background:'#FFFFFF',text:'#121212'},font_roles:{heading:'Georgia',body:'Arial'},logos:[{id:'logo',label:'Approved logo',asset_id:22,url:'/uploads/1/approved.png?mt=private-token'}],assets:[{id:'product',label:'Product image',asset_id:23,url:'/uploads/1/product.png?mt=private-token'}]}}
const source:ImageSource={kind:'asset',assetId:15,url:'/uploads/1/original.png'}
const art:ImageSource={kind:'asset',assetId:16,url:'/uploads/1/artwork.png'}
const version:Approved={version:1,brand:kit.name,brandKitId:kit.id,approvedAt:'2026-12-25',decisions:{...emptyDecisions(),audience:'Restaurant owners',positioning:'Clear packaging advice',message:'Choose the right packaging',creative_dna:'Clean editorial',objective:'Enquiries'},months:[],direction:'Reviewed',duration:1,references:[],start:'2026-12-25',frequency:1}
const topic:Entry={id:'fixture_topic',version:1,approved:true,month:1,title:'Paper bag options',objective:'Education',audience:'Local food businesses',message:'Choose the right bag',visual:'Natural lighting',cta:'Ask us',platform:'Instagram',format:'Post',createDate:'2026-12-25',publishDate:'2026-12-26',status:'planned'}
const strategy={...blankStrategy(),versions:[version],entries:[topic],calendarVersions:[1]}
const layout={layers:[{text:'Choose your packaging',x:.08,y:.09,width:.84,fontSize:.06,fontWeight:700,color:'#123456',align:'left',fontFamily:'Georgia'}]}
const brief=()=>({...brandBrief('post',kit,version,topic),headline:'Choose your packaging',copy:'Review your options',cta:'Ask us'})
const master=()=>{
 const b=brief(),f=selectedFormat(b),text=parseCreativeLayout(JSON.stringify(layout),f)
 return buildExternalDocument(b,kit,[nativeImportPage(f,{name:'Original',original:source,artwork:art,foreground:true,texts:text,background:'#FFFFFF',logo:{assetId:22,position:'auto'}},kit)],topic)
}
describe('SG-META-01 shared workflow',()=>{
 it('populates brand and approved strategy / topic without invented copy or IDs in prompt',()=>{
  const b=brandBrief('post',kit,version,topic)
  expect(b).toMatchObject({topic:topic.title,audience:topic.audience,message:topic.message,visual:topic.visual,cta:topic.cta,positioning:version.decisions.positioning,headline:'',dna:'Clean editorial'})
  const p=generateExternalPrompt(brief(),kit,'complete')
  expect(p).toContain('Choose your packaging');expect(p).toContain('1080 × 1350');expect(p).toContain('Never invent prices')
  expect(p).not.toContain('private-token');expect(p).not.toContain('/uploads/');expect(publicBrandSummary(kit)).not.toContain('asset_id')
 })
 it('provides distinct text-free and four-creative generation instructions',()=>{
  expect(generateExternalPrompt(brief(),kit,'artwork')).toContain('Do not render the copy')
  expect(generateExternalPrompt(brief(),kit,'alternatives')).toContain('four genuinely different')
 })
 it('uses the existing metered Gemini gateway only after explicit approval, with no paid fallback',async()=>{
  const status=vi.fn(async()=>({data:{gemini_configured:true,gemini_quota:{day:2}}}))
  const suggest=vi.fn(async()=>({data:{options:[{label:'Editorial',text:'Use quiet imagery',reason:'Legibility'}],quota:{day:1}}}))
  expect((await requestCreativeSuggestions('Reviewed prompt',{status,suggest},()=>false)).options).toEqual([])
  expect(suggest).not.toHaveBeenCalled()
  expect((await requestCreativeSuggestions('Reviewed prompt',{status,suggest},()=>true)).options[0].text).toBe('Use quiet imagery')
  expect(suggest).toHaveBeenCalledTimes(1)
  await expect(requestCreativeSuggestions('Reviewed prompt',{status:async()=>({data:{gemini_configured:false}}),suggest},()=>true)).rejects.toThrow('free-tier')
  expect(suggest).toHaveBeenCalledTimes(1)
 })
 it('filters only approved active topics scoped to selected brand and format',()=>{
  expect(topicsFor(strategy,7,'post')).toEqual([topic])
  expect(topicsFor(strategy,8,'post')).toEqual([])
  expect(topicsFor(strategy,7,'carousel')).toEqual([])
  expect(topicsFor({...strategy,calendarVersions:[]},7,'post')).toEqual([])
 })
 it('matches supported native format or a valid custom format for all requested ratios',()=>{
  for(const [s,w,h] of [['1080x1080',1080,1080],['1080x1350',1080,1350],['1080x1920',1080,1920],['1920x1080',1920,1080]] as const)expect(selectedFormat({...brief(),format:s})).toMatchObject({width:w,height:h})
  expect(selectedFormat(brief()).platformKey).toBe('instagram')
 })
 it('Quick Import builds a single uncropped original image without claiming editable text',()=>{
  const b=brief(),f=selectedFormat(b),page=nativeImportPage(f,{name:'Original',original:source,texts:[]},kit)
  expect(page.elements).toHaveLength(1);expect(page.elements[0]).toMatchObject({type:'image',source,fit:'contain',width:1,height:1})
  expect(validatePostDocument(buildExternalDocument(b,kit,[page])).ok).toBe(true)
 })
 it('reconstructs editable text, independent artwork, solid background and exact approved logo while retaining hidden original',()=>{
  const d=master(),p=d.pages[0]
  expect(validatePostDocument(d).ok).toBe(true)
  expect(p.elements.find(e=>!e.visible)).toMatchObject({type:'image',source,locked:true})
  expect(p.elements.find(e=>e.type==='text')).toMatchObject({content:'Choose your packaging',style:{fontFamily:'Georgia',fontSize:.06}})
  expect(p.elements.find(e=>e.role==='brand_logo')).toMatchObject({type:'image',source:{assetId:22},fit:'contain'})
  expect(p.background).toEqual({kind:'solid',color:'#FFFFFF'})
  expect(p.elements.find(e=>e.type==='image'&&e.visible&&e.role==='hero_image')).toMatchObject({source:art,fit:'contain'})
 })
 it('rejects invalid layout geometry, colour and font inputs; OCR remains editable approximation',()=>{
  const f=selectedFormat(brief())
  expect(()=>parseCreativeLayout(JSON.stringify({layers:[{...layout.layers[0],x:.9}]}),f)).toThrow('bounds')
  expect(()=>parseCreativeLayout(JSON.stringify({layers:[{...layout.layers[0],color:'bad'}]}),f)).toThrow()
  const t=ocrLayout({text:'Hello',x:.1,y:.1,width:.3,height:.06,confidence:.93,color:'#123456',flatFill:'#FFFFFF',patch:{x:.09,y:.09,width:.32,height:.08}},f,0)
  expect(t.text).toBe('Hello');expect(t.role).toBe('primary_headline')
 })
 it('chooses a safe-space logo position away from reviewed text',()=>{
  const f=selectedFormat(brief()),t=parseCreativeLayout(JSON.stringify(layout),f)[0]
  const rect=suggestLogoPlacement(f,[t],[],undefined,false)
  expect(rect.y).toBeGreaterThan(t.y+t.height);expect(rect.x+rect.width).toBeLessThan(1)
 })
 it('uses existing reducer for independent changes and undo / redo',()=>{
  const d=master(),p=d.pages[0],text=p.elements.find(e=>e.type==='text')!
  let s=initialState(d,'forest',p.id)
  s=editorReducer(s,{type:'updateElement',id:text.id,patch:{content:'Reviewed headline'} as import('../carousel/ops').ElementPatch})
  expect(s.doc.pages[0].elements.find(e=>e.id===text.id)).toMatchObject({content:'Reviewed headline'})
  s=editorReducer(s,{type:'undo'});expect(s.doc.pages[0].elements.find(e=>e.id===text.id)).toMatchObject({content:'Choose your packaging'})
  s=editorReducer(s,{type:'redo'});expect(s.doc.pages[0].elements.find(e=>e.id===text.id)).toMatchObject({content:'Reviewed headline'})
 })
 it('keeps alternatives in memory and returns only supported native proposals',()=>{
  const d=master(),before=JSON.stringify(d),v=externalAlternatives(d,kit,'respect')
  expect(v.length).toBeGreaterThanOrEqual(1);expect(v.length).toBeLessThanOrEqual(4)
  expect(v.every(x=>validatePostDocument({...d,pages:[x.page]}).ok)).toBe(true)
  expect(JSON.stringify(d)).toBe(before)
 })
 it('creates one selected permanent master, retries idempotently, and protects existing Calendar link and owner isolation',async()=>{
  const fake=createFakeBackend(),server=fake.serverFor(1),other=fake.serverFor(2)
  const record={...createCarouselDocument({title:'Strategy',layouts:['statement']}),id:STRATEGY_ID,context:{workflow:{strategyRoom:strategy}}}
  await server.create(record,{themeId:'forest'})
  const d=master(),saved=await persistExternalMaster(server,d,kit,topic)
  expect((await server.get(STRATEGY_ID)).document.context.workflow?.strategyRoom).toMatchObject({entries:[{id:topic.id,projectId:d.id,status:'created'}]})
  expect((await persistExternalMaster(server,d,kit,topic)).id).toBe(saved.id)
  expect(fake.count(1)).toBe(2);await expect(other.get(d.id)).rejects.toThrow()
  expect((await server.get(d.id)).document.pages).toEqual(d.pages)
 })
 it('builds multiple separately editable carousel slides and inserts same-brand native artwork in Reel without changing scene timing or source',()=>{
  const b=blankCreativeBrief('carousel'),f=selectedFormat(b)
  const pages=[nativeImportPage(f,{name:'One',original:source,texts:[]},kit),nativeImportPage(f,{name:'Two',original:art,texts:[]},kit)]
  const c=buildExternalDocument(b,kit,pages);expect(c.pages).toHaveLength(2);expect(c.context.workflow?.productionFormat).toBe('Carousel')
  const d=master(),reel=createCarouselDocument({title:'Reel',layouts:['statement']}),before=JSON.stringify(d)
  const inserted=importExternalScene(reel,reel.pages[0].id,d,kit.id)
  expect(inserted.pages[0].id).toBe(reel.pages[0].id);expect(inserted.pages[0].elements.length).toBeGreaterThan(reel.pages[0].elements.length)
  expect(validatePostDocument(inserted).ok).toBe(true);expect(JSON.stringify(d)).toBe(before)
  expect(()=>importExternalScene(reel,reel.pages[0].id,d,9)).toThrow('Brand Kit')
 })
})
