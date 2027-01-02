import {useRef,useState} from 'react'
import {Sparkles} from 'lucide-react'
import {generateApi} from '../../../api/client'
import './FieldAssistant.css'

type Option={label:string;text:string;reason:string}
type Props={field:string;value:string;context:unknown;maxChars:number;onApply:(v:string)=>void;disabled?:boolean;onUsage?:()=>void}

export default function FieldAssistant({field,value,context,maxChars,onApply,disabled,onUsage}:Props){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[preference,setPreference]=useState(''),[options,setOptions]=useState<Option[]>([]),[selected,setSelected]=useState<number|null>(null),[error,setError]=useState(''),[usage,setUsage]=useState('')
 const flight=useRef(false)
 const run=async()=>{
  if(disabled||flight.current)return
  flight.current=true;setBusy(true);setError('')
  try{
   const brandKitId=(context as {brandKitId?:unknown}|null)?.brandKitId
   const r=await generateApi.fieldSuggestions({brand_kit_id:typeof brandKitId==='number'?brandKitId:undefined,field:field.slice(0,100),current:value,context:JSON.stringify(context??{}),preference:preference.slice(0,500),max_chars:Math.min(20000,Math.max(10,maxChars))})
   setOptions(r.data.options);setSelected(null)
   const day=r.data.quota?.gemini_day
   if(day)setUsage('Gemini AI Assist allowance today (UTC): '+day.used+'/'+day.limit)
  }catch(e){const detail=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;setError(typeof detail==='string'?detail:e instanceof Error?e.message:'Could not get suggestions. Your field has not changed.')}
  finally{flight.current=false;setBusy(false);onUsage?.()}
 }
 return <div className="sg-field-assistant">
  <button type="button" className="sg-field-ai-trigger" title={'AI suggestions for '+field} aria-label={'AI suggestions for '+field} aria-expanded={open} disabled={disabled||busy} onClick={()=>setOpen(v=>!v)}><Sparkles size={14}/> AI Assist</button>
  {open&&<section className="sg-field-ai-panel" aria-label={'AI assistant: '+field}>
   <div className="sg-field-ai-heading"><strong>Ideas for {field.toLowerCase()}</strong><button type="button" aria-label="Close suggestions" disabled={busy} onClick={()=>setOpen(false)}>×</button></div>
   <label>Optional direction<input value={preference} maxLength={500} disabled={disabled||busy} onChange={e=>setPreference(e.target.value)} placeholder="e.g. short, premium, more approachable"/></label>
   <small>Powered by Gemini. Uses one Gemini AI Assist attempt per batch, not the OpenAI image or text allowance. Nothing is applied until you choose. Avoid entering confidential or personal information; free-tier Gemini may use submitted content to improve Google products.</small>
   <button type="button" disabled={disabled||busy} onClick={()=>void run()}>{busy?'Generating suggestions…':options.length?'Generate other suggestions':'Suggest options'}</button>
   {error&&<p role="alert">{error}</p>}{usage&&<small>{usage}</small>}
   {options.map((o,i)=><button key={i} type="button" className="sg-field-ai-option" aria-pressed={selected===i} disabled={disabled||busy} onClick={()=>setSelected(i)}><small>{o.label}</small><strong>{o.text}</strong><span>{o.reason}</span></button>)}
   {selected!==null&&options[selected]&&<div className="sg-field-ai-preview"><small>Selected suggestion</small><p>{options[selected].text}</p><button type="button" disabled={disabled||busy} onClick={()=>{onApply(options[selected].text);setOpen(false)}}>Use this suggestion</button></div>}
  </section>}
 </div>
}

