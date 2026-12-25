import {useRef,useState} from 'react'
import {generateApi} from '../../api/client'
import type {DocumentFormat} from '../../lib/postDocument'
import {reelApiError,type ReelMetadata} from './reelMaster'
import type {ReelPlan} from './reelProduction'
import {parseReelStoryboardSuggestion,reelStoryboardRequest,type ReelStoryboardSuggestion} from './reelDirector'
const btn='border rounded px-3 py-1.5 hover:bg-muted disabled:opacity-40'
type Option={label:string;reason:string;scenes:ReelStoryboardSuggestion[]}
/** Only uses the existing quota-controlled text endpoint; result is a disposable proposal. */
export default function ReelStoryboardAssistant({plan,meta,format,onApply}:{plan:ReelPlan;meta:ReelMetadata;format:DocumentFormat;onApply:(proposal:ReelStoryboardSuggestion[])=>void}){
 const [options,setOptions]=useState<Option[]>([]),[choice,setChoice]=useState(-1),[busy,setBusy]=useState(false),[error,setError]=useState(''),[quota,setQuota]=useState('')
 const active=useRef(false)
 const count=plan.scenes.filter(s=>!s.approved).length
 const run=async()=>{
  if(active.current||!count||count>6)return
  active.current=true;setBusy(true);setError('');setOptions([]);setChoice(-1)
  try {
   const r=await generateApi.fieldSuggestions(reelStoryboardRequest(plan,meta,format))
   const candidates:unknown=r.data?.options
   if(!Array.isArray(candidates))throw Error('No structured storyboard options returned.')
   const valid:Option[]=[]
   for(const option of candidates.slice(0,5)){
    try{valid.push({label:typeof option.label==='string'?option.label.slice(0,70):'Storyboard option',reason:typeof option.reason==='string'?option.reason.slice(0,200):'',scenes:parseReelStoryboardSuggestion(option.text,plan)})}catch{/* Reject malformed option, never silently patch partial scenes. */}
   }
   if(!valid.length)throw Error('No complete valid storyboard was returned. Your original plan is unchanged. Use per-scene assistance or try again later.')
   setOptions(valid)
   const day=r.data?.quota?.gemini_day;if(day)setQuota('Gemini attempts today (UTC): '+day.used+'/'+day.limit)
  }catch(e){setError(reelApiError(e,'Gemini storyboard assistance unavailable. Original plan unchanged.'))}
  finally{active.current=false;setBusy(false)}
 }
 return <section className="border rounded p-3 grid gap-2" aria-label="Gemini storyboard suggestions">
  <h3 className="font-semibold">AI storyboard alternatives</h3>
  <p className="text-sm">One optional Gemini text request suggests alternative scripts, visuals and cinematic directions for up to six unprotected scenes. Times, scene order and protected scenes never change. Review all wording before applying. Avoid confidential or personal information; free-tier Gemini may use submitted content to improve its products.</p>
  <button type="button" className={btn} disabled={busy||!count||count>6} onClick={()=>void run()}>{busy?'Generating alternatives…':'Suggest complete short storyboard with Gemini'}</button>
  {(!count||count>6)&&<small>Unprotect 1–6 scenes, or use individual scene suggestions for a longer storyboard.</small>}
  {error&&<p role="alert" className="text-sm">{error}</p>}{quota&&<small>{quota}</small>}
  {options.map((option,i)=><button type="button" key={i} className={btn+' text-left '+(choice===i?'bg-muted':'')} aria-pressed={choice===i} onClick={()=>setChoice(i)}><strong>{option.label}</strong> · {option.reason}</button>)}
  {choice>=0&&options[choice]&&<div className="border rounded p-2 grid gap-2">{options[choice].scenes.map(s=><div key={s.sceneId} className="border-b pb-2"><strong>{s.heading}</strong><p className="text-sm whitespace-pre-wrap">Script: {s.script}</p><p className="text-sm">Visual: {s.visual}</p><p className="text-sm">Camera: {s.camera} · Lighting: {s.lighting} · Composition: {s.composition}</p></div>)}<button type="button" className="rounded bg-primary text-primary-foreground px-3 py-1.5" onClick={()=>onApply(options[choice].scenes)}>Use reviewed storyboard alternative</button></div>}
 </section>
}
