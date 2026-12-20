// C5 -- Deconstructor -> Reconstructor workspace: ONE page, six steps (Reference / Anatomy / Mechanisms / New content / Blueprint / Create).
// It reuses the existing reference-video, deconstruction, anatomy, mechanism and blueprint APIs and hands the finished blueprint to the
// EXISTING Video Studio V2 (route /video-studio-v2) -- there is no parallel editor here.
import { useEffect, useMemo, useState } from 'react'
import './WorkspaceThemes.css'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/common/PageHeader'
import { buildBlueprintPlan, checkBlueprintUsable } from '../video-studio-v2/blueprint/blueprintPlan'
import { createStudioDraftFromBlueprint } from '../video-studio-v2/blueprint/createStudioDraft'
import { emptyIntentForm, validateIntentForm, type IntentErrors, type IntentForm } from './intentForm'
import { useDeconstructor } from './useDeconstructor'
import { learningApi } from '../../api/client'
import LessonsPanel from './LessonsPanel'
import IntelligencePanel from './IntelligencePanel'
import { briefFromForm, briefKey, idsToSend, prune, suggestedIds, toggle, type LessonCandidate } from './lessons'
import { anatomyReady, mechanismsView } from './viewModel'
import { AnatomyStage, BlueprintStage, CreateStage, IntentStage, MechanismsStage, ReferenceStage } from './stages'
import { FootageAssignment } from './footage'
import { TextLayersReview } from './textlayers/TextLayersReview'
import type { TextLayerPlan } from './textlayers'
import { ImageLayersReview } from './imagelayers/ImageLayersReview'
import type { ImageLayerPlan } from './imagelayers'
import { TransitionsReview } from './transitions/TransitionsReview'
import type { TransitionPlan } from './transitions'
import { TranscriptReview } from './transcript/TranscriptReview'
import type { SpeechPlan } from './transcript'
import { BackgroundReview } from './background/BackgroundReview'
import { ReconstructionManifest } from './manifest'
import { VisualElementsReview } from './visual/VisualElementsReview'
import type { ElementReconstructionPlan } from './reconstruction'
import type { BarEvidence } from './visual/build'
import type { ManualRegion } from './imagelayers/candidates'
import type { BackgroundPlan, OrderPolicy, SceneFootage } from './background'

type Step = 'reference' | 'anatomy' | 'mechanisms' | 'intent' | 'blueprint' | 'create'

const STEPS: { id: Step; label: string; caption: string }[] = [
  { id: 'reference', label: 'Reference', caption: 'Pick a video' },
  { id: 'anatomy', label: 'Anatomy', caption: 'What the reference did' },
  { id: 'mechanisms', label: 'Mechanisms', caption: 'Principles learned' },
  { id: 'intent', label: 'New content', caption: 'What we will apply' },
  { id: 'blueprint', label: 'Blueprint', caption: 'How it will be built' },
  { id: 'create', label: 'Create', caption: 'Open in Video Studio' },
]

const AI_CONFIRM = {
  deconstruct: 'Deconstruct this reference video?\n\nThis runs the analysis pipeline. Where an AI provider is configured, some steps use AI and may incur usage cost. Steps already completed are skipped.',
  frames: 'Add an AI visual reading?\n\nThis sends up to 11 selected frames of this reference, plus its measured speech, text and timing, to an AI provider. It is capped at the per-reference spending limit (about five cents has been typical) and works only while AI spending is switched on for this environment. An unchanged re-run uses the stored result at no cost.',
  mechanisms: 'Derive mechanisms with AI?\n\nThis sends the reference video’s analysed structure to an AI provider and may incur usage cost.',
  blueprint: 'Build a NEW reconstruction blueprint with AI?\n\nThis sends your new-content details and the learned mechanisms to an AI provider and may incur usage cost. The existing blueprint (if any) is kept in history.',
}

const textlessPictures = (p: ImageLayerPlan | null) => (p ? p.overlays : [])

export default function DeconstructorPage() {
  const params = useParams<{ referenceVideoId?: string }>()
  const navigate = useNavigate()
  const routeId = params.referenceVideoId && /^\d+$/.test(params.referenceVideoId) ? Number(params.referenceVideoId) : null
  const [step, setStep] = useState<Step>('reference')
  const [form, setForm] = useState<IntentForm>(emptyIntentForm)
  const [errors, setErrors] = useState<IntentErrors>({})
  const [using, setUsing] = useState(false)
  // M7: the person's accepted lessons, ranked for the brief being written. Opt-in per lesson; the master switch turns them all off.
  const [lessonList, setLessonList] = useState<LessonCandidate[]>([])
  const [lessonStatus, setLessonStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [useLessons, setUseLessons] = useState(true)
  const [selectedLessons, setSelectedLessons] = useState<Set<number>>(new Set())
  // All reconstruction reviews are available in the normal Create workflow.
  // Explicit m2 flags remain compatible with saved review links; ?m2=none offers a minimal view.
  const m2Param = useSearchParams()[0].get('m2') ?? 'all'
  const m2Has = (name: string) => { const flags = m2Param.split(',').map(f => f.trim()); return flags.includes(name) || flags.includes('all') }
  // M2.1a (preview): the text-layer review is shown only with ?m2=text-layers.
  const textLayersOn = m2Has('text-layers')
  const [textLayers, setTextLayers] = useState<TextLayerPlan | null>(null)
  // M2.2a (preview): same rule for the image-layer review -- only with ?m2=image-layers.
  const imageLayersOn = m2Has('image-layers')
  const [imageLayers, setImageLayers] = useState<ImageLayerPlan | null>(null)
  // M2.4a (preview): same rule for the transition review -- only with ?m2=transitions.
  const transitionsOn = m2Has('transitions')
  const [transitionPlan, setTransitionPlan] = useState<TransitionPlan | null>(null)
  // M2.5a (preview): same rule for the transcript review -- only with ?m2=transcript.
  const transcriptOn = m2Has('transcript')
  const [speechPlan, setSpeechPlan] = useState<SpeechPlan | null>(null)
  // M2.3 (preview): same rule for the background plates and the stacking policy -- only with ?m2=background.
  const backgroundOn = m2Has('background')
  const [backgroundPlan, setBackgroundPlan] = useState<BackgroundPlan | null>(null)
  const [compositionPolicy, setCompositionPolicy] = useState<OrderPolicy>('as_generated')
  const [canvasColour, setCanvasColour] = useState<string | null>(null)
  const [sceneFootage, setSceneFootage] = useState<SceneFootage>({})
  // M2.6 (preview): the read-only manifest of everything the panels above will write -- only with ?m2=manifest.
  const manifestOn = m2Has('manifest')
  const visualOn = m2Has('visual')
  const [elementPlan, setElementPlan] = useState<ElementReconstructionPlan | null>(null)
  const [bars, setBars] = useState<BarEvidence[]>([])
  const [slotRegions, setSlotRegions] = useState<ManualRegion[]>([])
  const generatedLayers = useMemo(() => ({ textOverlays: textLayersOn && textLayers ? textLayers.overlays : [], mediaOverlays: imageLayersOn && imageLayers ? imageLayers.overlays : [], shapes: backgroundOn && backgroundPlan ? backgroundPlan.shapes : [] }), [textLayersOn, textLayers, imageLayersOn, imageLayers, backgroundOn, backgroundPlan])
  const [useMessage, setUseMessage] = useState<string | null>(null)

  const d = useDeconstructor(routeId)
  const anatomyAvailable = anatomyReady(d.anatomy.data)
  const mech = mechanismsView(d.mechanisms.data)
  const mechanismsReady = mech.state !== 'none'
  const busy = using ? 'use' : d.busy

  const select = (id: number) => { setUseMessage(null); navigate(`/deconstructor/${id}`) }

  const onDeconstruct = () => { if (window.confirm(AI_CONFIRM.deconstruct)) void d.deconstruct() }
  const onReadFrames = () => { if (window.confirm(AI_CONFIRM.frames)) void d.readFrames() }
  const onDerive = () => { if (window.confirm(AI_CONFIRM.mechanisms)) void d.deriveMechanisms() }

  // Re-rank the person's accepted lessons whenever the brief changes (debounced). Read-only: nothing is applied until lessons are selected AND a blueprint is built.
  const briefSig = briefKey(briefFromForm(form))
  useEffect(() => {
    if (step !== 'intent') return
    let live = true
    const t = setTimeout(() => {
      learningApi.relevant(briefFromForm(form))
        .then(r => { if (!live) return; const ls = (r.data as { lessons: LessonCandidate[] }).lessons; setLessonList(ls); setSelectedLessons(sel => prune(sel, ls)); setLessonStatus('ready') })
        .catch(() => { if (live) setLessonStatus('error') })
    }, 400)
    return () => { live = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, briefSig])

  const onBuild = async () => {
    const v = validateIntentForm(form)
    setErrors(v.errors)
    if (!v.ok || !v.intent) return
    const lessonIds = idsToSend(useLessons, selectedLessons)
    const note = lessonIds.length ? `\n\nIt will also send the ${lessonIds.length} ${lessonIds.length === 1 ? 'lesson' : 'lessons'} you selected from earlier videos as guidance. They are your own accepted recommendations, not verified performance results.` : ''
    if (!window.confirm(AI_CONFIRM.blueprint + note)) return
    const r = await d.buildBlueprint(v.intent, lessonIds)
    if (r) { setUseMessage(null); setStep('blueprint') }
  }

  const onUse = async () => {
    setUsing(true); setUseMessage(null)
    try {
      const res = await createStudioDraftFromBlueprint(d.blueprint.data)
      if (res.ok) navigate(res.route)
      else setUseMessage(res.message)
    } finally { setUsing(false) }
  }

  const sceneSummary = useMemo(() => {
    if (!checkBlueprintUsable(d.blueprint.data).ok) return null
    const plan = buildBlueprintPlan(d.blueprint.data!)
    return { n: plan.scenes.length, seconds: plan.totalSeconds }
  }, [d.blueprint.data])

  // M1 / Stage 2: the same plan the blueprint step shows, handed to the Footage Assignment panel inside the Create step.
  const plan = useMemo(() => (checkBlueprintUsable(d.blueprint.data).ok ? buildBlueprintPlan(d.blueprint.data!) : null), [d.blueprint.data])

  const needsRef = step !== 'reference' && routeId == null
  const isReconstructor = step === 'intent' || step === 'blueprint' || step === 'create'

  return (
    <div className={`sg-workspace sg-ui-light ${isReconstructor ? "sg-workspace--reconstructor" : "sg-workspace--deconstructor"}`} data-testid="deconstructor-page"><div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div className="sg-workspace__identity" role="status"><span className="sg-workspace__symbol" aria-hidden>{isReconstructor ? "✦" : "◎"}</span><div><strong>{isReconstructor ? "RECONSTRUCTOR" : "DECONSTRUCTOR"}</strong><span>{isReconstructor ? "Create · Blueprint · Replace · Produce" : "Reference · Anatomy · Mechanisms · Analyse"}</span></div></div>
      <PageHeader title="Reconstruct from a reference" description="Learn how a reference video works, then plan new content that applies the same principles — without copying it." />

      <nav aria-label="Steps" className="flex flex-wrap gap-1.5">
        {STEPS.map((s, i) => (
          <button
            key={s.id} onClick={() => setStep(s.id)} data-testid={`step-${s.id}`} aria-current={step === s.id ? 'step' : undefined}
            data-other-mode={isReconstructor !== (i >= 3)}
            className="sg-workspace__step rounded-lg border px-3 py-1.5 text-left text-xs transition"
          >
            <div className="sg-workspace__mode-label">{i < 3 ? "DECONSTRUCTOR" : "RECONSTRUCTOR"}</div><div className="font-semibold">{i + 1}. {s.label}</div>
            <div className="text-[11px] text-muted-foreground">{s.caption}</div>
          </button>
        ))}
      </nav>

      {d.actionError && (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          <span>{d.actionError}</span>
          <button className="text-xs underline" onClick={() => d.setActionError(null)}>Dismiss</button>
        </div>
      )}

      {needsRef ? (
        <div className="rounded-xl border bg-card p-6 text-sm">Pick a reference video first. <button className="underline" onClick={() => setStep('reference')}>Go to Reference</button></div>
      ) : (
        <>
          {step === 'reference' && (
            <ReferenceStage
              references={d.references} selectedId={routeId} onSelect={select} progress={d.progress} busy={d.busy} anatomyAvailable={anatomyAvailable}
              onDeconstruct={onDeconstruct} onRefresh={() => void d.refreshStatus()} onRetry={() => window.location.reload()}
              onAdd={async f => { const id = await d.addReference(f); if (id != null) select(id) }}
            />
          )}
          {step === 'anatomy' && <AnatomyStage anatomy={d.anatomy} busy={d.busy} onReadFrames={onReadFrames} onRereadSpeech={() => void d.rereadSpeech()} />}
          {step === 'mechanisms' && <MechanismsStage mechanisms={d.mechanisms} anatomyAvailable={anatomyAvailable} busy={d.busy} onDerive={onDerive} />}
          {step === 'intent' && (
            <IntentStage
              form={form} errors={errors} set={(k, v) => { setForm(f => ({ ...f, [k]: v })); if (errors[k]) setErrors(e => ({ ...e, [k]: undefined })) }}
              mechanismsReady={mechanismsReady} busy={d.busy} onBuild={() => void onBuild()} hasExistingBlueprint={!!d.blueprint.data?.blueprint}
              intelligencePanel={<IntelligencePanel status={d.intelligence.loading ? 'loading' : d.intelligence.error ? 'error' : 'ready'} intel={d.intelligence.data} error={d.intelligence.error} />}
              lessonsPanel={
                <LessonsPanel
                  status={lessonStatus} lessons={lessonList} useLessons={useLessons} selected={selectedLessons}
                  onUseLessons={setUseLessons} onToggle={id => setSelectedLessons(s => toggle(s, id))}
                  onSelectSuggested={() => setSelectedLessons(new Set(suggestedIds(lessonList)))} onClear={() => setSelectedLessons(new Set())}
                />
              }
            />
          )}
          {(step === 'blueprint' || step === 'create') && <button type="button" onClick={() => { const sections = d.anatomy.data?.sections ?? []; if (sections.length) { sessionStorage.setItem('sg-reconstructor-detected-scenes', JSON.stringify({ referenceId: routeId, scenes: sections.map(s => ({ number: s.number, start: s.start_time, end: s.end_time, role: s.interpretive.narrative_role ?? s.interpretive.messaging_role ?? (s.overlaps_hook_window ? 'Hook' : 'Scene'), story: [s.transcript_excerpt, s.interpretive.emotional_function, s.interpretive.cta_role].filter(Boolean).join(' · '), technical: [s.visual.objects.map(o=>o.label).join(', '), s.on_screen_text.map(t=>t.text).join(', '), s.pacing.shot_count+' shots / '+s.pacing.cut_count+' cuts'].filter(Boolean).join(' · '), audio: s.audio.audio_stream_present === false ? 'No audio detected' : s.audio.silence_seconds > 0 ? s.audio.silence_seconds+' seconds silence detected' : 'Audio present; separation not verified' })) })); } navigate('/reconstructor/assets?scene='+(sections[0]?.number ?? 1)+'&reference='+routeId) }} className="rounded-xl border border-purple-300 bg-purple-50 px-4 py-3 text-sm font-semibold text-purple-900 hover:bg-purple-100">Find images, videos and audio for individual scenes →</button>}
          {step === 'blueprint' && <BlueprintStage blueprint={d.blueprint} busy={busy} onUse={() => void onUse()} onNew={() => setStep('intent')} useMessage={useMessage} />}
          {step === 'create' && <CreateStage blueprint={d.blueprint} busy={busy} onUse={() => void onUse()} sceneSummary={sceneSummary} useMessage={useMessage} />}
          {step === 'create' && plan && textLayersOn && <TextLayersReview key={`text:${routeId}:${plan.blueprintId}`} plan={plan} onPlan={setTextLayers} />}
          {step === 'create' && plan && imageLayersOn && <ImageLayersReview key={`image:${routeId}:${plan.blueprintId}`} plan={plan} onPlan={setImageLayers} suggestedRegions={visualOn ? slotRegions : undefined} />}
          {step === 'create' && plan && transitionsOn && <TransitionsReview key={`tr:${routeId}:${plan.blueprintId}`} plan={plan} onPlan={setTransitionPlan} />}
          {step === 'create' && plan && transcriptOn && <TranscriptReview key={`sp:${routeId}:${plan.blueprintId}`} plan={plan} onPlan={setSpeechPlan} />}
          {step === 'create' && plan && backgroundOn && <BackgroundReview key={`bg:${routeId}:${plan.blueprintId}`} plan={plan} footage={sceneFootage} generated={{ shapes: [], mediaOverlays: textlessPictures(imageLayersOn ? imageLayers : null), textOverlays: textLayersOn && textLayers ? textLayers.overlays : [], subtitles: transcriptOn && speechPlan ? speechPlan.subtitles : [] }} onPlan={setBackgroundPlan} onPolicy={setCompositionPolicy} onCanvasColour={setCanvasColour} onBars={visualOn ? setBars : undefined} />}
          {step === 'create' && plan && visualOn && <VisualElementsReview key={`vis:${routeId}:${plan.blueprintId}`} plan={plan} generated={generatedLayers} onElementPlan={setElementPlan} background={backgroundOn ? bars : undefined} onSlotRegions={setSlotRegions} imagePanelOn={imageLayersOn} />}
          {step === 'create' && plan && manifestOn && <ReconstructionManifest key={`mf:${routeId}:${plan.blueprintId}`} plan={plan} textLayers={textLayersOn ? textLayers : null} imageLayers={imageLayersOn ? imageLayers : null} backgroundPlan={backgroundOn ? backgroundPlan : null} speechPlan={transcriptOn ? speechPlan : null} transitionPlan={transitionsOn ? transitionPlan : null} compositionPolicy={backgroundOn ? compositionPolicy : 'as_generated'} canvasColour={backgroundOn ? canvasColour : null} elementPlan={visualOn ? elementPlan : null} />}
          {step === 'create' && plan && <FootageAssignment key={`${routeId}:${plan.blueprintId}`} resp={d.blueprint.data} plan={plan} references={d.references.data} textLayers={textLayersOn ? textLayers : null} imageLayers={imageLayersOn ? imageLayers : null} transitionPlan={transitionsOn ? transitionPlan : null} speechPlan={transcriptOn ? speechPlan : null} backgroundPlan={backgroundOn ? backgroundPlan : null} compositionPolicy={backgroundOn ? compositionPolicy : null} canvasColour={backgroundOn ? canvasColour : null} elementPlan={visualOn ? elementPlan : null} onFootage={backgroundOn ? setSceneFootage : undefined} />}
        </>
      )}
    </div></div>
  )
}
