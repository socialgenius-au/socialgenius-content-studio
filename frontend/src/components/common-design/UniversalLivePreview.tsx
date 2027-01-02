import {useBrandTokens} from '../../lib/carousel/brandContext'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Heart, Maximize, MessageCircle, Minimize, Monitor, Pause, Play, Repeat2, RotateCcw, Send, Share2, Smartphone, ThumbsUp, X } from 'lucide-react'
import type { BrandKit } from '../../lib/carousel/brandKit'
import type { CarouselServer } from '../../lib/carousel/serverStore'
import type { PostDocument } from '../../lib/postDocument'
import { withMediaToken } from '../../api/mediaAccess'
import { previewFormat, fitPlatformDocument } from '../../pages/post-creator-v2/platformPreview'
import SlideView from '../../pages/carousel-creator/components/SlideView'
import './UniversalLivePreview.css'
import HoverToolRail from '../../pages/post-creator-v2/components/HoverToolRail'
import {previewPosition,previewProfileUrl} from './previewDocument'
import { PLATFORMS, previewPlatformFor, previewPlacements, matchingPreviewPlacement, incompatibility, safeZones, type MediaKind } from './previewPlatforms'
import {previewScale,previewBox,previewPresentation,previewArtworkHeight} from './previewLayout'
import { Camera, PlaySquare, Music2, Ghost, AtSign, MapPin, MessageSquare, Volume2, VolumeX, Eye, Shield, LayoutGrid, Image as ImageIcon, List, MousePointer2, Timer, Clapperboard } from 'lucide-react'

type Platform = string
type Device = 'mobile' | 'desktop'
type Message = NonNullable<PostDocument['context']['message']>
type Brief = { topic?: { platform?: string; socialCaption?: string; hashtags?: string[] }; strategy?: { brand?: string }; brandKit?: BrandKit | null }
const durationMin = 1, durationMax = 30
const clampDuration = (value: number) => Math.max(durationMin, Math.min(durationMax, Math.round(value * 2) / 2))

function displayMessage(msg?: Message) {
  return [msg?.socialCaption?.trim(), msg?.hashtags?.filter(Boolean).join(' ')].filter(Boolean).join('\n\n')
}

export type VideoAdaptationTarget = {platformKey:string;formatKey?:string;width:number;height:number;safe:{top:number;right:number;bottom:number;left:number}}
export type VideoPreviewTransport = {
  host:HTMLElement; width:number; height:number; renderWidth:number; renderHeight:number;
  time:number; duration:number; playing:boolean; setPlaying:(playing:boolean)=>void;
  seek:(time:number)=>void; muted:boolean; setMuted:(muted:boolean)=>void;
  volume:number; setVolume:(volume:number)=>void; speed:number; setSpeed:(speed:number)=>void;
  loop:boolean; setLoop:(loop:boolean)=>void; available:boolean;
  adaptation?:VideoAdaptationTarget|null; setAdaptation?:(target:VideoAdaptationTarget|null)=>void;
  renderAdaptation?:()=>void; cancelAdaptationRender?:()=>void; rendering?:boolean; renderStatus?:string;
  platformKey?:string; formatKey?:string; brandName?:string; profileUrl?:string; caption?:string; username?:string;
}
type Props = {doc?:PostDocument; kit?:BrandKit|null; server?:CarouselServer; video?:VideoPreviewTransport; initialPage?:number; initialPageId?:string; onClose:()=>void}
function VideoSurface({video,crop}:{video:VideoPreviewTransport;crop:boolean}) {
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
    const size=()=>setScale(previewScale(video.renderWidth,video.renderHeight,el.clientWidth,el.clientHeight,crop))
    const Observer=el.ownerDocument.defaultView?.ResizeObserver
    const observer=Observer?new Observer(size):null
    observer?.observe(el);size()
    return ()=>observer?.disconnect()
  },[video.renderWidth,video.renderHeight,crop])
  return <div className="sg-live-video-mount" ref={mount} style={{width:video.renderWidth,height:video.renderHeight,transform:`translate(-50%,-50%) scale(${scale})`}}/>
}
const fmtTime=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const icons:Record<string,typeof Camera>={Instagram:Camera,Youtube:PlaySquare,Music2,Ghost,AtSign,MapPin,MessageSquare,MessageCircle,X}
export default function LivePreview({doc,kit,server,video,initialPage=0,initialPageId,onClose}:Props) {
  const brief = doc?.context.workflow?.approvedBrief as Brief | undefined
  const sourcePlatform=doc?.format.platformKey??video?.platformKey
  const initial=previewPlatformFor(sourcePlatform,brief?.topic?.platform)
  const kind:MediaKind=video?'video':(doc?.pages.length??0)>1?'carousel':'image'
  const [platformOverride,setPlatform]=useState<Platform>()
  const def=PLATFORMS.find(p=>p.name===platformOverride)??initial
  const platform=def.name
  const width=doc?.format.width??video?.width??1080, height=doc?.format.height??video?.height??1920
  const formatKey=doc?.format.formatKey??video?.formatKey
  const [placementId,setPlacementId]=useState('')
  const placements=useMemo(()=>previewPlacements(def,kind),[def,kind])
  const placement=placements.find(p=>p.id===placementId)??matchingPreviewPlacement(def,kind,{platformKey:sourcePlatform,formatKey,width,height},placements)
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
  const [cropKey,setCropKey]=useState<string|null>(null)
  const currentCropKey=[sourcePlatform,formatKey,width,height,platform,placement.id,view].join(':')
  const whole=cropKey!==currentCropKey
  const setWhole=(value:boolean)=>setCropKey(value?null:currentCropKey)
  const [tikFit,setTikFit]=useState<'fit'|'fill'|'adapt'>('fit')
  const tokens=useBrandTokens()
  const [full, setFull] = useState(false)
  const [clock, setClock] = useState(0)
  const [legacyMessage, setLegacyMessage] = useState<Message>()
  const [captionLoading, setCaptionLoading] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const viewportRef=useRef<HTMLDivElement>(null)
  const deviceRef=useRef<HTMLDivElement>(null)
  const artworkRef=useRef<HTMLDivElement>(null)
  const [artworkBox,setArtworkBox]=useState<{width:number;height:number}>()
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
  const unsupported=incompatibility(placement,kind,length,width,height,video?.duration)
  const clean=view==='clean'||!!unsupported
  const sourceRatio=width/height
  const targetRatio=view==='grid' ? (platform==='YouTube'?16/9:platform==='Pinterest'?2/3:3/4) : placement.width/placement.height
  const tikPhoto=platform==='TikTok'&&!video&&kind==='carousel'&&!clean&&view!=='grid'
  const adapted=useMemo(()=>tikPhoto&&tikFit==='adapt'&&doc?fitPlatformDocument(doc,previewFormat('TikTok'),tokens):null,[tikPhoto,tikFit,doc,tokens])
  const renderDoc=adapted??doc
  const renderRatio=adapted?adapted.format.width/adapted.format.height:sourceRatio
  const presentation=previewPresentation(sourceRatio,targetRatio,tikPhoto?tikFit!=='fill':whole,clean,tikPhoto||view==='grid')
  const cropped=presentation.crop&&(!tikPhoto||tikFit==='fill')
  const ratio=presentation.ratio
  const originalShown=clean||(tikPhoto?tikFit==='fit':whole)
  const dimensionsLabel=originalShown?`${width} × ${height}`:view==='grid'?'Profile grid aperture':`${placement.width} × ${placement.height}`
  const zones=safeZones(placement,view==='grid')
  const adaptedVideo=!!video?.adaptation
  const requestAdaptation=()=>{if(video?.setAdaptation){video.setAdaptation({platformKey:def.key,formatKey:placement.nativeFormatKey,width:placement.width,height:placement.height,safe:safeZones(placement,false)});setWhole(true)}}
  const Icon=icons[def.icon]
  const profileUrl=video?.profileUrl||previewProfileUrl(doc,active,profileKit)
  const mediaBox=previewBox(renderRatio,1,ratio,1,cropped)
  const slideSize = {position:'absolute' as const,left:'50%',top:'50%',transform:'translate(-50%, -50%)',width:mediaBox.width/ratio*100+'%',height:mediaBox.height*100+'%'}

  // Observe the actual available panel and platform chrome, not the window alone.
  // The device keeps its responsive width; only the artwork box is fitted, so
  // caption wrapping cannot oscillate as artwork size changes.
  useLayoutEffect(()=>{
    const viewport=viewportRef.current,deviceEl=deviceRef.current,art=artworkRef.current
    if(!viewport||!deviceEl||!art)return
    const card=art.parentElement
    if(!card)return
    const win=viewport.ownerDocument.defaultView
    const measure=()=>{
      const grid=view==='grid'&&!clean
      const cardStyle=win?.getComputedStyle(card)
      const padding=(Number.parseFloat(cardStyle?.paddingLeft??'0')||0)+(Number.parseFloat(cardStyle?.paddingRight??'0')||0)
      const gap=Number.parseFloat(cardStyle?.columnGap??'0')||0
      const maxWidth=Math.max(1,grid?(card.clientWidth-padding-2*gap)/3:card.clientWidth-padding)
      const deviceHeight=deviceEl.getBoundingClientRect().height
      // Grid placeholders are contextual tiles, not part of the active artwork.
      // They may scroll, but the selected tile is fitted to the available viewport.
      const verticalBox=(el:HTMLElement)=>{
        const style=win?.getComputedStyle(el)
        return ['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'].reduce((sum,k)=>sum+(Number.parseFloat(style?.[k as 'paddingTop']??'0')||0),0)
      }
      const gridChrome=Array.from(deviceEl.querySelectorAll<HTMLElement>('.sg-live-platform,.sg-live-profile,.sg-live-indicators,.sg-live-slide-nav'))
        .reduce((sum,el)=>sum+el.getBoundingClientRect().height,verticalBox(deviceEl)+verticalBox(card)+2*gap)
      const chrome=grid?gridChrome:Math.max(0,deviceHeight-art.getBoundingClientRect().height)
      const maxHeight=previewArtworkHeight(viewport.clientHeight,chrome,grid)
      const next=previewBox(ratio,1,maxWidth,maxHeight)
      setArtworkBox(previous=>previous&&Math.abs(previous.width-next.width)<.1&&Math.abs(previous.height-next.height)<.1?previous:next)
    }
    const Observer=win?.ResizeObserver
    const observer=Observer?new Observer(measure):null
    observer?.observe(viewport);observer?.observe(deviceEl);observer?.observe(card)
    win?.addEventListener('resize',measure)
    measure()
    return ()=>{observer?.disconnect();win?.removeEventListener('resize',measure)}
  },[ratio,view,clean,device,placement.id,platform,length,active?.id,full])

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
        <h2>Live Preview</h2>
        <label className="sg-live-placement"><span>Placement</span><select aria-label="Preview placement" value={placement.id} onChange={e=>{video?.setAdaptation?.(null);setPlacementId(e.target.value);setWhole(true);setTikFit('fit')}}>
          {placements.map(p=><option key={p.id} value={p.id}>{p.label} · {p.width} × {p.height} · {p.kind==='carousel'?'multiple images':p.kind==='image'?'image':'video'}</option>)}
        </select></label>
        <span className="sg-live-preview-only">Preview only</span>
      </header>
      <div className="sg-live-workbench">
      <HoverToolRail className="sg-live-rail sg-live-platform-rail" label="Preview platform" side="right">
        {PLATFORMS.map(p => {const Symbol=icons[p.icon];return <button key={p.key} type="button" aria-label={p.name} aria-pressed={platform === p.name} onClick={()=>{video?.setAdaptation?.(null);setPlatform(p.name);setPlacementId('');setWhole(true);setTikFit('fit');if(view==='grid'&&!p.grid)setView('audience')}}>{Symbol?<Symbol size={20}/>:<b data-tool-hover-icon>{p.icon==='Facebook'?'f':p.icon==='Linkedin'?'in':p.icon}</b>}</button>})}
      </HoverToolRail>
      <div className="sg-live-centre">
      {video?.setAdaptation&&placement.kind==='video'&&<div className="sg-live-controls"><button type="button" onClick={requestAdaptation}>Preview temporary platform adaptation</button>{adaptedVideo&&<><button type="button" onClick={()=>video.setAdaptation?.(null)}>Restore original</button><span>Temporary composition · master unchanged</span>{video.renderAdaptation&&<button type="button" disabled={video.rendering} onClick={video.renderAdaptation}>Export adapted MP4</button>}{video.rendering&&video.cancelAdaptationRender&&<button type="button" onClick={video.cancelAdaptationRender}>Cancel render</button>}{video.renderStatus&&<span role="status">{video.renderStatus}</span>}</>}</div>}
      {video ? <div className="sg-live-controls sg-live-playback" aria-label="Video playback settings">
        <label className="sg-live-duration">{fmtTime(video.time)} / {fmtTime(video.duration)} <input type="range" aria-label="Timeline scrubbing" min={0} max={Math.max(.01,video.duration)} step={.01} value={video.time} disabled={!video.available} onChange={e=>video.seek(+e.target.value)}/></label>
        <label className="sg-live-duration">Volume <input type="range" aria-label="Preview volume" min={0} max={1} step={.01} value={video.volume} onChange={e=>video.setVolume(+e.target.value)}/></label>
        <label>Speed <select aria-label="Playback speed" value={video.speed} onChange={e=>video.setSpeed(+e.target.value)}>{[.25,.5,1,1.5,2].map(r=><option key={r} value={r}>{r}×</option>)}</select></label>
        <label className="sg-live-loop"><input type="checkbox" checked={video.loop} onChange={e=>video.setLoop(e.target.checked)}/> Loop</label>
      </div> : length>1 && mode==='auto' && <div className="sg-live-controls sg-live-playback" aria-label="Carousel playback settings">
        <label className="sg-live-duration">Seconds per slide
          <input type="range" aria-label="Slide duration slider" min={durationMin} max={durationMax} step={.5} value={duration} onChange={e=>setSeconds(+e.target.value)}/>
          <input type="number" aria-label="Seconds per slide" min={durationMin} max={durationMax} step={.5} value={durationInput} onChange={e=>{setDurationInput(e.target.value);const n=Number(e.target.value);if(e.target.value && n>=durationMin && n<=durationMax)setDuration(clampDuration(n))}} onBlur={()=>setSeconds(durationInput.trim()?Number(durationInput):duration)} onKeyDown={e=>{if(e.key==='Enter')setSeconds(durationInput.trim()?Number(durationInput):duration)}}/>
        </label><label className="sg-live-loop"><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Loop</label>
      </div>}
      <main className="sg-live-stage">
        {(unsupported||tikPhoto||placement.note||cropped)&&<div className="sg-live-notices">
        {unsupported&&<div className="sg-live-warning" role="status">{unsupported} Showing original artwork instead.</div>}
        {tikPhoto&&<div className="sg-live-segment" role="group" aria-label="TikTok photo sizing">{(['fit','fill','adapt'] as const).map(m=><button key={m} type="button" aria-pressed={tikFit===m} onClick={()=>setTikFit(m)}>{m==='fit'?'Fit':m==='fill'?'Fill':'Intelligent Adaptation'}</button>)}</div>}
        {tikPhoto&&tikFit==='fill'&&cropped&&<div className="sg-live-warning" role="status">Fill crops the original artwork horizontally. Headlines and logos may be cut off.</div>}
        {tikPhoto&&tikFit==='adapt'&&<div className="sg-live-warning">Proposed editable 9:16 layout · read-only preview. Use the editor's platform adaptation controls to approve layout changes.</div>}
        {placement.note&&!unsupported&&<div className="sg-live-warning">{placement.note}</div>}
        {!tikPhoto&&cropped&&<div className="sg-live-warning" role="status">Placement simulation · center crop. The original design is unchanged.</div>}
        </div>}
        <div className="sg-live-viewport" ref={viewportRef}>
        <div ref={deviceRef} className={`sg-live-device ${clean?'sg-live-clean':''}`} data-device={device} data-platform={platform.toLowerCase()} data-view={view} style={{'--platform-accent':def.color} as React.CSSProperties}>
          {!clean&&<div className="sg-live-platform"><span>{Icon&&<Icon size={18}/>} {platform}</span><span>{view==='grid'?'Profile grid simulation':view==='feed'?'Feed preview':placement.label}</span></div>}
          {!clean&&view==='feed'&&<div className="sg-live-feed-context">Feed · surrounding posts not available</div>}
          <article className="sg-live-card" aria-label={platform+' feed preview'}>
            {!clean&&<div className="sg-live-profile">
              {profileUrl ? <img src={withMediaToken(profileUrl)} alt={(brandName || 'Brand')+' profile picture'}/> : <span aria-label="No profile picture saved" className="sg-live-avatar">{brandName?.slice(0,1).toUpperCase() || '–'}</span>}
              <div><strong>{brandName || 'No brand selected'}</strong><small>{video?.username||'Username not saved'} · {placement.label}</small></div>
            </div>}
            {!clean&&view!=='grid'&&platform!=='Instagram'&&(!placement.vertical||view==='feed')&&caption}
            <div ref={artworkRef} className="sg-live-artwork" data-testid="live-preview-artwork" data-slide-id={active?.id} style={{aspectRatio:String(ratio),...(artworkBox?{width:artworkBox.width}:{}),...(tikPhoto?{background:'var(--sg-feed-video-black)'}:{})}}
              onTouchStart={e=>{const t=e.touches[0];swipe.current=t?{x:t.clientX,y:t.clientY}:null}}
              onTouchEnd={e=>{const a=swipe.current,t=e.changedTouches[0];swipe.current=null;if(!video&&a&&t){const x=t.clientX-a.x,y=t.clientY-a.y;if(Math.abs(x)>45&&Math.abs(x)>Math.abs(y)*1.25)jump(activeIndex+(x<0?1:-1))}}}
              onTouchCancel={()=>{swipe.current=null}}>
              {video ? <><VideoSurface video={video} crop={cropped}/>{!video.available&&<div className="sg-live-no-media">No playable media on the current timeline.</div>}</> : renderDoc&&active&&<SlideView key={active.id} doc={renderDoc} pageId={active.id} style={slideSize} testId="live-preview-slide"/>}
              {safe&&!clean&&<div className="sg-live-safe" aria-label="Approximate safe zone" style={{inset:`${zones.top}% ${zones.right}% ${zones.bottom}% ${zones.left}%`}}><span>Approximate safe zone</span></div>}
              {!clean&&placement.vertical&&view==='audience'&&(tikPhoto?tikFit!=='fit':!whole)&&<div className="sg-live-vertical-actions" aria-hidden="true"><Heart/><MessageCircle/><Share2/></div>}
              {cover&&video&&<span className="sg-live-count">First-frame cover preview</span>}
            </div>
            {length>1&&<div className="sg-live-slide-nav" role="group" aria-label="Slide navigation"><button className="sg-live-arrow sg-live-prev" type="button" aria-label="Previous slide" disabled={activeIndex===0} onClick={()=>jump(activeIndex-1)}><ChevronLeft size={21}/></button>
              <button className="sg-live-arrow sg-live-next" type="button" aria-label="Next slide" disabled={activeIndex===length-1} onClick={()=>jump(activeIndex+1)}><ChevronRight size={21}/></button>
              <span className="sg-live-count" aria-live="polite" data-testid="live-preview-slide-counter">{activeIndex+1} / {length}</span></div>}
            {length>1&&<div className="sg-live-indicators" role="group" aria-label="Slide indicators">{doc?.pages.map((page,i)=><button key={page.id} type="button" aria-label={`Go to slide ${i+1}`} aria-current={i===activeIndex?'true':undefined} onClick={()=>jump(i)}><span/></button>)}</div>}
            {!clean&&view!=='grid'&&<><div className="sg-live-engagement" aria-label="Illustrative engagement controls">{actions}</div>
            {(platform==='Instagram'||(placement.vertical&&view==='audience'))&&caption}</>}
            {!clean&&view==='grid'&&<div className="sg-live-grid-placeholders" aria-label="Other profile tiles not available"><span/><span/><span/><span/><span/><span/></div>}
          </article>
        </div>
        </div>
        <div className="sg-live-format"><span>{tikPhoto&&tikFit==='adapt'?'Proposed 9:16 composition':originalShown?'Fit · complete original artwork':'Simulated placement'} · {dimensionsLabel} {cropped?'· Center crop':''}</span>
          {!tikPhoto&&!clean&&(Math.abs(sourceRatio-targetRatio)>.001||placement.vertical)&&<label><input type="checkbox" checked={whole} onChange={e=>setWhole(e.target.checked)}/> Show whole {video?'video':'slide'} (uncheck for placement simulation)</label>}
          {safe&&<span>Guides are approximate and never exported.</span>}
        </div>
      </main>
      </div>
      <HoverToolRail className="sg-live-rail sg-live-view-rail" label="Preview viewing controls" side="left">
        <button type="button" ref={closeRef} aria-label="Close Live Preview" onClick={onClose}><X size={21}/></button>
        <button type="button" aria-label={full?'Exit full screen':'Full screen'} onClick={()=>void switchFull()} aria-pressed={full}>{full?<Minimize size={20}/>:<Maximize size={20}/>}</button>
        <div className="sg-live-rail-divider" aria-hidden="true"/>
        <button type="button" aria-label="Mobile" aria-pressed={device==='mobile'} onClick={()=>setDevice('mobile')}><Smartphone size={20}/></button>
        <button type="button" aria-label="Desktop" aria-pressed={device==='desktop'} onClick={()=>setDevice('desktop')}><Monitor size={20}/></button>
        <div className="sg-live-rail-divider" aria-hidden="true"/>
        <button type="button" aria-label="Audience" aria-pressed={view==='audience'} onClick={()=>setView('audience')}><Eye size={20}/></button>
        <button type="button" aria-label="Feed" aria-pressed={view==='feed'} onClick={()=>setView('feed')}><List size={20}/></button>
        <button type="button" aria-label="Clean artwork" aria-pressed={view==='clean'} onClick={()=>setView('clean')}><ImageIcon size={20}/></button>
        <button type="button" aria-label="Profile grid" disabled={!def.grid} aria-pressed={view==='grid'} onClick={()=>setView('grid')}><LayoutGrid size={20}/></button>
        <button type="button" aria-label="Safe zone" aria-pressed={safe} onClick={()=>setSafe(v=>!v)}><Shield size={20}/></button>
        {(video||length>1)&&<div className="sg-live-rail-divider" aria-hidden="true"/>}
        {video?<><button type="button" disabled={!video.available} aria-label={video.playing?'Pause':'Play'} onClick={()=>{setCover(false);video.setPlaying(!video.playing)}}>{video.playing?<Pause size={20}/>:<Play size={20}/>}</button>
          <button type="button" aria-label="Restart" onClick={()=>video.seek(0)} disabled={!video.available}><RotateCcw size={20}/></button>
          <button type="button" aria-label={video.muted?'Unmute':'Mute'} onClick={()=>video.setMuted(!video.muted)}>{video.muted?<VolumeX size={20}/>:<Volume2 size={20}/>}</button>
          <button type="button" aria-label="Cover / thumbnail" aria-pressed={cover} disabled={!video.available} onClick={()=>{if(!cover){video.setPlaying(false);video.seek(0)}setCover(!cover)}}><Clapperboard size={20}/></button>
        </>:length>1&&<><button type="button" aria-label="Manual" aria-pressed={mode==='manual'} onClick={()=>{setMode('manual');setPlaying(false)}}><MousePointer2 size={20}/></button>
          <button type="button" aria-label="Auto" aria-pressed={mode==='auto'} onClick={start}><Timer size={20}/></button>
          {mode==='auto'&&<button type="button" aria-label={playing?'Pause':'Play'} onClick={()=>playing?setPlaying(false):start()}>{playing?<Pause size={20}/>:<Play size={20}/>}</button>}
          <button type="button" aria-label="Restart" onClick={()=>jump(0)}><RotateCcw size={20}/></button>
        </>}
      </HoverToolRail>
      </div>
    </div>
  </dialog>
}
