import type { PostDocument } from '../../lib/postDocument'
import { BRAND } from '../../lib/carousel/brandKit'
import { makeText, newSlide, touch } from '../../lib/carousel/ops'
import { defaultAnimation } from '../../lib/carousel/animation'
import { reelTokens } from './reelScenes'
import type { ReelMetadata } from './reelMaster'

export type ReelPlanScene={id:string,role:'hook'|'message'|'action',heading:string,script:string,visual:string,seconds:number,shot?:string,framing?:string,broll?:string,audio?:string,transition?:string}
export type ReelStyleFamily={name:string,accent:string,direction:string,variations:string[][]}
export type ReelPlan={mode:'quick'|'expert',style:string,variation?:number,objective:string,audience:string,emotion:string,awareness:string,message:string,action:string,visual:string,platform:string,scenes:ReelPlanScene[]}
export function proposeReelPlan(meta:ReelMetadata):ReelPlan{
 const t=(key:string)=>typeof meta.brief[key]==='string'?String(meta.brief[key]):''
 const topic=t('topic'),message=t('message'),cta=t('cta'),visual=t('visual')
 return {mode:'quick',style:'Teaching and Training',objective:t('objective'),audience:t('audience'),emotion:t('emotion'),awareness:t('awareness'),message,action:cta,visual,platform:t('platform'),scenes:[
  {id:'hook',role:'hook',heading:topic,script:topic,visual:'Opening title or presenter',seconds:3},
  {id:'message',role:'message',heading:message,script:message,visual:visual||'Add relevant owned footage or imagery',seconds:7},
  {id:'action',role:'action',heading:cta,script:cta,visual:'Closing title and brand',seconds:3},
 ]}
}
export function applyStyleDirection(plan:ReelPlan,family:ReelStyleFamily,variation:number):ReelPlan{
 // Existing 75 V3 starter directions are guidance, not fabricated business copy.
 const cues=family.variations[variation]??family.variations[0]??[]
 return {...plan,style:family.name,variation,scenes:plan.scenes.map((s,i)=>({...s,shot:cues[Math.min(i,cues.length-1)]??family.direction,framing:i===0?'Opening subject / wide context':i===plan.scenes.length-1?'Closing composition':'Detail or presenter mid-shot',broll:family.direction,audio:'Record or choose owned narration; use existing licensed audio only',transition:family.name==='Cinematic Commercials'?'dissolve':'cut'}))}
}
export function approveReelPlan(doc:PostDocument,plan:ReelPlan,meta:ReelMetadata):PostDocument{
 if(!plan.scenes.length||plan.scenes.length>60||plan.scenes.some(s=>!s.heading.trim()||!Number.isFinite(s.seconds)||s.seconds<1||s.seconds>60))throw new Error('Every scene needs an approved heading and 1–60 seconds duration.')
 const tokens=reelTokens(meta)
 const pages=plan.scenes.map((scene,i)=>{
  const text=makeText(doc.format,{role:scene.role==='action'?'primary_cta':'primary_headline',content:scene.heading,style:{...makeText(doc.format).style,color:tokens?.[BRAND.text]??'#FFFFFF',fontFamily:tokens?.[BRAND.fontHeading]??'Inter',fontSize:scene.role==='message'?.055:.07,align:/Podcast and Interview|Business Coaching|Reporting/.test(plan.style)?'left':'center'},x:.08,y:/Podcast and Interview|Business Coaching|Reporting/.test(plan.style)?.72:.16,width:.84,animations:[defaultAnimation('entrance',plan.style==='Cinematic Commercials'?'fade':'slide',crypto.randomUUID())]})
  // The editable scene is the graphics track, not fabricated media. Narration remains
  // a reviewed script, and actual recorded or owned footage is inserted on V3 tracks.
  return {...newSlide({kind:'solid',color:'#00000000'},[text],scene.role+' '+(i+1)),durationMs:Math.round(scene.seconds*1000),...(i&&plan.style==='Cinematic Commercials'?{transition:{kind:'dissolve' as const,durationMs:400,easing:'ease-in-out' as const}}:{})}
 })
 return touch({...doc,pages,context:{...doc.context,workflow:{...doc.context.workflow,reelProduction:{...structuredClone(plan),approved:true}}}})
}
