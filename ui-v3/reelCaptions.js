// Managed Reel only. Use cached or explicitly requested local Whisper transcript,
// mapped onto the selected clip's time window and existing editable text lanes.
(()=>{
'use strict';
if(!authenticatedEditor)return;
const button=namedButton('Captions from selected clip',()=>{
 if(!managedReelContext)return;
 if(pending)return;
 const clip=selectedClip,asset=clip&&localAssets.get(clip.dataset.asset);
 if(!asset||!asset.id.startsWith('server-')||!['video','audio'].includes(asset.kind)){status.textContent='Select saved video or audio first.';return;}
 if(!confirm('Use an existing transcript or run local Whisper for this selected asset? This may take time; no paid AI provider is used.'))return;
 const request=crypto.randomUUID();
 pending={request,clip,asset:asset.id,start:Number(clip.dataset.start),duration:Number(clip.dataset.duration),trim:Number(clip.dataset.trim||0)};
 button.disabled=true;status.textContent='Preparing local transcript…';
 timeout=setTimeout(()=>{pending=null;button.disabled=false;status.textContent='Transcription timed out. Check the existing transcript before retrying.'},900000);
 parent.postMessage({type:'sg-reel-transcribe',request,assetId:Number(asset.id.slice(7))},parent.location.origin);
});
let pending=null,timeout;
button.hidden=true;document.querySelector('main>.toolbar').append(button);
const manual=namedButton('Add timed caption',()=>{
 if(!managedReelContext)return;
 const dialog=document.createElement('dialog');dialog.style.cssText='padding:20px;width:min(400px,90vw)';
 const title=document.createElement('h2');title.textContent='Add an editable timed caption';
 const label=(name,field)=>{const l=document.createElement('label');l.style.cssText='display:grid;gap:4px;margin:8px 0';l.textContent=name;l.append(field);return l};
 const copy=document.createElement('textarea');copy.rows=3;copy.maxLength=1000;
 const start=document.createElement('input'),end=document.createElement('input');
 for(const f of [start,end]){f.type='number';f.min='0';f.step='.01'}
 start.value=position.toFixed(2);end.value=(position+2).toFixed(2);
 const message=document.createElement('p');message.setAttribute('role','status');
 const add=namedButton('Insert caption',()=>{
  const a=Number(start.value),b=Number(end.value),text=copy.value.trim();
  if(!text||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b-a<.05||b>playbackEnd()){message.textContent='Enter text and a time range within the current timeline, at least 0.05 seconds long.';return}
  if(insertSegments([{text,start:a,end:b}],false))dialog.close();else message.textContent=status.textContent;
 });
 dialog.append(title,label('Caption text',copy),label('Start time (seconds)',start),label('End time (seconds)',end),message,add,namedButton('Cancel',()=>dialog.close()));
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
});manual.hidden=true;document.querySelector('main>.toolbar').append(manual);
window.addEventListener('message',e=>{
 if(e.source!==parent||e.origin!==parent.location.origin)return;
 if(e.data?.type==='sg-v3-server-result'&&e.data.managed)button.hidden=manual.hidden=false;
 if(e.data?.type!=='sg-reel-transcribe-result'||!pending||e.data.request!==pending.request)return;
 const p=pending;pending=null;clearTimeout(timeout);button.disabled=false;
 if(e.data.error){status.textContent=e.data.error;return;}
 if(!clips.includes(p.clip)||p.clip.dataset.asset!==p.asset||Number(p.clip.dataset.start)!==p.start||Number(p.clip.dataset.duration)!==p.duration||Number(p.clip.dataset.trim||0)!==p.trim){status.textContent='The source changed during transcription. Request captions again.';return;}
 const segments=(e.data.segments||[]).filter(s=>typeof s.text==='string'&&s.text.trim()&&Number.isFinite(s.start)&&Number.isFinite(s.end)).map(s=>({text:s.text.trim().slice(0,1000),start:p.start+Math.max(0,s.start-p.trim),end:p.start+Math.min(p.duration,s.end-p.trim)})).filter(s=>s.end-s.start>=.05).sort((a,b)=>a.start-b.start);
 if(!segments.length){status.textContent='No speech within the selected clip trim.';return;}
 insertSegments(segments,true);
});
function insertSegments(segments,ask){
 const lanes=laneRows.filter(l=>trackKind(l)==='text');
 const occupiedRanges=lanes.map(l=>clips.filter(c=>c.parentElement===l&&occupied(c)).map(c=>({start:Number(c.dataset.start),end:Number(c.dataset.start)+Number(c.dataset.duration)})));
 const placements=[];
 for(const s of segments){
  const i=occupiedRanges.findIndex(ranges=>!ranges.some(r=>s.start<r.end-.001&&s.end>r.start+.001));
  if(i<0||clips.length+placements.length>=100){status.textContent='Captions need a free text lane or fewer segments. Existing titles were not changed.';return false;}
  occupiedRanges[i].push(s);placements.push({...s,lane:lanes[i]});
 }
 if(ask&&!confirm('Insert '+placements.length+' editable caption segments at their source-aligned times?'))return false;
 const kit=managedReelContext.brandMode==='freedom'?null:managedReelContext.brand?.kit;
 const color=/^#[0-9a-f]{6}$/i.test(kit?.colors?.text||'')?kit.colors.text:'#FFFFFF';
 const bg=/^#[0-9a-f]{6}$/i.test(kit?.colors?.background||'')?kit.colors.background:'#111111';
 const font=/^[\w -]{1,80}$/.test(kit?.font_roles?.body||'')?kit.font_roles.body:'Inter';
 const style='left:8%;width:84%;top:73%;text-align:center;color:'+color+';background-color:'+bg+';font-family:'+font+',sans-serif;font-size:14px;padding:4px;';
 for(const s of placements)insertClip({text:{text:s.text,style,animation:'None',animationDuration:0},duration:s.end-s.start},s.start,s.lane,false);
 commitEdit();status.textContent=placements.length+' timed captions inserted. Review wording, contrast and timing before approval.';return true;
}
})();
