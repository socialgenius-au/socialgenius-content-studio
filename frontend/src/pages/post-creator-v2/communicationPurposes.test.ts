import { describe, expect, it } from 'vitest'
import type { ProfessionalMetadata, TemplateSummary } from '../../lib/carousel/templates'
import { emptyKit } from '../../lib/carousel/brandKit'
import { classifyPublishedDesigns, type ArtisticStyle } from './artisticStyles'
import { COMMUNICATION_PURPOSES, PURPOSE_PAGE_SIZE, purposeKind, purposeOptions, rankPurposeDesigns, recommendPurposes, visiblePurposeResults, type DirectorContext, type PurposeId } from './communicationPurposes'
import { advanceDirectorSession, emptyDirectorSession, reconcileDirectorSession, selectPurpose, selectStyles } from './directorSession'

function design(id: number, style: string, primary: PurposeId, supporting: PurposeId[] = [], overrides: Partial<ProfessionalMetadata> = {}): TemplateSummary {
  return {
    id,name:'Design '+id,description:'',kind:'layout',slideCount:1,platformKey:'instagram',formatKey:'feed_portrait',brandKitId:null,updatedAt:'',
    professional:{ collection_id:'test',collection_name:'Test collection',collection_version:1,template_id:'D'+id,
      industry:'Health & Wellness',professions:['Health Coaching & Nutrition'],primary_purpose:primary,supporting_purposes:supporting,
      creative_style:style,layout_family:'Editorial',artistic_finish:'Studio',typography_treatment:'Sans',image_placement_mode:'Independent',
      tags:[],creative_fingerprint:{ composition:'Editorial',typography:'Sans',image_treatment:'Independent',colour_treatment:'Green',artistic_treatment:'Studio',visual_density:'Airy' },
      thumbnail_id:id,thumbnail_url:'/test/'+id+'.webp',font_requirements:[],...overrides }
  }
}
// Primary purpose IDs from the original local AICD-01 manifest, plus synthetic
// supporting-purpose cases below. No expected live counts or production IDs.
const original = [
  design(1,'Corporate','identity_credibility'),design(2,'Corporate','faq'),design(3,'Corporate','expertise_workmanship'),
  design(4,'Bold','pain_points'),design(5,'Bold','value_benefits'),design(6,'Bold','solution_spotlight'),
  design(7,'Minimalistic','value_benefits'),design(8,'Minimalistic','education'),design(9,'Minimalistic','services_products'),
  design(10,'Luxury','call_to_action'),design(11,'Luxury','expertise_workmanship'),design(12,'Luxury','call_to_action'),
]
const context: DirectorContext = {kit:null}
const selected: ArtisticStyle[] = ['Corporate','Luxury']
const published = classifyPublishedDesigns(original,true)
const ids = (rows: ReturnType<typeof visiblePurposeResults>) => rows.map(r=>r.design.ref.libraryTemplateId)
describe('AICD-03 purpose classification, shortlist and session',()=>{
  it('offers all nine IDs and uses genuine selected-style artwork before alternatives for representative thumbnails',()=>{
    const cards=purposeOptions(published,selected,context)
    expect(cards.map(p=>p.id)).toEqual(['identity_credibility','pain_points','solution_spotlight','education','services_products','value_benefits','expertise_workmanship','faq','call_to_action'])
    expect(cards.every(p=>p.representative?.design.summary.professional?.thumbnail_url)).toBe(true)
    expect(cards.find(p=>p.id==='expertise_workmanship')?.representative?.kind).toBe('exact')
    expect(cards.find(p=>p.id==='education')?.representative?.kind).toBe('other-style')
    const empty=purposeOptions([],selected,context)
    expect(empty).toHaveLength(9)
    expect(empty.every(p=>!p.representative&&!p.matches.length&&!p.alternatives.length)).toBe(true)
  })
  it('uses OR across artistic styles and ranks primary purpose before supporting purpose, deduplicating both classifications',()=>{
    const mixed=classifyPublishedDesigns([...original,design(13,'Corporate','faq',['expertise_workmanship']),design(14,'Luxury','expertise_workmanship',['expertise_workmanship']),design(15,'Bold','faq',['expertise_workmanship'])],true)
    const results=rankPurposeDesigns([...mixed,mixed[0],mixed[13]],selected,'expertise_workmanship',context)
    expect(results.exactCount).toBe(3);expect(results.supportingCount).toBe(1)
    expect(results.matches.map(r=>r.kind)).toEqual(['exact','exact','exact','supporting'])
    expect(new Set(ids(results.matches))).toEqual(new Set([3,11,13,14]))
    expect(results.alternatives).toEqual([])
    expect(COMMUNICATION_PURPOSES.find(p=>p.id==='expertise_workmanship')?.name).toBe('Expertise & Workmanship')
  })
  it('keeps related and other exact-purpose alternatives opt-in and does not use off-style supporting-only designs',()=>{
    const designs=classifyPublishedDesigns([
      design(20,'Contemporary','education'),design(21,'Elegant','education'),design(22,'Bold','education'),
      design(23,'Unclassified','education'),design(24,'Bold','faq',['education']),
    ],true)
    const results=rankPurposeDesigns(designs,selected,'education',context)
    expect(results.matches).toEqual([])
    expect(visiblePurposeResults(results,false,12)).toEqual([])
    expect(results.alternatives.map(r=>r.kind)).toEqual(['related-style','related-style','other-style','other-style'])
    expect(ids(visiblePurposeResults(results,true,12))).toEqual([20,21,22,23])
    expect(purposeKind(designs[4],selected,'education')).toBeNull()
  })
  it('ranks by business and Brand Kit context rather than excluding other professions',()=>{
    const kit={id:7,name:'Builder',kit:{...emptyKit(),identity:{industry:'Construction',personality:'Professional',imagery:'Geometric'}}}
    const designs=classifyPublishedDesigns([design(30,'Corporate','education'),design(31,'Corporate','education',[],{industry:'Construction',professions:['Builder'],artistic_finish:'Geometric'})],true)
    const results=rankPurposeDesigns(designs,['Corporate'],'education',{kit,profession:'Builder',businessContext:'Construction'})
    expect(ids(results.matches)).toEqual([31,30])
  })
  it('promotes variety using existing fingerprint dimensions without displacing a higher purpose tier',()=>{
    const designs=classifyPublishedDesigns([
      design(40,'Corporate','education'),design(41,'Corporate','education'),
      design(42,'Corporate','education',[],{creative_fingerprint:{composition:'Grid',typography:'Serif',image_treatment:'Background',colour_treatment:'Blue',artistic_treatment:'Painterly',visual_density:'Dense'}}),
      design(43,'Corporate','faq',['education'],{creative_fingerprint:{composition:'Diagonal'}}),
    ],true)
    expect(ids(rankPurposeDesigns(designs,['Corporate'],'education',context).matches)).toEqual([40,42,41,43])
  })
  it('caps initial results at twelve and Show More grows without duplication or changing choices',()=>{
    const designs=classifyPublishedDesigns(Array.from({length:27},(_,i)=>design(100+i,'Corporate','education')),true)
    let session=selectStyles(['Corporate'],designs,emptyDirectorSession(context))
    session=selectPurpose(advanceDirectorSession(session,designs),'education',designs)
    expect(session.matchingDesignRefs).toHaveLength(27)
    expect(session.shortlistedDesignRefs).toHaveLength(PURPOSE_PAGE_SIZE)
    const more=reconcileDirectorSession({...session,shortlistLimit:24},designs)
    expect(more.shortlistedDesignRefs).toHaveLength(24)
    expect(new Set(more.shortlistedDesignRefs.map(r=>r.libraryTemplateId)).size).toBe(24)
    expect(more.shortlistedDesignRefs.slice(0,12)).toEqual(session.shortlistedDesignRefs)
    expect(more.selectedStyles).toEqual(session.selectedStyles)
    expect(more.selectedPurpose).toBe(session.selectedPurpose)
  })
  it('enters purpose from AICD-02, retains native refs, context, and selected purpose when going back or changing styles',()=>{
    const initial=selectStyles(selected,published,emptyDirectorSession({kit:null,objective:'Generate enquiries',audience:'Local customers'}))
    const stage2=advanceDirectorSession(initial,published)
    expect(stage2.stage).toBe('purpose');expect(stage2.selectedStyles).toEqual(selected)
    const purpose=selectPurpose(stage2,'expertise_workmanship',published)
    expect(purpose.matchingDesignRefs).toEqual(published.filter(d=>[3,11].includes(d.ref.libraryTemplateId)).map(d=>d.ref))
    const completed=advanceDirectorSession(purpose,published)
    expect(completed.stage).toBe('complete')
    expect(completed.shortlistedDesignRefs).toEqual(purpose.shortlistedDesignRefs)
    expect(completed.context).toEqual(initial.context)
    expect(reconcileDirectorSession({...completed,stage:'purpose'},published)).toEqual(purpose)
    const changed=selectStyles(['Luxury'],published,{...completed,stage:'styles'})
    expect(changed.selectedPurpose).toBe('expertise_workmanship')
    expect(changed.matchingDesignRefs.map(r=>r.libraryTemplateId)).toEqual([11])
    expect(advanceDirectorSession(changed,published).stage).toBe('purpose')
    const newPurpose=selectPurpose(advanceDirectorSession(changed,published),'call_to_action',published)
    expect(newPurpose.matchingDesignRefs.map(r=>r.libraryTemplateId)).toEqual([10,12])
  })
  it('retains missing combinations, saves alternatives only by explicit opt-in, and removes no-longer-published references',()=>{
    const state=selectPurpose(advanceDirectorSession(selectStyles(selected,published),published),'education',published)
    expect(state.matchingDesignRefs).toEqual([]);expect(state.shortlistedDesignRefs).toEqual([])
    const explored=reconcileDirectorSession({...state,exploreAlternatives:true},published)
    expect(explored.shortlistedDesignRefs.map(r=>r.libraryTemplateId)).toEqual([8])
    expect(explored.selectedStyles).toEqual(selected)
    expect(explored.selectedPurpose).toBe('education')
    const refreshed=reconcileDirectorSession(explored,published.filter(d=>d.ref.libraryTemplateId!==8))
    expect(refreshed.shortlistedDesignRefs).toEqual([])
    const missing=reconcileDirectorSession(refreshed,[])
    expect(missing.selectedStyles).toEqual(selected);expect(missing.selectedPurpose).toBe('education')
    expect(advanceDirectorSession(missing,[]).stage).toBe('complete')
  })
  it('accepts only accessible professional single-page list data and removes duplicate native identities',()=>{
    const a=original[0]
    const rows=classifyPublishedDesigns([a,{...a,id:99},a,{...original[1],professional:null},{...original[2],slideCount:2}],true)
    expect(rows.map(d=>d.ref.libraryTemplateId)).toEqual([1])
  })
  it('recommends a purpose from objective, brand and strategy with evidence without changing a choice',()=>{
    const state=selectPurpose(advanceDirectorSession(selectStyles(selected,published),published),'faq',published)
    const before=JSON.stringify(state)
    const recs=recommendPurposes({kit:null,objective:'Generate enquiries',audience:'Local customers',contentStrategy:'Encourage people to book now'})
    expect(recs[0].id).toBe('call_to_action')
    expect(recs[0].reason).toContain('business objective')
    expect(recommendPurposes({kit:null,contentStrategy:'Answer common questions'})[0].id).toBe('faq')
    expect(recommendPurposes({kit:null})).toEqual([])
    expect(JSON.stringify(state)).toBe(before)
  })
})
