// AI Creative Director, AICD-02. Classification comes from the published
// Professional Creative Library, never from a second catalogue or design copy.
import type { TemplateSummary } from '../../lib/carousel/templates'

export const ARTISTIC_STYLES = [
  { name: 'Corporate', group: 'Professional', description: 'Professional, structured and trustworthy.', aliases: [], cues: ['professional', 'structured', 'trustworthy', 'business', 'authoritative'] },
  { name: 'Bold', group: 'Expressive', description: 'Powerful, expressive and attention-grabbing.', aliases: [], cues: ['powerful', 'expressive', 'attention grabbing', 'confident', 'energetic'] },
  { name: 'Minimalistic', group: 'Minimal', description: 'Clean, understated and refined.', aliases: ['minimalist', 'minimalism'], cues: ['understated', 'simplicity', 'uncluttered', 'minimal'] },
  { name: 'Luxury', group: 'Premium', description: 'Premium, sophisticated and elegant.', aliases: [], cues: ['premium', 'sophisticated', 'exclusive', 'high end', 'opulent'] },
  { name: 'Contemporary', group: 'Professional', description: 'Current, fresh and versatile.', aliases: [], cues: ['current', 'fresh', 'up to date'] },
  { name: 'Modernist', group: 'Professional', description: 'Striking geometry and purposeful structure.', aliases: ['modernism'], cues: ['geometry', 'geometric', 'functional'] },
  { name: 'Vibrant', group: 'Expressive', description: 'Colourful, lively and energetic.', aliases: [], cues: ['colourful', 'colorful', 'lively', 'energetic'] },
  { name: 'Dramatic', group: 'Expressive', description: 'Strong contrast and cinematic impact.', aliases: [], cues: ['cinematic', 'theatrical', 'strong contrast'] },
  { name: 'Elegant', group: 'Premium', description: 'Graceful, polished and sophisticated.', aliases: [], cues: ['graceful', 'polished', 'refined', 'sophisticated'] },
  { name: 'Classic', group: 'Premium', description: 'Timeless, balanced and enduring.', aliases: [], cues: ['timeless', 'traditional', 'heritage'] },
  { name: 'Clean & Modern', group: 'Minimal', description: 'Fresh, legible and neatly composed.', aliases: ['clean modern'], cues: ['clean', 'legible', 'modern'] },
  { name: 'Soft & Subtle', group: 'Minimal', description: 'Gentle colour and quiet visual detail.', aliases: ['soft subtle'], cues: ['gentle', 'subtle', 'muted', 'pastel'] },
  { name: 'Artistic', group: 'Artistic', description: 'Inventive compositions and expressive detail.', aliases: [], cues: ['creative', 'inventive', 'handcrafted'] },
  { name: 'Abstract', group: 'Artistic', description: 'Expressive forms and unexpected combinations.', aliases: [], cues: ['abstract shapes', 'experimental', 'nonfigurative'] },
  { name: 'Retro & Vintage', group: 'Artistic', description: 'Nostalgic character with timeless charm.', aliases: ['retro vintage', 'retro', 'vintage', 'retro modern'], cues: ['nostalgic', 'vintage', 'retro'] },
  { name: 'Natural & Organic', group: 'Human', description: 'Earthy textures and authentic natural forms.', aliases: ['natural organic'], cues: ['earthy', 'nature', 'organic', 'natural'] },
  { name: 'Warm & Personal', group: 'Human', description: 'Welcoming, approachable and human.', aliases: ['warm personal'], cues: ['welcoming', 'approachable', 'friendly', 'personal', 'warm'] },
  { name: 'Inspirational', group: 'Human', description: 'Uplifting, purposeful and encouraging.', aliases: [], cues: ['uplifting', 'encouraging', 'motivational', 'purposeful'] },
  { name: 'Editorial', group: 'Distinctive', description: 'Story-led design with a magazine-like finish.', aliases: [], cues: ['magazine', 'storytelling', 'editorial'] },
  { name: 'Fun & Playful', group: 'Distinctive', description: 'Cheerful, imaginative and light-hearted.', aliases: ['fun playful'], cues: ['cheerful', 'playful', 'humorous', 'fun'] },
  { name: 'Futuristic', group: 'Distinctive', description: 'Forward-looking, innovative and distinctive.', aliases: [], cues: ['innovative', 'technology', 'forward looking', 'futuristic'] },
] as const
export type ArtisticStyle = typeof ARTISTIC_STYLES[number]['name']

const normalise = (s: string): string => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
const includesPhrase = (text: string, phrase: string): boolean => !!phrase && (' ' + text + ' ').includes(' ' + phrase + ' ')
type StyleDefinition = typeof ARTISTIC_STYLES[number]
const names = (style: StyleDefinition) => [style.name, ...style.aliases].map(normalise)

export interface DesignRef {
  libraryTemplateId: number
  collectionId: string
  collectionVersion: number
  templateId: string
}
export interface ArtisticDesign {
  ref: DesignRef
  summary: TemplateSummary
  primaryStyles: ArtisticStyle[]
  styles: ArtisticStyle[]
}
const nativeKey = (r: DesignRef) => JSON.stringify([r.collectionId, r.collectionVersion, r.templateId])
export const sameDesign = (a: DesignRef, b: DesignRef) => a.libraryTemplateId === b.libraryTemplateId && nativeKey(a) === nativeKey(b)

/** Only accept the authenticated, publication-filtered single-page library response. */
export function classifyPublishedDesigns(summaries: TemplateSummary[]): ArtisticDesign[] {
  const seen = new Set<string>(), ids = new Set<number>()
  const designs: ArtisticDesign[] = []
  for (const summary of summaries) {
    const m = summary.professional
    if (!m || summary.slideCount !== 1 || !Number.isInteger(summary.id) || summary.id <= 0 || !m.collection_id || !m.template_id || !Number.isInteger(m.collection_version)) continue
    const primary = normalise(m.creative_style || '')
    const tags = new Set((m.tags || []).map(normalise))
    const primaryStyles = ARTISTIC_STYLES.filter(s => names(s).some(n => includesPhrase(primary, n))).map(s => s.name)
    const styles = ARTISTIC_STYLES.filter(s => primaryStyles.includes(s.name) || names(s).some(n => tags.has(n))).map(s => s.name)
    if (!styles.length) continue
    const ref: DesignRef = { libraryTemplateId: summary.id, collectionId: m.collection_id, collectionVersion: m.collection_version, templateId: m.template_id }
    const key = nativeKey(ref)
    if (seen.has(key) || ids.has(summary.id)) continue
    seen.add(key); ids.add(summary.id)
    designs.push({ ref, summary, primaryStyles, styles })
  }
  return designs
}

export function matchingDesigns(designs: ArtisticDesign[], selected: readonly ArtisticStyle[]): ArtisticDesign[] {
  return selected.length ? designs.filter(d => d.styles.some(s => selected.includes(s))) : designs
}

export function availableStyles(designs: ArtisticDesign[]) {
  return ARTISTIC_STYLES.flatMap(style => {
    const matches = matchingDesigns(designs, [style.name])
    if (!matches.length) return []
    const representative = matches.find(d => d.primaryStyles.includes(style.name) && d.summary.professional?.thumbnail_url)
      ?? matches.find(d => d.summary.professional?.thumbnail_url) ?? matches[0]
    return [{ ...style, count: matches.length, representative }]
  })
}

export interface DirectorSession {
  selectedStyles: ArtisticStyle[]
  matchingDesignRefs: DesignRef[]
  stage: 'styles' | 'complete'
}
export const emptyDirectorSession = (): DirectorSession => ({ selectedStyles: [], matchingDesignRefs: [], stage: 'styles' })

export function reconcileDirectorSession(session: DirectorSession, designs: ArtisticDesign[]): DirectorSession {
  const selectedStyles = availableStyles(designs).map(s => s.name).filter(s => session.selectedStyles.includes(s))
  const matchingDesignRefs = selectedStyles.length ? matchingDesigns(designs, selectedStyles).map(d => d.ref) : []
  return { selectedStyles, matchingDesignRefs, stage: matchingDesignRefs.length ? session.stage : 'styles' }
}

export const selectStyles = (styles: ArtisticStyle[], designs: ArtisticDesign[]): DirectorSession =>
  reconcileDirectorSession({ ...emptyDirectorSession(), selectedStyles: styles }, designs)

export interface RecommendationContext { profession: string; personality: string; visualDirection: string }

export function recommendStyles(designs: ArtisticDesign[], context: RecommendationContext) {
  const direction = normalise(context.personality + ' ' + context.visualDirection)
  const profession = normalise(context.profession)
  return availableStyles(designs).map(style => {
    const evidence = [...new Set([style.name, ...style.aliases, ...style.cues])].filter(c => includesPhrase(direction, normalise(c)))
    const professionMatches = profession ? matchingDesigns(designs, [style.name]).filter(d => {
      const m = d.summary.professional!
      return [m.industry, ...(m.professions || [])].map(normalise).some(p => p && (includesPhrase(p, profession) || includesPhrase(profession, p)))
    }).length : 0
    const score = evidence.length * 10 + Math.min(professionMatches, 5)
    const reasons = [
      evidence.length ? 'Matches your brand direction: ' + evidence.slice(0, 3).join(', ') + '.' : '',
      professionMatches ? professionMatches + ' published ' + (professionMatches === 1 ? 'design matches' : 'designs match') + ' your profession.' : '',
    ].filter(Boolean)
    return { name: style.name, score, reason: reasons.join(' ') }
  }).filter(s => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 3)
}
