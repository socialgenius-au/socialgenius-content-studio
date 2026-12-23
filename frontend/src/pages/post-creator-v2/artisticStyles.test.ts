import { describe, expect, it } from 'vitest'
import type { ProfessionalMetadata, TemplateSummary } from '../../lib/carousel/templates'
import {
  ARTISTIC_STYLES, availableStyles, classifyPublishedDesigns, matchingDesigns,
  recommendStyles, sameDesign,
} from './artisticStyles'
import { advanceDirectorSession, emptyDirectorSession, reconcileDirectorSession, selectStyles } from './directorSession'

function design(id: number, style: string, tags: string[] = [], patch: Partial<TemplateSummary> = {}): TemplateSummary {
  const professional: ProfessionalMetadata = {
    collection_id:'fixture', collection_name:'Published test collection', collection_version:1, template_id:'D'+id,
    industry:'Health & Wellness', professions:['Health Coaching & Nutrition'], primary_purpose:'', supporting_purposes:[],
    creative_style:style, tags, layout_family:'', artistic_finish:'', typography_treatment:'', image_placement_mode:'',
    creative_fingerprint:{}, thumbnail_id:id, thumbnail_url:'/test/'+id+'.webp', font_requirements:[],
  }
  return {id, name:'Test design '+id, description:'', kind:'layout', slideCount:1, platformKey:'instagram', formatKey:'feed_portrait', brandKitId:null, updatedAt:'', professional, ...patch}
}

// Primary and explicit secondary classification values from the AICD-01
// manifest, without embedding any production document, URL or database ID.
const initial = [
  design(1,'Corporate'),design(2,'Corporate',['contemporary']),design(3,'Corporate',['editorial']),
  design(4,'Bold',['retro-modern']),design(5,'Bold',['cinematic']),design(6,'Bold',['vibrant']),
  design(7,'Minimalistic',['elegant']),design(8,'Minimalistic',['modern']),design(9,'Minimalistic',['soft']),
  design(10,'Luxury',['premium']),design(11,'Luxury',['editorial','artistic elegance']),design(12,'Luxury',['Art Deco']),
]
const published = classifyPublishedDesigns(initial)
const counts = (rows = published) => Object.fromEntries(availableStyles(rows).map(s => [s.name, s.count]))

describe('AICD-02 artistic style selection', () => {
  it('supports the full 21-style taxonomy and exposes only populated styles', () => {
    expect(new Set(ARTISTIC_STYLES.map(s => s.name)).size).toBe(21)
    expect(counts()).toEqual({Corporate:3,Bold:3,Minimalistic:3,Luxury:3,Contemporary:1,Vibrant:1,Elegant:1,'Retro & Vintage':1,Editorial:2})
    expect(availableStyles(published).slice(0,4).map(s=>s.name)).toEqual(['Corporate','Bold','Minimalistic','Luxury'])
    expect(availableStyles(published).every(s=>s.representative.styles.includes(s.name))).toBe(true)
  })
  it('matches each initial primary category and unions selections without duplication', () => {
    for (const style of ['Corporate','Bold','Minimalistic','Luxury'] as const)
      expect(matchingDesigns(published,[style])).toHaveLength(3)
    expect(matchingDesigns(published,['Corporate','Luxury'])).toHaveLength(6)
    expect(matchingDesigns(published,['Luxury'])).toHaveLength(3)
    expect(matchingDesigns(published,['Corporate','Editorial','Luxury'])).toHaveLength(6)
    expect(matchingDesigns(published,[])).toHaveLength(12)
  })
  it('maps explicit aliases and compound primary style metadata, not incidental descriptive words', () => {
    const [d] = classifyPublishedDesigns([design(20,'Elegant personal editorial',['clean & modern','minimalist','warm_personal','organic curves'])])
    expect(d.styles).toEqual(['Minimalistic','Elegant','Clean & Modern','Warm & Personal','Editorial'])
    expect(classifyPublishedDesigns([design(21,'Other',['professional','soft','modern'])])).toEqual([])
  })
  it('deduplicates by both library ID and native collection/version/template identity and excludes non-professional or multipage rows', () => {
    const a = initial[0]
    const rows = classifyPublishedDesigns([a,a,{...a,id:99},design(1,'Luxury'),design(30,'Bold',[],{professional:null}),design(31,'Bold',[],{slideCount:2})])
    expect(rows).toHaveLength(1)
    expect(sameDesign(rows[0].ref, published[0].ref)).toBe(true)
  })
  it('updates dynamic counts and session references when the authoritative published list changes', () => {
    const selected = selectStyles(['Corporate','Luxury'],published)
    const refreshed = classifyPublishedDesigns([...initial.slice(1),design(13,'Corporate',['Luxury']),design(14,'Futuristic')])
    expect(counts(refreshed)).toMatchObject({Corporate:3,Luxury:4,Futuristic:1})
    const next = reconcileDirectorSession(selected,refreshed)
    expect(next.matchingDesignRefs).toHaveLength(6)
    expect(next.matchingDesignRefs.some(r=>r.libraryTemplateId===1)).toBe(false)
    expect(next.matchingDesignRefs.some(r=>r.libraryTemplateId===13)).toBe(true)
  })
  it('retains stable native references on continue/back, removes deselected styles, and clears the filter', () => {
    const selected = selectStyles(['Corporate','Luxury'],published)
    expect(selected.matchingDesignRefs).toHaveLength(6)
    const next = advanceDirectorSession(selected,published)
    expect(next.stage).toBe('purpose')
    expect(next.matchingDesignRefs).toEqual(selected.matchingDesignRefs)
    expect(reconcileDirectorSession({...next,stage:'styles'},published)).toEqual(selected)
    expect(selectStyles(['Luxury'],published).matchingDesignRefs).toHaveLength(3)
    expect(selectStyles([],published)).toEqual(emptyDirectorSession())
    expect(reconcileDirectorSession(next,[])).toMatchObject({selectedStyles:selected.selectedStyles,matchingDesignRefs:[],stage:'purpose'})
  })
  it('recommends only populated styles using brand direction or matching profession, without changing the session', () => {
    const session = selectStyles(['Bold'],published)
    const before = JSON.stringify(session)
    const result = recommendStyles(published,{profession:'Health Coaching & Nutrition',personality:'Premium and sophisticated',visualDirection:'Luxury'})
    expect(result[0].name).toBe('Luxury')
    expect(result[0].reason).toContain('profession')
    expect(result.every(r=>counts()[r.name]>0)).toBe(true)
    expect(JSON.stringify(session)).toBe(before)
    expect(recommendStyles(published,{profession:'',personality:'Futuristic',visualDirection:''})).toEqual([])
  })
})
