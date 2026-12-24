// Editable production starters built on V3 text clips and storyboard.
(() => {
'use strict';
if(!authenticatedEditor)return;
propertyDefaults.recordingGroup='';
propertyDefaults.brightness=0;
let gradeTrial=null;
const gradeFilter=p=>'brightness('+Math.max(0,1+p.brightness/100)+') contrast('+Math.max(.1,1+p.contrast/100)+') saturate('+Math.max(0,1+p.saturation/100)+')';
const videoLanes=()=>laneRows.filter(l=>trackKind(l)==='video');
const originalGeometry=applyMediaGeometry;
applyMediaGeometry=function(player,clip){
 originalGeometry(player,clip);
 if(player.tagName!=='VIDEO')return;
 const upper=clip.parentElement===videoLanes()[1],p=projectProperties(clip);
 player.style.filter=gradeFilter(gradeTrial?.clip===clip&&gradeTrial.proposed?{...p,...gradeTrial.values}:p);
 player.style.left=(upper?p.imageX:0)+'%';player.style.top=(upper?p.imageY:0)+'%';
 player.style.width=(upper?p.imageWidth:100)+'%';
 player.style.height=(upper?p.imageHeight:100)+'%';
 player.style.right='auto';player.style.bottom='auto';player.style.backgroundColor='#000';player.style.zIndex=upper?'-1':'-2';
};
const nativeSync=syncMedia;
syncMedia=function(){
 nativeSync();
 // V1 remains visible behind V2, as in the existing FFmpeg overlay export.
 for(const [clip,player] of mediaPlayers){
  if(player.tagName!=='VIDEO')continue;
  const a=Number(clip.dataset.start),b=a+Number(clip.dataset.duration);
  player.hidden=clip.parentElement.classList.contains('track-muted')||position<a||position>=b;
 }
};
const layoutBox=document.createElement('div');layoutBox.style.cssText='display:grid;gap:5px';
const layoutLabel=document.createElement('label');layoutLabel.textContent='Video 2 overlay';
const layout=document.createElement('select');layout.setAttribute('aria-label','Presenter overlay position');
const locations={'Full canvas':[0,0,100,100],'Bottom right':[65,65,34,34],'Bottom left':[1,65,34,34],'Top right':[65,1,34,34],'Top left':[1,1,34,34],'Bottom band':[0,65,100,35],'Top band':[0,0,100,35],'Left band':[0,0,35,100],'Right band':[65,0,35,100]};
for(const key of Object.keys(locations))layout.add(new Option(key,key));
layoutLabel.append(layout);layoutBox.append(layoutLabel);
const apply=namedButton('Apply overlay placement',()=>{
 if(!selectedClip||selectedClip.parentElement!==videoLanes()[1]||!localAssets.get(selectedClip.dataset.asset))return;
 const [x,y,w,h]=locations[layout.value];
 Object.assign(selectedClip.dataset,{imageX:x,imageY:y,imageWidth:w,imageHeight:h,fitMode:'fit'});
 commitEdit();updateClipInputs();
});
layoutBox.append(apply);motion.append(layoutBox);
for(const [k,label,min,max] of [['imageX','Overlay left (%)',0,99],['imageY','Overlay top (%)',0,99],['imageWidth','Overlay width (%)',1,100],['imageHeight','Overlay height (%)',1,100]])geometryField('video',k,label,min,max);
const upperFields=geometryFields.slice(-4);
const gradeLabel=document.createElement('label');gradeLabel.textContent='Colour grade preset ';
const grade=document.createElement('select');grade.setAttribute('aria-label','Colour grade preset');
const grades={'Neutral':[0,0,0],'Documentary contrast':[12,-10,0],'Vivid commercial':[18,24,3],'Soft portrait':[-12,-8,4],'Muted film':[9,-40,-3],'Monochrome':[10,-100,0],'High contrast':[40,0,0]};
for(const name of Object.keys(grades))grade.add(new Option(name,name));gradeLabel.append(grade);
const gradeActions=document.createElement('div');gradeActions.style.cssText='display:grid;gap:5px';
const gradeStatus=document.createElement('small');gradeStatus.setAttribute('role','status');
function clearGrade(restorePosition=true){if(!gradeTrial)return;const previous=gradeTrial.position;gradeTrial=null;if(restorePosition)position=previous;syncMedia();renderTime();gradeStatus.textContent='';compareGrade.disabled=cancelGrade.disabled=applyGrade.disabled=true;}
function previewGrade(){
 const clip=selectedClip;if(!clip||localAssets.get(clip.dataset.asset)?.kind!=='video'||clip.parentElement.classList.contains('track-muted')){gradeStatus.textContent='Select a visible video clip first.';return;}
 if(gradeTrial?.clip!==clip){clearGrade(false);stop();gradeTrial={clip,position,proposed:true,values:{}};}
 const [contrast,saturation,brightness]=grades[grade.value];gradeTrial.values={contrast,saturation,brightness};gradeTrial.proposed=true;
 const start=Number(clip.dataset.start),duration=Number(clip.dataset.duration);
 if(position<start||position>=start+duration)position=start+duration/2;
 renderTime();gradeStatus.textContent='Temporary grade preview on the selected clip. Apply to retain. Browser colour preview is approximate.';
 compareGrade.textContent='Compare original';compareGrade.disabled=cancelGrade.disabled=applyGrade.disabled=false;
}
const previewGradeButton=namedButton('Preview colour grade',previewGrade);
const compareGrade=namedButton('Compare original',()=>{if(!gradeTrial)return;gradeTrial.proposed=!gradeTrial.proposed;compareGrade.textContent=gradeTrial.proposed?'Compare original':'Compare proposed';syncMedia()});
const cancelGrade=namedButton('Cancel grade preview',()=>clearGrade());
const applyGrade=namedButton('Apply colour grade',()=>{if(!gradeTrial||selectedClip!==gradeTrial.clip)return;Object.assign(gradeTrial.clip.dataset,gradeTrial.values);clearGrade(false);commitEdit();updateClipInputs()});
compareGrade.disabled=cancelGrade.disabled=applyGrade.disabled=true;
grade.onchange=previewGrade;gradeActions.append(gradeLabel,previewGradeButton,compareGrade,cancelGrade,applyGrade,gradeStatus);
motion.append(gradeActions);geometryField('video','brightness','Video brightness',-100,100);
const groupBox=document.createElement('div');groupBox.style.cssText='display:grid;gap:5px';const delta=document.createElement('input');delta.type='number';delta.step='.1';delta.value='0';delta.setAttribute('aria-label','Move linked take by seconds');
const move=namedButton('Move linked take',()=>{const id=selectedClip?.dataset.recordingGroup;if(!id)return;const d=Number(delta.value);const group=clips.filter(c=>occupied(c)&&c.dataset.recordingGroup===id);if(!Number.isFinite(d)||group.some(c=>Number(c.dataset.start)+d<0)){status.textContent='Invalid take movement';return}if(group.some(c=>clips.some(other=>!group.includes(other)&&occupied(other)&&other.parentElement===c.parentElement&&Number(other.dataset.start)<Number(c.dataset.start)+d+Number(c.dataset.duration)&&Number(other.dataset.start)+Number(other.dataset.duration)>Number(c.dataset.start)+d))){status.textContent='Move would overlap another clip';return}for(const c of group)placeClip(c,Number(c.dataset.start)+d,Number(c.dataset.duration));commitEdit();updateClipInputs()});
const unlink=namedButton('Unlink selected clip',()=>{if(selectedClip){selectedClip.dataset.recordingGroup='';commitEdit();updateClipInputs()}});
const trimSeconds=document.createElement('input');trimSeconds.type='number';trimSeconds.min='.01';trimSeconds.step='.1';trimSeconds.value='.5';trimSeconds.setAttribute('aria-label','Linked take trim seconds');
function trimGroup(fromStart){
 const id=selectedClip?.dataset.recordingGroup;if(!id)return;
 const group=clips.filter(c=>occupied(c)&&c.dataset.recordingGroup===id),d=Number(trimSeconds.value);
 if(!Number.isFinite(d)||d<=0||group.some(c=>Number(c.dataset.duration)-d<.05)){status.textContent='Trim must leave each linked clip at least 0.05 seconds long';return}
 stop();for(const c of group){const start=Number(c.dataset.start),duration=Number(c.dataset.duration);if(fromStart)c.dataset.trim=String(Number(c.dataset.trim||0)+d);placeClip(c,start+(fromStart?d:0),duration-d)}
 commitEdit();updateClipInputs()
}
groupBox.append(delta,move,trimSeconds,namedButton('Trim linked start',()=>trimGroup(true)),namedButton('Trim linked end',()=>trimGroup(false)),unlink);motion.append(groupBox);
const oldInputs=updateClipInputs;
updateClipInputs=function(){oldInputs();const isUpper=selectedClip?.parentElement===videoLanes()[1]&&localAssets.get(selectedClip?.dataset.asset)?.kind==='video';layoutBox.hidden=!isUpper;layoutBox.style.display=isUpper?'grid':'none';for(const f of upperFields)f.row.hidden=!isUpper;const video=localAssets.get(selectedClip?.dataset.asset)?.kind==='video';if(gradeTrial&&gradeTrial.clip!==selectedClip)clearGrade(false);gradeActions.style.display=video?'grid':'none';groupBox.style.display=selectedClip?.dataset.recordingGroup?'grid':'none'};
updateClipInputs();
const styles=[
 ['Breaking News','#B91C1C','Headline / update / verified context / next update','Headline|What is confirmed|What is not yet known|Further updates','Update|Location and source|Context|Next verified update','Developing story|Verified facts|What remains unclear|More to follow','News briefing|Key development|Source and context|Summary','Explainer headline|Background|Evidence|What happens next'],
 ['Reporting and Journalism','#164E63','Location / interview / evidence / conclusion','Location|What happened|Interview or evidence|Closing report','Field report|Present situation|Witness or source|Summary','Interview|Question|Response|Context','Local report|Where|Why it matters|Next steps','Evidence report|Main finding|Supporting source|Conclusion'],
 ['Documentary','#334155','Atmosphere / context / detail / reflection','Opening image|Historical context|Human story|Reflection','Landscape|Origin|How it changed|Closing image','Question|Archival context|Evidence|Conclusion','Process|People behind it|Detail|Significance','Place|Past and present|Key moment|Final thought'],
 ['Vlog','#9A3412','Personal hook / experience / highlight / sign-off','Come along|First stop|Favourite moment|See you next time','Day begins|Behind the scenes|Unexpected moment|Wrap-up','My experience|What I tried|What I learned|Takeaway','Destination|Arrival|Exploring|Final impressions','Story time|Setup|Turning point|What I learned'],
 ['Fashion and Lifestyle Influencer','#9D174D','Outfit / fabric / styling / disclosure','Outfit reveal|Fabric and fit|Styling detail|Where to find it','Get ready with me|First look|Accessories|Final look','Style challenge|Before|After|Styling tip','Product feature|Texture|Fit|Shop or learn more','Wardrobe guide|Essential piece|Three styling ideas|Disclosure and CTA'],
 ['Food and Restaurant Influencer','#92400E','Venue / dish / taste / recommendation','Restaurant intro|Signature dish|Taste notes|Visit or menu','First bite|Ingredients|Texture and flavour|Verdict','Food tour|First dish|Favourite dish|Location','Behind the kitchen|Preparation|Plating|Final dish','Menu guide|What to order|Price and portion|Disclosure'],
 ['Travel and Tourism Influencer','#0369A1','Destination / local details / itinerary / CTA','Destination reveal|Things to see|Local tip|Plan your visit','Arrival|Neighbourhood|Scenic highlight|Travel tip','One day here|Morning|Afternoon|Evening','Hidden gem|How to get there|What to expect|Useful tip','Stay guide|Accommodation|Local attractions|Disclosure'],
 ['Chef and Culinary Education','#166534','Ingredients / preparation / technique / serving','Recipe title|Ingredients|Cooking steps|Serve','Chef tip|Preparation|Technique|Final result','Quick recipe|Measurements|Cook time|Plate','Kitchen lesson|Equipment|Method|Safety and serving','Dish reveal|Ingredient breakdown|Step by step|Recipe summary'],
 ['Medical and Healthcare Education','#1D4ED8','Question / verified explanation / diagram / review','Health question|Verified anatomy|Explanation|Sources and review','Myth or fact|What evidence shows|Explanation|Seek qualified advice','Anatomy lesson|Labelled structure|Function|Review sources','Patient education|General concept|Illustrated explanation|Professional guidance','Health literacy|Define the term|What it means|References'],
 ['Technical and Engineering Education','#475569','Question / diagram / process / conclusion','Technical question|Component diagram|How it works|Summary','Machine overview|Key parts|Sequence|Safety and sources','Process overview|Input|Transformation|Output','Troubleshooting concept|Symptom|Diagram|Verified solution','Engineering principle|Illustration|Worked example|References'],
 ['Teaching and Training','#4338CA','Learning objective / example / practice / recap','Learning goal|Explain|Worked example|Recap','Tutorial|Setup|Demonstrate|Try it yourself','Concept|Illustration|Practice item|Takeaway','Lesson|Key vocabulary|Example|Knowledge check','Training task|Show the workflow|Common mistake|Summary'],
 ['Cinematic Commercials','#713F12','Visual promise / product / benefit / CTA','Visual hook|Product reveal|Key benefit|Brand CTA','Hero product|Detail|Use case|Close','Brand story|Problem|Solution|Brand promise','Premium reveal|Craftsmanship|Experience|Discover more','Offer introduction|Product|Value|Terms and CTA'],
 ['Podcast and Interview','#6B21A8','Guest / question / insight / CTA','Guest intro|Question|Key insight|Listen to more','Conversation hook|Topic|Response|Conclusion','Highlight clip|Setup|Answer|Full episode','Expert interview|Speaker name|Evidence and context|Takeaway','Two viewpoints|First perspective|Second perspective|Summary'],
 ['Industrial and Manufacturing','#3F6212','Raw material / process / quality / product','Factory intro|Raw materials|Manufacturing|Quality check','Process hook|Machinery|Assembly|Finished product','Behind the scenes|People|Production|Quality','Product breakdown|Material|How made|Application','Industrial explainer|Inputs|Process steps|Final output'],
 ['Business Coaching and Personal Branding','#854D0E','Insight / framework / practical action / CTA','Insight hook|Business challenge|Framework|Action step','Personal story|Challenge|Lesson|Takeaway','Coaching tip|Why it matters|Practical example|Try it','Framework intro|First principle|Application|Next step','Expert viewpoint|Evidence|Recommendation|Learn more']
];
window.sgReelStyleFamilies=styles.map(s=>({name:s[0],accent:s[1],direction:s[2],variations:s.slice(3).map(v=>v.split("|"))}));
const dlg=document.createElement('dialog');dlg.style.cssText='width:min(760px,94vw);max-height:90vh;overflow:auto;padding:20px';
const heading=document.createElement('h2');heading.textContent='Production styles';
const intro=document.createElement('p');intro.textContent='Choose an editable storyboard and title starter. Add your own licensed media, narration, and supporting graphics; no footage is fabricated.';
const select=document.createElement('select');select.setAttribute('aria-label','Production style');styles.forEach((s,i)=>select.add(new Option(s[0],String(i))));
const variant=document.createElement('select');variant.setAttribute('aria-label','Template variation');
const description=document.createElement('p'),preview=document.createElement('div');preview.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin:12px 0';
const duration=document.createElement('input');duration.type='number';duration.min=1;duration.max=30;duration.value=4;duration.setAttribute('aria-label','Seconds per scene');
let cues=[];
function previewStyle(){const chosen=styles[Number(select.value)],index=Number(variant.value)||0;cues=chosen[3+index].split('|');description.textContent=chosen[2];preview.replaceChildren();for(let i=0;i<cues.length;i++){const tile=document.createElement('div');tile.style.cssText='background:#111;border-top:6px solid '+chosen[1]+';color:white;min-height:108px;padding:10px;display:grid;align-content:'+(['center','end','start','end'][i])+';gap:6px';const label=document.createElement('small');label.textContent='Scene '+(i+1);const input=document.createElement('textarea');input.value=cues[i];input.rows=2;input.maxLength=160;input.setAttribute('aria-label','Scene '+(i+1)+' editable title');input.oninput=()=>cues[i]=input.value;tile.append(label,input);preview.append(tile)}}
function variants(){variant.replaceChildren(...styles[Number(select.value)].slice(3).map((v,i)=>new Option(v.split('|')[0],String(i))));previewStyle()}
select.onchange=variants;variant.onchange=previewStyle;variants();
const add=namedButton('Add editable scenes and titles',()=>{const seconds=Number(duration.value);if(!Number.isFinite(seconds)||seconds<1||seconds>30||cues.some(v=>!v.trim())){description.textContent='Enter all titles and a duration between 1 and 30 seconds.';return}if(clips.length+cues.length>100){description.textContent='Project clip limit reached';return}
 const chosen=styles[Number(select.value)];const texts=laneRows.filter(l=>trackKind(l)==='text');
 let start=Math.max(0,...clips.filter(occupied).map(c=>Number(c.dataset.start)+Number(c.dataset.duration)),...[...$('scenes').children].map(s=>Number(s.dataset.end||s.dataset.start||0)));
 const first=start;for(let i=0;i<cues.length;i++){const lane=texts[i%2]||texts[0],scene=document.createElement('button');scene.className='scene';scene.textContent=cues[i];scene.dataset.start=String(start);scene.dataset.end=String(start+seconds);$('scenes').append(scene);
 const styling='color:#ffffff;font-size:22px;font-weight:bold;background-color:'+chosen[1]+';padding:5px;top:'+(i===0?'22':i===3?'72':'60')+'%;max-width:88%;';
 const textState={text:cues[i],style:styling,animation:i===0?'Fade':'None',animationDuration:i===0?.4:0};
 insertClip({text:textState,duration:seconds},start,lane,false);
 const index=textClips.indexOf(selectedClip);if(index>=0){textStates[index]={...textState};textNodes[index].style.cssText=styling;showText()}
 start+=seconds}
 position=first;commitEdit();dlg.close();status.textContent=chosen[0]+': '+cues.length+' editable starter scenes added; assign footage and audio.'});
dlg.append(heading,intro,select,variant,description,preview,duration,add,namedButton('Close',()=>dlg.close()));document.body.append(dlg);
document.querySelector('main>.toolbar').append(namedButton('Production styles',()=>{stop();dlg.showModal()}));
renderTime();
})();
