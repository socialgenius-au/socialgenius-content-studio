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
window.addEventListener('message',e=>{
 if(e.source!==parent||e.origin!==parent.location.origin)return;
 if(e.data?.type==='sg-v3-server-result'&&e.data.managed)button.hidden=false;
 if(e.data?.type!=='sg-reel-transcribe-result'||!pending||e.data.request!==pending.request)return;
 const p=pending;pending=null;clearTimeout(timeout);button.disabled=false;
 if(e.data.error){status.textContent=e.data.error;return;}
 if(!clips.includes(p.clip)||p.clip.dataset.asset!==p.asset||Number(p.clip.dataset.start)!==p.start||Number(p.clip.dataset.duration)!==p.duration||Number(p.clip.dataset.trim||0)!==p.trim){status.textContent='The source changed during transcription. Request captions again.';return;}
 const segments=(e.data.segments||[]).filter(s=>typeof s.text==='string'&&s.text.trim()&&Number.isFinite(s.start)&&Number.isFinite(s.end)).map(s=>({text:s.text.trim().slice(0,1000),start:p.start+Math.max(0,s.start-p.trim),end:p.start+Math.min(p.duration,s.end-p.trim)})).filter(s=>s.end-s.start>=.05).sort((a,b)=>a.start-b.start);
 if(!segments.length){status.textContent='No speech within the selected clip trim.';return;}
 const lanes=laneRows.filter(l=>trackKind(l)==='text');
 const occupiedRanges=lanes.map(l=>clips.filter(c=>c.parentElement===l&&occupied(c)).map(c=>({start:Number(c.dataset.start),end:Number(c.dataset.start)+Number(c.dataset.duration)})));
 const placements=[];
 for(const s of segments){
  const i=occupiedRanges.findIndex(ranges=>!ranges.some(r=>s.start<r.end-.001&&s.end>r.start+.001));
  if(i<0||clips.length+placements.length>=100){status.textContent='Captions need a free text lane or fewer segments. Existing titles were not changed.';return;}
  occupiedRanges[i].push(s);placements.push({...s,lane:lanes[i]});
 }
 if(!confirm('Insert '+placements.length+' editable caption segments at their source-aligned times?'))return;
 const kit=managedReelContext.brandMode==='freedom'?null:managedReelContext.brand?.kit;
 const color=/^#[0-9a-f]{6}$/i.test(kit?.colors?.text||'')?kit.colors.text:'#FFFFFF';
 const bg=/^#[0-9a-f]{6}$/i.test(kit?.colors?.background||'')?kit.colors.background:'#111111';
 const font=/^[\w -]{1,80}$/.test(kit?.font_roles?.body||'')?kit.font_roles.body:'Inter';
 const style='left:8%;width:84%;top:73%;text-align:center;color:'+color+';background-color:'+bg+';font-family:'+font+',sans-serif;font-size:14px;padding:4px;';
 for(const s of placements)insertClip({text:{text:s.text,style,animation:'None',animationDuration:0},duration:s.end-s.start},s.start,s.lane,false);
 commitEdit();status.textContent=placements.length+' timed captions inserted. Review wording, contrast and timing before approval.';
});
})();
