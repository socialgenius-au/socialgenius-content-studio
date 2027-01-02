import VisualJourney from '../../../components/common-design/VisualJourney'
import {journeyStep} from '../../../components/common-design/visualJourneyModel'
import {summaryVisual} from '../../../components/common-design/visualJourneyPreview'
import ResearchReference from '../../../components/commercial-intelligence/ResearchReference'
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronLeft, Sparkles } from 'lucide-react'
import { carouselTemplatesApi } from '../../../api/client'
import { withMediaToken } from '../../../api/mediaAccess'
import { createHttpTemplateStore, summaryFrom, type BrandKitStore, type WireTemplate } from '../../../lib/carousel/assetsStore'
import type { BrandKit, BrandKitSummary } from '../../../lib/carousel/brandKit'
import type { PostDocument } from '../../../lib/postDocument'
import {
  availableStyles, classifyPublishedDesigns, matchingDesigns, recommendStyles,
  sameDesign, type ArtisticDesign, type ArtisticStyle, type RecommendationContext,
} from '../artisticStyles'
import { advanceDirectorSession, reconcileDirectorSession, selectPurpose, selectStyles, type DirectorSession } from '../directorSession'
import { MATCH_LABELS, PURPOSE_PAGE_SIZE, purposeKind, purposeName, purposeOptions, recommendPurposes, visiblePurposeResults, type DirectorContext, type PurposeId } from '../communicationPurposes'
import CreativeMixMatch from './CreativeMixMatch'
import './ArtisticStyleSelection.css'

export type { DirectorContext } from '../communicationPurposes'
interface Props {
  brandStore: BrandKitStore
  positioningForKit?: (kitId:number)=>Promise<string>
  session: DirectorSession
  setSession: Dispatch<SetStateAction<DirectorSession>>
  onPreview: (doc: PostDocument) => void
  onCreate: (doc: PostDocument) => Promise<void>
}

const templates = createHttpTemplateStore(carouselTemplatesApi)
const PAGE_SIZE = 12
function Thumbnail({ design }: { design?: ArtisticDesign }) {
  const source = design?.summary.professional?.thumbnail_url
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [source])
  return <div className="sg-aicd-thumbnail">
    {source && !failed ? <img src={withMediaToken(source)} alt={design?.summary.name ?? ""} loading="lazy" onError={() => setFailed(true)}/> : <span>{design ? "Artwork thumbnail unavailable" : "No suitable published example"}</span>}
  </div>
}

function contextFrom(kit: BrandKit | null, context: DirectorContext): RecommendationContext {
  const identity = kit?.kit.identity
  return {
    profession: context.profession || identity?.industry || context.businessContext || '',
    personality: context.personality || [identity?.personality, identity?.tone].filter(Boolean).join(' · '),
    visualDirection: [context.visualDirection,identity?.imagery,identity?.guidelines,context.instructions].filter(Boolean).join(' · '),
  }
}
function formContext(context: DirectorContext): DirectorContext {
  const identity = context.kit?.kit.identity
  return {...context,
    profession:context.profession||identity?.industry||'',
    personality:context.personality||[identity?.personality,identity?.tone].filter(Boolean).join(' · '),
    visualDirection:context.visualDirection||[identity?.imagery,identity?.guidelines].filter(Boolean).join(' · '),
  }
}

function DirectorHelp({ mode, context, brandStore, positioningForKit, designs, onAcceptStyles, onAcceptPurpose, onSaveContext, onDismiss }: {
  mode: 'styles' | 'purpose'; context: DirectorContext; brandStore: BrandKitStore; positioningForKit?: (kitId:number)=>Promise<string>; designs: ArtisticDesign[];
  onAcceptStyles: (styles: ArtisticStyle[], context: DirectorContext) => void;
  onAcceptPurpose: (purpose: PurposeId, context: DirectorContext) => void;
  onSaveContext: (context: DirectorContext) => void; onDismiss: () => void
}) {
  const [kitId,setKitId] = useState(context.kit?.id ?? 0)
  const [kits,setKits] = useState<BrandKitSummary[]>([])
  const [input,setInput] = useState(() => formContext(context))
  const [kitError,setKitError] = useState('')
  const [loadingKit,setLoadingKit] = useState(false)
  useEffect(() => {
    let active = true
    brandStore.list().then(rows => { if (active) setKits(rows) }).catch(() => { if (active) setKitError('Brand Kits could not be loaded. You can enter your preferences below.') })
    return () => { active = false }
  },[brandStore])
  useEffect(() => {
    let active = true
    setKitError('')
    if (kitId === (context.kit?.id ?? 0)) {
      setLoadingKit(false)
      setInput(formContext(context))
    } else {
      // Keep the brief, but do not carry another Brand Kit's visual identity or strategy.
      const base = {...context,kit:null,brandName:undefined,profession:'',personality:'',visualDirection:'',contentStrategy:'',audience:'',objective:'',businessContext:''}
      setInput(formContext(base))
      if (!kitId) setLoadingKit(false)
      else {
        setLoadingKit(true)
        brandStore.get(kitId).then(async kit => { const contentStrategy=await positioningForKit?.(kit.id)??'';if (active) setInput(formContext({...base,kit,brandName:kit.name,contentStrategy})) })
          .catch(() => { if (active) setKitError('This Brand Kit could not be loaded. Enter your preferences below.') })
          .finally(() => { if (active) setLoadingKit(false) })
      }
    }
    return () => { active = false }
  },[kitId,brandStore,context,positioningForKit])
  const suggestions = useMemo(() => recommendStyles(designs,contextFrom(input.kit,input)),[designs,input])
  const purposes = useMemo(() => recommendPurposes(input),[input])
  const update = (field: 'profession'|'personality'|'visualDirection'|'objective'|'audience'|'businessContext'|'contentStrategy', value: string) =>
    setInput(p => ({...p,[field]:value}))
  return <section className="sg-aicd-help" aria-label={mode==='styles'?'Style recommendations':'Communication purpose recommendations'}>
    <h3>{mode==='styles'?'Help me choose a style':'Help me choose what to communicate'}</h3>
    <p>{mode==='styles'?'Get suggestions from your Brand Kit or describe the look you want.':'Get suggestions from your business objective, content strategy and Brand Kit.'} Your selection stays yours.</p>
    <ResearchReference onAudience={(finding)=>{if(!input.audience||window.confirm('Replace this draft audience with the research reference?'))update('audience',finding.value.slice(0,5000))}}/>
    <div className="sg-aicd-fields">
      <label>Brand Kit<select value={kitId} onChange={e=>setKitId(Number(e.target.value))}><option value={0}>No Brand Kit</option>
        {context.kit && !kits.some(k=>k.id===context.kit?.id) && <option value={context.kit.id}>{context.kit.name}</option>}
        {kits.map(kit=><option key={kit.id} value={kit.id}>{kit.name}</option>)}
      </select></label>
      <label>Business profession<input value={input.profession??''} disabled={loadingKit} onChange={e=>update('profession',e.target.value)}/></label>
      <label>Brand personality<input value={input.personality??''} disabled={loadingKit} onChange={e=>update('personality',e.target.value)}/></label>
      <label>Visual direction<textarea rows={2} value={input.visualDirection??''} disabled={loadingKit} onChange={e=>update('visualDirection',e.target.value)}/></label>
      {mode==='purpose'&&<>
        <label>Business objective<input value={input.objective??''} disabled={loadingKit} onChange={e=>update('objective',e.target.value)}/></label>
        <label>Target audience<input value={input.audience??''} disabled={loadingKit} onChange={e=>update('audience',e.target.value)}/></label>
        <label>Business context<textarea rows={2} value={input.businessContext??''} disabled={loadingKit} onChange={e=>update('businessContext',e.target.value)}/></label>
        <label>Content strategy<textarea rows={2} value={input.contentStrategy??''} disabled={loadingKit} onChange={e=>update('contentStrategy',e.target.value)}/></label>
      </>}
    </div>
    {kitError&&<p role="status">{kitError}</p>}
    {loadingKit?<p role="status">Loading Brand Kit…</p>:mode==='styles'?(suggestions.length?<ul className="sg-aicd-suggestions">
      {suggestions.map(s=><li key={s.name}><strong>{s.name}</strong><span>{s.reason}</span></li>)}
    </ul>:<p>Enter a profession, personality or visual direction to find suitable published styles.</p>):(purposes.length?<ul className="sg-aicd-suggestions">
      {purposes.map(p=><li key={p.id}><strong>{p.name}</strong><span>{p.reason}</span><button type="button" onClick={()=>onAcceptPurpose(p.id,input)}>Choose {p.name}</button></li>)}
    </ul>:<p>Describe your objective or audience to receive a communication purpose suggestion.</p>)}
    <div className="sg-aicd-actions">
      {mode==='styles'&&<button type="button" className="sg-aicd-primary" disabled={loadingKit||!suggestions.length} onClick={()=>onAcceptStyles(suggestions.map(s=>s.name),input)}>Add suggested styles</button>}
      <button type="button" disabled={loadingKit} onClick={()=>onSaveContext(input)}>Use context only</button>
      <button type="button" onClick={onDismiss}>Dismiss</button>
    </div>
  </section>
}

export default function ArtisticStyleSelection({ brandStore, positioningForKit, session, setSession, onPreview, onCreate }: Props) {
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
        const rows = classifyPublishedDesigns((response.data as WireTemplate[]).map(summaryFrom),true)
        if (active) { setDesigns(rows); setSession(prev => reconcileDirectorSession(prev, rows)) }
      } catch {
        if (active) {
          setDesigns(null)
          setSession(prev => ({...reconcileDirectorSession(prev,[]),creativeChoices:prev.creativeChoices,stage:prev.stage}))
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

  const root = useRef<HTMLDivElement>(null)
  const latestSession = useRef(session)
  latestSession.current = session
  useEffect(() => { setHelp(false); root.current?.closest('dialog')?.scrollTo({top:0}) },[session.stage])
  const options = useMemo(() => availableStyles(designs ?? []), [designs])
  const matches = useMemo(() => matchingDesigns((designs ?? []).filter(d=>d.styles.length>0), session.selectedStyles), [designs, session.selectedStyles])
  const purposeCards = useMemo(() => session.stage!=='purpose' ? [] : purposeOptions(designs??[],session.selectedStyles,session.context),[designs,session.selectedStyles,session.context,session.stage])
  const chosenPurpose = purposeCards.find(p=>p.id===session.selectedPurpose)
  const selected = session.selectedStyles
  const changeSelection = (next: ArtisticStyle[]) => {
    setSession(prev=>selectStyles(next,designs??[],prev))
    setLimit(PAGE_SIZE)
  }
  const toggle = (style: ArtisticStyle) => changeSelection(selected.includes(style) ? selected.filter(s => s !== style) : [...selected, style])

  async function preview(design: ArtisticDesign) {
    if (previewId !== null) return
    setPreviewId(design.ref.libraryTemplateId)
    setPreviewError('')
    try {
      const template = await templates.get(design.ref.libraryTemplateId)
      const [current] = classifyPublishedDesigns([template],true)
      const latest = latestSession.current
      if (!current || !sameDesign(current.ref,design.ref)) throw Error('Design no longer available.')
      if (latest.stage==='styles') {
        if (!current.styles.length || !matchingDesigns([current],latest.selectedStyles).length) throw Error('Design no longer matches the selected styles.')
      } else if (latest.stage==='purpose' && latest.selectedPurpose) {
        const kind = purposeKind(current,latest.selectedStyles,latest.selectedPurpose)
        if (!kind || (!latest.exploreAlternatives && kind!=='exact' && kind!=='supporting')) throw Error('Design no longer matches the selected purpose.')
      } else return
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
  const goBack = (stage: 'styles'|'purpose') => setSession(prev=>({...prev,stage}))
  const choosePurpose = (purpose: PurposeId, input = session.context) =>
    setSession(prev=>prev.selectedPurpose===purpose ? reconcileDirectorSession({...prev,context:input,stage:'purpose'},designs) : selectPurpose({...prev,context:input},purpose,designs))
  const storeContext = (input: DirectorContext) => {
    setSession(prev=>reconcileDirectorSession({...prev,context:input},designs))
    setHelp(false)
  }
  const journey=<div className="flex justify-end"><VisualJourney previewFor={(v,i)=>{const found=matches[0];return summaryVisual(v.id==='styles'&&session.selectedStyles.length?'live':'projected',found?.summary.name,session.selectedStyles,{image:found?.summary.professional?.thumbnail_url})}} title="AI Creative Director" steps={[journeyStep('styles','Artistic style','Select the artistic directions you like.',5),journeyStep('purpose','Communication purpose','Choose what the post should communicate.',4),journeyStep('mix','Mix & match','Combine selected design elements.',6),journeyStep('complete','Review creative','Review the design before editing.',7)]} active={session.stage}/></div>
  const helpPanel = help&&<DirectorHelp mode={session.stage==='styles'?'styles':'purpose'} context={session.context} brandStore={brandStore} positioningForKit={positioningForKit} designs={designs}
    onAcceptStyles={(styles,input)=>{setSession(prev=>selectStyles([...new Set([...prev.selectedStyles,...styles])],designs,{...prev,context:input}));setLimit(PAGE_SIZE);setHelp(false)}}
    onAcceptPurpose={(purpose,input)=>{choosePurpose(purpose,input);setHelp(false)}} onSaveContext={storeContext} onDismiss={()=>setHelp(false)}/>
  if (session.stage==='mix'||session.stage==='complete') return <div ref={root}>{journey}<CreativeMixMatch session={session} setSession={setSession} onPreview={onPreview} onCreate={onCreate} onRefresh={()=>setRefresh(n=>n+1)}/></div>

  if (session.stage==='purpose') {
    const shown = chosenPurpose ? visiblePurposeResults(chosenPurpose,session.exploreAlternatives,session.shortlistLimit) : []
    const total = chosenPurpose ? chosenPurpose.matches.length+(session.exploreAlternatives?chosenPurpose.alternatives.length:0) : 0
    return <div className="sg-aicd" ref={root}>{journey}
      <div className="sg-aicd-intro"><div><h3>What do you want to communicate?</h3><p>Choose one primary communication purpose for your post.</p></div>
        <button type="button" aria-expanded={help} onClick={()=>setHelp(v=>!v)}><Sparkles size={17}/> Help me choose what to communicate</button>
      </div>
      <div className="sg-aicd-selection-summary"><strong>Selected artistic styles:</strong> {selected.join(' · ')} <button type="button" onClick={()=>goBack('styles')}>Change artistic styles</button></div>
      {helpPanel}
      <div className="sg-aicd-style-grid sg-aicd-purpose-grid" role="group" aria-label="Communication purposes">
        {purposeCards.map(p=><button type="button" className="sg-aicd-style" key={p.id} aria-pressed={p.id===session.selectedPurpose} onClick={()=>choosePurpose(p.id)}>
          <Thumbnail design={p.representative?.design}/>
          <span className="sg-aicd-style-info"><span className="sg-aicd-style-heading"><strong>{p.name}</strong><span className="sg-aicd-check" aria-hidden="true">{p.id===session.selectedPurpose&&<Check size={15}/>}</span></span>
            <span>{p.description}</span><small>{p.matches.length} matching {p.matches.length===1?'design':'designs'} ({p.exactCount} exact · {p.supportingCount} supporting)</small>
            {p.alternatives.length>0&&<span className="sg-aicd-match-label">{p.alternatives.length} suggested alternatives</span>}
            {p.representative&&<span className="sg-aicd-match-label">Example: {MATCH_LABELS[p.representative.kind]}</span>}
          </span>
        </button>)}
      </div>
      <section className="sg-aicd-results" aria-label="Communication purpose shortlist">
        <div className="sg-aicd-result-heading"><div><h3>{chosenPurpose?purposeName(chosenPurpose.id):'Creative shortlist'}</h3>
          {chosenPurpose?<p role="status">{chosenPurpose.exactCount} exact · {chosenPurpose.supportingCount} supporting · {chosenPurpose.alternatives.length} suggested alternatives</p>:<p>Select a communication purpose to see matching designs.</p>}</div>
          <button type="button" onClick={()=>setRefresh(n=>n+1)}>Refresh library</button>
        </div>
        {chosenPurpose&&<>
          {!chosenPurpose.matches.length&&<p>No published design matches both your selected artistic styles and this purpose. Your choices remain unchanged.</p>}
          {chosenPurpose.alternatives.length>0&&<div className="sg-aicd-alternatives"><p>Explore related or other artistic styles with the same primary communication purpose. Your selected styles will not change.</p>
            <button type="button" aria-pressed={session.exploreAlternatives} onClick={()=>setSession(prev=>reconcileDirectorSession({...prev,exploreAlternatives:!prev.exploreAlternatives,shortlistLimit:PURPOSE_PAGE_SIZE},designs))}>{session.exploreAlternatives?'Hide suggested alternatives':'Explore suggested alternatives'}</button>
          </div>}
          {!chosenPurpose.matches.length&&!chosenPurpose.alternatives.length&&<p>There are currently no suitable published designs for this purpose. You can retain your choice and continue, or choose another purpose.</p>}
          {previewError&&<p role="alert">{previewError}</p>}
          <div className="sg-aicd-design-grid">{shown.map(({design:d,kind})=><button type="button" className="sg-aicd-design" key={d.ref.libraryTemplateId} disabled={previewId!==null} onClick={()=>void preview(d)} aria-label={'Preview '+d.summary.name}>
            <Thumbnail design={d}/><strong>{d.summary.name}</strong><small className={'sg-aicd-match-label sg-aicd-match-'+kind}>{MATCH_LABELS[kind]}</small><small>{d.styles.join(' · ')||'Unclassified style'}</small>
            <span>{previewId===d.ref.libraryTemplateId?'Opening…':'Preview original artwork'}</span>
          </button>)}</div>
          {total>session.shortlistLimit&&<button type="button" className="sg-aicd-more" onClick={()=>setSession(prev=>reconcileDirectorSession({...prev,shortlistLimit:prev.shortlistLimit+PURPOSE_PAGE_SIZE},designs))}>Show More ({total-session.shortlistLimit} remaining)</button>}
        </>}
      </section>
      <footer className="sg-aicd-footer"><button type="button" onClick={()=>goBack('styles')}><ChevronLeft size={16}/> Back</button>
        <span>{chosenPurpose?shown.length+' shortlisted designs':'No purpose selected'}</span>
        <button type="button" className="sg-aicd-primary" disabled={!session.selectedPurpose} onClick={()=>setSession(prev=>advanceDirectorSession(prev,designs))}>Continue</button>
      </footer>
    </div>
  }

  return <div className="sg-aicd" ref={root}>{journey}
    <div className="sg-aicd-intro"><div><h3>What artistic styles appeal to you?</h3><p>Choose one or more styles to explore published creative designs.</p></div>
      <button type="button" aria-expanded={help} onClick={() => setHelp(v => !v)}><Sparkles size={17}/> Help me choose a style</button>
    </div>
    {helpPanel}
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
      <button type="button" className="sg-aicd-primary" disabled={!selected.length} onClick={()=>setSession(prev=>advanceDirectorSession(prev,designs))}>Continue</button>
    </footer>
  </div>
}
