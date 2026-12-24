import {describe,it,expect} from 'vitest'
import {blankStrategy,emptyDecisions,ENRICH_FIELDS,plannedProjectId,type Approved,type Entry} from '../post-creator-v2/strategyRoom'
import {emptyKit,kitTokens,BRAND,type BrandKit} from '../../lib/carousel/brandKit'
import {createCarouselDocument} from '../../lib/carousel/document'
import {themeById} from '../../lib/carousel/layouts'
import {createFakeBackend} from '../../lib/carousel/serverStore.fake'
import {makeImage,updateElement} from '../../lib/carousel/ops'
import {parsePostDocument,resolveColor,resolveFont,type TextElement} from '../../lib/postDocument'
import {editorReducer,initialState} from './editorState'
import {assembleCarousel,blankSlide,blankStoryboard,canProduce,carouselProjectId,coverArtwork,existingProduction,fromProvider,linkCarousel,productionBrief,productionLabel,replaceProductionPage,slideLimit,validStoryboard} from './carouselProduction'

const version:Approved={version:3,brand:'Smplee acceptance fixture',brandKitId:7,approvedAt:'2026-12-20',decisions:{...emptyDecisions(),visual:'Older blue palette',positioning:'Packaging knowledge',voice:'Clear',creative_dna:'Discovery'},months:[{month:1,theme:'Packaging',objective:'Knowledge'}],direction:'Educational',duration:1,references:[],start:'2026-12-20',frequency:4}
const entry:Entry={id:'fixture-paper-bag',version:3,month:1,title:'How a Paper Bag Is Made',objective:'Education',audience:'Retail',message:'Explore bag design',visual:'Bag details',cta:'Discover packaging',platform:'Instagram',format:'Carousel',approved:true,createDate:'2026-12-20',publishDate:'2026-12-22',status:'created',projectId:plannedProjectId('fixture-paper-bag'),enrichment:Object.fromEntries(Object.keys(ENRICH_FIELDS).map(k=>[k,'Approved '+k]))}
const kit:BrandKit={id:7,name:'Fixture brand',kit:{...emptyKit(),colors:{primary:'#232323',secondary:'#E2B93B',background:'#FFFFFF',text:'#111111',accent:'#D4AA00'},font_roles:{heading:'Montserrat',body:'Manrope'},brand_names:[{id:'n',label:'Brand',text:'Fixture'}],logos:[{id:'l',label:'Saved logo',url:'/uploads/1/logo.png',asset_id:10}],identity:{tagline:'Packaging That Builds Brands',guidelines:'Clear and minimal'}}}
const narrative=['It is a piece of engineering','It all begins with paper','Think beyond thickness','Precision creates the shape','The strength you cannot see','Look beneath the handle','How strong is strong enough?','It carries your brand','Discover. Understand. Grow.']
const makeBoard=()=>({...blankStoryboard(),narrative:'From material to brand',knowledgeReward:'Questions to ask about a bag',creativeDirection:'Brand kit authority',approved:true,slides:narrative.map((headline,i)=>({...blankSlide(i===0?'cover':i===8?'cta':i%2?'title_body':'statement'),headline,purpose:'Slide purpose '+i,supporting:'Verify technical details before publication',verification:'Pending technical verification',source:i===3?'Native Editable Graphics' as const:'Free resources first' as const,cta:i===8?'Discover packaging':''}))})
const data={...blankStrategy(),versions:[version],entries:[entry],calendarVersions:[3]}
describe('SR-14 existing-engine calendar production',()=>{
 it('routes only approved active topics by format and never labels a Reel as a cover',()=>{
   expect(productionLabel(entry)).toBe('Create My Carousel')
   expect(productionLabel({...entry,format:'Post',projectId:undefined})).toBe('Create My Post')
   expect(productionLabel({...entry,format:'Reel'})).toBe('Create My Reel')
   expect(productionLabel({...entry,format:'Reel',reelProjectId:42})).toBe('Open editable Reel')
   expect(canProduce(data,entry)).toBe(true)
   expect(canProduce(data,{...entry,approved:false})).toBe(false)
   expect(canProduce({...data,calendarVersions:[]},entry)).toBe(false)
 })
 it('retains all 15 enrichment and core brief fields, original strategy, dates and actual kit',()=>{
   const b=productionBrief(entry,version,kit)
   expect(b.topic.enrichment).toEqual(entry.enrichment)
   expect(b.topic).toMatchObject({title:entry.title,objective:entry.objective,audience:entry.audience,message:entry.message,visual:entry.visual,cta:entry.cta,createDate:entry.createDate,publishDate:entry.publishDate})
   expect(b.strategy).toEqual(version)
   expect(b.brandKit).toEqual(kit)
   expect(b.monthlyObjective).toBe('Knowledge')
 })
 it('rejects incomplete or unapproved storyboard, accepts variable supported slide count',()=>{
   const b=makeBoard(),brief=productionBrief(entry,version,kit)
   expect(validStoryboard(b,slideLimit('Instagram'))).toBe(true)
   expect(()=>assembleCarousel(brief,{...b,approved:false})).toThrow('Approve')
   expect(()=>assembleCarousel(brief,{...b,slides:b.slides.slice(0,1)})).toThrow('Approve')
   expect(assembleCarousel(brief,{...b,slides:b.slides.slice(0,5)}).pages).toHaveLength(5)
   expect(()=>fromProvider({slides:[{}]},20)).toThrow()
   expect(fromProvider(b,20)).toMatchObject({approved:false,preference:'Free resources first'})
 })
 it('assembles the illustrative nine slide fixture with layered editable text, brand tokens and the logo',()=>{
   const board=makeBoard()
   board.slides[0].artwork={assetId:8,url:'/uploads/1/cover.png',name:'Existing bag photograph',provider:'Legacy cover artwork',source:'https://example.test/photo',creator:'Fixture',licence:'Fixture licence'}
   const doc=assembleCarousel(productionBrief(entry,version,kit),board)
   expect(doc.pages).toHaveLength(9)
   expect(doc.format).toMatchObject({platformKey:'instagram',formatKey:'carousel',width:1080,height:1350})
   expect(parsePostDocument(JSON.stringify(doc)).ok).toBe(true)
   const tokens=kitTokens(kit.kit,themeById('forest'))
   expect(doc.pages[0].background.kind).toBe('solid')
   if(doc.pages[0].background.kind==='solid')expect(resolveColor(doc.pages[0].background.color,tokens)).toBe('#FFFFFF')
   const headline=doc.pages[0].elements.find(e=>e.role==='primary_headline') as TextElement
   expect(resolveColor(headline.style.color,tokens)).toBe('#111111')
   expect(resolveFont(headline.style.fontFamily,tokens)).toContain('Montserrat')
   expect(doc.pages[0].elements.some(e=>e.type==='image'&&e.source.kind==='asset'&&e.source.assetId===8)).toBe(true)
   expect(doc.pages.every(p=>p.elements.some(e=>e.role==='brand_logo'))).toBe(true)
   expect(doc.pages[3].elements.some(e=>e.type==='shape')).toBe(true)
   expect(doc.context.workflow?.storyboard).toEqual(board)
   expect(tokens[BRAND.primary]).toBe('#232323')
 })
 it('preserves the existing legacy cover and links one idempotent carousel, isolated by account',async()=>{
   const fake=createFakeBackend(),server=fake.serverFor(1),other=fake.serverFor(2)
   const doc={...createCarouselDocument({title:'Previous cover',layouts:['statement']}),id:entry.projectId!}
   doc.pages[0].elements.push(makeImage({name:'Paper bag',source:{kind:'asset',assetId:8,url:'/uploads/1/cover.png'}}))
   const legacy=await server.create(doc,{themeId:'forest'})
   expect(coverArtwork(legacy)[0].assetId).toBe(8)
   expect((await existingProduction(server,entry)).legacy?.id).toBe(legacy.id)
   const made=assembleCarousel(productionBrief(entry,version,kit),makeBoard(),legacy)
   await server.create(made,{themeId:'forest'})
   await expect(server.create(made,{themeId:'forest'})).rejects.toMatchObject({kind:'exists'})
   expect((await existingProduction(server,entry)).carousel?.id).toBe(carouselProjectId(entry.id))
   const updated=linkCarousel(data,entry.id,made.id,legacy.id)
   expect(updated.entries[0]).toMatchObject({projectId:made.id,legacyCoverProjectId:legacy.id,carouselProjectId:made.id,createDate:entry.createDate,publishDate:entry.publishDate,status:'created'})
   expect(fake.count(1)).toBe(2)
   expect((await server.get(legacy.id)).document).toEqual(doc)
   expect((await server.get(made.id)).document.context.workflow?.storyboard).toEqual(made.context.workflow?.storyboard)
   // Existing account isolation, not a global project lookup.
   await expect(other.get(made.id)).rejects.toMatchObject({kind:'not_found'})
 })
 it('allows editing and regenerating only one selected slide; solid page order and identity survive',()=>{
   const board=makeBoard(),doc=assembleCarousel(productionBrief(entry,version,kit),board)
   const first=doc.pages[0],h=first.elements.find(e=>e.role==='primary_headline')!
   const edited=updateElement(doc,first.id,h.id,{style:{color:'#FF0000'}})
   const newDoc=replaceProductionPage(edited,{...board.slides[1],headline:'Revised copy'},kit)
   expect(newDoc.id).toBe(doc.id)
   expect(newDoc.pages.map(s=>s.id)).toEqual(doc.pages.map(s=>s.id))
   expect(newDoc.pages[0]).toEqual(edited.pages[0])
   expect(newDoc.pages[1].elements.some(e=>e.type==='text'&&e.content==='Revised copy')).toBe(true)
   expect(newDoc.pages.slice(2)).toEqual(edited.pages.slice(2))
   const state=initialState(newDoc,'forest')
   const next=editorReducer(state,{type:'addSlide',layout:'statement'})
   expect(next.doc.pages).toHaveLength(10)
   expect(editorReducer(next,{type:'undo'}).doc.pages).toHaveLength(9)
 })
})
