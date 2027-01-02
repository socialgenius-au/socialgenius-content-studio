import {POSITIONING_RULE} from '../../lib/creative/masterPositioning'
import type {DocumentFormat} from '../../lib/postDocument'
import type {ReelMetadata} from './reelMaster'
import type {ReelPlan,ReelPlanScene} from './reelProduction'
import {platformSafeArea} from '../post-creator-v2/platformPreview'
import {buildZip,type ZipEntry} from '../../lib/carousel/zip'
import {publicBrandSummary} from '../../lib/creative/externalCreative'

export type ExternalVideoProvider='meta'|'gemini'
export type LogoTreatment='editable'|'integrated'
export type LogoPosition='top-left'|'top-centre'|'lower-left'|'lower-centre'
export type ReelAudioMode='silent'|'ambient'|'dialogue'
export type ReelDirectorSettings={logoTreatment:LogoTreatment;logoPosition:LogoPosition;audioMode:ReelAudioMode;logoId?:string}
export type ReelReference={key:string;id:number;label:string;kind:'logo'|'asset'}
const clean=(v:unknown,max=5000)=>typeof v==='string'?v.trim().slice(0,max):''
const pick=(v:unknown,choices:string[],fallback:string)=>typeof v==='string'&&choices.includes(v)?v:fallback
export function directorSettings(plan:ReelPlan,meta:ReelMetadata):ReelDirectorSettings {
 const d=plan.director
 const logos=meta.brandMode==='freedom'?[]:meta.brand?.kit.logos??[]
 const selected=logos.find(l=>l.id===d?.logoId)??logos.find(l=>/primary/i.test(l.label))??logos[0]
 return {logoTreatment:logos.length?pick(d?.logoTreatment,['editable','integrated'],'editable') as LogoTreatment:'editable',
  logoPosition:pick(d?.logoPosition,['top-left','top-centre','lower-left','lower-centre'],'lower-left') as LogoPosition,
  audioMode:pick(d?.audioMode,['silent','ambient','dialogue'],'silent') as ReelAudioMode,logoId:selected?.id}
}
export function reelReferences(meta:ReelMetadata):ReelReference[] {
 if(meta.brandMode==='freedom'||!meta.brand)return []
 const kit=meta.brand.kit
 const seen=new Set<string>()
 return [...(kit.logos??[]).map(l=>({key:'logo:'+l.id,id:l.asset_id,label:l.label,kind:'logo' as const})),...(kit.assets??[]).map(a=>({key:'asset:'+a.id,id:a.asset_id,label:a.label,kind:'asset' as const}))].filter(r=>{
  if(!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.key))return false
  seen.add(r.key);return true
 })
}
/** Never exposes media URL, access token, owner ID or internal source object in an external prompt. */
export function reelBrandDirection(meta:ReelMetadata) {
 if(meta.brandMode==='freedom'||!meta.brand)return {mode:'Creative Freedom',guidance:'Do not inherit Brand Kit styling or attach its assets.'}
 // Reuse the now-shared SG-META-01 public brand summary, not a second Brand Kit extractor.
 return {mode:meta.brandMode==='respect'?'Brand Respect':'Brand Inspired',
  summary:clean(publicBrandSummary({id:meta.brand.id,name:meta.brand.name,kit:meta.brand.kit}),18000),
  guidance:meta.brandMode==='respect'?'Use the supplied identity, palette and visual rules consistently; do not fabricate brand details.':'Treat the palette and imagery as inspiration; retain the supplied identity and facts.'}
}
const briefKeys=['topic','purpose','objective','audience','message','cta','visual','voice','creativeDNA','emotion','awareness','style','platform','duration','masterPositioning','positioningRule'] as const
export function reelBriefForTransfer(meta:ReelMetadata) {
 return Object.fromEntries(briefKeys.flatMap(k=>{const v=meta.brief[k];return typeof v==='number'&&Number.isFinite(v)?[[k,String(v)]]:clean(v,k==='masterPositioning'?12000:5000)?[[k,clean(v,k==='masterPositioning'?12000:5000)]]:[]}))
}
/** Usable offline cinematic directions; they propose techniques, never factual content. */
export function cinematicDefaults(scene:ReelPlanScene,plan:ReelPlan,meta:ReelMetadata) {
 const purpose=clean(meta.brief.purpose)
 const screen=purpose==='Screen-recorded tutorial'
 const talking=/Talking head|Customer education/.test(purpose)&&/presenter|talking head|person/i.test([scene.visual,scene.shot,scene.presenter].join(' '))
 const technical=/Industrial|Manufacturing|Documentary|Teaching|Training/.test(plan.style)
 const opening=scene.role==='hook',closing=scene.role==='action'
 return {
  camera:screen?'Stable screen capture; use the actual application only, no fabricated UI.':talking?'Steady eye-level medium close-up; preserve natural eye-line.':opening?'Controlled slow push-in or locked establishing shot.':closing?'Stable hero framing; settle camera before the last frame.':'Measured tracking or detail close-up; avoid abrupt acceleration.',
  lighting:screen?'Use legible actual screen content; avoid artificial reflections.':technical?'Natural, controlled task lighting with accurate colours and visible detail.':'Soft directional key, controlled fill and subtle separation from the background.',
  composition:screen?'Keep the relevant actual interface inside the safe area.':talking?'Leave headroom and unobstructed space around the face.':opening?'One clear focal subject; uncluttered establishing composition.':closing?'Hold a readable focal subject; reserve calm negative space for the CTA.':'Show the relevant detail with a clear foreground/background hierarchy.',
  continuity:'Keep the same specified subjects, product geometry, wardrobe, scale, palette and visual identity between scenes; use the supplied references, not invented branded products.',
  sound:screen?'Use quiet ambience or separately recorded narration.':'Use only requested ambient sound or approved narration; no copyrighted music, invented dialogue or unsolicited effects.',
 }
}
export function resolvedCinematicScene(scene:ReelPlanScene,plan:ReelPlan,meta:ReelMetadata) {
 const defaults=cinematicDefaults(scene,plan,meta)
 return Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,clean(scene[k as keyof typeof defaults],2000)||v])) as ReturnType<typeof cinematicDefaults>
}
export function enhanceDirectorScene(scene:ReelPlanScene,plan:ReelPlan,meta:ReelMetadata):ReelPlanScene {
 if(scene.approved)return scene
 const directions=resolvedCinematicScene(scene,plan,meta)
 return {...scene,...directions}
}
export function reelTiming(plan:ReelPlan) {
 if(!plan.scenes.length||plan.scenes.length>60)throw Error('Create between 1 and 60 scenes.')
 let cursor=0
 const scenes=plan.scenes.map((scene,index)=>{
  if(!Number.isFinite(scene.seconds)||scene.seconds<1||scene.seconds>60)throw Error('Every scene needs a duration between 1 and 60 seconds.')
  const start=cursor;cursor=Math.round((cursor+scene.seconds)*1000)/1000
  return {scene,index,start,end:cursor,seconds:Math.round(scene.seconds*1000)/1000}
 })
 if(cursor>180)throw Error('Keep the storyboard within 180 seconds.')
 return {scenes,total:cursor}
}
function safeLabel(ref:ReelReference){return clean(ref.label,100)|| (ref.kind==='logo'?'Brand logo':'Brand reference')}
const line=(key:string,value:unknown)=>clean(value)?key+': '+clean(value):''
export function buildReelPrompt(opts:{plan:ReelPlan;meta:ReelMetadata;format:DocumentFormat;provider:ExternalVideoProvider;sceneId?:string;references?:ReelReference[]}) {
 const {plan,meta,format,provider,sceneId}=opts,settings=directorSettings(plan,meta),timing=reelTiming(plan)
 const allowed=reelReferences(meta)
 const selected=allowed.filter(r=>opts.references?.some(v=>v.key===r.key&&v.id===r.id)).slice(0,6)
 const exactLogo=selected.find(r=>r.kind==='logo'&&r.key==='logo:'+settings.logoId)
 const chosen=sceneId?timing.scenes.filter(s=>s.scene.id===sceneId):timing.scenes
 if(!chosen.length)throw Error('Choose a scene still in this storyboard.')
 const origin=chosen[0].start,seconds=sceneId?chosen[0].seconds:timing.total
 const brand=reelBrandDirection(meta)
 const brief=reelBriefForTransfer(meta)
 const integrated=settings.logoTreatment==='integrated'&&!!exactLogo
 const title=clean(brief.topic)||'Untitled Reel'
 const sections=[
  provider==='meta'?'META VIDEO GENERATION — paste this cinematic brief into the available Meta video generator.':'GEMINI VIDEO GENERATION — paste this timecoded brief into the available Gemini video generator.',
  'Create original commercial-quality video FOOTAGE for the following Reel. '+(sceneId?'Generate only the selected scene as a separate clip; maintain continuity with the described master.':'Generate the full sequence as one clip if the selected model supports its duration; otherwise generate each scene separately using the scene prompts.'),
  'Topic: '+title+'\nTarget: '+seconds+' seconds; master '+timing.total+' seconds; '+format.width+' × '+format.height+' ('+format.ratio+'). Platform: '+(plan.platform||brief.platform||'selected social platform')+'. Keep essential subjects inside safe areas. If exact duration or aspect is unavailable, choose the closest supported option and trim or reframe in Content Studio.',
  'CREATIVE BRIEF\n'+[line('Purpose',brief.purpose),line('Objective',plan.objective||brief.objective),line('Audience',plan.audience||brief.audience),line('Awareness',plan.awareness||brief.awareness),line('Message',plan.message||brief.message),line('Desired response',plan.action||brief.cta),line('Emotion',plan.emotion||brief.emotion),line('Tone',brief.voice),line('Creative DNA',brief.creativeDNA),line('Visual direction',plan.visual||brief.visual),line('Production style',plan.style)].filter(Boolean).join('\n'),
  POSITIONING_RULE,brief.masterPositioning?'APPROVED MASTER POSITIONING\n'+brief.masterPositioning:'',
  'BRAND DIRECTION (identity context only; follow the branding and editability instructions below for whether to render any marks)\n'+JSON.stringify(brand,null,2),
  'REFERENCE FILES\n'+(selected.length?selected.map((r,i)=>(i+1)+'. '+safeLabel(r)+' ('+r.kind+') — attach the matching downloaded file manually.').join('\n'):'No reference attachment selected. Use the supplied descriptions only; do not invent a specific logo or branded product.'),
  'BRANDING AND EDITABILITY\n'+(integrated?'Use ONLY the attached exact logo "'+safeLabel(exactLogo!)+'" if visually suitable: naturally integrate it as a real printed or embossed surface with correct perspective, material, lighting and unchanged brand proportions/colours. Do not redraw, invent, stretch or add a second logo. If the exact mark cannot be reproduced reliably, leave it absent and add the real logo later in Content Studio. Any generated mark becomes part of the footage, not an editable layer. No baked captions, headlines or CTA. Preserve required provider provenance marks.':'Generate clean footage with no embedded logo, typography, captions, CTA, watermarks requested by us, or unrelated marks. Reserve calm, contrast-friendly negative space '+(settings.logoId?'for the real editable brand logo at '+settings.logoPosition+' and for editable graphic overlays':'for editable graphics')+'; keep the subject unobstructed. Provider-required provenance marks must be retained.') ,
  'AUDIO\n'+(settings.audioMode==='dialogue'?'If supported, use only the reviewed spoken lines exactly as supplied for each scene; otherwise return clean footage and use those lines for separate voiceover. No invented dialogue or music.':settings.audioMode==='ambient'?'If supported, add restrained natural ambience consistent with the scene; no speech or music.':'Return silent footage (or mute the generated audio in Content Studio). No spoken lines, music or artificial sound effects.'),
  'TIMED SHOT DIRECTION\n'+chosen.map(({scene,index,start,end})=>{
   const direction=resolvedCinematicScene(scene,plan,meta)
   return [`Scene ${index+1} · ${scene.role} · ${Math.round((start-origin)*1000)/1000}–${Math.round((end-origin)*1000)/1000}s`,line('On-screen concept (editor adds text separately)',scene.heading),line(settings.audioMode==='dialogue'?'Reviewed narration':'Production intention; narration added separately',scene.script),line('Visual',scene.visual||plan.visual),line('Purpose of shot',scene.objective),line('Shot',scene.shot),line('Framing',scene.framing),line('Presenter',scene.presenter),line('B-roll',scene.broll),line('Camera',direction.camera),line('Lighting',direction.lighting),line('Composition',direction.composition),line('Continuity',direction.continuity),line('Audio direction',settings.audioMode==='silent'?'No generated audio':direction.sound),line('Editor graphics (do not bake in)',scene.graphic),line('Motion',scene.motion),line('Transition',scene.transition)].filter(Boolean).join('\n')
  }).join('\n\n'),
  'QUALITY CONTROL\nDo not invent claims, testimonials, people, software interfaces, certifications, prices or statistics. Keep subject geometry, lighting, exposure, skin tones and colour consistent; avoid flicker, warped products, extra limbs, unreadable labels, sudden cuts, distracting backgrounds and fake text. Use only owned or authorised references. Preserve required provider provenance; review the downloaded result and its commercial-use permissions before import.'
 ]
 if(meta.pathway==='reference')sections.push('Reference-led master: follow the reviewed original client brief and timing only. Do not reproduce the original reference footage, wording, logos or audio.')
 return sections.join('\n\n')
}
export function reelFieldContext(plan:ReelPlan,meta:ReelMetadata,scene:ReelPlanScene,format:DocumentFormat){
 return {brandKitId:meta.brand?.id,positioningRule:POSITIONING_RULE,brief:reelBriefForTransfer(meta),brand:reelBrandDirection(meta),plan:{style:plan.style,objective:plan.objective,audience:plan.audience,message:plan.message,action:plan.action,visual:plan.visual,platform:plan.platform},format:{ratio:format.ratio},storyboard:plan.scenes.map(s=>({role:s.role,seconds:s.seconds,heading:clean(s.heading,160),script:clean(s.script,300),visual:clean(s.visual,300),protected:!!s.approved})),scene:{role:scene.role,seconds:scene.seconds,heading:scene.heading,script:scene.script,visual:scene.visual,shot:scene.shot,...resolvedCinematicScene(scene,plan,meta)},instruction:'Suggest only the requested field. Preserve supplied facts and scene timing. Do not include unrelated branding, sensitive details, invented claims or music.'}
}
export function nativeLogoBox(format:DocumentFormat,position:LogoPosition,platform?:string) {
 const tiktok=platform?.toLowerCase().includes('tiktok')&&format.ratio==='9:16'
 const safe=platformSafeArea(tiktok?{...format,platformKey:'tiktok',formatKey:'vertical'}:format)
 const width=Math.min(.20,1-safe.left-safe.right-.04),height=Math.min(.08,1-safe.top-safe.bottom-.04)
 const x=position.endsWith('centre')?(safe.left+1-safe.right-width)/2:safe.left+.02
 const y=position.startsWith('top')?safe.top+.02:1-safe.bottom-height-.02
 return {x,y,width,height}
}
export function referenceImageExtension(bytes:Uint8Array):'png'|'jpg'|'webp'|null {
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((a,i)=>bytes[i]===a))return 'png'
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpg'
 if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'webp'
 return null
}
export const safeReelFile=(text:string)=>text.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,55)||'reel'
export async function buildReelPromptPack(opts:{plan:ReelPlan;meta:ReelMetadata;format:DocumentFormat;references:ReelReference[];download:(id:number)=>Promise<Blob>}) {
 const {plan,meta,format}=opts
 const selected=reelReferences(meta).filter(r=>opts.references.some(v=>v.key===r.key&&v.id===r.id)).slice(0,6)
 const enc=new TextEncoder(),entries:ZipEntry[]=[]
 const add=(name:string,v:string)=>entries.push({name,data:enc.encode(v)})
 const attachments:string[]=[]
 let size=0
 // Fail closed: a selected reference that fails or has the wrong type is never silently omitted.
 for(const [i,r] of selected.entries()){
  const blob=await opts.download(r.id)
  if(!blob.size||blob.size>20*1024*1024||(size+=blob.size)>35*1024*1024)throw Error('Reference images exceed the 20 MB per image / 35 MB total pack limit.')
  const bytes=new Uint8Array(await blob.arrayBuffer()),ext=referenceImageExtension(bytes)
  if(!ext)throw Error('Reference "'+safeLabel(r)+'" is not a PNG, JPEG or WebP image. Choose a supported image.')
  const name='references/'+String(i+1).padStart(2,'0')+'-'+safeReelFile(safeLabel(r))+'.'+ext
  entries.push({name,data:bytes});attachments.push((i+1)+'. '+safeLabel(r)+' — '+name)
 }
 add('START-HERE.txt',[
 'SOCIAL GENIUS — External Reel production pack',
 'Review these prompts and attachment permissions before sharing with a provider. No content is sent automatically. Provider access, duration, aspect, download rights and commercial-use terms vary.',
 'Use either full Reel prompt or the numbered per-scene prompts. Attach only the selected references. Download the generated footage; in Reel Creator choose Upload Media, add the file to the video track, trim to the reviewed timing, adjust audio, review editable branding/captions, Cloud save, Save for review, Approve revision and Export.',
 'Embedded text/logo cannot be independently edited. For integrated logo mode, inspect the mark and remove any duplicate native overlays manually before approving.',
 attachments.length?'Reference attachments:\n'+attachments.join('\n'):'No reference images selected.'
 ].join('\n\n'))
 for(const provider of ['meta','gemini'] as const){
  add(provider+'/full-reel.txt',buildReelPrompt({plan,meta,format,provider,references:selected}))
  for(const [i,s] of plan.scenes.entries())add(provider+'/scene-'+String(i+1).padStart(2,'0')+'.txt',buildReelPrompt({plan,meta,format,provider,sceneId:s.id,references:selected}))
 }
 return buildZip(entries)
}

const storyboardFields=['heading','script','visual','camera','lighting','composition'] as const
type StoryboardField=typeof storyboardFields[number]
export type ReelStoryboardSuggestion={sceneId:string}&Record<StoryboardField,string>
/** One Gemini text attempt may suggest an entire short storyboard. Scene identity, timing and
 * protected fields remain authoritative. Reject partial/malformed/foreign scene responses. */
export function parseReelStoryboardSuggestion(value:unknown,plan:ReelPlan):ReelStoryboardSuggestion[] {
 if(typeof value!=='string'||value.length>4500)throw Error('Invalid storyboard suggestion.')
 const unlocked=plan.scenes.filter(s=>!s.approved)
 if(!unlocked.length||unlocked.length>6)throw Error('Use per-scene assistance for this storyboard.')
 let raw:unknown
 try{raw=JSON.parse(value.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))}catch{throw Error('The provider did not return the requested storyboard structure. Use manual/per-scene suggestions.')}
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).join(',')!=='scenes')throw Error('Invalid storyboard suggestion structure.')
 const entries=(raw as {scenes:unknown}).scenes
 if(!Array.isArray(entries)||entries.length!==unlocked.length)throw Error('A suggestion must address every unprotected scene exactly once.')
 const ids=new Set<string>()
 const parsed=entries.map(entry=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(k=>k!=='sceneId'&&!storyboardFields.includes(k as StoryboardField)))throw Error('Unknown storyboard field.')
  const id=entry.sceneId
  if(typeof id!=='string'||!unlocked.some(s=>s.id===id)||ids.has(id))throw Error('Unrecognised or duplicate scene.')
  ids.add(id)
  const data={sceneId:id} as ReelStoryboardSuggestion
  for(const field of storyboardFields){
   const v=entry[field]
   if(typeof v!=='string'||!v.trim()||v.length>(field==='heading'?160:500))throw Error('Required storyboard field missing or too long.')
   data[field]=v.trim()
  }
  return data
 })
 return unlocked.map(s=>parsed.find(v=>v.sceneId===s.id)!)
}
export function applyReelStoryboardSuggestion(plan:ReelPlan,entries:ReelStoryboardSuggestion[]):ReelPlan {
 // Validate again at the explicit apply boundary. Never touch approved sections or durations.
 const accepted=parseReelStoryboardSuggestion(JSON.stringify({scenes:entries}),plan)
 return {...plan,approved:false,scenes:plan.scenes.map(scene=>{
  const match=accepted.find(v=>v.sceneId===scene.id)
  if(!match||scene.approved)return scene
  const {sceneId,...changes}=match;void sceneId
  return {...scene,...changes,approved:false}
 })}
}
export function reelStoryboardRequest(plan:ReelPlan,meta:ReelMetadata,format:DocumentFormat){
 const unlocked=plan.scenes.filter(s=>!s.approved)
 if(!unlocked.length||unlocked.length>6)throw Error('Select a short storyboard with 1–6 unprotected scenes.')
 const timing=reelTiming(plan)
 return {
  field:'Short Reel production storyboard (JSON)',
  brand_kit_id:meta.brand?.id,
  current:'',
  context:JSON.stringify({brief:reelBriefForTransfer(meta),brand:reelBrandDirection(meta),style:plan.style,objective:plan.objective,audience:plan.audience,message:plan.message,action:plan.action,visual:plan.visual,format:format.ratio,totalSeconds:timing.total,
   allScenes:timing.scenes.map(({scene,index,start,end})=>({sceneId:scene.id,index:index+1,role:scene.role,start,end,seconds:scene.seconds,approved:!!scene.approved,heading:clean(scene.heading,160),script:clean(scene.script,500),visual:clean(scene.visual,500)})),
   editableSceneIds:unlocked.map(s=>s.id),requiredFields:['sceneId',...storyboardFields],outputExample:{scenes:[{sceneId:unlocked[0].id,heading:'Short headline',script:'Short original spoken line, based only on supplied facts',visual:'Relevant visual description',camera:'Camera technique',lighting:'Lighting technique',composition:'Focal layout'}]}}),
  preference:'Each option text MUST be one JSON object {"scenes":[{"sceneId":"exact supplied ID","heading":"...","script":"...","visual":"...","camera":"...","lighting":"...","composition":"..."}]}. Exactly every editableSceneId once; omit protected scenes. No extra keys, unchanged times. concise script appropriate for seconds; no invented facts. Keep each field under 180 characters and each entire option under 3500 characters.',
  max_chars:3500
 }
}
