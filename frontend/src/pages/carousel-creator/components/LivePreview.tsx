import { useEffect, useRef, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Heart, Maximize, MessageCircle, Minimize, Monitor, Pause, Play, Repeat2, RotateCcw, Send, Share2, Smartphone, ThumbsUp, X } from 'lucide-react'
import type { BrandKit } from '../../../lib/carousel/brandKit'
import type { CarouselServer } from '../../../lib/carousel/serverStore'
import type { PostDocument } from '../../../lib/postDocument'
import { withMediaToken } from '../../../api/mediaAccess'
import { previewFormat, previewPlatforms } from '../../post-creator-v2/platformPreview'
import { findPlacement } from '../../../lib/platformFormats'
import SlideView from './SlideView'
import './LivePreview.css'

const platforms = previewPlatforms.filter(p => p === 'Instagram' || p === 'Facebook' || p === 'LinkedIn')
type Platform = (typeof platforms)[number]
type Device = 'mobile' | 'desktop'
type Message = NonNullable<PostDocument['context']['message']>
type Brief = { topic?: { platform?: string; socialCaption?: string; hashtags?: string[] }; strategy?: { brand?: string }; brandKit?: BrandKit | null }
const durationMin = 1, durationMax = 30
const clampDuration = (value: number) => Math.max(durationMin, Math.min(durationMax, Math.round(value * 2) / 2))

/** Audience preview is deliberately read-only. Keep the actual master artwork, and simulate
 * the target feed's viewing aperture instead of rearranging elements or saving an adapted version. */
function feedFormat(doc: PostDocument, platform: Platform) {
  const current = doc.format
  const placement = findPlacement(current.platformKey, current.formatKey)
  if (current.platformKey === platform.toLowerCase() && placement?.mediaTypes.includes('image') &&
    ['square', 'feed_portrait', 'carousel', 'landscape', 'portrait_video', 'landscape_video'].includes(current.formatKey)) return current
  return previewFormat(platform)
}

function displayMessage(msg?: Message) {
  return [msg?.socialCaption?.trim(), msg?.hashtags?.filter(Boolean).join(' ')].filter(Boolean).join('\n\n')
}

export default function LivePreview({ doc, kit, server, onClose }: { doc: PostDocument; kit: BrandKit | null; server: CarouselServer; onClose: () => void }) {
  const brief = doc.context.workflow?.approvedBrief as Brief | undefined
  const initial = platforms.find(p => p.toLowerCase() === doc.format.platformKey) ?? platforms.find(p => p === brief?.topic?.platform) ?? 'Instagram'
  const [platform, setPlatform] = useState<Platform>(initial)
  const [device, setDevice] = useState<Device>('mobile')
  const [mode, setMode] = useState<'manual' | 'auto'>('manual')
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState(3)
  const [durationInput, setDurationInput] = useState('3')
  const [loop, setLoop] = useState(false)
  const [whole, setWhole] = useState(false)
  const [full, setFull] = useState(false)
  const [clock, setClock] = useState(0)
  const [legacyMessage, setLegacyMessage] = useState<Message>()
  const [captionLoading, setCaptionLoading] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const length = doc.pages.length
  const activeIndex = Math.min(index, length - 1)
  const active = doc.pages[activeIndex]
  const message = doc.context.message
  const briefMessage = brief?.topic?.socialCaption !== undefined || brief?.topic?.hashtags?.length
    ? {socialCaption:brief?.topic?.socialCaption,hashtags:brief?.topic?.hashtags}:undefined
  const hasOwnCaption = message?.socialCaption !== undefined || !!message?.hashtags?.length
  const prepared = displayMessage(hasOwnCaption ? message : briefMessage ?? legacyMessage)
  const legacyId = (doc.context.workflow?.strategyLink as {legacyCoverId?:string} | undefined)?.legacyCoverId
  const profileKit = kit ?? brief?.brandKit
  const brandName = profileKit?.kit.brand_names[0]?.text || doc.context.brand?.clientName || brief?.strategy?.brand || profileKit?.name
  const profile = profileKit?.kit.assets.find(a => /profile (picture|photo|image)|avatar/i.test(a.label)) ?? profileKit?.kit.logos[0]
  const format = feedFormat(doc, platform)
  const targetRatio = format.width / format.height, sourceRatio = doc.format.width / doc.format.height
  const cropped = Math.abs(sourceRatio - targetRatio) > .001 && !whole
  const ratio = whole ? sourceRatio : targetRatio
  const slideSize = { position:'absolute' as const, left:'50%',top:'50%',transform:'translate(-50%, -50%)',width:Math.max(100,sourceRatio/ratio*100)+'%',height:Math.max(100,ratio/sourceRatio*100)+'%' }

  // Do not reconstruct a caption from a content objective. Read only the explicitly linked
  // previous cover if it actually has prepared caption content and the current project has none.
  useEffect(() => {
    setLegacyMessage(undefined)
    if (hasOwnCaption || briefMessage || !legacyId || legacyId === doc.id) { setCaptionLoading(false); return }
    let live = true
    setCaptionLoading(true)
    server.get(legacyId).then(project => { if (live) setLegacyMessage(project.document.context.message) }).catch(() => {}).finally(() => { if (live) setCaptionLoading(false) })
    return () => { live = false }
  }, [server, legacyId, doc.id, hasOwnCaption, brief?.topic?.socialCaption, brief?.topic?.hashtags])
  useEffect(() => {
    const node = dialog.current, content = surface.current
    if (!node) return
    node.showModal()
    closeRef.current?.focus()
    return () => {
      if (content && document.fullscreenElement === content) void document.exitFullscreen().catch(() => {})
      node.close()
    }
  }, [])
  useEffect(() => {
    const changed = () => { if (!document.fullscreenElement) setFull(false) }
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  // Use one timeout per complete dwell interval. Manual navigation, restart and duration
  // changes reset the interval, including while running; no motion/publishing fields are touched.
  useEffect(() => {
    if (mode !== 'auto' || !playing || length < 2) return
    const timer = window.setTimeout(() => {
      if (activeIndex < length - 1) setIndex(activeIndex + 1)
      else if (loop) setIndex(0)
      else setPlaying(false)
    }, duration * 1000)
    return () => window.clearTimeout(timer)
  }, [mode, playing, activeIndex, length, duration, loop, clock])

  const jump = (n: number) => { setIndex(Math.max(0, Math.min(length - 1, n))); setClock(c => c + 1) }
  const setSeconds = (value: number) => {
    if (!Number.isFinite(value)) return
    const seconds = clampDuration(value)
    setDuration(seconds)
    setDurationInput(String(seconds))
  }
  const start = () => { if (length < 2) return; if (activeIndex === length - 1 && !loop) jump(0); setMode('auto'); setPlaying(true) }
  const switchFull = async () => {
    if (full) {
      if (document.fullscreenElement === surface.current) await document.exitFullscreen().catch(() => {})
      setFull(false)
    } else {
      setFull(true)
      // In browsers that disallow Fullscreen API inside dialogs, the viewport-filling
      // dialog is still fully usable. No browser configuration change is needed.
      try { await surface.current?.requestFullscreen?.() } catch { /* viewport fallback */ }
    }
  }

  const caption = <div className="sg-live-caption" data-testid="live-preview-caption">{prepared ? <>{platform === 'Instagram' && brandName && <strong>{brandName} </strong>}{prepared}</> : <span className="sg-live-empty">{captionLoading ? 'Loading prepared caption…' : 'No prepared caption saved.'}</span>}</div>
  const actions = platform === 'Instagram'
    ? <><Heart size={20}/><MessageCircle size={20}/><Send size={19}/><span className="sg-live-spacer"/><Bookmark size={20}/></>
    : <><span><ThumbsUp size={17}/> Like</span><span><MessageCircle size={17}/> Comment</span><span>{platform === 'LinkedIn' ? <Repeat2 size={17}/> : <Share2 size={17}/>} {platform === 'LinkedIn' ? 'Repost' : 'Share'}</span>{platform === 'LinkedIn' && <span><Send size={17}/> Send</span>}</>

  return <dialog className={`sg-live-preview ${full ? 'sg-live-full' : ''}`} aria-label="Live Preview" ref={dialog}
    onCancel={e => { e.preventDefault(); onClose() }}
    onKeyDown={e => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home') {
        e.preventDefault(); e.stopPropagation(); jump(e.key === 'Home' ? 0 : activeIndex + (e.key === 'ArrowLeft' ? -1 : 1))
      }
    }}>
    <div ref={surface} className="sg-live-surface">
      <header className="sg-live-header">
        <div><h2>Live Preview</h2><p>Audience view · preview only</p></div>
        <div className="sg-live-row">
          <button type="button" onClick={()=>void switchFull()} aria-pressed={full}>{full ? <Minimize size={17}/> : <Maximize size={17}/>} {full ? 'Exit full screen' : 'Full screen'}</button>
          <button type="button" ref={closeRef} aria-label="Close Live Preview" onClick={onClose}><X size={20}/></button>
        </div>
      </header>
      <div className="sg-live-options">
        <div className="sg-live-segment" role="group" aria-label="Preview platform">
          {platforms.map(p => <button key={p} type="button" aria-pressed={platform === p} onClick={()=>{setPlatform(p);setWhole(false)}}>{p}</button>)}
        </div>
        <div className="sg-live-segment" role="group" aria-label="Preview device">
          <button type="button" aria-pressed={device === 'mobile'} onClick={()=>setDevice('mobile')}><Smartphone size={16}/> Mobile</button>
          <button type="button" aria-pressed={device === 'desktop'} onClick={()=>setDevice('desktop')}><Monitor size={16}/> Desktop</button>
        </div>
      </div>
      <div className="sg-live-controls">
        <div className="sg-live-segment" role="group" aria-label="Playback mode">
          <button type="button" aria-pressed={mode === 'manual'} onClick={()=>{setMode('manual');setPlaying(false)}}>Manual</button>
          <button type="button" aria-pressed={mode === 'auto'} onClick={start} disabled={length < 2}>Auto</button>
        </div>
        {mode === 'auto' && <button type="button" onClick={()=>playing ? setPlaying(false) : start()} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={17}/> : <Play size={17}/>} {playing ? 'Pause' : 'Play'}</button>}
        <button type="button" onClick={()=>jump(0)}><RotateCcw size={17}/> Restart</button>
        {mode === 'auto' && <><label className="sg-live-duration">Seconds per slide
          <input type="range" aria-label="Slide duration slider" min={durationMin} max={durationMax} step={.5} value={duration} onChange={e=>setSeconds(+e.target.value)}/>
          <input type="number" aria-label="Seconds per slide" min={durationMin} max={durationMax} step={.5} value={durationInput} onChange={e=>{setDurationInput(e.target.value);const n=Number(e.target.value);if(e.target.value && n>=durationMin && n<=durationMax)setDuration(clampDuration(n))}} onBlur={()=>setSeconds(durationInput.trim()?Number(durationInput):duration)} onKeyDown={e=>{if(e.key==='Enter')setSeconds(durationInput.trim()?Number(durationInput):duration)}}/>
        </label><label className="sg-live-loop"><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Loop</label></>}
      </div>
      <main className="sg-live-stage">
        <div className="sg-live-device" data-device={device} data-platform={platform.toLowerCase()}>
          <div className="sg-live-platform"><span>{platform}</span><span>Feed preview</span></div>
          <article className="sg-live-card" aria-label={platform+' feed preview'}>
            <div className="sg-live-profile">
              {profile?.url ? <img src={withMediaToken(profile.url)} alt={(brandName || 'Brand')+' profile picture'}/> : <span aria-label="No profile picture saved" className="sg-live-avatar">{brandName?.slice(0,1).toUpperCase() || '–'}</span>}
              <div><strong>{brandName || 'No brand selected'}</strong><small>{platform === 'LinkedIn' ? 'Document carousel' : 'Carousel post'}</small></div>
            </div>
            {platform !== 'Instagram' && caption}
            <div className="sg-live-artwork" data-testid="live-preview-artwork" data-slide-id={active.id} style={{aspectRatio:String(ratio)}}
              onTouchStart={e=>{const t=e.touches[0];swipe.current=t?{x:t.clientX,y:t.clientY}:null}}
              onTouchEnd={e=>{const a=swipe.current,t=e.changedTouches[0];swipe.current=null;if(a&&t){const x=t.clientX-a.x,y=t.clientY-a.y;if(Math.abs(x)>45&&Math.abs(x)>Math.abs(y)*1.25)jump(activeIndex+(x<0?1:-1))}}}
              onTouchCancel={()=>{swipe.current=null}}>
              <SlideView doc={doc} pageId={active.id} style={slideSize} testId="live-preview-slide"/>
              <button className="sg-live-arrow sg-live-prev" type="button" aria-label="Previous slide" disabled={activeIndex===0} onClick={()=>jump(activeIndex-1)}><ChevronLeft size={21}/></button>
              <button className="sg-live-arrow sg-live-next" type="button" aria-label="Next slide" disabled={activeIndex===length-1} onClick={()=>jump(activeIndex+1)}><ChevronRight size={21}/></button>
              <span className="sg-live-count" aria-live="polite" data-testid="live-preview-slide-counter">{activeIndex+1} / {length}</span>
            </div>
            <div className="sg-live-indicators" role="group" aria-label="Slide indicators">{doc.pages.map((page,i)=><button key={page.id} type="button" aria-label={`Go to slide ${i+1}`} aria-current={i===activeIndex?'true':undefined} onClick={()=>jump(i)}><span/></button>)}</div>
            <div className="sg-live-engagement" aria-label="Illustrative engagement controls">{actions}</div>
            {platform === 'Instagram' && caption}
          </article>
        </div>
        <div className="sg-live-format"><span>{whole ? 'Original artwork' : 'Simulated feed placement'} · {whole ? doc.format.width : format.width} × {whole ? doc.format.height : format.height} {cropped ? '· Center crop' : ''}</span>
          {Math.abs(sourceRatio-targetRatio)>.001&&<label><input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/> Show whole slide</label>}
        </div>
      </main>
    </div>
  </dialog>
}
