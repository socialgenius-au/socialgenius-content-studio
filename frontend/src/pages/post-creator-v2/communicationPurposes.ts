// AICD-03: use the existing professional classification and creative fingerprint.
// No artwork inference, new library, generation, or paid AI calls.
import type { PostBrief, PostReference } from './workflow'
import type { BrandKit } from '../../lib/carousel/brandKit'
import { ARTISTIC_STYLES, matchingDesigns, type ArtisticDesign, type ArtisticStyle } from './artisticStyles'

export const COMMUNICATION_PURPOSES = [
  { id:'identity_credibility', name:'Identity & Credibility', description:'Introduce your business, establish trust and show what makes your brand distinctive.', cues:['build awareness','brand awareness','introduce','identity','credibility','trust','anniversary','announce news','brand story','reputation'] },
  { id:'pain_points', name:'Customer Pain Points', description:'Show customers you understand their everyday problems or frustrations.', cues:['pain point','pain points','problem','problems','frustration','challenge','challenges','struggling','concern','concerns'] },
  { id:'solution_spotlight', name:'Solution Spotlight', description:'Show how your business helps solve a particular customer problem.', cues:['solution','solutions','solve','solving','how we help','address the problem','overcome','help customers'] },
  { id:'education', name:'Educational Content', description:'Share useful information, practical tips or a helpful explanation.', cues:['educate','education','educational','inform','explain','guide','tips','how to','learn','learning'] },
  { id:'services_products', name:'Services & Products', description:'Introduce a service, product, offer or new arrival.', cues:['promote an offer','product launch','new product','new service','new arrival','showcase products','showcase services','service offering','product catalogue','offerings'] },
  { id:'value_benefits', name:'Value & Benefits', description:'Explain the advantages customers gain from choosing your business.', cues:['value','benefit','benefits','advantages','value proposition','why choose','save time','save money','convenience'] },
  { id:'expertise_workmanship', name:'Expertise & Workmanship', description:'Demonstrate your knowledge, skills, process or quality of work.', cues:['expertise','workmanship','craftsmanship','skills','experience','qualifications','demonstrate quality','behind the scenes','case study','portfolio'] },
  { id:'faq', name:'Frequently Asked Questions', description:'Answer common customer questions clearly and confidently.', cues:['faq','frequently asked questions','common questions','questions and answers','answer questions','objections','what to expect'] },
  { id:'call_to_action', name:'Call to Action', description:'Encourage a clear next action such as booking, enquiring or visiting.', cues:['generate enquiries','drive traffic','call to action','conversion','conversions','book now','booking','enquire','contact us','sign up','shop now','visit','promote an offer'] },
] as const
export type PurposeId = typeof COMMUNICATION_PURPOSES[number]['id']
export const purposeName = (id: PurposeId) => COMMUNICATION_PURPOSES.find(p => p.id === id)!.name

export interface DirectorContext {
  kit: BrandKit | null
  profession?: string
  personality?: string
  visualDirection?: string
  businessContext?: string
  instructions?: string
  objective?: string
  audience?: string
  contentStrategy?: string
  brief?: PostBrief
  references?: PostReference[]
  brandName?: string
  calendar?: {entryId:string;strategyVersion:number;creationDate:string;publicationDate:string;projectId:string}
}

const normalize = (s: string | undefined) => (s ?? '').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim()
const phrase = (text: string, term: string) => !!term && (' ' + text + ' ').includes(' ' + term + ' ')
const STOP = new Set(['and','the','with','for','from','your','our','their','about','that','this','into','business','professional','design','content'])
const words = (s: string) => new Set(normalize(s).split(' ').filter(w => w.length > 2 && !STOP.has(w)))
const overlap = (a: Set<string>, b: Set<string>) => [...a].filter(w => b.has(w)).length
const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ')

export type PurposeMatchKind = 'exact' | 'supporting' | 'related-style' | 'other-style'
export const MATCH_LABELS: Record<PurposeMatchKind,string> = {
  exact:'Exact match', supporting:'Supporting purpose', 'related-style':'Suggested alternative · Related style', 'other-style':'Suggested alternative · Other style',
}
export interface PurposeMatch { design: ArtisticDesign; kind: PurposeMatchKind; relevance: number }
export interface PurposeResults { matches: PurposeMatch[]; alternatives: PurposeMatch[]; exactCount: number; supportingCount: number }
export const PURPOSE_PAGE_SIZE = 12

export function purposeKind(design: ArtisticDesign, selected: readonly ArtisticStyle[], purpose: PurposeId): PurposeMatchKind | null {
  if (!selected.length) return null
  const m = design.summary.professional
  if (!m) return null
  const primary = normalize(m.primary_purpose) === normalize(purpose)
  const supporting = (m.supporting_purposes ?? []).some(p => normalize(p) === normalize(purpose))
  const styleMatch = matchingDesigns([design], selected).length > 0
  if (styleMatch && primary) return 'exact'
  if (styleMatch && supporting) return 'supporting'
  // Outside the selected styles, only the exact primary purpose qualifies.
  if (!primary) return null
  const groups = new Set(ARTISTIC_STYLES.filter(s => selected.includes(s.name)).map(s => s.group))
  const related = ARTISTIC_STYLES.some(s => design.styles.includes(s.name) && groups.has(s.group))
  return related ? 'related-style' : 'other-style'
}

function relevance(design: ArtisticDesign, context: DirectorContext): number {
  const m = design.summary.professional!
  const identity = context.kit?.kit.identity
  const business = normalize(joined(identity?.industry, context.profession, context.businessContext))
  const fieldScore = (fields: string[], weight: number) => {
    const best = fields.reduce((score, field) => {
      const f = normalize(field)
      return Math.max(score, f && (phrase(business,f) || phrase(f,business)) ? weight : Math.min(weight / 2, overlap(words(business),words(f)) * 3))
    }, 0)
    return best
  }
  const contextWords = words(joined(context.businessContext, context.objective, context.audience, context.contentStrategy, identity?.purpose, identity?.messages))
  const metadataWords = words(joined(design.summary.name, design.summary.description, m.industry, ...m.professions, ...m.tags))
  const directionWords = words(joined(identity?.personality, identity?.tone, identity?.imagery, identity?.guidelines, context.personality, context.visualDirection, context.instructions))
  const visualWords = words(joined(...design.styles, m.creative_style, m.artistic_finish, m.layout_family, m.typography_treatment, m.image_placement_mode, ...m.tags, ...Object.values(m.creative_fingerprint ?? {})))
  return fieldScore(m.professions,16) + fieldScore([m.industry],12)
    + (context.kit && design.summary.brandKitId === context.kit.id ? 5 : 0)
    + Math.min(6,overlap(contextWords,metadataWords)) + Math.min(5,overlap(directionWords,visualWords))
}

// Fingerprint diversity is a small tie-break/boost within each classification
// tier, never a reason to override primary/supporting purpose priority.
function fingerprint(d: ArtisticDesign): string[] {
  const m = d.summary.professional!, f = m.creative_fingerprint ?? {}
  return [
    f.composition || m.layout_family, f.typography || m.typography_treatment,
    f.image_treatment || m.image_placement_mode, f.colour_treatment || f.color_treatment,
    f.artistic_treatment || m.artistic_finish, f.visual_density,
  ].flatMap((value,i) => normalize(value) ? [i + ':' + normalize(value)] : [])
}
function diversify(rows: PurposeMatch[], seen: Set<string>): PurposeMatch[] {
  const pool = rows.map(row => ({ row, features:fingerprint(row.design) }))
  const ranked: PurposeMatch[] = []
  while (pool.length) {
    let best = 0, bestScore = -Infinity
    for (let i=0;i<pool.length;i++) {
      const {row,features} = pool[i]
      const novelty = features.length ? features.filter(f => !seen.has(f)).length / features.length : 0
      const score = row.relevance + 5 * novelty
      if (score > bestScore) { bestScore = score; best = i }
    }
    const [{row,features}] = pool.splice(best,1)
    features.forEach(f => seen.add(f))
    ranked.push(row)
  }
  return ranked
}

export function rankPurposeDesigns(designs: ArtisticDesign[], selected: readonly ArtisticStyle[], purpose: PurposeId, context: DirectorContext): PurposeResults {
  const tiers: Record<PurposeMatchKind,PurposeMatch[]> = {exact:[],supporting:[],'related-style':[],'other-style':[]}
  const ids = new Set<number>(), native = new Set<string>()
  for (const design of designs) {
    const kind = purposeKind(design,selected,purpose)
    if (!kind) continue
    const ref = design.ref, key = JSON.stringify([ref.collectionId,ref.collectionVersion,ref.templateId])
    if (ids.has(ref.libraryTemplateId) || native.has(key)) continue
    ids.add(ref.libraryTemplateId); native.add(key)
    tiers[kind].push({ design,kind,relevance:relevance(design,context) })
  }
  const seen = new Set<string>()
  const exact = diversify(tiers.exact,seen), supporting = diversify(tiers.supporting,seen)
  const related = diversify(tiers['related-style'],seen), other = diversify(tiers['other-style'],seen)
  return { matches:[...exact,...supporting],alternatives:[...related,...other],exactCount:exact.length,supportingCount:supporting.length }
}

export function purposeOptions(designs: ArtisticDesign[], selected: readonly ArtisticStyle[], context: DirectorContext) {
  return COMMUNICATION_PURPOSES.map(purpose => {
    const results = rankPurposeDesigns(designs,selected,purpose.id,context)
    const examples = [...results.matches,...results.alternatives]
    return { ...purpose, ...results, representative:examples.find(r => r.design.summary.professional?.thumbnail_url) }
  })
}
export function visiblePurposeResults(results: PurposeResults, exploreAlternatives: boolean, limit: number): PurposeMatch[] {
  return (exploreAlternatives ? [...results.matches,...results.alternatives] : results.matches).slice(0,limit)
}

/** Deterministic, explainable suggestions based on stated intent, never a selection change. */
export function recommendPurposes(context: DirectorContext) {
  const identity = context.kit?.kit.identity
  const sources = [
    {label:'business objective', value:context.objective, weight:5},
    {label:'content strategy', value:context.contentStrategy, weight:3},
    {label:'target audience', value:context.audience, weight:2},
    {label:'business context', value:joined(context.businessContext,context.instructions), weight:2},
    {label:'Brand Kit', value:joined(identity?.purpose,identity?.messages,identity?.promise,identity?.guidelines), weight:2},
  ]
  return COMMUNICATION_PURPOSES.map(purpose => {
    let score = 0
    const reasons: string[] = []
    for (const source of sources) {
      const text = normalize(source.value)
      const hits = purpose.cues.filter(cue => phrase(text,normalize(cue)))
      if (hits.length) {
        score += source.weight * Math.min(2,hits.length)
        reasons.push(source.label + ' mentions ' + hits.slice(0,2).map(h => '“'+h+'”').join(' and '))
      }
    }
    return {id:purpose.id,name:purpose.name,score,reason:reasons.join('; ') + (reasons.length ? '.' : '')}
  }).filter(p => p.score > 0).sort((a,b) => b.score - a.score).slice(0,3)
}
