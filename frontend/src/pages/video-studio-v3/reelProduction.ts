import type { PostDocument } from '../../lib/postDocument'
import { BRAND, makeBrandLogo, readableOn } from '../../lib/carousel/brandKit'
import { makeText, newSlide, touch } from '../../lib/carousel/ops'
import { defaultAnimation } from '../../lib/carousel/animation'
import { reelTokens } from './reelScenes'
import type { ReelMetadata } from './reelMaster'

export type ReelPlanScene={id:string,role:'hook'|'message'|'action',heading:string,script:string,visual:string,seconds:number,objective?:string,shot?:string,framing?:string,presenter?:string,broll?:string,graphic?:string,motion?:string,audio?:string,transition?:string,approved?:boolean}
export type ReelStyleFamily={name:string,accent:string,direction:string,variations:string[][]}
export type ReelPlan={mode:'quick'|'expert',style:string,variation?:number,objective:string,audience:string,emotion:string,awareness:string,message:string,action:string,visual:string,platform:string,scenes:ReelPlanScene[],approved?:boolean}
const text=(v:unknown)=>typeof v==='string'?v.trim():''
const duration=(v:unknown)=>{const n=Number.parseFloat(text(v));return Number.isFinite(n)?Math.max(3,Math.min(180,Math.round(n))):13}
const preferredStyle=(meta:ReelMetadata)=>{
 const brief=meta.brief,identity=meta.brand?.kit.identity
 const description=[brief.objective,brief.topic,identity?.industry,identity?.imagery,brief.visual].map(text).join(' ').toLowerCase()
 return text(brief.style)||(/manufactur|packaging|factory|industrial/.test(description)?'Industrial and Manufacturing':/recipe|cook|chef/.test(description)?'Chef and Culinary Education':/interview|podcast/.test(description)?'Podcast and Interview':/product|promotion|sale/.test(description)?'Cinematic Commercials':'Teaching and Training')
}
export function proposeReelPlan(meta:ReelMetadata):ReelPlan{
 const t=(key:string)=>text(meta.brief[key])
 const id=meta.brandMode==='freedom'?undefined:meta.brand?.kit.identity
 const topic=t('topic'),message=t('message')||text(id?.messages)||text(id?.promise),cta=t('cta'),visual=t('visual')||text(id?.imagery)
 const total=duration(t('duration')),hook=Math.max(1,Math.round(total*.23)),action=Math.max(1,Math.round(total*.23)),main=Math.max(1,total-hook-action)
 const tone=[t('voice')||text(id?.tone),text(id?.personality)].filter(Boolean).join('; ')
 const objective=t('objective')||text(id?.purpose),audience=t('audience')
 const context=[audience&&'Audience: '+audience,objective&&'Objective: '+objective,tone&&'Delivery: '+tone,t('creativeDNA')&&'Creative DNA: '+t('creativeDNA')].filter(Boolean).join(' · ')
 const closing=cta||text(id?.tagline)
 const parts=Math.ceil(main/60),partSeconds=Math.floor(main/parts)
 return {mode:'quick',style:preferredStyle(meta),objective,audience,emotion:t('emotion'),awareness:t('awareness'),message,action:cta,visual,platform:t('platform'),scenes:[
  {id:'hook',role:'hook',heading:topic,script:topic?(audience?'For '+audience+': ':'')+topic: '',visual:visual||'Opening title or presenter',seconds:Math.min(60,hook),objective:'Introduce the topic',framing:'Medium or wide establishing shot',graphic:'Title',audio:tone||'Natural narration',motion:'fade'},
  ...Array.from({length:parts},(_,i):ReelPlanScene=>({id:i===0?'message':'message-'+(i+1),role:'message',heading:i===0?message:'',script:i===0?message:'',visual:visual||'Add relevant owned footage or imagery',seconds:partSeconds+(i===parts-1?main%parts:0),objective:i===0?context:'Add a distinct supporting point using your own verified information',shot:'Demonstration or relevant detail',framing:'Subject clearly visible',broll:text(id?.imagery),graphic:'Supporting callout',audio:tone||'Natural narration',motion:'slide'})),
  {id:'action',role:'action',heading:closing,script:closing,visual:'Closing title and brand',seconds:Math.min(60,action),objective:'Invite the next action',graphic:'CTA',audio:tone||'Natural narration',motion:'fade'}
 ]}
}
/** A scoped deterministic refresh from available supplied information; never changes other scenes. */
export function refreshSceneSuggestion(plan:ReelPlan,id:string,meta:ReelMetadata,field:'script'|'visual'):ReelPlan{
 const source=plan.scenes.find(s=>s.id===id)
 if(!source||source.approved)return plan
 const base=proposeReelPlan(meta).scenes.find(s=>s.role===source.role)
 if(!base)return plan
 const next=field==='script'?(source.role==='hook'?source.heading:source.role==='message'?plan.message||source.heading:plan.action||source.heading):plan.visual||base.visual
 return {...plan,approved:false,scenes:plan.scenes.map(s=>s.id===id?{...s,[field]:next}:s)}
}
export function applyStyleDirection(plan:ReelPlan,family:ReelStyleFamily,variation:number):ReelPlan{
 const cues=family.variations[variation]??family.variations[0]??[]
 const cinematic=family.name==='Cinematic Commercials'||family.name==='Documentary'
 const presenter=/Podcast|Coaching|Influencer|Reporting|News/.test(family.name)
 return {...plan,style:family.name,variation,scenes:plan.scenes.map((s,i)=>s.approved?s:({...s,shot:cues[Math.min(i,cues.length-1)]??family.direction,framing:i===0?'Opening subject / wide context':i===plan.scenes.length-1?'Closing composition':presenter?'Presenter mid-shot':'Detail or demonstration',presenter:presenter?'Lower third with clear face area':'Keep subject central',broll:family.direction,graphic:presenter?'Name / title':'Key point / detail',motion:cinematic?'fade':'slide',audio:'Record or choose owned narration; use existing licensed audio only',transition:cinematic?'dissolve':'cut'}))}
}
/** Style comparisons restyle only eligible authored title elements. Never replace media, script,
 * scene IDs, positions of locked elements or unrelated custom layers. */
export function styleReelDesign(doc:PostDocument,plan:ReelPlan,meta:ReelMetadata,family:ReelStyleFamily):PostDocument{
 const branded=meta.brandMode!=='freedom'&&!!meta.brand
 const cinematic=/Cinematic|Documentary/.test(family.name)
 const presenter=/Podcast|Coaching|Reporting|News/.test(family.name)
 const tokens=reelTokens(meta)
 const pages=doc.pages.map(page=>({...page,elements:page.elements.map(el=>{
  if(el.type!=='text'||el.locked||!['primary_headline','primary_cta'].includes(el.role))return el
  // Brand Respect preserves the explicit font/colour choices; Inspired may use the starter accent.
  const color=meta.brandMode==='respect'&&branded?el.style.color:branded?tokens?.[BRAND.text]??el.style.color:readableOn(family.accent)
  const style={...el.style,color,align:presenter?'left' as const:'center' as const,fontWeight:cinematic?600:700}
  if(meta.brandMode==='respect'&&branded)style.fontWeight=el.style.fontWeight
  const anim=el.animations??[]
  const animations=anim.some(a=>a.phase==='entrance')?anim:[...anim,defaultAnimation('entrance',cinematic?'fade':'slide',crypto.randomUUID())]
  return {...el,style,animations}
 })}))
 const saved=doc.context.workflow?.reelProduction as ReelPlan|undefined
 return touch({...doc,pages,context:{...doc.context,workflow:{...doc.context.workflow,reelProduction:saved?{...saved,style:plan.style,variation:plan.variation,scenes:saved.scenes}:undefined,reelStyle:{name:plan.style,variation:plan.variation??0}}}})
}
export function approveReelPlan(doc:PostDocument,plan:ReelPlan,meta:ReelMetadata):PostDocument{
 if(!plan.scenes.length||plan.scenes.length>60||plan.scenes.some(s=>!s.heading.trim()||!Number.isFinite(s.seconds)||s.seconds<1||s.seconds>60))throw new Error('Every scene needs an approved heading and 1–60 seconds duration.')
 const tokens=reelTokens(meta),kit=meta.brandMode==='freedom'?null:meta.brand?.kit
 const logo=kit?.logos?.find(l=>/primary/i.test(l.label)&&l.url)??kit?.logos?.find(l=>l.url)
 const alternate=kit?.logos?.find(l=>/secondary|alternate|variation/i.test(l.label)&&l.url)??logo
 const pages=plan.scenes.map((scene,i)=>{
  const presenter=/Podcast and Interview|Business Coaching|Reporting|Breaking News/.test(plan.style)
  const headline=makeText(doc.format,{role:scene.role==='action'?'primary_cta':'primary_headline',content:scene.heading,style:{...makeText(doc.format).style,color:tokens?.[BRAND.text]??'#FFFFFF',fontFamily:tokens?.[BRAND.fontHeading]??'Inter',fontSize:scene.role==='message'?.055:.07,align:presenter?'left':'center'},x:.08,y:presenter?.70:.16,width:.84,animations:[defaultAnimation('entrance',scene.motion==='fade'||plan.style==='Cinematic Commercials'?'fade':'slide',crypto.randomUUID())]})
  const supporting=scene.role==='hook'&&kit?.identity?.tagline&&kit.identity.tagline!==scene.heading?makeText(doc.format,{role:'other',content:kit.identity.tagline,x:.10,y:presenter?.85:.31,width:.80,style:{...makeText(doc.format).style,fontFamily:tokens?.[BRAND.fontBody]??'Inter',fontSize:.032,color:tokens?.[BRAND.text]??'#FFFFFF',align:presenter?'left':'center'}}):null
  const chosen=scene.role==='action'?alternate:logo
  return {...newSlide({kind:'solid',color:'#00000000'},[headline,...(supporting?[supporting]:[]),...(chosen?[makeBrandLogo(chosen,{x:.08,y:presenter?.08:.82,width:.18,height:.08})]:[])],scene.role+' '+(i+1)),durationMs:Math.round(scene.seconds*1000),...(i&&(scene.transition==='dissolve'||plan.style==='Cinematic Commercials')?{transition:{kind:'dissolve' as const,durationMs:400,easing:'ease-in-out' as const}}:{})}
 })
 return touch({...doc,pages,context:{...doc.context,workflow:{...doc.context.workflow,reelProduction:{...structuredClone(plan),approved:true,scenes:plan.scenes.map(s=>({...s,approved:true}))}}}})
}
