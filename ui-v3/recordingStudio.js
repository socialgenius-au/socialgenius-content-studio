// Native capture uses the existing V3 timeline, uploaded assets and draft schema.
// No capture starts until the operator explicitly presses Record.
(() => {
'use strict';
if (!authenticatedEditor) return;
const SOURCE_LIMIT = 300; // seconds per take; bounded memory and existing upload quota.
const SOURCE_BYTES = 100 * 1024 * 1024;
const lanes = kind => laneRows.filter(l => trackKind(l) === kind);
const roles = {screen:['video',0], camera:['video',1], mic:['audio',0], system:['audio',1]};
const el = (tag, text, attrs={}) => {const x=document.createElement(tag); if(text)x.textContent=text; Object.assign(x,attrs);return x};
const panel=el('dialog');panel.id='sg-recorder';panel.setAttribute('aria-labelledby','sg-rec-title');
panel.style.cssText='width:min(960px,94vw);max-height:92vh;overflow:auto;padding:20px;border-radius:12px';
const title=el('h2','Recording Studio',{id:'sg-rec-title'});
const note=el('p','Record screen, camera and audio independently. Choose the screen or tab in the browser permission dialog. System audio depends on your browser and shared surface. For privacy, share the target tab/window rather than this recorder. Takes are limited to five minutes and 100 MB per source.');
const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px';
const field=(label,control)=>{const wrap=el('label',label+' ');wrap.style.cssText='display:grid;gap:4px';wrap.append(control);return wrap};
const tick=(label,on)=>{const input=el('input','',{type:'checkbox',checked:on});const wrap=el('label',label+' ');wrap.prepend(input);return [wrap,input]};
const [screenLabel,screenOn]=tick('Screen or tab',true),[camLabel,camOn]=tick('Camera',true),[micLabel,micOn]=tick('Microphone',true),[sysLabel,sysOn]=tick('Shared system audio (if offered)',false);
const camera=el('select'),mic=el('select'),resolution=el('select'),fps=el('select');
camera.add(new Option('Default camera',''));mic.add(new Option('Default microphone',''));
for(const n of [720,1080])resolution.add(new Option(n+'p',String(n)));
for(const n of [24,30])fps.add(new Option(n+' fps',String(n)));fps.value='30';
const checks=el('div');checks.style.cssText='display:grid;gap:6px';checks.append(screenLabel,camLabel,micLabel,sysLabel);
const config=el('div');config.style.cssText='display:grid;gap:6px';config.append(field('Camera',camera),field('Microphone',mic),field('Capture resolution (requested)',resolution),field('Frame rate (requested)',fps));
grid.append(checks,config);
const script=el('textarea','',{rows:5,placeholder:'Paste or edit the scene script here'});script.style.width='100%';
const prompter=el('div');prompter.tabIndex=0;prompter.style.cssText='height:116px;overflow:auto;white-space:pre-wrap;background:#111;padding:12px;border:1px solid #777;font-size:22px;color:#fff';
const speed=el('input','',{type:'range',min:5,max:100,value:30}),fontSize=el('input','',{type:'range',min:14,max:40,value:22});
const [mirrorLabel,mirror]=tick('Mirror teleprompter',false),[cameraMirrorLabel,cameraMirror]=tick('Mirror camera preview',true);
const [guideLabel,guide]=tick('Show camera framing guide',true);
let promptFrame=0,promptLast=0;
function stopPrompt(){cancelAnimationFrame(promptFrame);promptFrame=0;promptRun.textContent='Scroll script'}
const promptRun=namedButton('Scroll script',()=>{if(promptFrame){stopPrompt();return}promptRun.textContent='Pause scroll';promptLast=performance.now();let offset=prompter.scrollTop;const step=now=>{offset+=Number(speed.value)*(now-promptLast)/1000;promptLast=now;prompter.scrollTop=offset;if(prompter.scrollTop+prompter.clientHeight>=prompter.scrollHeight-1){stopPrompt();return}promptFrame=requestAnimationFrame(step)};promptFrame=requestAnimationFrame(step)});
script.oninput=()=>{prompter.textContent=script.value;prompter.scrollTop=0};
fontSize.oninput=()=>prompter.style.fontSize=fontSize.value+'px';mirror.onchange=()=>prompter.style.transform=mirror.checked?'scaleX(-1)':'';
const previews=el('div');previews.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin:12px 0';
const videos={};for(const role of ['screen','camera']){const wrap=el('div');wrap.style.position='relative';const video=el('video','',{muted:true,playsInline:true,autoplay:true,controls:false});video.style.cssText='width:100%;aspect-ratio:16/9;background:#080808;object-fit:contain';videos[role]=video;wrap.append(el('strong',role==='screen'?'Screen preview':'Camera preview'),video);if(role==='camera'){const box=el('span');box.style.cssText='pointer-events:none;position:absolute;inset:25% 15% 14%;border:1px dashed #ddd';wrap.append(box);guide.onchange=()=>box.hidden=!guide.checked;cameraMirror.onchange=()=>video.style.transform=cameraMirror.checked?'scaleX(-1)':'';cameraMirror.onchange()}previews.append(wrap)}
const meter=el('meter','',{min:0,max:1,value:0});meter.setAttribute('aria-label','Microphone level');
const timer=el('output','Ready');timer.setAttribute('aria-live','off');
const msg=el('p','Ready to record.');msg.setAttribute('role','status');const takes=el('div');takes.style.cssText='display:grid;gap:6px';
const controls=el('div');controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:8px 0';
let state='idle',streams=[],recorders=[],results=[],started=0,pausedAt=0,pauseTotal=0,clockId=0,audioContext=null,analyser=null,audioSamples=null,activeTake=null,takeNumber=0,operation=0,marks=[],takeId='';
function action(label,fn){const b=namedButton(label,fn);controls.append(b);return b}
const record=action('Record',begin),pause=action('Pause',togglePause),stopTake=action('Stop',finish),marker=action('Mark scene',()=>{marks.push(elapsed());msg.textContent='Scene marker at '+elapsed().toFixed(1)+'s'}),retake=action('Retake',()=>{if(confirm('Discard this unsaved take?')){resetTake();begin()}}),saveOnly=action('Save assets',()=>persist(false)),insert=action('Save & insert tracks',()=>persist(true)),close=action('Close',()=>{if(state==='ready'&&!confirm('Close and discard this take preview? Saved assets remain in the library.'))return;resetTake();panel.close()});
const replaceTake=action('Replace selected linked take',replaceLinkedTake);replaceTake.hidden=!managedReelContext;
panel.append(title,note,grid,previews,cameraMirrorLabel,guideLabel,field('Microphone input level',meter),field('Scene script',script),prompter,field('Scroll speed',speed),field('Script size',fontSize),mirrorLabel,promptRun,timer,controls,takes,msg);
document.body.append(panel);
const archive=el('div');archive.style.cssText='display:grid;gap:6px;margin-top:8px';panel.insertBefore(archive,msg);
function renderArchive(){
 archive.replaceChildren();if(!managedReelContext)return;
 archive.append(el('strong','Saved takes in this Reel master'));
 for(const take of window.sgManagedTakes||[]){
  const row=el('div');row.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:6px';row.append(el('span',take.name+' · '+take.sources.length+' sources'));
  const open=namedButton('Review',async()=>{
   if(!['idle','ready'].includes(state))return;
   if(state==='ready'&&results.some(r=>!r.id)&&!confirm('Replace the unsaved take preview?'))return;
   resetTake();const missing=take.sources.filter(r=>!localAssets.has(r.id));
   if(missing.length){state='saving';update();msg.textContent='Loading saved take…';try{
    const request=crypto.randomUUID();const media=await new Promise((resolve,reject)=>{let timeout;const done=()=>{clearTimeout(timeout);window.removeEventListener('message',receive)};const receive=e=>{if(e.source!==parent||e.origin!==parent.location.origin||e.data?.type!=='sg-reel-take-media-result'||e.data.request!==request)return;done();e.data.error?reject(Error(e.data.error)):resolve(e.data.media)};window.addEventListener('message',receive);timeout=setTimeout(()=>{done();reject(Error('Take loading timed out.'))},120000);parent.postMessage({type:'sg-reel-take-media',request,ids:missing.map(r=>Number(r.id.slice(7)))},parent.location.origin)});
    for(const r of media){const asset=registerServerMedia(r,r.blob);addMediaCard(asset)}
   }catch(e){resetTake();msg.textContent=e.message;return}}
   activeTake=take.id;marks=[...take.marks];script.value=take.script||'';script.oninput();
   results=take.sources.map(r=>({...r,kind:roles[r.role][0],inserted:clips.some(c=>occupied(c)&&c.dataset.recordingGroup===take.id&&c.dataset.asset===r.id)}));
   for(const r of results){const media=el(r.kind,'',{controls:true,preload:'metadata',src:localAssets.get(r.id).url});media.style.cssText='max-width:100%;max-height:120px';const view=el('div',r.role+' · '+r.duration.toFixed(1)+'s');view.append(media);takes.append(view)}
   state='ready';msg.textContent='Saved take ready to review. Insert only if not already on the timeline.';update()
  });
  const rename=namedButton('Rename',()=>{if(!['idle','ready'].includes(state))return;const name=prompt('Take name',take.name)?.trim();if(name){take.name=name.slice(0,100);renderArchive();commitEdit()}});
  const forget=namedButton('Remove from take list',()=>{if(!['idle','ready'].includes(state)||!confirm('Remove this take from the list? Existing timeline clips and original media will remain.'))return;window.sgManagedTakes=window.sgManagedTakes.filter(v=>v.id!==take.id);renderArchive();commitEdit()});
  row.append(open,rename,forget);archive.append(row)
 }
}
window.sgReelScript=script;window.addEventListener('message',e=>{if(e.source!==parent||e.origin!==parent.location.origin||e.data?.type!=='sg-reel-approved-script')return;window.sgApprovedReelScript=String(e.data.script||'');if(state==='idle'&&!script.value){script.value=window.sgApprovedReelScript;script.oninput()}});
const launch=namedButton('● Record',()=>{if(panel.open)return;stop();if(!script.value){script.value=window.sgApprovedReelScript||$('copy').value||'';script.oninput()}renderArchive();panel.showModal();refreshDevices();update()});
document.querySelector('main>.toolbar').append(launch);
function update(){const recording=state==='recording'||state==='paused';record.disabled=state!=='idle';pause.disabled=!recording;pause.textContent=state==='paused'?'Resume':'Pause';stopTake.disabled=!recording;marker.disabled=!recording;retake.disabled=state!=='ready';saveOnly.disabled=insert.disabled=state!=='ready';replaceTake.hidden=!managedReelContext;replaceTake.disabled=state!=='ready'||!managedReelContext||!results.length||results.some(r=>!r.id);close.disabled=state==='requesting'||state==='countdown'||state==='saving'||state==='stopping'||recording;for(const c of [screenOn,camOn,micOn,sysOn,camera,mic,resolution,fps])c.disabled=state!=='idle';sysOn.disabled=state!=='idle'||!screenOn.checked}
screenOn.onchange=update;panel.oncancel=e=>{e.preventDefault();if(!close.disabled)close.click()};
async function refreshDevices(){try{const devices=await navigator.mediaDevices.enumerateDevices();for(const [select,kind,label] of [[camera,'videoinput','Camera'],[mic,'audioinput','Microphone']]){const value=select.value;select.replaceChildren(new Option('Default '+label.toLowerCase(),''));devices.filter(d=>d.kind===kind&&d.deviceId).forEach((d,i)=>select.add(new Option(d.label||label+' '+(i+1),d.deviceId)));if([...select.options].some(o=>o.value===value))select.value=value}}catch{}}
function cleanup(){clearInterval(clockId);clockId=0;stopPrompt();for(const stream of streams)for(const track of stream.getTracks())track.stop();streams=[];for(const v of Object.values(videos)){v.pause();v.srcObject=null}if(audioContext){audioContext.close().catch(()=>{});audioContext=null}analyser=null;meter.value=0}
function resetTake(){operation++;cleanup();for(const r of results)if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);for(const v of Object.values(videos)){v.removeAttribute('src');v.load()}results=[];recorders=[];marks=[];takes.replaceChildren();activeTake=null;state='idle';timer.textContent='Ready';msg.textContent='Ready to record.';update()}
function elapsed(){return started?Math.max(0,((state==='paused'?pausedAt:performance.now())-started-pauseTotal)/1000):0}
function mime(kind){const list=kind==='video'?['video/webm;codecs=vp8','video/webm','video/mp4']:['audio/webm;codecs=opus','audio/webm','audio/mp4'];return list.find(t=>MediaRecorder.isTypeSupported(t))}
function source(role,track){if(!track)return;const kind=roles[role][0],type=mime(kind);if(!type)throw Error('No supported '+kind+' recording format in this browser');const stream=new MediaStream([track]);const recorder=new MediaRecorder(stream,{mimeType:type,...(kind==='video'?{videoBitsPerSecond:1800000}:{audioBitsPerSecond:96000})});const entry={role,kind,recorder,chunks:[],bytes:0,offset:0,file:null,id:null,duration:0};recorder.ondataavailable=e=>{if(e.data.size){entry.chunks.push(e.data);entry.bytes+=e.data.size;if(entry.bytes>SOURCE_BYTES&&['recording','paused'].includes(state))finish()}};recorder.onerror=()=>{msg.textContent='Recording device failed; finishing available sources.';if(['recording','paused'].includes(state))finish()};recorders.push(entry)}
async function begin(){
 if(state!=='idle')return;
 if(!window.isSecureContext||!navigator.mediaDevices||!window.MediaRecorder){msg.textContent='Recording needs a secure browser with MediaRecorder support.';return}
 if(!screenOn.checked&&!camOn.checked&&!micOn.checked){msg.textContent='Select at least one source.';return}
 const token=++operation;state='requesting';update();msg.textContent='Waiting for browser permissions…';
 try{
  const hints={width:{ideal:Number(resolution.value)*16/9|0},height:{ideal:Number(resolution.value)},frameRate:{ideal:Number(fps.value),max:30}};
  // Call display capture first, while the originating click still has transient activation.
  if(screenOn.checked){if(!navigator.mediaDevices.getDisplayMedia)throw Error('Screen capture is unavailable in this browser. Try a supported desktop browser.');const display=await navigator.mediaDevices.getDisplayMedia({video:hints,audio:sysOn.checked});streams.push(display);if(token!==operation)throw Error('Capture canceled');source('screen',display.getVideoTracks()[0]);videos.screen.srcObject=new MediaStream(display.getVideoTracks());if(sysOn.checked){source('system',display.getAudioTracks()[0]);if(!display.getAudioTracks().length)msg.textContent='System audio was not provided by the selected surface.'}display.getVideoTracks()[0]?.addEventListener('ended',()=>{if(['recording','paused'].includes(state))finish();else if(state==='countdown')resetTake()},{once:true})}
  if(camOn.checked||micOn.checked){const av=await navigator.mediaDevices.getUserMedia({video:camOn.checked?{...hints,...(camera.value?{deviceId:{exact:camera.value}}:{})}:false,audio:micOn.checked?{echoCancellation:true,...(mic.value?{deviceId:{exact:mic.value}}:{})}:false});streams.push(av);if(token!==operation)throw Error('Capture canceled');if(camOn.checked){source('camera',av.getVideoTracks()[0]);videos.camera.srcObject=new MediaStream(av.getVideoTracks());av.getVideoTracks()[0]?.addEventListener('ended',()=>{if(['recording','paused'].includes(state))finish()},{once:true})}
   if(micOn.checked){source('mic',av.getAudioTracks()[0]);try{audioContext=new AudioContext();await audioContext.resume();analyser=audioContext.createAnalyser();analyser.fftSize=512;audioContext.createMediaStreamSource(new MediaStream(av.getAudioTracks())).connect(analyser);audioSamples=new Float32Array(analyser.fftSize)}catch{}}
  }
  if(!recorders.length)throw Error('No usable capture sources');
  const missingSystem=sysOn.checked&&!recorders.some(r=>r.role==='system');state='countdown';update();await refreshDevices();
  for(let i=3;i>0;i--){timer.textContent='Starting in '+i;await new Promise(r=>setTimeout(r,1000));if(token!==operation||state!=='countdown')return}
  if(recorders.some(r=>r.recorder.stream.getTracks().some(t=>t.readyState!=='live')))throw Error('A capture source ended before recording started');
  takeId=crypto.randomUUID();takeNumber++;marks=[];started=performance.now();pauseTotal=0;state='recording';for(const r of recorders){r.offset=(performance.now()-started)/1000;r.recorder.start(1000)}
  msg.textContent='Recording take '+takeNumber+(missingSystem?' — system audio unavailable.':'');update();clockId=setInterval(()=>{timer.textContent=elapsed().toFixed(1)+'s / '+SOURCE_LIMIT+'s';if(analyser){analyser.getFloatTimeDomainData(audioSamples);meter.value=Math.min(1,Math.sqrt(audioSamples.reduce((s,v)=>s+v*v,0)/audioSamples.length)*3)}if(elapsed()>=SOURCE_LIMIT)finish()},100)
 }catch(e){resetTake();msg.textContent=e?.message||'Capture permission denied or device unavailable.'}
}
function togglePause(){if(state==='recording'){pausedAt=performance.now();for(const r of recorders)if(r.recorder.state==='recording')r.recorder.pause();state='paused';msg.textContent='Paused'}else if(state==='paused'){pauseTotal+=performance.now()-pausedAt;for(const r of recorders)if(r.recorder.state==='paused')r.recorder.resume();state='recording';msg.textContent='Recording resumed'}update()}
async function finish(){
 if(!['recording','paused'].includes(state))return;const duration=elapsed();state='stopping';update();clearInterval(clockId);
 const rs=recorders.slice();try{await Promise.all(rs.map(r=>new Promise(resolve=>{if(r.recorder.state==='inactive'){resolve();return}r.recorder.addEventListener('stop',resolve,{once:true});r.recorder.stop()})));
  results=rs.filter(r=>r.chunks.length&&duration-r.offset>.05).map(r=>{const type=r.recorder.mimeType.split(';')[0];const ext=type.includes('mp4')?(r.kind==='audio'?'m4a':'mp4'):'webm';const file=new File(r.chunks,'Take-'+takeId+'-'+r.role+'.'+ext,{type});return {...r,chunks:[],file,duration:Math.max(.05,duration-r.offset),previewUrl:URL.createObjectURL(file)}});
  if(!results.length)throw Error('No recorded media received');
  cleanup();takes.replaceChildren();for(const r of results){const row=el('div',r.role+' · '+r.duration.toFixed(1)+'s · '+(r.file.size/1048576).toFixed(1)+' MB ');const media=el(r.kind,'',{controls:true,preload:'metadata',src:r.previewUrl});media.style.cssText='max-width:100%;max-height:120px';row.append(media);takes.append(row)}state='ready';activeTake=takeId;timer.textContent=duration.toFixed(1)+'s recorded';msg.textContent='Review the take. Save assets or insert independent tracks.';update()
 }catch(e){resetTake();msg.textContent=e.message||'Unable to finish recording'}
}
function askUpload(r){return new Promise((resolve,reject)=>{const request=crypto.randomUUID();let timeout;const done=()=>{clearTimeout(timeout);window.removeEventListener('message',receive)};const receive=e=>{if(e.source!==parent||e.origin!==parent.location.origin||e.data?.type!=='sg-v3-recorded-result'||e.data.request!==request)return;done();e.data.error?reject(Error(e.data.error)):resolve(e.data.asset)};window.addEventListener('message',receive);timeout=setTimeout(()=>{done();reject(Error('Upload response timed out; check the Asset Library before retrying.'))},120000);parent.postMessage({type:'sg-v3-recorded-upload',request,file:r.file},parent.location.origin)})}
function targetLane(r){const [kind,i]=roles[r.role];return lanes(kind)[r.role==='camera'&&!results.some(v=>v.role==='screen')?0:i]}
function groupStart(){return Math.max(0,...clips.filter(c=>occupied(c)&&results.some(r=>targetLane(r)===c.parentElement)).map(c=>Number(c.dataset.start)+Number(c.dataset.duration)))}
async function persist(add){if(state!=='ready')return;const inserting=add&&!results.some(r=>r.inserted);if(add&&!inserting){msg.textContent='This take is already inserted.';return}
 if(inserting&&(results.some(r=>!targetLane(r))||clips.length+results.length>100)){msg.textContent='Not enough editable tracks or clip capacity for this take.';return}
 state='saving';update();try{for(const r of results){if(r.id)continue;msg.textContent='Saving '+r.role+'…';const item=await askUpload(r);const asset=registerServerMedia(item,r.file);addMediaCard(asset);r.id=asset.id}
  if(managedReelContext){
   const entry={id:activeTake,name:(window.sgManagedTakes.find(t=>t.id===activeTake)?.name||('Take '+takeNumber)).slice(0,100),script:script.value.slice(0,20000),marks:[...marks],sources:results.map(r=>({id:r.id,role:r.role,duration:r.duration,offset:r.offset}))};
   if(!window.sgManagedTakes.find(t=>t.id===activeTake)&&window.sgManagedTakes.length>=30)throw Error('The master has 30 saved takes. Remove an unused take from the list before saving more.');
   window.sgManagedTakes=[...window.sgManagedTakes.filter(t=>t.id!==activeTake),entry];renderArchive();
  }
  if(inserting){stop();const start=groupStart();for(const r of results){const lane=targetLane(r);const props={clipMuted:r.kind==='video'?1:0,recordingGroup:activeTake};if(r.role==='camera'&&results.some(v=>v.role==='screen'))Object.assign(props,{imageX:65,imageY:65,imageWidth:34,imageHeight:34,fitMode:'fit'});insertClip({asset:r.id,duration:r.duration,properties:props},start+r.offset,lane,false);r.inserted=true}
   for(const m of [0,...marks]){const scene=el('button','Take '+takeNumber+' · '+timeLabel(m));scene.className='scene';scene.dataset.start=String(start+m);$('scenes').append(scene)}position=start;commitEdit();msg.textContent='Take inserted into separate editable tracks. Cloud save to retain the project.'+(results.every(r=>r.kind==='audio')&&!managedReelContext?' Add a video clip before MP4 export.':'');status.textContent=msg.textContent
  }else {if(managedReelContext)commitEdit();msg.textContent='Recording assets saved to your Asset Library; cloud-save the master to keep take metadata.';}
 }catch(e){msg.textContent=e.message||'Save failed; saved sources can be reused on retry.'}finally{state='ready';update()}}
function replaceLinkedTake(){
 if(state!=='ready'||!managedReelContext||results.some(r=>!r.id))return;
 const oldId=selectedClip?.dataset.recordingGroup;
 const old=window.sgManagedTakes.find(t=>t.id===oldId),next=window.sgManagedTakes.find(t=>t.id===activeTake);
 if(!old||!next||oldId===activeTake){msg.textContent='Select a different linked clip on the timeline, then review a saved replacement take.';return;}
 const group=clips.filter(c=>occupied(c)&&c.dataset.recordingGroup===oldId);
 if(!group.length||clips.some(c=>occupied(c)&&c.dataset.recordingGroup===activeTake)){msg.textContent='The replacement take must not already be inserted.';return;}
 const changes=[];
 for(const c of group){
  const previous=old.sources.find(r=>r.id===c.dataset.asset),replacement=previous&&next.sources.find(r=>r.role===previous.role);
  const asset=replacement&&localAssets.get(replacement.id),start=Number(c.dataset.start),duration=Number(c.dataset.duration),trim=previous&&replacement?Number(c.dataset.trim||0)+previous.offset-replacement.offset:-1;
  if(!asset||!Number.isFinite(trim)||trim<-.005||trim+duration>replacement.duration+.005||asset.kind!==roles[previous.role][0]){msg.textContent='Replacement needs matching source roles, loaded assets and enough recording duration to preserve the existing edits.';return;}
  changes.push({c,asset,start,duration,trim:Math.max(0,trim),properties:projectProperties(c),volume:c.dataset.volume,opacity:c.dataset.opacity});
 }
 if(!confirm('Replace '+changes.length+' linked clips in place? Existing timing, edits and original media will be retained.'))return;
 const selection=selectedClip,priorRestoring=restoring;stop();restoring=true;
 try{for(const change of changes){const {c,asset,start,duration,trim,properties,volume,opacity}=change;
  assignAsset(asset,c);Object.assign(c.dataset,properties,{trim,recordingGroup:activeTake});if(volume!==undefined)c.dataset.volume=volume;if(opacity!==undefined)c.dataset.opacity=opacity;placeClip(c,start,duration);
 }}finally{restoring=priorRestoring}
 selectClip(selection);for(const r of results)r.inserted=clips.some(c=>occupied(c)&&c.dataset.recordingGroup===activeTake&&c.dataset.asset===r.id);
 commitEdit();updateClipInputs();msg.textContent='Replacement inserted in place. Original assets and take remain available; cloud-save the master.';
}
window.addEventListener('pagehide',()=>{operation++;for(const r of recorders)if(r.recorder.state!=='inactive')r.recorder.stop();cleanup()});
update();
})();
