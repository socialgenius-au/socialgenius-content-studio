import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronLeft, Sparkles } from 'lucide-react'
import { carouselTemplatesApi } from '../../../api/client'
import { withMediaToken } from '../../../api/mediaAccess'
import { createHttpTemplateStore, summaryFrom, type BrandKitStore, type WireTemplate } from '../../../lib/carousel/assetsStore'
import type { BrandKit, BrandKitSummary } from '../../../lib/carousel/brandKit'
import type { PostDocument } from '../../../lib/postDocument'
import {
  availableStyles, classifyPublishedDesigns, matchingDesigns, recommendStyles, reconcileDirectorSession,
  sameDesign, selectStyles, type ArtisticDesign, type ArtisticStyle, type DirectorSession, type RecommendationContext,
} from '../artisticStyles'
import './ArtisticStyleSelection.css'

export interface DirectorContext { kit: BrandKit | null; visualDirection?: string; businessContext?: string; instructions?: string }
interface Props {
  context: DirectorContext
  brandStore: BrandKitStore
  session: DirectorSession
  setSession: Dispatch<SetStateAction<DirectorSession>>
  onPreview: (doc: PostDocument) => void
}

const templates = createHttpTemplateStore(carouselTemplatesApi)
const PAGE_SIZE = 12
function Thumbnail({ design }: { design: ArtisticDesign }) {
  const source = design.summary.professional?.thumbnail_url
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [source])
  return <div className="sg-aicd-thumbnail">
    {source && !failed ? <img src={withMediaToken(source)} alt={design.summary.name} loading="lazy" onError={() => setFailed(true)}/> : <span>Artwork thumbnail unavailable</span>}
  </div>
}

function contextFrom(kit: BrandKit | null, context: DirectorContext): RecommendationContext {
  const identity = kit?.kit.identity
  return {
    profession: identity?.industry || context.businessContext || '',
    personality: [identity?.personality, identity?.tone].filter(Boolean).join(' · '),
    visualDirection: [identity?.imagery, identity?.guidelines, context.visualDirection, context.instructions].filter(Boolean).join(' · '),
  }
}

function StyleHelp({ context, brandStore, designs, onAccept, onDismiss }: {
  context: DirectorContext; brandStore: BrandKitStore; designs: ArtisticDesign[];
  onAccept: (styles: ArtisticStyle[]) => void; onDismiss: () => void
}) {
  const [kitId, setKitId] = useState(context.kit?.id ?? 0)
  const [kits, setKits] = useState<BrandKitSummary[]>([])
  const [input, setInput] = useState(() => contextFrom(context.kit, context))
  const [kitError, setKitError] = useState('')
  const [loadingKit, setLoadingKit] = useState(false)
  useEffect(() => {
    let active = true
    brandStore.list().then(rows => { if (active) setKits(rows) }).catch(() => { if (active) setKitError('Brand Kits could not be loaded. You can enter your preferences below.') })
    return () => { active = false }
  }, [brandStore])
  useEffect(() => {
    let active = true
    setKitError('')
    if (!kitId || kitId === context.kit?.id) {
      setLoadingKit(false)
      setInput(contextFrom(kitId ? context.kit : null, context))
    } else {
      setLoadingKit(true)
      setInput(contextFrom(null, { kit: null }))
      brandStore.get(kitId).then(kit => { if (active) setInput(contextFrom(kit, { kit })) })
        .catch(() => { if (active) setKitError('This Brand Kit could not be loaded. Enter your preferences below.') })
        .finally(() => { if (active) setLoadingKit(false) })
    }
    return () => { active = false }
  }, [kitId, brandStore, context])
  const suggestions = useMemo(() => recommendStyles(designs, input), [designs, input])
  return <section className="sg-aicd-help" aria-label="Style recommendations">
    <h3>Help me choose a style</h3>
    <p>Get suggestions from your Brand Kit or describe the look you want. Your selection stays yours.</p>
    <div className="sg-aicd-fields">
      <label>Brand Kit<select value={kitId} onChange={e => setKitId(Number(e.target.value))}><option value={0}>No Brand Kit</option>
        {context.kit && !kits.some(k => k.id === context.kit?.id) && <option value={context.kit.id}>{context.kit.name}</option>}
        {kits.map(kit => <option key={kit.id} value={kit.id}>{kit.name}</option>)}
      </select></label>
      <label>Business profession<input value={input.profession} disabled={loadingKit} onChange={e => setInput(p => ({ ...p, profession: e.target.value }))}/></label>
      <label>Brand personality<input value={input.personality} disabled={loadingKit} onChange={e => setInput(p => ({ ...p, personality: e.target.value }))}/></label>
      <label>Visual direction<textarea rows={2} value={input.visualDirection} disabled={loadingKit} onChange={e => setInput(p => ({ ...p, visualDirection: e.target.value }))}/></label>
    </div>
    {kitError && <p role="status">{kitError}</p>}
    {loadingKit ? <p role="status">Loading Brand Kit…</p> : suggestions.length ? <ul className="sg-aicd-suggestions">
      {suggestions.map(s => <li key={s.name}><strong>{s.name}</strong><span>{s.reason}</span></li>)}
    </ul> : <p>Enter a profession, personality or visual direction to find suitable published styles.</p>}
    <div className="sg-aicd-actions">
      <button type="button" className="sg-aicd-primary" disabled={loadingKit || !suggestions.length} onClick={() => onAccept(suggestions.map(s => s.name))}>Add suggested styles</button>
      <button type="button" onClick={onDismiss}>Dismiss</button>
    </div>
  </section>
}

export default function ArtisticStyleSelection({ context, brandStore, session, setSession, onPreview }: Props) {
  const [designs, setDesigns] = useState<ArtisticDesign[] | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [help, setHelp] = useState(false)
  const [previewId, setPreviewId] = useState<number | null>(null)
  const [previewError, setPreviewError] = useState('')
  const alive = useRef(false)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // One lightweight list of published summaries; the server applies permissions
  // and collection publication status before returning ANY designs. Refresh on
  // entry, refocus, periodic visibility checks and manual request; no cache of private/unpublished documents.
  useEffect(() => {
    let active = true, pending = false
    async function load() {
      if (pending) return
      pending = true
      setError('')
      try {
        const response = await carouselTemplatesApi.list({ library: 'professional', single_page: true })
        if (!Array.isArray(response.data)) throw Error('Invalid library response')
        const rows = classifyPublishedDesigns((response.data as WireTemplate[]).map(summaryFrom))
        if (active) { setDesigns(rows); setSession(prev => reconcileDirectorSession(prev, rows)) }
      } catch {
        if (active) {
          setDesigns(null)
          setSession(prev => ({ ...prev, matchingDesignRefs: [], stage: 'styles' }))
          setError('The published Professional Creative Library could not be loaded.')
        }
      } finally { pending = false }
    }
    const refocus = () => { if (document.visibilityState === 'visible') void load() }
    void load()
    window.addEventListener('focus', refocus)
    document.addEventListener('visibilitychange', refocus)
    const interval = window.setInterval(refocus, 60_000)
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('focus', refocus); document.removeEventListener('visibilitychange', refocus) }
  }, [refresh, setSession])

  const options = useMemo(() => availableStyles(designs ?? []), [designs])
  const matches = useMemo(() => matchingDesigns(designs ?? [], session.selectedStyles), [designs, session.selectedStyles])
  const selected = session.selectedStyles
  const changeSelection = (next: ArtisticStyle[]) => {
    setSession(selectStyles(next, designs ?? []))
    setLimit(PAGE_SIZE)
  }
  const toggle = (style: ArtisticStyle) => changeSelection(selected.includes(style) ? selected.filter(s => s !== style) : [...selected, style])

  async function preview(design: ArtisticDesign) {
    if (previewId !== null) return
    setPreviewId(design.ref.libraryTemplateId)
    setPreviewError('')
    try {
      const template = await templates.get(design.ref.libraryTemplateId)
      const [current] = classifyPublishedDesigns([template])
      if (!current || !sameDesign(current.ref, design.ref) || !current.styles.some(s => !selected.length || selected.includes(s))) throw Error('Design no longer matches the selected styles.')
      if (alive.current) onPreview(template.document)
    } catch {
      if (alive.current) {
        setPreviewError('This design could not be opened. The published collection will be refreshed.')
        setRefresh(n => n + 1)
      }
    } finally { if (alive.current) setPreviewId(null) }
  }

  if (error) return <div role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh(n => n + 1)}>Retry</button></div>
  if (designs === null) return <p role="status">Loading published creative designs…</p>
  if (session.stage === 'complete') return <div className="sg-aicd-complete">
    <Check size={30}/><h3>Artistic style selection saved</h3>
    <p>{selected.join(' · ')} — {session.matchingDesignRefs.length} matching editable {session.matchingDesignRefs.length === 1 ? 'design' : 'designs'}.</p>
    <p>The AICD-02 pilot ends here. Your selections and native design references are retained for this session. Visual Communication Purpose Selection (AICD-03) is not yet available.</p>
    <button type="button" onClick={() => setSession(s => ({ ...s, stage: 'styles' }))}><ChevronLeft size={16}/> Back to style selection</button>
  </div>

  return <div className="sg-aicd">
    <div className="sg-aicd-intro"><div><h3>What artistic styles appeal to you?</h3><p>Choose one or more styles to explore published creative designs.</p></div>
      <button type="button" aria-expanded={help} onClick={() => setHelp(v => !v)}><Sparkles size={17}/> Help me choose a style</button>
    </div>
    {help && <StyleHelp context={context} brandStore={brandStore} designs={designs} onAccept={styles => { changeSelection([...new Set([...selected, ...styles])]); setHelp(false) }} onDismiss={() => setHelp(false)}/>}
    {!options.length && <p>No published, classified post designs are currently available.</p>}
    <div className="sg-aicd-style-grid">
      {options.map(style => <button type="button" className="sg-aicd-style" key={style.name} aria-pressed={selected.includes(style.name)} onClick={() => toggle(style.name)}>
        <Thumbnail design={style.representative}/>
        <span className="sg-aicd-style-info"><span className="sg-aicd-style-heading"><strong>{style.name}</strong><span className="sg-aicd-check" aria-hidden="true">{selected.includes(style.name) && <Check size={15}/>}</span></span>
          <span>{style.description}</span><small>{style.count} published {style.count === 1 ? 'design' : 'designs'}</small>
        </span>
      </button>)}
    </div>
    <section className="sg-aicd-results" aria-label="Matching creative designs">
      <div className="sg-aicd-result-heading"><div><h3>{selected.length ? 'Matching creative designs' : 'Explore creative designs'}</h3><p role="status">{matches.length} {selected.length ? 'matching' : 'available'} {matches.length === 1 ? 'design' : 'designs'}</p></div>
        <div className="sg-aicd-actions"><button type="button" onClick={() => setRefresh(n => n + 1)}>Refresh library</button><button type="button" disabled={!selected.length} onClick={() => changeSelection([])}>Clear selection</button></div>
      </div>
      <div className="sg-aicd-chips" aria-label="Selected styles">{selected.map(s => <button type="button" key={s} onClick={() => toggle(s)} aria-label={'Deselect ' + s}>{s} ×</button>)}{!selected.length && <span>No styles selected</span>}</div>
      {previewError && <p role="alert">{previewError}</p>}
      <div className="sg-aicd-design-grid">
        {matches.slice(0, limit).map(d => <button type="button" className="sg-aicd-design" key={d.ref.libraryTemplateId} disabled={previewId !== null} onClick={() => void preview(d)} aria-label={'Preview ' + d.summary.name}>
          <Thumbnail design={d}/><strong>{d.summary.name}</strong><small>{d.styles.join(' · ')}</small><span>{previewId === d.ref.libraryTemplateId ? 'Opening…' : 'Preview original artwork'}</span>
        </button>)}
      </div>
      {matches.length > limit && <button type="button" className="sg-aicd-more" onClick={() => setLimit(n => n + PAGE_SIZE)}>Show More ({matches.length - limit} remaining)</button>}
    </section>
    <footer className="sg-aicd-footer"><span>{selected.length} {selected.length === 1 ? 'style' : 'styles'} selected · {selected.length ? matches.length : 0} matching designs</span>
      <button type="button" className="sg-aicd-primary" disabled={!selected.length || !matches.length} onClick={() => setSession(s => reconcileDirectorSession({ ...s, stage: 'complete' }, designs))}>Continue</button>
    </footer>
  </div>
}
