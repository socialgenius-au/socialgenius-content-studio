import {describe,expect,it} from 'vitest'
import {createCarouselDocument} from '../../lib/carousel/document'
import {makeText,makeShape,makeImage} from '../../lib/carousel/ops'
import {emptyKit} from '../../lib/carousel/brandKit'
import {validatePostDocument,type PostDocument,type TextStyle,type Background} from '../../lib/postDocument'
import {classifyPublishedDesigns,type DesignRef} from './artisticStyles'
import type {TemplateSummary} from '../../lib/carousel/templates'
import {advanceDirectorSession,emptyDirectorSession,finishDirectorSession,reconcileDirectorSession,selectPurpose,selectStyles} from './directorSession'
import {CREATIVE_CATEGORIES,completeCombination,creativeOptions,emptyCreativeChoices,extractCreativeResource,pruneCreativeChoices,recommendCombination,recommendCreativeResource,sampleCombination,selectCreativeChoice,useCompleteDesign,unavailableFonts,combinationWarnings,type CreativeResource} from './creativeMix'
const ref=(id:number):DesignRef=>({libraryTemplateId:id,collectionId:'published-fixture',collectionVersion:1,templateId:'example-'+id})
function source(id:number,font:string,bg:string,color:string,gradient=false):CreativeResource{
  const d=createCarouselDocument({layouts:['cover']})
  const style=(size:number,weight:number):TextStyle=>({fontFamily:font,fontSize:size,fontWeight:weight,italic:id===3,lineHeight:1.3,letterSpacing:.001,align:'center',color})
  d.pages[0].background=gradient?{kind:'gradient',angle:135,stops:[{offset:0,color:bg},{offset:1,color:'#334455'}]}:{kind:'solid',color:bg}
  d.pages[0].elements=[
    makeShape({id:'panel',shape:'rect',role:'decorative',fill:bg,x:.15,y:.15,width:.7,height:.5}),
    makeImage({id:'photo',role:'hero_image',mask:'circle',source:{kind:'asset',url:'/fixture.webp'},x:.1,y:.1,width:.3,height:.3}),
    makeText(d.format,{id:'headline',role:'primary_headline',content:'Sample headline',x:.2,y:.28,width:.7,style:style(.075,700)}),
    makeText(d.format,{id:'body',role:'body_text',content:'Original sample copy',x:.2,y:.5,width:.6,style:style(id===3?.025:.035,400)}),
    makeText(d.format,{id:'cta',role:'primary_cta',content:'Book a visit',x:.3,y:.75,width:.4,style:{...style(.028,600),color:id===4?'#117733':color},box:{fill:bg}}),
  ]
  return extractCreativeResource(ref(id),'Design '+id,d,'/thumb-'+id+'.webp')
}
const sources=[source(1,'Manrope','#fefefe','#222222'),source(2,'Jost','#e0d8b8','#333333',true),source(3,'Cormorant Garamond','#334455','#ffffff'),source(4,'Albert Sans','#ffffcc','#225588')]
const [layout,bg,fonts,colors]=sources
function mix(){
  let c=emptyCreativeChoices()
  c=selectCreativeChoice(c,'layout',layout);c=selectCreativeChoice(c,'fonts',fonts)
  c=selectCreativeChoice(c,'background',bg);c=selectCreativeChoice(c,'fontColors',colors)
  return c
}
const textStyle=(d:PostDocument,id:string)=>{const e=d.pages[0].elements.find(e=>e.id===id);if(e?.type!=='text')throw Error('test');return e.style}
function summary(r:CreativeResource):TemplateSummary{
  return {id:r.ref.libraryTemplateId,name:r.name,description:'',kind:'layout',slideCount:1,platformKey:'instagram',formatKey:'feed_portrait',brandKitId:null,updatedAt:'',
    professional:{collection_id:r.ref.collectionId,collection_name:'Test',collection_version:r.ref.collectionVersion,template_id:r.ref.templateId,industry:'Health & Wellness',professions:['Health Coaching'],primary_purpose:'education',supporting_purposes:[],creative_style:'Corporate',layout_family:'',artistic_finish:'',typography_treatment:'',image_placement_mode:'',tags:[],creative_fingerprint:{},thumbnail_id:r.ref.libraryTemplateId,thumbnail_url:r.thumbnail??'',font_requirements:[]}}
}
describe('AICD-04 native mix and match',()=>{
  it('exposes exactly four categories and extracts actual semantic text and background gradients, not thumbnail guesses',()=>{
    expect(CREATIVE_CATEGORIES.map(c=>c.label)).toEqual(['Overall Design & Layout','Fonts','Background Colours','Font Colours'])
    expect(fonts.text[0]).toMatchObject({role:'primary_headline',typography:{fontFamily:'Cormorant Garamond',fontWeight:700,italic:true}})
    expect(colors.text.find(t=>t.role==='primary_cta')?.color).toBe('#117733')
    expect(bg.background.surface).toMatchObject({kind:'gradient',angle:135,stops:[{offset:0,color:'#e0d8b8'},{offset:1,color:'#334455'}]})
    expect(bg.background.colors).toContain('#334455')
    expect(Object.keys(bg.background.paints)).toContain('shape:decorative:rect:0:fill')
  })
  it('selects four distinct references independently and font/background selections never alter font-colour choices',()=>{
    const c=mix()
    expect(Object.values(c).map(x=>x?.ref?.libraryTemplateId)).toEqual([1,3,2,4])
    const fontChanged=selectCreativeChoice(c,'fonts',layout)
    expect(fontChanged.fontColors).toEqual(c.fontColors)
    expect(selectCreativeChoice(fontChanged,'background',colors).fontColors).toEqual(c.fontColors)
    expect(completeCombination(c,sources)).toBe(true)
  })
  it('supports one complete native design and exact original sample reproduction without modifying the source',()=>{
    const c=useCompleteDesign(emptyCreativeChoices(),layout)
    expect(Object.values(c).every(x=>x?.ref?.libraryTemplateId===1)).toBe(true)
    const sample=sampleCombination(c,sources)!
    expect(sample.document).toEqual(layout.document)
    expect(sample.document).not.toBe(layout.document)
  })
  it('combines compatible native attributes on a clone while retaining layout geometry, image, sample content and independent colours',()=>{
    const before=JSON.stringify(sources),c=mix(),choiceSnapshot=JSON.stringify(c)
    const sample=sampleCombination(c,sources)!
    expect(validatePostDocument(sample.document).ok).toBe(true)
    const page=sample.document.pages[0],base=layout.document.pages[0]
    expect(page.background).toEqual(bg.document.pages[0].background)
    expect(page.elements.map(e=>[e.id,e.x,e.y,e.width,e.height,e.rotation])).toEqual(base.elements.map(e=>[e.id,e.x,e.y,e.width,e.height,e.rotation]))
    expect(page.elements[1]).toEqual(base.elements[1])
    expect(page.elements[0]).toMatchObject({fill:'#e0d8b8'})
    expect(textStyle(sample.document,'headline')).toMatchObject({fontFamily:'Cormorant Garamond',fontWeight:700,italic:true,color:'#225588'})
    expect(textStyle(sample.document,'body').fontSize).toBeCloseTo(.025)
    expect(textStyle(sample.document,'cta').color).toBe('#117733')
    expect(page.elements.filter(e=>e.type==='text').map(e=>e.content)).toEqual(base.elements.filter(e=>e.type==='text').map(e=>e.content))
    expect(JSON.stringify(sources)).toBe(before);expect(JSON.stringify(c)).toBe(choiceSnapshot)
  })
  it('handles unavailable resources and deduplicates identical options while preserving the confirmed source',()=>{
    const duplicate=extractCreativeResource(ref(9),'Duplicate',structuredClone(layout.document))
    const c=selectCreativeChoice(emptyCreativeChoices(),'fonts',duplicate)
    expect(creativeOptions([layout,duplicate],'fonts',c.fonts)).toEqual([{resource:duplicate,count:2}])
    expect(creativeOptions([layout,duplicate],'layout',null)).toHaveLength(2)
    const noText=structuredClone(layout.document);noText.pages[0].elements=noText.pages[0].elements.filter(e=>e.type!=='text')
    const r=extractCreativeResource(ref(10),'No text',noText)
    expect(creativeOptions([r],'fonts',null)).toEqual([])
    expect(selectCreativeChoice(emptyCreativeChoices(),'fontColors',r)).toEqual(emptyCreativeChoices())
  })
  it('recommends independently, preserves manual decisions, uses brand font affinity and retains delegated preferences',()=>{
    const context={kit:{id:7,name:'Brand',kit:{...emptyKit(),font_roles:{heading:'Cormorant Garamond'},colors:{background:'#e0d8b8'}}}}
    const manual=selectCreativeChoice(emptyCreativeChoices(),'layout',layout)
    const choice=recommendCreativeResource('fonts',sources,manual,context)!
    expect(choice.ref).toEqual(fonts.ref)
    const c=selectCreativeChoice(manual,'fonts',choice,'ai')
    expect(c.layout).toEqual(manual.layout);expect(c.fontColors).toBeNull()
    const all=recommendCombination(c,sources,context)
    expect(all.layout).toEqual(manual.layout)
    expect(all.fonts?.mode).toBe('ai');expect(completeCombination(all,sources)).toBe(true)
    const removed=pruneCreativeChoices(c,[layout.ref,bg.ref,colors.ref])
    expect(removed.fonts).toEqual({mode:'ai',ref:null});expect(removed.layout).toEqual(c.layout)
  })
  it('keeps all AICD-03 shortlist refs and selections on Back, and only finishes with four accessible source refs',()=>{
    const catalog=classifyPublishedDesigns(sources.map(summary),true)
    const entered=advanceDirectorSession(selectPurpose(advanceDirectorSession(selectStyles(['Corporate'],catalog,emptyDirectorSession()),catalog),'education',catalog),catalog)
    expect(entered.stage).toBe('mix');expect(entered.shortlistedDesignRefs).toHaveLength(4)
    expect(finishDirectorSession(entered,sources).stage).toBe('complete')
    const chosen={...entered,creativeChoices:mix()}
    const complete=finishDirectorSession(chosen,sources)
    expect(complete.stage).toBe('complete')
    expect(complete.creativeChoices).toEqual(chosen.creativeChoices)
    expect(finishDirectorSession(chosen,sources.slice(0,3)).stage).toBe('mix')
    const returned=advanceDirectorSession({...complete,stage:'purpose'},catalog)
    expect(returned.creativeChoices).toEqual(chosen.creativeChoices)
    const removed=reconcileDirectorSession(complete,catalog.slice(0,3))
    expect(removed.stage).toBe('mix');expect(removed.creativeChoices.fontColors).toBeNull()
    expect(removed.creativeChoices.layout).toEqual(chosen.creativeChoices.layout)
  })
  it('reports unsupported fonts and potential contrast/brand incompatibilities without replacing explicit selections',()=>{
    const unknown=source(5,'Unknown Professional Face','#eeeeee','#ffffff')
    expect(unavailableFonts(unknown,{kit:null})).toEqual(['Unknown Professional Face'])
    const c=useCompleteDesign(emptyCreativeChoices(),unknown),before=JSON.stringify(c)
    expect(combinationWarnings(c,[unknown],{kit:null}).join(' ')).toContain('low contrast')
    expect(JSON.stringify(c)).toBe(before)
  })
  it('does not replace an image background photograph with the donor background artwork',()=>{
    const d=structuredClone(layout.document)
    const imageBackground:Background={kind:'image',source:{kind:'asset',url:'/original.webp'},fit:'cover',overlay:{color:'#333333',opacity:.3}}
    d.pages[0].background=imageBackground
    const r=extractCreativeResource(ref(11),'Photo background',d)
    const c=selectCreativeChoice(mix(),'layout',r)
    const s=sampleCombination(c,[...sources,r])!
    expect(s.document.pages[0].background).toEqual(imageBackground)
    expect(s.notes.join(' ')).toContain('compatible counterpart')
  })
})
