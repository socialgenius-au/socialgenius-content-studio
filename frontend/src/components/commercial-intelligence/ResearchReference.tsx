import {useState} from 'react'
import {commercialIntelligence,COMMERCIAL_INTELLIGENCE_ENABLED,ciError,evidenceLabel,researchReferences,type IntelligenceContext,type Finding,type ContextReport} from '../../services/commercialIntelligence'
import './CommercialIntelligence.css'

/** On-demand and read-only by default. No persistent client-side intelligence cache.
 * Applying a finding requires a specific user click and the caller controls draft fields. */
export default function ResearchReference({onAudience, onContext, label='Approved commercial research'}:{
 onAudience?:(finding:Finding,report:ContextReport)=>void;onContext?:(data:IntelligenceContext|null)=>void;label?:string
}){
 const [context,setContext]=useState<IntelligenceContext|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [expanded,setExpanded]=useState(false)
 if(!COMMERCIAL_INTELLIGENCE_ENABLED)return null
 const load=async()=>{setBusy(true);setError('');setContext(null);onContext?.(null);try{const result=await commercialIntelligence.context();setContext(result);onContext?.(result)}catch(e){setError(ciError(e))}finally{setBusy(false)}}
 return <details className="ci-reference" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
  <summary>{label} <small>Optional reference</small></summary>
  <p>Review the current approved research without changing your existing decisions. You can also continue manually.</p>
  <button type="button" disabled={busy} onClick={()=>void load()}>{busy?'Loading…':context?'Reload approved research':'Load approved research'}</button>
  {error&&<p role="alert">{error}</p>}
  {context&&<div className="ci-reference-results">
   {!context.reports.length&&<p>No approved intelligence matches this workspace yet.</p>}
   {context.reports.map(r=><article key={r.id}><strong>{r.title}</strong><small>v{r.version} · {r.research_date} · {r.visibility}</small><p>{r.structured.competitors.length} competitor benchmarks · {r.structured.findings.length} findings</p></article>)}
   {(['audiences','opportunities','findings','recommendations'] as const).map(key=><div key={key}>{researchReferences(context,key).length>0&&<><h4>{key==='audiences'?'Audience research':key==='opportunities'?'Market opportunities':key==='recommendations'?'Research recommendations (not decisions)':'Research findings'}</h4>{researchReferences(context,key).map(({report,finding},i)=><article key={report.id+'-'+i}><strong>{finding.title}</strong><small>{evidenceLabel(finding)} · {finding.confidence} confidence · {report.title} v{report.version}</small><p>{finding.value}</p>{finding.sources.map(url=><a key={url} href={url} rel="noreferrer noopener" target="_blank">Source ↗</a>)}{key==='audiences'&&onAudience&&<button type="button" onClick={()=>onAudience(finding,report)}>Use this audience in draft</button>}</article>)}</>}</div>)}
  </div>}
 </details>
}
