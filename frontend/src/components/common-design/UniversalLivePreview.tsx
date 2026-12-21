import {useBrandTokens} from '../../lib/carousel/brandContext'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Heart, Maximize, MessageCircle, Minimize, Monitor, Pause, Play, Repeat2, RotateCcw, Send, Share2, Smartphone, ThumbsUp, X } from 'lucide-react'
import type { BrandKit } from '../../lib/carousel/brandKit'
import type { CarouselServer } from '../../lib/carousel/serverStore'
import type { PostDocument } from '../../lib/postDocument'
import { withMediaToken } from '../../api/mediaAccess'
import { previewFormat, fitPlatformDocument } from '../../pages/post-creator-v2/platformPreview'
import { findPlacement } from '../../lib/platformFormats'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import './UniversalLivePreview.css'
import {previewPosition,previewProfileUrl} from './previewDocument'
import { PLATFORMS, defaultPlacement, incompatibility, safeZones, type MediaKind } from './previewPlatforms'
import { Camera, PlaySquare, Music2, Ghost, AtSign, MapPin, MessageSquare, Volume2, VolumeX, Eye, Shield, LayoutGrid } from 'lucide-react'

type Platform = string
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

export type VideoPreviewTransport = {
  host:HTMLElement; width:number; height:number; renderWidth:number; renderHeight:number;
  time:number; duration:number; playing:boolean; setPlaying:(playing:boolean)=>void;
  seek:(time:number)=>void; muted:boolean; setMuted:(muted:boolean)=>void;
  volume:number; setVolume:(volume:number)=>void; speed:number; setSpeed:(speed:number)=>void;
  loop:boolean; setLoop:(loop:boolean)=>void; available:boolean;
  platformKey?:string; brandName?:string; profileUrl?:string; caption?:string; username?:string;
}
type Props = {doc?:PostDocument; kit?:BrandKit|null; server?:CarouselServer; video?:VideoPreviewTransport; initialPage?:number; initialPageId?:string; onClose:()=>void}
function VideoSurface({video,sourceRatio,ratio}:{video:VideoPreviewTransport;sourceRatio:number;ratio:number}) {
  const mount=useRef<HTMLDivElement>(null), [scale,setScale]=useState(1)
  useLayoutEffect(()=>{
    const target=mount.current
    if(!target)return
    const parent=video.host.parentNode, next=video.host.nextSibling
    target.appendChild(video.host)
    return ()=>{if(parent)parent.insertBefore(video.host,next?.parentNode===parent?next:null)}
  },[video.host])
  useLayoutEffect(()=>{
    const el=mount.current?.parentElement
    if(!el)return
    const size=()=>setScale(Math.max(el.clientWidth/video.renderWidth,el.clientHeight/video.renderHeight))
    const Observer=el.ownerDocument.defaultView?.ResizeObserver
    const observer=Observer?new Observer(size):null
    observer?.observe(el);size()
    return ()=>observer?.disconnect()
  },[video.renderWidth,video.renderHeight,sourceRatio,ratio])
  return <div className="sg-live-video-mount" ref={mount} style={{width:video.renderWidth,height:video.renderHeight,transform:`translate(-50%,-50%) scale(${scale})`}}/>
}
const fmtTime=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const icons:Record<string,typeof Camera>={Instagram:Camera,Youtube:PlaySquare,Music2,Ghost,AtSign,MapPin,MessageSquare,MessageCircle,X}
export default function LivePreview({doc,kit,server,video,initialPage=0,initialPageId,onClose}:Props) {
  const brief = doc?.context.workflow?.approvedBrief as Brief | undefined
  const initial = PLATFORMS.find(p=>p.key===(doc?.format.platformKey??video?.platformKey) || p.name===brief?.topic?.platform) ?? PLATFORMS[0]
  const kind:MediaKind=video?'video':(doc?.pages.length??0)>1?'carousel':'image'
  const [platform, setPlatform] = useState<Platform>(initial.name)
  const def=PLATFORMS.find(p=>p.name===platform)??initial
  const width=doc?.format.width??video?.width??1080, height=doc?.format.height??video?.height??1920
  const [placementId,setPlacementId]=useState('')
  const placement=def.placements.find(p=>p.id===placementId)??defaultPlacement(def,kind,height>=width)
  const [view,setView]=useState<'audience'|'feed'|'clean'|'grid'>('audience')
  const [safe,setSafe]=useState(false)
  const [cover,setCover]=useState(false)
  const [device, setDevice] = useState<Device>('mobile')
  const [mode, setMode] = useState<'manual' | 'auto'>('manual')
  const [position,setPosition]=useState(()=>previewPosition(doc,initialPage,initialPageId))
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState(3)
  const [durationInput, setDurationInput] = useState('3')
  const [loop, setLoop] = useState(false)
  const [whole, setWhole] = useState(false)
  const [tikFit,setTikFit]=useState<'fit'|'fill'|'adapt'>('fit')
  const tokens=useBrandTokens()
  const [full, setFull] = useState(false)
  const [clock, setClock] = useState(0)
  const [legacyMessage, setLegacyMessage] = useState<Message>()
  const [captionLoading, setCaptionLoading] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const length = doc?.pages.length ?? 1
  const resolvedPosition=previewPosition(doc,position.index,position.pageId)
  const activeIndex=resolvedPosition.index
  const active=doc?.pages[activeIndex]
  // Resolve a deleted/reordered slide in the current document immediately. Keep
  // the last actual page ID/index for the next edit; do not reset playback.
  useEffect(()=>{
    if(position.pageId!==resolvedPosition.pageId||position.index!==activeIndex)setPosition(resolvedPosition)
  },[position.pageId,position.index,resolvedPosition.pageId,activeIndex])
  const message = doc?.context.message
  const briefMessage = brief?.topic?.socialCaption !== undefined || brief?.topic?.hashtags?.length
    ? {socialCaption:brief?.topic?.socialCaption,hashtags:brief?.topic?.hashtags}:undefined
  const hasOwnCaption = message?.socialCaption !== undefined || !!message?.hashtags?.length
  const prepared = video?.caption ?? displayMessage(hasOwnCaption ? message : briefMessage ?? legacyMessage)
  const legacyId = (doc?.context.workflow?.strategyLink as {legacyCoverId?:string} | undefined)?.legacyCoverId
  const profileKit = kit ?? brief?.brandKit
  const brandName = video?.brandName || profileKit?.kit.brand_names[0]?.text || doc?.context.brand?.clientName || brief?.strategy?.brand || profileKit?.name
  const existingFeed=doc && !placementId && kind==='carousel' && ['Instagram','Facebook','LinkedIn'].includes(platform)
  const format = existingFeed ? feedFormat(doc, platform) : placement
  const unsupported=incompatibility(placement,kind,length,width,height,video?.duration)
  const clean=view==='clean'||!!unsupported
  const sourceRatio=width/height
  const targetRatio=view==='grid' ? (platform==='YouTube'?16/9:platform==='Pinterest'?2/3:3/4) : format.width/format.height
  const tikPhoto=platform==='TikTok'&&!video&&kind==='carousel'&&!clean&&view!=='grid'
  const adapted=useMemo(()=>tikPhoto&&tikFit==='adapt'&&doc?fitPlatformDocument(doc,previewFormat('TikTok'),tokens):null,[tikPhoto,tikFit,doc,tokens])
  const renderDoc=adapted??doc
  const renderRatio=adapted?adapted.format.width/adapted.format.height:sourceRatio
  const cropped=Math.abs(sourceRatio-targetRatio)>.001&&!whole&&!clean&&(!tikPhoto||tikFit==='fill')
  const ratio=(!tikPhoto&&whole)||clean?sourceRatio:targetRatio
  const zones=safeZones(placement,view==='grid')
  const Icon=icons[def.icon]
  const profileUrl=video?.profileUrl||previewProfileUrl(doc,active,profileKit)
  const slideSize = { position:'absolute' as const, left:'50%',top:'50%',transform:'translate(-50%, -50%)',width:(tikPhoto&&tikFit==='fit'?Math.min(100,renderRatio/ratio*100):Math.max(100,renderRatio/ratio*100))+'%',height:(tikPhoto&&tikFit==='fit'?Math.min(100,ratio/renderRatio*100):Math.max(100,ratio/renderRatio*100))+'%' }

  // Do not reconstruct a caption from a content objective. Read only the explicitly linked
  // previous cover if it actually has prepared caption content and the current project has none.
  useEffect(() => {
    setLegacyMessage(undefined)
    if (!server || !doc || hasOwnCaption || briefMessage || !legacyId || legacyId === doc.id) { setCaptionLoading(false); return }
    let live = true
    setCaptionLoading(true)
    server.get(legacyId).then(project => { if (live) setLegacyMessage(project.document.context.message) }).catch(() => {}).finally(() => { if (live) setCaptionLoading(false) })
    return () => { live = false }
  }, [server, legacyId, doc?.id, hasOwnCaption, brief?.topic?.socialCaption, brief?.topic?.hashtags])
  useEffect(() => {
    const node = dialog.current, content = surface.current
    if (!node) return
    node.showModal()
    closeRef.current?.focus()
    return () => {
      if (content && node.ownerDocument.fullscreenElement === content) void node.ownerDocument.exitFullscreen().catch(() => {})
      node.close()
    }
  }, [])
  useEffect(() => {
    const owner=dialog.current?.ownerDocument??document
    const changed = () => { if (!owner.fullscreenElement) setFull(false) }
    owner.addEventListener('fullscreenchange', changed)
    return () => owner.removeEventListener('fullscreenchange', changed)
  }, [])

  // Use one timeout per complete dwell interval. Manual navigation, restart and duration
  // changes reset the interval, including while running; no motion/publishing fields are touched.
  useEffect(() => {
    if (mode !== 'auto' || !playing || length < 2) return
    const timer = window.setTimeout(() => {
      if (activeIndex < length - 1) setPosition(previewPosition(doc,activeIndex + 1))
      else if (loop) setPosition(previewPosition(doc,0))
      else setPlaying(false)
    }, duration * 1000)
    return () => window.clearTimeout(timer)
  }, [mode, playing, activeIndex, active?.id, length, duration, loop, clock, doc])

  const jump = (n: number) => { setPosition(previewPosition(doc,n)); setClock(c => c + 1) }
  const setSeconds = (value: number) => {
    if (!Number.isFinite(value)) return
    const seconds = clampDuration(value)
    setDuration(seconds)
    setDurationInput(String(seconds))
  }
  const start = () => { if (length < 2) return; if (activeIndex === length - 1 && !loop) jump(0); setMode('auto'); setPlaying(true) }
  const switchFull = async () => {
    if (full) {
      const content=surface.current
      if (content && content.ownerDocument.fullscreenElement === content) await content.ownerDocument.exitFullscreen().catch(() => {})
      setFull(false)
    } else {
      setFull(true)
      // In browsers that disallow Fullscreen API inside dialogs, the viewport-filling
      // dialog is still fully usable. No browser configuration change is needed.
      try { await surface.current?.requestFullscreen?.() } catch { /* viewport fallback */ }
    }
  }

  const caption = <div className="sg-live-caption" data-testid="live-preview-caption">{prepared ? <>{platform === 'Instagram' && brandName && <strong>{brandName} </strong>}{prepared}</> : <span className="sg-live-empty">{captionLoading ? 'Loading prepared caption…' : 'No prepared caption saved.'}</span>}</div>
  const actions = platform==='Google Business Profile'
    ? <><span>Call</span><span>Website</span><span>Directions</span></>
    : platform==='WhatsApp'
    ? <><span><MessageCircle size={17}/> Reply</span><span><Share2 size={17}/> Forward</span></>
    : platform==='Snapchat'
    ? <><span><MessageCircle size={17}/> Reply</span><span><Send size={17}/> Send</span></>
    : platform==='YouTube'
    ? <><span><ThumbsUp size={17}/> Like</span><span><MessageCircle size={17}/> Comment</span><span><Share2 size={17}/> Share</span></>
    : platform==='Pinterest'
    ? <><span><Bookmark size={17}/> Save Pin</span><span><Share2 size={17}/> Share</span></>
    : platform==='Reddit'
    ? <><span>↑ Upvote　↓</span><span><MessageCircle size={17}/> Comments</span><span><Share2 size={17}/> Share</span></>
    : ['Instagram','TikTok','Threads','X'].includes(platform)
    ? <><Heart size={20}/><MessageCircle size={20}/>{['Threads','X'].includes(platform)&&<Repeat2 size={18}/>}<Send size={19}/><span className="sg-live-spacer"/><Bookmark size={20}/></>
    : <><span><ThumbsUp size={17}/> Like</span><span><MessageCircle size={17}/> Comment</span><span>{platform === 'LinkedIn' ? <Repeat2 size={17}/> : <Share2 size={17}/>} {platform === 'LinkedIn' ? 'Repost' : 'Share'}</span>{platform === 'LinkedIn' && <span><Send size={17}/> Send</span>}</>


  return <dialog data-universal-preview className={`sg-live-preview ${full ? 'sg-live-full' : ''}`} aria-label="Live Preview" ref={dialog}
    onCancel={e => { e.preventDefault(); onClose() }}
    onKeyDown={e => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home') {
        if(video){e.preventDefault();e.stopPropagation();video.seek(e.key==='Home'?0:Math.max(0,Math.min(video.duration,video.time+(e.key==='ArrowLeft'?-5:5))));return}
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
          {PLATFORMS.map(p => {const Symbol=icons[p.icon];return <button key={p.key} type="button" aria-label={p.name} aria-pressed={platform === p.name} onClick={()=>{setPlatform(p.name);setPlacementId('');setWhole(false);setTikFit('fit');if(view==='grid'&&!p.grid)setView('audience')}}>{Symbol?<Symbol size={14}/>:<b>{p.icon==='Facebook'?'f':p.icon==='Linkedin'?'in':p.icon}</b>}{p.name}</button>})}
        </div>
        <div className="sg-live-segment" role="group" aria-label="Preview device">
          <button type="button" aria-pressed={device === 'mobile'} onClick={()=>setDevice('mobile')}><Smartphone size={16}/> Mobile</button>
          <button type="button" aria-pressed={device === 'desktop'} onClick={()=>setDevice('desktop')}><Monitor size={16}/> Desktop</button>
        </div>
      </div>
      <div className="sg-live-options sg-live-view-options">
        <label>Placement <select aria-label="Preview placement" value={placement.id} onChange={e=>{setPlacementId(e.target.value);setWhole(false)}}>
          {def.placements.map(p=><option key={p.id} value={p.id}>{p.label} · {p.kind==='carousel'?'multiple images':p.kind==='image'?'image':'video'}</option>)}
        </select></label>
        <div className="sg-live-segment" role="group" aria-label="Viewing mode">
          <button type="button" aria-pressed={view==='audience'} onClick={()=>setView('audience')}><Eye size={15}/> Audience</button>
          <button type="button" aria-pressed={view==='feed'} onClick={()=>setView('feed')}>Feed</button>
          <button type="button" aria-pressed={view==='clean'} onClick={()=>setView('clean')}>Clean artwork</button>
          <button type="button" disabled={!def.grid} aria-pressed={view==='grid'} onClick={()=>setView('grid')}><LayoutGrid size={15}/> Profile grid</button>
          <button type="button" aria-pressed={safe} onClick={()=>setSafe(v=>!v)}><Shield size={15}/> Safe zone</button>
        </div>
      </div>
      {video ? <div className="sg-live-controls" aria-label="Video playback controls">
        <button type="button" disabled={!video.available} aria-label={video.playing?'Pause':'Play'} onClick={()=>{setCover(false);video.setPlaying(!video.playing)}}>{video.playing?<Pause size={17}/>:<Play size={17}/>} {video.playing?'Pause':'Play'}</button>
        <button type="button" onClick={()=>video.seek(0)} disabled={!video.available}><RotateCcw size={17}/> Restart</button>
        <label className="sg-live-duration">{fmtTime(video.time)} / {fmtTime(video.duration)} <input type="range" aria-label="Timeline scrubbing" min={0} max={Math.max(.01,video.duration)} step={.01} value={video.time} disabled={!video.available} onChange={e=>video.seek(+e.target.value)}/></label>
        <button type="button" aria-label={video.muted?'Unmute':'Mute'} onClick={()=>video.setMuted(!video.muted)}>{video.muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button>
        <label className="sg-live-duration">Volume <input type="range" aria-label="Preview volume" min={0} max={1} step={.01} value={video.volume} onChange={e=>video.setVolume(+e.target.value)}/></label>
        <label>Speed <select aria-label="Playback speed" value={video.speed} onChange={e=>video.setSpeed(+e.target.value)}>{[.25,.5,1,1.5,2].map(r=><option key={r} value={r}>{r}×</option>)}</select></label>
        <label className="sg-live-loop"><input type="checkbox" checked={video.loop} onChange={e=>video.setLoop(e.target.checked)}/> Loop</label>
        <button type="button" aria-pressed={cover} disabled={!video.available} onClick={()=>{if(!cover){video.setPlaying(false);video.seek(0)}setCover(!cover)}}>Cover / thumbnail</button>
      </div> : length>1 && <div className="sg-live-controls">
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
      </div>}
      <main className="sg-live-stage">
        {unsupported&&<div className="sg-live-warning" role="status">{unsupported} Showing original artwork instead.</div>}
        {tikPhoto&&<div className="sg-live-segment" role="group" aria-label="TikTok photo sizing">{(['fit','fill','adapt'] as const).map(m=><button key={m} type="button" aria-pressed={tikFit===m} onClick={()=>setTikFit(m)}>{m==='fit'?'Fit':m==='fill'?'Fill':'Intelligent Adaptation'}</button>)}</div>}
        {tikPhoto&&tikFit==='fill'&&cropped&&<div className="sg-live-warning" role="status">Fill crops the original artwork horizontally. Headlines and logos may be cut off.</div>}
        {tikPhoto&&tikFit==='adapt'&&<div className="sg-live-warning">Proposed editable 9:16 layout · read-only preview. Use the editor's platform adaptation controls to approve layout changes.</div>}
        {placement.note&&!unsupported&&<div className="sg-live-warning">{placement.note}</div>}
        <div className={`sg-live-device ${clean?'sg-live-clean':''}`} data-device={device} data-platform={platform.toLowerCase()} data-view={view} style={{'--platform-accent':def.color} as React.CSSProperties}>
          {!clean&&<div className="sg-live-platform"><span>{Icon&&<Icon size={18}/>} {platform}</span><span>{view==='grid'?'Profile grid simulation':view==='feed'?'Feed preview':placement.label}</span></div>}
          {!clean&&view==='feed'&&<div className="sg-live-feed-context">Feed · surrounding posts not available</div>}
          <article className="sg-live-card" aria-label={platform+' feed preview'}>
            {!clean&&<div className="sg-live-profile">
              {profileUrl ? <img src={withMediaToken(profileUrl)} alt={(brandName || 'Brand')+' profile picture'}/> : <span aria-label="No profile picture saved" className="sg-live-avatar">{brandName?.slice(0,1).toUpperCase() || '–'}</span>}
              <div><strong>{brandName || 'No brand selected'}</strong><small>{video?.username||'Username not saved'} · {placement.label}</small></div>
            </div>}
            {!clean&&view!=='grid'&&platform!=='Instagram'&&(!placement.vertical||view==='feed')&&caption}
            <div className="sg-live-artwork" data-testid="live-preview-artwork" data-slide-id={active?.id} style={{aspectRatio:String(ratio),...(tikPhoto?{background:'#101010'}:{})}}
              onTouchStart={e=>{const t=e.touches[0];swipe.current=t?{x:t.clientX,y:t.clientY}:null}}
              onTouchEnd={e=>{const a=swipe.current,t=e.changedTouches[0];swipe.current=null;if(!video&&a&&t){const x=t.clientX-a.x,y=t.clientY-a.y;if(Math.abs(x)>45&&Math.abs(x)>Math.abs(y)*1.25)jump(activeIndex+(x<0?1:-1))}}}
              onTouchCancel={()=>{swipe.current=null}}>
              {video ? <><VideoSurface video={video} sourceRatio={sourceRatio} ratio={ratio}/>{!video.available&&<div className="sg-live-no-media">No playable media on the current timeline.</div>}</> : renderDoc&&active&&<SlideView key={active.id} doc={renderDoc} pageId={active.id} style={slideSize} testId="live-preview-slide"/>}
              {safe&&!clean&&<div className="sg-live-safe" aria-label="Approximate safe zone" style={{inset:`${zones.top}% ${zones.right}% ${zones.bottom}% ${zones.left}%`}}><span>Approximate safe zone</span></div>}
              {!clean&&placement.vertical&&view==='audience'&&(!tikPhoto||tikFit!=='fit')&&<div className="sg-live-vertical-actions" aria-hidden="true"><Heart/><MessageCircle/><Share2/></div>}
              {length>1&&<><button className="sg-live-arrow sg-live-prev" type="button" aria-label="Previous slide" disabled={activeIndex===0} onClick={()=>jump(activeIndex-1)}><ChevronLeft size={21}/></button>
              <button className="sg-live-arrow sg-live-next" type="button" aria-label="Next slide" disabled={activeIndex===length-1} onClick={()=>jump(activeIndex+1)}><ChevronRight size={21}/></button>
              <span className="sg-live-count" aria-live="polite" data-testid="live-preview-slide-counter">{activeIndex+1} / {length}</span></>}
              {cover&&video&&<span className="sg-live-count">First-frame cover preview</span>}
            </div>
            {length>1&&<div className="sg-live-indicators" role="group" aria-label="Slide indicators">{doc?.pages.map((page,i)=><button key={page.id} type="button" aria-label={`Go to slide ${i+1}`} aria-current={i===activeIndex?'true':undefined} onClick={()=>jump(i)}><span/></button>)}</div>}
            {!clean&&view!=='grid'&&<><div className="sg-live-engagement" aria-label="Illustrative engagement controls">{actions}</div>
            {(platform==='Instagram'||(placement.vertical&&view==='audience'))&&caption}</>}
            {!clean&&view==='grid'&&<div className="sg-live-grid-placeholders" aria-label="Other profile tiles not available"><span/><span/><span/><span/><span/><span/></div>}
          </article>
        </div>
        <div className="sg-live-format"><span>{tikPhoto&&tikFit==='fit'?'Fit · complete original artwork':tikPhoto&&tikFit==='adapt'?'Proposed 9:16 composition':whole||clean?'Original artwork':'Simulated placement'} · {whole||clean||(tikPhoto&&tikFit==='fit')?width:format.width} × {whole||clean||(tikPhoto&&tikFit==='fit')?height:format.height} {cropped?'· Center crop':''}</span>
          {!tikPhoto&&!clean&&Math.abs(sourceRatio-targetRatio)>.001&&<label><input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/> Show whole {video?'video':'slide'}</label>}
          {safe&&<span>Guides are approximate and never exported.</span>}
        </div>
      </main>
    </div>
  </dialog>
}
