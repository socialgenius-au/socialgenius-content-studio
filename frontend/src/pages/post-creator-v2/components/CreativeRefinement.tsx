import {useEffect,useRef,useState} from 'react'
import {Sparkles,Undo2,Redo2} from 'lucide-react'
import type {PostDocument} from '../../../lib/postDocument'
import {touch} from '../../../lib/carousel/ops'
import {BrandTokensContext} from '../../../lib/carousel/brandContext'
import {ensureCreativeFonts} from '../../../lib/carousel/loadCreativeFonts'
import UniversalLivePreview from '../../../components/common-design/UniversalLivePreview'
import ImagePicker,{type PickedImage} from '../../carousel-creator/components/ImagePicker'
import {usePostSession,type PostSessionApi} from '../session'
import {proposeRefinement,RefinementPrompt,type RefinementProposal} from '../directorRefinement'

interface Pending extends RefinementProposal{base:PostDocument;pageId:string}
type RefinementSession=Pick<PostSessionApi,'doc'|'state'|'dispatch'|'kit'|'tokens'|'kitFonts'>
export default function CreativeRefinement({open,onClose,initialInstruction,sessionOverride}:{open:boolean;onClose:()=>void;initialInstruction?:string;sessionOverride?:RefinementSession}){
 const masterSession=usePostSession(),s=sessionOverride??masterSession,dialog=useRef<HTMLDialogElement>(null)
 const [input,setInput]=useState(''),[pending,setPending]=useState<Pending|null>(null)
 const [history,setHistory]=useState<{user:string;reply:string}[]>([])
 const [lastTarget,setLastTarget]=useState<string|null>(null),[busy,setBusy]=useState(false)
 const [preview,setPreview]=useState(false),[photoRequest,setPhotoRequest]=useState<string|null>(null),[notice,setNotice]=useState('')
 const active=useRef(true),lock=useRef(false),latest=useRef(s)
 latest.current=s
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open)dialog.current.showModal();if(open&&initialInstruction)setInput(initialInstruction)},[open,initialInstruction])
 const stale=!!pending&&(pending.base!==s.doc||pending.pageId!==s.state.activeSlideId)
 const request=async(command:string,photo?:PickedImage)=>{
  if(lock.current||!command.trim())return
  lock.current=true;setBusy(true);setPhotoRequest(null);setNotice('')
  const now=latest.current
  const current=pending&&pending.base===now.doc&&pending.pageId===now.state.activeSlideId?pending:null
  const base=now.doc,pageId=now.state.activeSlideId
  try{
   const palette=now.kit?.kit.colors
   const proposal=await proposeRefinement(current?.document??base,pageId,now.state.selectedIds,command,current?.lastTarget??lastTarget,{tokens:now.tokens,palette:[palette?.primary,palette?.secondary,palette?.accent,palette?.text,palette?.background].filter((v):v is string=>!!v),fonts:now.kitFonts,photo})
   await ensureCreativeFonts(proposal.document.pages,now.tokens).catch(()=>undefined)
   if(!active.current)return
   if(latest.current.doc!==base||latest.current.state.activeSlideId!==pageId)throw Error('The design changed while preparing this proposal. Request the change again.')
   setPending({...proposal,base,pageId});setHistory(h=>[...h,{user:command,reply:proposal.notes.join(' ')}].slice(-12));setInput('');setPreview(true)
  }catch(e){if(active.current){const reply=e instanceof Error?e.message:'No safe editing operation was available.';setNotice(reply);setHistory(h=>[...h,{user:command,reply}].slice(-12));if(e instanceof RefinementPrompt&&e.needsPhoto)setPhotoRequest(command)}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const reject=()=>{setPending(null);setPreview(false);setPhotoRequest(null);setNotice('Proposal rejected. The accepted design is unchanged.')}
 const apply=()=>{
  if(!pending||stale||busy)return
  s.dispatch({type:'commitDoc',doc:touch(pending.document),activeSlideId:pending.pageId,selectIds:pending.affected})
  setLastTarget(pending.lastTarget);setPending(null);setPreview(false);setNotice('Applied as one native edit. Undo or Redo in the editor.')
 }
 const revision=(type:'undo'|'redo')=>{setPending(null);setPreview(false);setLastTarget(null);setPhotoRequest(null);s.dispatch({type});setNotice(type==='undo'?'Undid the previous accepted edit.':'Redid the accepted edit.')}
 if(!open)return null
 return <>
  <dialog ref={dialog} className="sg-post-dialog sg-aicd-dialog" aria-label="Conversational Creative Assistant" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
   <section><button type="button" className="sg-new-post-close" disabled={busy} onClick={onClose} aria-label="Close assistant">×</button>
    <h2><Sparkles size={21}/> Creative Assistant</h2>
    <p>What would you like to change?</p>
    <p>{s.state.selectedIds.length? s.state.selectedIds.length+' element(s) selected in the editor.':'Name an element or select it in the editor.'} Proposals never change your accepted post until you Apply.</p>
    <div className="sg-aicd-conversation" aria-live="polite">{history.map((entry,i)=><div key={i}><strong>You</strong><p>{entry.user}</p><strong>Creative Assistant</strong><p>{entry.reply}</p></div>)}</div>
    {stale&&<p role="alert">The accepted document changed. Reject this old proposal or request a new change to the current artwork.</p>}
    {pending&&<div className="sg-aicd-actions"><button type="button" disabled={stale||busy} onClick={()=>setPreview(true)}>Preview proposed result</button><button type="button" className="sg-aicd-primary" disabled={stale||busy} onClick={apply}>Apply</button><button type="button" disabled={busy} onClick={reject}>Reject</button><button type="button" disabled={stale||busy} onClick={()=>{document.getElementById('director-refinement-input')?.focus();setNotice('Describe the refinement to your proposed version.')}}>Refine</button></div>}
    {notice&&<p role="status">{notice}</p>}
    {photoRequest&&<ImagePicker onPick={p=>void request(photoRequest,p)}/>}
    <form onSubmit={e=>{e.preventDefault();void request(input)}}>
     <label htmlFor="director-refinement-input">Your instruction</label>
     <textarea id="director-refinement-input" rows={3} maxLength={1000} value={input} disabled={busy} placeholder="Make the headline bigger, or move the photograph slightly upwards…" onChange={e=>setInput(e.target.value)}/>
     <div className="sg-aicd-actions"><button className="sg-aicd-primary" type="submit" disabled={busy||!input.trim()}>{busy?'Preparing…':pending&&!stale?'Refine proposal':'Propose change'}</button><button type="button" disabled={busy} onClick={()=>void request('Improve this design')}>Improve this design</button></div>
    </form>
    <footer className="sg-aicd-footer"><button type="button" disabled={busy||!s.state.past.length} onClick={()=>revision('undo')}><Undo2 size={16}/> Undo</button><button type="button" disabled={busy||!s.state.future.length} onClick={()=>revision('redo')}><Redo2 size={16}/> Redo</button><button type="button" disabled={busy} onClick={onClose}>Return to Edit Design</button></footer>
   </section>
  </dialog>
  {preview&&pending&&!stale&&<BrandTokensContext.Provider value={s.tokens}><UniversalLivePreview doc={pending.document} kit={s.kit} initialPageId={pending.pageId} onClose={()=>setPreview(false)}/></BrandTokensContext.Provider>}
 </>
}
