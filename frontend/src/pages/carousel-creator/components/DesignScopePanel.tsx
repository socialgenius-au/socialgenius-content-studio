import {useState} from 'react'
import type {PostDocument,PostElement,BrandTokens} from '../../../lib/postDocument'
import {applyScopedDesign,availableScopeProperties,type DesignScope,type ScopeProperty,type TextTarget} from '../designScope'
/** The ordinary common tools edit the selection/slide. Cross-slide application is
 * deliberately separate and previewed as a count; one commit = one undo. */
export default function DesignScopePanel({doc,pageId,element,tokens,onApply}:{doc:PostDocument;pageId:string;element?:PostElement;tokens?:BrandTokens;onApply:(doc:PostDocument)=>void}){
  const choices=availableScopeProperties(element)
  const [scope,setScope]=useState<DesignScope>(element?'element':'slide')
  const [property,setProperty]=useState<ScopeProperty>(choices[0].value)
  const [textTarget,setTextTarget]=useState<TextTarget>('corresponding')
  const [pageIds,setPageIds]=useState<string[]>([pageId])
  const [replaceOverrides,setReplaceOverrides]=useState(false)
  const [message,setMessage]=useState('')
  const result=()=>applyScopedDesign(doc,{pageId,elementId:element?.id??null,scope,property,textTarget,pageIds,replaceOverrides,tokens})
  const apply=()=>{
    const r=result()
    if(r.doc===doc){setMessage('No applicable changes. '+r.skipped+' existing values preserved.');return}
    if(window.confirm('Apply '+r.changed+' design property changes to the chosen scope? '+r.skipped+' differing values are preserved. This is one undoable operation.')){onApply(r.doc);setMessage(r.changed+' updated; '+r.skipped+' preserved.')}
  }
  return <details className="rounded border border-border p-2 text-xs"><summary className="font-semibold cursor-pointer">Apply design across slides</summary>
    <div className="grid gap-2 pt-2">
    <p>Edit the selected item first, then apply a specific design property. Content and slide identity are never copied.</p>
    <label>Application scope<select aria-label="Application scope" className="w-full rounded border bg-background p-1" value={scope} onChange={e=>{setScope(e.target.value as DesignScope);setMessage('')}}><option value="element" disabled={!element}>Selected element only</option><option value="slide">Current slide</option><option value="selected">Selected slides</option><option value="all">Entire carousel</option></select></label>
    {scope==='selected'&&<div className="max-h-36 overflow-auto">{doc.pages.map((p,i)=><label className="block" key={p.id}><input type="checkbox" checked={pageIds.includes(p.id)} onChange={e=>setPageIds(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/> Slide {i+1}: {p.name}</label>)}</div>}
    <label>Design property<select aria-label="Design property" className="w-full rounded border bg-background p-1" value={property} onChange={e=>setProperty(e.target.value as ScopeProperty)}>{choices.map(o=><option value={o.value} key={o.value}>{o.label}</option>)}</select></label>
    {element?.type==='text'&&<label>Text layers<select aria-label="Text layers" className="w-full rounded border bg-background p-1" value={textTarget} onChange={e=>setTextTarget(e.target.value as TextTarget)}><option value="corresponding">Corresponding role</option><option value="headings">Headings only</option><option value="body">Body text only</option></select></label>}
    <label className="flex items-start gap-2"><input type="checkbox" checked={replaceOverrides} onChange={e=>setReplaceOverrides(e.target.checked)}/> Explicitly replace differing existing styles (including custom overrides)</label>
    <p className="text-muted-foreground">By default only unset or brand-linked values can be replaced. Existing literal styles are preserved because older projects do not distinguish defaults from manual overrides.</p>
    <button type="button" disabled={scope==='element'||(!element&&scope==='slide')||(scope==='selected'&&!pageIds.length)} className="rounded border border-border p-2 font-semibold disabled:opacity-40" onClick={apply}>Apply scoped design</button>
    {message&&<p role="status">{message}</p>}
    </div>
  </details>
}
