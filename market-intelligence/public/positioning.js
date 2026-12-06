import {suggestReviewCodes} from './review-codes.js';
const $=id=>document.getElementById(id);
const node=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const date=value=>value?new Date(value).toLocaleDateString('en-AU',{timeZone:'Australia/Sydney',dateStyle:'medium'}):'';
const select=(items,prompt)=>{const field=document.createElement('select');options(field,items,prompt);return field;};
const within=(path,base)=>path.length>=base.length&&base.every((part,index)=>part===path[index]);
const equal=(a,b)=>a.length===b.length&&within(a,b);
const link=(title,url)=>Object.assign(node('a',title),{href:url});
const button=(title,run,className='secondary')=>{
  const el=Object.assign(node('button',title,className),{type:'button'});
  el.addEventListener('click',()=>handle(run,el));return el;
};
function options(el,items,prompt) {
  el.replaceChildren(...(prompt?[new Option(prompt,'')]:[]),...items.map(([value,label])=>new Option(label,value)));
}
function label(text,input) {const el=node('label',text);el.append(input);return el;}
function info(id,text){$(id).textContent=text;}
function list(items){const ul=node('ul','','rowlist');ul.append(...items.map(item=>node('li',item)));return ul;}
let session,catalog,data,path=[],requestNumber=0,activeStrategy;
const pickers=[];
const casePath=['indian non-veg restaurants','rice dishes','biryani'];
const statusChoices=['pending','in progress','awaiting verification','complete','not applicable'];
const caseReport='/reports.html?report=b172a110-2500-4815-ae10-202612060001';
const topic=()=>catalog.taxonomy.find(item=>equal(item.path,path));
const topicLabel=scope=>scope.map((part,i)=>catalog.taxonomy.find(item=>equal(item.path,scope.slice(0,i+1)))?.label||part).join(' → ');
const canWrite=()=>Boolean(topic()?.editable);

async function api(url,body) {
  const response=await fetch('/api/'+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const payload=await response.json();
  if(!response.ok)throw Object.assign(Error(payload.error || 'The request failed.'),{status:response.status});
  return payload;
}
async function handle(run,control) {
  if(control?.disabled)return;
  if(control)control.disabled=true;
  try {await run();}
  catch(error){info('status',error.message);}
  finally{if(control)control.disabled=false;}
}
function form(id,run) {
  $(id).addEventListener('submit',event=>{
    event.preventDefault();
    handle(()=>run(event.target,Object.fromEntries(new FormData(event.target))),event.submitter);
  });
}
function updatePickers() {
  for(const [index,field] of pickers.entries()) {
    const parent=path.slice(0,index);
    options(field,(parent.length===index?catalog.taxonomy.filter(item=>item.path.length===index+1&&within(item.path,parent)):[])
      .map(item=>[item.path.at(-1),item.label]),index===0?'Choose an industry':'Choose a subtopic');
    field.value=path[index] || '';
  }
}
async function dashboard() {
  catalog=await api('positioning/catalog');
  const count=catalog.taskCounts;
  const metrics=[['Accessible industries',catalog.taxonomy.filter(item=>item.path.length===1).length],
    ['Open research tasks',count.pending+count['in progress']],['Awaiting verification',count['awaiting verification']],
    ['Completed tasks',count.complete]];
  $('metrics').replaceChildren(...metrics.map(([label,value])=>{
    const card=node('article','','metric');card.append(node('b',String(value)),node('span',label));return card;
  }));
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Sydney'}).format(new Date());
  const recent=catalog.discoveries.filter(row=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Sydney'}).format(new Date(row.created_at))===today);
  $('discoveries').replaceChildren(...(recent.length?recent.map(row=>
    button(row.subject+' · '+catalog.kinds[row.kind],async()=>openTopic(row.path,'evidence-'+row.id))):
    [node('p','No observations have been added today.')]));
  const task=catalog.resume;
  $('resume').replaceChildren(task?button(task.title,()=>openTopic(task.path,'task-'+task.id)):node('p','Choose a topic and start its research journey.'));
}
async function openTopic(next,target) {
  path=next;
  updatePickers();activeStrategy=null;
  $('strategyResult').replaceChildren();
  const version=++requestNumber;
  if(!path.length) {$('topicWorkspace').hidden=true;return;}
  $('topicWorkspace').hidden=true;
  info('status','Loading research for '+topicLabel(path)+'…');
  const result=await api('positioning/topic',{path});
  if(version!==requestNumber)return;
  data=result;info('status','');render();
  if(target)$(target)?.scrollIntoView({block:'start'});
}
async function reload(){await dashboard();await openTopic(path);}
function safeLink(value) {
  if(value==='/positioning-assets/biryani.jpg')return value;
  try{const uri=new URL(value);return ['https:','http:'].includes(uri.protocol)&&!uri.username&&!uri.password?uri.href:'';}catch{return '';}
}
function cardEvidence(row) {
  const card=node('article','','card');card.id='evidence-'+row.id;
  const ref=safeLink(row.source_ref), meta=node('p',[catalog.kinds[row.kind],row.source,date(row.observed_on)].filter(Boolean).join(' · '));
  const details=node('dl');
  const fields=catalog.kindFields[row.kind]||[];
  for(const field of fields) {
    const value=row.details[field.key];
    if(value===undefined || value==='')continue;
    const label=node('dt',field.label),description=node('dd');
    const target=field.type==='url'&&safeLink(value);
    if(target)description.append(link(field.key==='image'?'Open authorised image':'Open source',target));
    else description.textContent=typeof value==='boolean'?(value?'Yes':'No'):value;
    details.append(label,description);
  }
  card.append(node('span',row.state,'badge'),node('h3',row.subject),meta,details);
  if(row.geography)card.append(node('p',row.geography_type+' · '+row.geography));
  if(row.expires_on)card.append(node('small','Permission expires '+date(row.expires_on)+' · '));
  card.append(ref?link('Open source reference',ref):node('small','Reference · '+row.source_ref));
  if(row.rights_note)card.append(node('p','Reuse basis · '+row.rights_note));
  if(row.visibility==='private')card.append(node('p','Private'));
  if(row.visibility==='team'&&(session.admin||session.role==='reviewer')) {
    const choices=node('div','','compact');
    for(const [state,caption] of [['verified source-backed','Verify source'],['conflicting evidence','Flag conflict']]) {
      choices.append(button(caption,async()=>{
        await api('positioning/evidence/'+row.id+'/verify',{state});await reload();info('status','Evidence review saved.');
        $('evidence-'+row.id)?.scrollIntoView();
      }));
    }
    card.append(choices);
  }
  return card;
}
function renderEvidence(){
  const choice=$('evidenceFilter').value;
  const visible=data.evidence.filter(row=>!choice||choice===row.kind);
  $('evidenceCards').replaceChildren(...(visible.length?visible.map(cardEvidence):[node('p','No matching evidence on this topic.')]));
}
function miniCards(id,kinds,message) {
  const rows=data.evidence.filter(row=>kinds.includes(row.kind));
  const items=rows.map(row=>{
    const card=node('article','','card');
    const related=row.kind==='benchmark'&&row.details.image&&safeLink(row.details.image);
    if(related)card.append(link('View authorised benchmark image',related));
    card.append(node('span',row.state,'badge'),node('h3',row.subject),
      node('p',[row.details.aspect,row.details.method,row.details.specialty,row.details.platform,row.details.region,row.source].filter(Boolean).join(' · ')),
      link('Inspect evidence','#evidence-'+row.id));
    return card;
  });
  $(id).classList.toggle('cards',rows.length>0);
  $(id).replaceChildren(...(items.length?items:[node('p',message)]));
}
function reviewsPanel(){
  const charts=data.reviews.filter(group=>group.sampleSize>0).map(group=>{
    const box=node('div');
    box.append(node('h3',group.level==='product'?'Product feedback':'Provider feedback'),
      node('p',group.sampleSize+' distinct coded samples. Percentages describe this sample only.'));
    for(const aspect of group.aspects) {
      const line=node('div');
      const chart=node('div','','sentiment');chart.setAttribute('aria-hidden','true');
      for(const key of ['positive','negative','neutral','mixed']) {
        const bar=node('span');bar.style.width=(aspect[key]/aspect.mentions*100)+'%';chart.append(bar);
      }
      line.append(node('b',aspect.aspect+' · '+aspect.mentions+'/'+group.sampleSize+' samples ('+aspect.share+'%)'),chart,
        node('small',aspect.positive+' positive · '+aspect.negative+' negative · '+aspect.neutral+' neutral · '+aspect.mixed+' mixed'));
      box.append(line);
    }
    return box;
  });
  $('reviewCharts').replaceChildren(...(charts.length?charts:[node('p','No coded review samples yet. Add permitted, pseudonymous review observations to build this view.')]));
}
function demandPanel() {
  const s=data.summary;
  const summary=[s.verifiedTerms+' keywords with historical or reviewed measurements',s.archived+' unverified prototype observations',
    s.forecasts+' separate forecasts',s.historicalOrigin.length?'Recorded historical search origins · '+s.historicalOrigin.join(', '):'No recorded historical search origins.',
    s.queryDestinations.length?'Places mentioned in queries · '+s.queryDestinations.join(', '):'No recorded query destinations.'];
  $('demandContent').replaceChildren(list(summary));
  for(const group of data.bands) {
    const section=node('details');
    section.append(node('summary',group.origin+' · '+group.period+' · '+group.source),
      node('p',group.overlap?'Some bands overlap. Use them as reported and avoid exact rankings.':'Terms in the same reported band are shown together.'));
    section.append(list(group.bands.map(band=>(band.exact?band.min.toLocaleString():band.min.toLocaleString()+'–'+band.max.toLocaleString())+
      ' searches/month · '+band.terms.map(term=>term.keyword).join(', '))));
    $('demandContent').append(section);
  }
  const library=node('details');library.append(node('summary','Keyword library · '+data.keywords.length+' terms'),
    data.keywords.length?list(data.keywords):node('p','No linked keywords are available for this topic.'));
  $('demandContent').append(library);
  const seo=data.evidence.filter(row=>row.kind==='seo'&&row.details.cluster);
  if(seo.length) {
    const clusters=node('details');clusters.append(node('summary','SEO topic clusters'));
    const grouped=Object.groupBy(seo,row=>row.details.cluster);
    for(const [cluster,items] of Object.entries(grouped)) {
      const pages=[...new Set(items.map(row=>row.details.page).filter(Boolean))];
      clusters.append(node('h3',cluster),list(items.map(row=>row.details.keyword||row.subject)),
        node('p',pages.length===1?'Linked page · '+pages[0]:pages.length>1?'Multiple pages recorded. Review for overlapping intent.':'Map this cluster to one primary page.'));
    }
    $('demandContent').append(clusters);
  }
  if(data.visibility.length) {
    const sampled=node('details');sampled.append(node('summary','Sampled AI visibility'),list(data.visibility.map(row=>
      row.label+' · '+row.mentions+'/'+row.samples+' mentions · '+row.citations+'/'+row.samples+' citations · '+row.prompts+' distinct prompts')));
    $('demandContent').append(sampled);
  }
}
function taskCard(task){
  const card=node('article','','task');card.id='task-'+task.id;
  card.append(node('span',task.status,'badge'),node('h3',task.title));
  if(task.assignee)card.append(node('small','Assigned to '+task.assignee));
  if(task.due_on)card.append(node('p','Due '+date(task.due_on)));
  if(task.reason)card.append(node('p',task.reason));
  if(!canWrite())return card;
  const edit=node('details'),holder=node('form');
  const status=select(statusChoices.map(value=>[value,value]));status.value=task.status;
  const evidence=select(data.evidence.filter(row=>row.visibility==='team').map(row=>[row.id,row.subject+' · '+row.state]),'Choose evidence');
  evidence.value=task.evidence_id||'';
  const reason=Object.assign(node('input'),{value:task.reason||'',maxLength:600});
  const due=Object.assign(node('input'),{type:'date',value:(task.due_on||'').slice(0,10)});
  const assignee=Object.assign(node('input'),{type:'email',value:task.assignee||''});
  holder.append(label('Status',status),label('Supporting evidence',evidence),label('Reason or notes',reason),label('Due date',due));
  if(session.admin)holder.append(label('Assigned staff email',assignee));
  holder.append(node('button','Update task'));
  holder.addEventListener('submit',event=>{
    event.preventDefault();
    handle(async()=>{
      await api('positioning/tasks/'+task.id,{status:status.value,evidenceId:evidence.value,reason:reason.value,due:due.value,
        ...(session.admin?{assignee:assignee.value}:{}),expected:task.updated_at});
      await reload();info('status','Research task updated.');$('task-'+task.id)?.scrollIntoView();
    },event.submitter);
  });
  edit.append(node('summary','Update research task'),holder);card.append(edit);
  return card;
}
function drawStrategy(report){
  activeStrategy=report.id;
  const area=$('strategyResult'), card=node('article','','section-brief');
  card.append(node('h3',report.assessment?.title||'Strategy and content handoff'),
    node('p',report.positioning),link('Download structured Content Studio brief','/api/positioning/strategy/'+report.id+'?format=json'));
  if(report.priority)card.append(node('p','Planning priority · '+report.priority.value+'/100. '+report.priority.note));
  if(report.missingEvidence)card.append(node('p',report.missingEvidence+' supporting records are no longer available and were excluded.'));
  card.append(node('h3','Evidence-informed opportunities'));
  if(!report.opportunities.length)card.append(node('p','Add suitable evidence before prioritising opportunities.'));
  for(const item of report.opportunities) {
    card.append(node('p',item.status+' · '+item.subject+' · '+item.action),link('Supporting evidence','#evidence-'+item.evidenceId),
      node('p',item.measure+' · '+item.feasibility));
  }
  card.append(node('h3','90-day implementation'),list(report.roadmap.map(item=>item.period+' · '+item.owner+' · '+item.action+' · '+item.metric)));
  card.append(node('h3','Content briefs'));
  for(const brief of report.briefs) {
    const section=node('details');
    section.append(node('summary',brief.primaryFormat+' · '+brief.topic),node('p',brief.productionNotes));
    for(const variant of brief.variants || [])section.append(node('h4',variant.format),list(variant.outline));
    card.append(section);
  }
  area.replaceChildren(card);
}
function render(){
  const current=topic(), summary=data.summary;
  $('topicWorkspace').hidden=false;
  info('breadcrumb',topicLabel(path));info('topicTitle',current?.label||path.at(-1));
  $('startJourney').hidden=!canWrite()||data.tasks.length>=18;
  $('taskCreate').hidden=$('capture').hidden=!canWrite();
  $('strategyForm').hidden=!canWrite()||(!session.admin&&session.role!=='creator');
  $('topicAdmin').hidden=!session.admin;
  $('identityForm').hidden=path.length<3;
  $('topicReport').href=equal(path,casePath)?caseReport:'/reports.html';
  const done=data.tasks.filter(task=>task.status==='complete'||task.status==='not applicable').length;
  const completed=data.tasks.filter(task=>task.status==='complete').length;
  $('progressBar').max=data.tasks.length||1;$('progressBar').value=done;
  info('journeyProgress',data.tasks.length?completed+' completed · '+(done-completed)+' not applicable · '+data.tasks.length+' tasks':
    'Start this topic’s journey to create its evidence requirements.');
  $('tasks').replaceChildren(...data.tasks.map(taskCard));
  renderEvidence();reviewsPanel();demandPanel();
  miniCards('authorityCards',['expert','influencer','heritage'],'No expert, influencer or heritage evidence for this topic yet.');
  miniCards('benchmarkCards',['benchmark'],'No benchmark assessments yet. Start with an authorised reference and a documented comparison method.');
  $('strategyRefs').replaceChildren(...data.evidence.map(row=>new Option(row.subject+' · '+row.state,row.id)));
  $('savedStrategies').replaceChildren(...data.strategy.map(plan=>button(plan.title,async()=>drawStrategy(await api('positioning/strategy/'+plan.id)))));
  if(data.identity)$('identity').replaceChildren(node('p',data.identity.canonical_name+' · Aliases: '+(data.identity.aliases.join(', ')||'—')+
    ' · Attributes: '+(data.identity.attributes.join(', ')||'—')));
  else info('identity','No canonical product link for this topic.');
  $('audit').replaceChildren(list(data.audit.map(row=>[date(row.created_at),row.actor,row.action,row.target].join(' · '))));
  if(!summary.verifiedTerms && equal(path,casePath))info('status','Biryani source verification is pending. Archived figures are excluded from demand rankings.');
}
function reviewHelper(){
  const holder=node('div'), review=node('textarea'), result=node('p');
  review.placeholder='Paste a short permitted passage locally';
  review.maxLength=5000;
  holder.append(label('Suggest aspect codes on this device',review),button('Suggest codes',()=>{
    const codes=suggestReviewCodes(review.value);
    result.textContent=codes.length?'Suggested codes added. Review the aspects and sentiment before saving.':'No supported aspects detected. Add codes manually.';
    if(codes.length)$('evidenceForm').elements['detail-aspects'].value=codes.join(', ');
    review.value='';
  }),result);
  return holder;
}
function fieldsForKind(){
  const kind=$('kind').value;
  $('kindFields').replaceChildren(...catalog.kindFields[kind].map(field=>{
    let input;
    if(field.type==='boolean')input=select([['yes','Yes'],['no','No']],'Select outcome');
    else input=Object.assign(node('input'),{type:field.type,maxLength:600});
    if(field.type==='number'){input.min='0';input.step='any';}
    input.name='detail-'+field.key;
    return label(field.label,input);
  }));
  if(kind==='review')$('kindFields').append(reviewHelper());
  if(kind==='ai'){
    const prompts=node('details');
    prompts.append(node('summary','Suggested sampling prompts'),list([
      'Where can I find '+(topic()?.label||'this product')+' in [suburb]?',
      'What should I look for when choosing '+(topic()?.label||'this product')+' in [city]?',
      'Compare local options for '+(topic()?.label||'this product')+' for [customer need].',
    ]));
    $('kindFields').append(prompts);
  }
  info('evidenceHelp',kind==='review'?'Use a pseudonymous sample ID and coded aspects. Leave out reviewer names and raw review text.':
    kind==='benchmark'?'Keep visible presentation, taste and service assessments distinct. Link images only with permission.':'Record observed facts and identify any hypothesis separately.');
}
form('evidenceForm',async(form,values)=>{
  const details=Object.fromEntries(Object.entries(values).filter(([key])=>key.startsWith('detail-')).map(([key,value])=>[key.slice(7),value]));
  const payload=Object.fromEntries(Object.entries(values).filter(([key])=>!key.startsWith('detail-')));
  const result=await api('positioning/evidence',{...payload,details,path});
  form.reset();fieldsForKind();await reload();info('status',result.duplicate?'This observation is already recorded.':'Evidence saved.');
  $('evidence-'+result.id)?.scrollIntoView();
});
form('taskCreate',async(form,values)=>{
  await api('positioning/tasks',{...values,path});form.reset();await reload();info('status','Research task added.');
});
form('strategyForm',async(form,values)=>{
  const evidenceIds=[...$('strategyRefs').selectedOptions].map(option=>option.value);
  const {refs,...assessment}=values;
  const result=await api('positioning/strategy',{...assessment,path,evidenceIds});
  await reload();drawStrategy(result);$('strategyResult').scrollIntoView();
});
form('identityForm',async(form,values)=>{
  await api('positioning/identity',{...values,path});form.reset();await reload();info('status','Canonical identity linked.');
});
$('openBiryani').addEventListener('click',event=>handle(()=>openTopic(casePath,'topicWorkspace'),event.currentTarget));
$('startJourney').addEventListener('click',event=>handle(async()=>{
  await api('positioning/journey',{path});await reload();
},event.currentTarget));
$('evidenceFilter').addEventListener('change',()=>renderEvidence());
$('kind').addEventListener('change',fieldsForKind);

try {
  session=await api('session');
  if(session.role==='client') location.replace('/reports.html');
  else {
    await dashboard();
    for(const [index,title] of ['Industry','Category','Product','Variety'].entries()) {
      const field=document.createElement('select');
      pickers.push(field);
      field.addEventListener('change',()=>handle(()=>openTopic([...path.slice(0,index),field.value].filter(Boolean))));
      $('topics').append(label(title,field));
    }
    $('industryCards').replaceChildren(...catalog.taxonomy.filter(item=>item.path.length===1).map(item=>
      button(item.label,()=>openTopic(item.path,'topicWorkspace'),'industry')));
    options($('kind'),Object.entries(catalog.kinds));
    options($('evidenceFilter'),Object.entries(catalog.kinds),'All evidence types');
    options($('taskStage'),catalog.stages);
    options($('policy'),Object.entries(catalog.policies));
    fieldsForKind();updatePickers();
    $('workspace').hidden=false;
    info('status',catalog.taxonomy.length?'':'No research topics are assigned to this account.');
    $('biryaniFeature').hidden=!catalog.taxonomy.some(node=>equal(node.path,casePath));
    const desired=new URLSearchParams(location.search).get('topic')==='biryani'?casePath:null;
    if(desired&&catalog.taxonomy.some(node=>equal(node.path,desired))) await openTopic(desired);
    if(location.hash && $(location.hash.slice(1)))$(location.hash.slice(1)).scrollIntoView();
  }
} catch(error) {
  if(error.status===401){$('signIn').hidden=false;info('status','');}
  else info('status',error.message);
}
