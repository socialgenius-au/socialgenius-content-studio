import {useRef,useState} from 'react'
import type {PostDocument,PostPage} from '../../../lib/postDocument'
import {generateApi} from '../../../api/client'
import {applyTextChanges,makeTextEditPrompt,parseAITextChanges,parseRolePrompt,textSlots,roleLabel,type TextChange} from '../../../lib/carousel/textRoles'
import {FONT_COMBINATIONS,creativeFontStack} from '../../../lib/carousel/creativeFonts'
import SlideView from '../../carousel-creator/components/SlideView'

export function TextRoleEditor({doc,page,onApply,onClose,requestAI=async(prompt:string)=>{
  const result=await generateApi.geminiEnhance(prompt)
  if(typeof result.data.content!=='string')throw Error('AI did not return text. Please try again.')
  return result.data.content
}}:{doc:PostDocument;page:PostPage;onApply:(p:PostPage)=>void;onClose:()=>void;requestAI?:(prompt:string)=>Promise<string>}){
  const [mode,setMode]=useState<'natural'|'codes'>('natural')
  const [input,setInput]=useState('')
  const [review,setReview]=useState<{base:PostPage;changes:TextChange[]}|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const current=useRef(page);current.current=page
  const active=useRef(true)
  const slots=textSlots(page)
  const stale=!!review&&review.base!==page
  let preview:PostPage|undefined
  if(review&&!stale)try{preview=applyTextChanges(page,review.changes)}catch{}
  async function prepare(){
    if(busy||!input.trim())return
    const base=page
    setError('');setReview(null);setBusy(true)
    try{
      const aiPrompt=mode==='natural'?makeTextEditPrompt(input,base):''
      if(aiPrompt.length>30000)throw Error('Too much text for one AI request. Use a shorter instruction or role codes.')
      const changes=mode==='codes'?parseRolePrompt(input,base):parseAITextChanges(await requestAI(aiPrompt),base)
      if(!active.current)return
      if(current.current!==base)throw Error('The design changed. Review your instruction again on the current design.')
      setReview({base,changes})
    }catch(e){if(active.current){const detail=(e as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail;setError(typeof detail==='string'?detail+' You can still use role codes.':e instanceof Error?e.message:'AI is unavailable. You can still use role codes.')}}
    finally{if(active.current)setBusy(false)}
  }
  return <section className="sg-role-editor" aria-label="Change post text">
    <header><h2>Change post text</h2><button type="button" aria-label="Close text editor" onClick={()=>{active.current=false;onClose()}}>×</button></header>
    <div className="sg-role-modes"><button type="button" aria-pressed={mode==='natural'} disabled={busy} onClick={()=>{setMode('natural');setReview(null);setError('')}}>AI instruction</button><button type="button" aria-pressed={mode==='codes'} disabled={busy} onClick={()=>{setMode('codes');setReview(null);setError('')}}>Role codes</button></div>
    <label>{mode==='natural'?'Tell AI what wording to change':'Enter one or more role codes'}<textarea aria-label="Text change instruction" rows={5} maxLength={8000} disabled={busy} value={input} onChange={e=>{setInput(e.target.value);setReview(null);setError('')}} placeholder={mode==='natural'?'Make the headline about healthy ageing and invite people to book a consultation.':'H: Healthy ageing\nB: Kelly\nHERO: Confidence is timeless.'}/></label>
    <small>{mode==='natural'?'Uses the configured AI provider; review before applying.':'Local editing. No AI request or AI charge.'} Only wording changes; styles, images and positions stay as designed.</small>
    <details open><summary>Available text roles</summary><div className="sg-role-list">{slots.length===0?<p>No replaceable text layers yet.</p>:slots.map(s=><button type="button" key={s.id} disabled={!s.editable||busy} title={roleLabel(s.role)} onClick={()=>{setMode('codes');setInput(v=>v.trim()?v+'\n'+s.code+': ':s.code+': ');setReview(null)}}><b>{s.code}</b><span>{s.content||s.name}</span>{!s.editable&&<small>Locked / hidden / dynamic</small>}</button>)}</div></details>
    {error&&<p role="alert">{error}</p>}
    <button type="button" className="sg-role-primary" disabled={busy||!input.trim()||!slots.some(s=>s.editable)} onClick={()=>void prepare()}>{busy?'Preparing…':'Preview changes'}</button>
    {review&&<div className="sg-role-review"><h3>Review replacement text</h3>{stale&&<p role="alert">The design changed. Preview the instruction again.</p>}
      {review.changes.map((change,i)=><label key={change.code}><strong>{change.code} · {roleLabel(slots.find(s=>s.code===change.code)?.role??'O')}</strong><small>Original: {textSlots(review.base).find(s=>s.code===change.code)?.content}</small><textarea aria-label={'New '+change.code+' text'} value={change.text} rows={2} maxLength={2000} onChange={e=>setReview({...review,changes:review.changes.map((c,j)=>i===j?{...c,text:e.target.value}:c)})}/></label>)}
      {preview&&<><div className="sg-role-preview"><SlideView doc={{...doc,pages:[preview]}} pageId={preview.id}/></div><small>Review line breaks and spacing; longer copy may need manual fitting.</small></>}
      <button type="button" className="sg-role-primary" disabled={!preview||stale} onClick={()=>{if(!preview||current.current!==review.base)return;onApply(preview);setReview(null);setInput('')}}>Apply text changes</button>
      <button type="button" onClick={()=>setReview(null)}>Discard preview</button>
    </div>}
  </section>
}

export function FontCombinationPicker({doc,page,onApply}:{doc:PostDocument;page:PostPage;onApply:(p:PostPage)=>void}){
  const [name,setName]=useState<string>(FONT_COMBINATIONS[0].name)
  const combo=FONT_COMBINATIONS.find(c=>c.name===name)!
  const slots=new Map(textSlots(page).filter(s=>s.editable&&s.role!=='L').map(s=>[s.id,s.role]))
  const elements=(els:PostPage['elements']):PostPage['elements']=>els.map(e=>{
    if(e.type==='group'){const children=elements(e.children);return children.some((c,i)=>c!==e.children[i])?{...e,children}:e}
    if(e.type!=='text'||!slots.has(e.id))return e
    const role=slots.get(e.id),family=role==='HERO'?combo.hero:role==='B'?combo.accent:combo.support
    return {...e,style:{...e.style,fontFamily:creativeFontStack(family)}}
  })
  const preview={...page,elements:elements(page.elements)}
  return <section className="sg-role-editor"><h3>Font combinations</h3><select aria-label="Font combination" value={name} onChange={e=>setName(e.target.value)}>{FONT_COMBINATIONS.map(c=><option key={c.name}>{c.name}</option>)}</select><small>{combo.hero} · {combo.accent} · {combo.support}</small><div className="sg-role-preview"><SlideView doc={{...doc,pages:[preview]}} pageId={page.id}/></div><small>Preserves logo, locked layers, layout and text. Check fit before applying.</small><button type="button" disabled={!slots.size} onClick={()=>onApply(preview)}>Apply font combination</button></section>
}
