const $=id=>document.getElementById(id);
const element=(tag,text,classes)=>Object.assign(document.createElement(tag),{textContent:text ?? '',className:classes || ''});
const text=(id,message)=>{ $(id).textContent=message; };
const equal=(a,b)=>a.length===b.length && a.every((value,index)=>value===b[index]);
const within=(path,base)=>path.length>=base.length && base.every((value,index)=>value===path[index]);
const selected=el=>[...el.selectedOptions].map(option=>option.value).filter(Boolean);
const caseId='b172a110-2500-4815-ae10-202612060001';
let session,catalog,current,importDraft,step=0;
const fields=[...document.querySelectorAll('[data-step]')];
const taxonomySelects=[];
const geographicLevels=['country','state','city','suburb'];
const placeFilters=()=>Object.fromEntries(geographicLevels.flatMap(key=>$('geo-'+key)?.value?[[key,$('geo-'+key).value]]:[]));
const date=value=>value ? new Date(value).toLocaleDateString('en-AU',{timeZone:'Australia/Sydney',dateStyle:'medium'}):'Unavailable';
const pathLabel=path=>path.map((part,i)=>catalog.taxonomy.find(node=>equal(node.path,path.slice(0,i+1)))?.label || part).join(' → ');

async function api(path,body) {
  const response=await fetch('/api/'+path,body===undefined?{}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  const data=await response.json();
  if (!response.ok) throw Error(data.error || 'The request failed.');
  return data;
}
function optionList(select,rows,empty) {
  const previous=selected(select);
  select.replaceChildren(...(empty?[new Option(empty,'')]:[]),...rows.map(([key,label])=>new Option(label,key)));
  if (previous.length) {
    for (const option of select.options) option.selected=previous.includes(option.value);
    if (!select.multiple && select.selectedIndex<0) select.selectedIndex=0;
  }
}
function scopePath() {return taxonomySelects.map(select=>select.value).filter(Boolean);}
function scopeOptions() {
  for (const [index,select] of taxonomySelects.entries()) {
    const parent=taxonomySelects.slice(0,index).map(input=>input.value).filter(Boolean);
    const options=parent.length===index?catalog.taxonomy.filter(node=>node.path.length===index+1 && within(node.path,parent)):[];
    optionList(select,options.map(node=>[node.path.at(-1),node.label]),index?'All within topic':'Choose industry or all');
  }
  const path=scopePath();
  let available=catalog.options.filter(row=>within(row.path,path));
  const choices=values=>[...new Set(values.filter(Boolean))].sort().map(value=>[value,value]);
  for (const key of geographicLevels) {
    const select=$('geo-'+key);
    optionList(select,choices(available.map(row=>row.places?.[key])),'All recorded '+key+' values');
    if(select.value) available=available.filter(row=>row.places?.[key]===select.value);
  }
  optionList($('geography'),choices(available.map(row=>row.geo).filter(value=>value!=='Unspecified')),'All recorded origins');
  const period=choices(available.map(row=>row.period)).reverse();
  optionList($('period'),period,'All periods');
  optionList($('comparison'),period,'No comparison');
  optionList($('sources'),choices(available.map(row=>row.source)));
  optionList($('keywords'),choices([...catalog.keywords.filter(row=>within(row.path,path)).map(row=>row.key),...available.map(row=>row.keyword)]));
}
function checks(target,entries,checked) {
  $(target).replaceChildren(...entries.map(([key,label])=>{
    const container=element('label');
    const input=document.createElement('input');
    input.type='checkbox';input.value=key;input.checked=checked.includes(key);
    container.append(input,document.createTextNode(' '+label));
    return container;
  }));
}
function resetSections() {
  const included=catalog.formats.find(format=>format.key===$('format').value)?.sections || Object.keys(catalog.sections);
  checks('sections',Object.entries(catalog.sections),included);
}
function config() {
  const fields=Object.fromEntries(new FormData($('wizard')));
  return {...fields,path:scopePath(),places:placeFilters(),sources:selected($('sources')),keywords:selected($('keywords')),
    sections:[...$('sections').querySelectorAll('input:checked')].map(item=>item.value)};
}
function renderMetrics(id,items) {
  $(id).replaceChildren(...items.map(([label,value])=>{
    const card=element('article');
    card.append(element('b',value),element('span',label));
    return card;
  }));
}
const percent=number=>number===null?'Unavailable':number+'%';

function dashboard() {
  const s=catalog.dashboard;
  renderMetrics('kpis',[
    ['Industries measured',s.counts[0]],['Categories measured',s.counts[1]],['Products measured',s.counts[2]],
    ['Varieties measured',s.counts[3]],['Measured keywords',s.keywordCount],['Search origins',s.origins.length],
    ['Available observations',s.observations],['Keyword coverage',percent(s.coverage)],['Readings requiring refresh',s.stale],
  ]);
  text('lastUpdate','Last recorded update · '+date(s.recent));
  text('coverageText',s.expected?s.covered+' of '+s.expected+' library keywords have verified demand. '+s.unverified+
    ' prototype records and '+s.forecast+' forecast records are excluded from keyword coverage.':'No keyword target is currently available to this account.');
}
function readiness(document) {
  const s=document.summary;
  const items=[
    s.verified+' verified readings, '+s.ranges+' reported as ranges.',
    'Coverage · '+s.covered+' of '+s.expected+' selected keywords · '+percent(s.coverage)+'.',
    'Archive · '+s.unverified+' unverified prototype readings and '+s.forecast+' forecast records in this selection.',
    'Quality · '+s.stale+' readings due for refresh and '+s.incompleteForecasts+' forecast records with unspecified location or keyword.',
    'Available verified periods · '+(s.periods.join(', ') || 'none')+'.',
    'Available verified origins · '+(s.origins.join(', ') || 'none')+'.',
    'Available sections · '+(document.readiness.available.map(key=>catalog.sections[key]).join(', ') || 'none')+'.',
    'Sections requiring evidence · '+(document.readiness.requiringEvidence.map(key=>catalog.sections[key]).join(', ') || 'none')+'.',
    ...document.gaps,
  ];
  $('readiness').replaceChildren(...items.map(item=>element('p',item)));
}
function showStep() {
  fields.forEach((field,index)=>{field.hidden=index!==step;});
  $('back').hidden=step===0;
  $('next').hidden=step===fields.length-1;
  text('stepCount','Step '+(step+1)+' of '+fields.length);
}
async function nextStep() {
  if (step===3 || step===4) {
    const result=await api('reports/preview',config());
    readiness(result.document);
  }
  step=Math.min(step+1,fields.length-1);
  showStep();
}
function action(id,status,handler,event='click') {
  $(id).addEventListener(event,async e=>{
    e.preventDefault();
    try {await handler(e);} catch(error) {text(status,error.message);}
  });
}

async function loadReports() {
  const list=await api('reports');
  $('reports').replaceChildren(...list.map(report=>{
    const card=element('article',null,'reportCard');
    const link=element('a',report.title);
    link.href='?report='+report.id+'#viewer';
    link.addEventListener('click',async event=>{
      event.preventDefault();
      try {await openReport(report.id);} catch(error) {text('status',error.message);}
    });
    card.append(link,element('p','Version '+report.version+' · '+date(report.modifiedAt)+(report.isCase?' · Biryani case study':'')));
    return card;
  }));
  if (!list.length) $('reports').append(element('p','No saved reports are available to this account.'));
}
function drawChart(rows) {
  const chart=element('div',null,'chart');
  const maximum=Math.max(1,...rows.map(row=>row.metric.max));
  chart.append(element('p','Reported historical monthly searches by keyword. Gold marks show exact counts from zero or the bounds of reported ranges.'));
  for (const row of rows) {
    const block=element('div');
    const label=element('b',row.keyword+' · '+row.volume);
    const track=element('div',null,'track');
    track.setAttribute('aria-hidden','true');
    const mark=element('span',null,'mark');
    const start=row.metric.exact?0:row.metric.min/maximum*100;
    mark.style.left=start+'%';mark.style.width=Math.max(0,row.metric.max/maximum*100-start)+'%';
    mark.title=row.keyword+' · '+row.volume+' searches/month';
    track.append(mark);
    block.append(label,track,element('small',[row.geo,row.period,row.source].filter(Boolean).join(' · ')));
    if (row.id && session.role!=='client') block.append(evidenceLink(row.id));
    chart.append(block);
  }
  return chart;
}
function comparisonChart(rows) {
  const chart=element('div',null,'chart');
  const maximum=Math.max(1,...rows.flatMap(row=>[row.previous,row.current]));
  for(const row of rows) {
    const block=element('div');
    block.append(element('b',row.keyword),element('small',[row.geo,row.source,'monthly searches'].filter(Boolean).join(' · ')));
    for (const [label,value,reference] of [['Comparison',row.previous,row.previousId],['Selected period',row.current,row.currentId]]) {
      block.append(element('small',label+' · '+value));
      const track=element('div',null,'track'), mark=element('span',null,'mark');
      mark.style.left='0';mark.style.width=(100*value/maximum)+'%';mark.title=label+' · '+value;
      if(label==='Comparison') mark.style.background='#74664e';
      track.setAttribute('aria-hidden','true');track.append(mark);block.append(track);
      if(reference && session.role!=='client') block.append(evidenceLink(reference));
    }
    chart.append(block);
  }
  return chart;
}
function coordinatePlot(points) {
  const frame=element('div'),plot=element('div',null,'coordinatePlot'),details=element('div');
  const lat=points.map(point=>point.lat),lon=points.map(point=>point.lon);
  const west=Math.min(...lon),south=Math.min(...lat);
  const scaleX=Math.max(.01,Math.max(...lon)-west),scaleY=Math.max(.01,Math.max(...lat)-south);
  for(const point of points) {
    const button=element('button',point.label);
    button.type='button';
    button.style.left=(10+75*(point.lon-west)/scaleX)+'%';button.style.bottom=(10+75*(point.lat-south)/scaleY)+'%';
    button.title=point.lat+', '+point.lon+' · '+point.volume+' searches/month';
    button.addEventListener('click',()=>{
      details.replaceChildren(element('p',point.label+' · '+button.title));
      if(point.id && session.role!=='client') details.append(evidenceLink(point.id));
    });
    plot.append(button);
  }
  frame.append(element('p','Recorded search origins · North up, east right · Source coordinates only'),plot,details);
  return frame;
}
function matrixChart(matrix) {
  const frame=element('div');
  const plot=element('div',null,'matrixPlot');
  const detail=element('div');
  const maxX=Math.max(1,...matrix.points.map(point=>point.demand))*1.17;
  const maxY=Math.max(1,...matrix.points.map(point=>point.sellers))*1.17;
  plot.style.setProperty('--threshold-x',(100*matrix.x/maxX)+'%');
  plot.style.setProperty('--threshold-y',(100*matrix.y/maxY)+'%');
  for (const point of matrix.points) {
    const button=element('button',point.label);
    button.type='button';
    button.style.left=(100*point.demand/maxX)+'%';button.style.bottom=(100*point.sellers/maxY)+'%';
    button.title=point.demand+' monthly searches · '+point.sellers+' verified sellers';
    button.addEventListener('click',()=>{
      detail.replaceChildren(element('p',point.label+' · '+button.title));
      if(session.role!=='client') detail.append(...point.refs.map(evidenceLink));
    });
    plot.append(button);
  }
  frame.append(element('p','Vertical: verified sellers · Horizontal: monthly searches'),plot,detail);
  return frame;
}
async function importHistory() {
  const files=await api('research-files');
  $('importArchive').replaceChildren(...files.map(file=>{
    const item=element('details'), download=element('a','Download original');
    download.href='/api/research-files/'+file.id;
    item.append(element('summary',file.filename+' · '+date(file.created_at)),
      download,element('pre',JSON.stringify(file.result,null,2)));
    return item;
  }));
}
function evidenceLink(id) {
  const row=current.evidence.find(item=>String(item.id)===String(id));
  const details=element('details');
  details.append(element('summary','Evidence #'+id),element('pre',row?JSON.stringify(row,null,2):'This observation is outside the exported evidence snapshot.'));
  return details;
}
function hierarchyTree(nodes,depth) {
  const root=element('ul');
  for(const node of nodes.filter(node=>node.path.length===depth)) {
    const item=element('li'), children=nodes.filter(child=>child.path.length>depth && within(child.path,node.path));
    if (children.length) {
      const branch=element('details');
      branch.open=depth<=2;
      branch.append(element('summary',node.label),hierarchyTree(children,depth+1));
      item.append(branch);
    } else item.append(element('span',node.label));
    if (catalog && (session.admin || session.role==='creator')) {
      const button=element('button','Research this topic','secondary');
      button.type='button';
      button.addEventListener('click',()=>{
        for(const [index,select] of taxonomySelects.entries()) {
          select.value=node.path[index] || '';
          scopeOptions();
        }
        step=1;showStep();$('generate').scrollIntoView();
      });
      item.append(button);
    }
    root.append(item);
  }
  return root;
}
function showDocument(report) {
  current=report;
  const s=report.document.summary;
  const conf=report.configuration;
  text('reportTitle',report.title);
  text('reportMeta','Version '+report.version+' · '+date(report.createdAt)+' · '+conf.classification);
  text('reportScope',[conf.geography || Object.values(conf.places || {}).join(', ') || 'All recorded origins',(conf.periodStart ? conf.periodStart+' to '+conf.period : conf.period) || 'All available periods',conf.client].filter(Boolean).join(' · '));
  renderMetrics('reportKpis',[
    ['Verified readings',s.verified],['Keyword coverage',percent(s.coverage)],['Archived prototype readings',s.unverified],
  ]);
  const editable=session.admin || (session.role==='creator' && report.owner===session.email);
  $('refreshReport').hidden=!editable || conf.businessPilot;
  $('duplicateReport').hidden=!session.admin && session.role!=='creator';
  $('downloadData').hidden=session.role==='client';
  $('history').hidden=session.role==='client';
  $('shareForm').hidden=!session.admin;
  $('outline').replaceChildren(...report.document.sections.map((section,index)=>{
    const link=element('a',String(index+1).padStart(2,'0')+' '+section.title);
    link.href='#report-'+section.key;
    return link;
  }));
  $('reportSections').replaceChildren(...report.document.sections.map(section=>{
    const card=element('article',null,'paper');
    card.id='report-'+section.key;
    card.append(element('h3',section.title));
    if(section.nodes?.length) card.append(hierarchyTree(section.nodes,Math.min(...section.nodes.map(node=>node.path.length))));
    else card.append(...section.lines.map(line=>element('p',line)));
    if (section.chart?.length) card.append(drawChart(section.chart));
    if(section.illustration==='biryani-commons') {
      const figure=element('figure'),photo=document.createElement('img');
      photo.src='/positioning-assets/biryani.jpg';photo.alt='Illustrative chicken biryani presentation';
      photo.width=330;photo.style.maxWidth='100%';
      const credit=element('figcaption','Illustrative photo · ');
      const source=element('a','Chinchu.c, Wikimedia Commons (CC BY-SA 4.0, resized)');
      source.href='https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg';
      credit.append(source);figure.append(photo,credit);card.append(figure);
    }
    if (section.matrix) card.append(matrixChart(section.matrix));
    if (section.comparison?.length) card.append(comparisonChart(section.comparison));
    if (section.coordinates?.length) card.append(coordinatePlot(section.coordinates));
    if (section.bars?.length) {
      const chart=element('div',null,'chart'),maximum=Math.max(1,...section.bars.map(row=>row.value));
      for (const row of section.bars) {
        const block=element('div'),track=element('div',null,'track'),mark=element('span',null,'mark');
        mark.style.left='0';mark.style.width=(100*row.value/maximum)+'%';mark.title=row.label+' · '+row.value+' '+section.units;
        track.setAttribute('aria-hidden','true');track.append(mark);
        block.append(element('b',mark.title),track);chart.append(block);
      }
      card.append(chart);
    }
    for (const item of section.callout || []) card.append(element('p',item,'note'));
    if (section.note) card.append(element('p',section.note,'note'));
    if (section.refs?.length && session.role!=='client') card.append(...[...new Set(section.refs)].slice(0,10).map(evidenceLink));
    if (editable) {
      const details=element('details');
      const form=element('form',null,'actions');
      const field=element('label','Editor note or recommendation');
      const input=document.createElement('textarea');
      input.value=section.note || '';input.maxLength=2500;
      const save=element('button','Save section note');
      const regenerate=element('button','Regenerate from saved evidence');
      regenerate.type='button';
      field.append(input);
      form.append(field,save);
      if (!conf.businessPilot) form.append(regenerate);
      form.addEventListener('submit',event=>{event.preventDefault(); version('edit',{section:section.key,note:input.value});});
      regenerate.addEventListener('click',()=>version('section',{section:section.key}));
      details.append(element('summary','Edit section'),form);
      card.append(details);
    }
    return card;
  }));
  checks('exportSections',report.document.sections.map(section=>[section.key,section.title]),report.document.sections.map(section=>section.key));
  const reportDesign = $('designedReport');
  reportDesign.hidden = !report.configuration.publicMarket || !report.id;
  if (!reportDesign.hidden) {
    reportDesign.href = '/market-report/?report=' + report.id + '&version=' + report.version;
  }
  setExports();
  $('viewer').hidden=false;
}
function setExports() {
  if (!current) return;
  const version='?version='+current.version;
  const base='/api/reports/'+current.id+'/export/';
  const included=[...$('exportSections').querySelectorAll('input:checked')].map(input=>input.value);
  $('downloadPdf').href=base+'pdf'+version+(included.length?'&sections='+included.join(','):'');
  $('downloadPdf').setAttribute('aria-disabled',String(!included.length));
  $('downloadData').href=base+'json'+version;
}
async function openReport(id,version) {
  const saved=await api('reports/'+id+(version?'?version='+version:''));
  showDocument(saved);
  history.replaceState(null,'','?report='+id+(version?'&version='+version:'')+'#viewer');
  $('viewer').scrollIntoView();
  if (session.role!=='client') await loadHistory(id);
}
async function loadHistory(id) {
  const {versions,exports}=await api('reports/'+id+'/history');
  $('versions').replaceChildren(...versions.map(item=>{
    const control=element('button','Version '+item.version+' · '+item.action+' · '+date(item.createdAt),'secondary');
    control.addEventListener('click',async()=>{try{await openReport(id,item.version);}catch(error){text('viewerStatus',error.message);}});
    return control;
  }));
  $('exports').replaceChildren(...exports.slice(0,12).map(item=>element('p',item.format.toUpperCase()+' · v'+item.version+' · '+date(item.createdAt))));
}
async function version(action,payload={}) {
  try {
    const result=await api('reports/'+current.id+'/version',{action,expected:current.version,...payload});
    await loadReports();
    await openReport(result.id);
    text('viewerStatus','Saved version '+result.version+'.');
  } catch(error) {text('viewerStatus',error.message);}
}
function read64(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}
function showImport(result) {
  $('importStatus').replaceChildren(element('p',result.valid+' valid rows · '+result.quarantine.length+' quarantined rows.'+
    (result.inserted===undefined?'':' '+result.inserted+' inserted; '+result.duplicates+' duplicate rows.')));
  for (const warning of result.quarantine.slice(0,20)) $('importStatus').append(element('p','Row '+warning.row+' · '+warning.reason));
}
action('next','wizardStatus',nextStep);
action('back','wizardStatus',()=>{step=Math.max(step-1,0);showStep();});
action('wizard','wizardStatus',async()=>{
  if(step!==5)return;
  const button=$('generateButton');
  button.disabled=true;
  try {
    const result=await api('reports',config());
    await loadReports();
    await openReport(result.id);
    text('wizardStatus','Report saved.');
  } finally { button.disabled=false; }
},'submit');
action('reloadReports','status',loadReports);
action('refreshReport','viewerStatus',()=>version('refresh'));
action('duplicateReport','viewerStatus',()=>version('duplicate'));
$('exportSections').addEventListener('change',setExports);
$('downloadPdf').addEventListener('click',event=>{
  if ($('downloadPdf').getAttribute('aria-disabled')==='true') event.preventDefault();
});
$('format').addEventListener('change',resetSections);
$('audience').addEventListener('change',()=>{
  $('format').value=$('audience').value==='internal'?'comprehensive':'executive';
  resetSections();
});
action('importForm','importStatus',async()=>{
  $('commitImport').hidden=true;
  importDraft=null;
  const file=$('importFile').files[0];
  if (!file || file.size>4_000_000) throw Error('Choose a source file under 4 MB.');
  const path=JSON.parse($('importTopic').value || '[]').map((part,index)=>{
    const parts=JSON.parse($('importTopic').value);
    return catalog.taxonomy.find(node=>equal(node.path,parts.slice(0,index+1)))?.label || part;
  });
  const draft={file:await read64(file),name:file.name,path,kind:$('importKind').value,geo:$('importGeo').value,period:$('importPeriod').value,provider:$('importProvider').value};
  const result=await api('research-files',draft);
  importDraft=draft;
  showImport(result);
  $('commitImport').hidden=false;
},'submit');
$('importForm').addEventListener('change',()=>{importDraft=null;$('commitImport').hidden=true;});
action('commitImport','importStatus',async()=>{
  if (!importDraft) return;
  $('commitImport').disabled=true;
  try {
    const result=await api('research-files',{...importDraft,save:true});
    showImport(result);
    $('commitImport').hidden=true;importDraft=null;
    catalog=await api('reports/catalog');dashboard();scopeOptions();await importHistory();
  } finally {$('commitImport').disabled=false;}
});
action('roleForm','accessStatus',async event=>{
  await api('admin/report-role',Object.fromEntries(new FormData(event.target)));
  text('accessStatus','Role updated. The account can sign in again to use the new role.');
},'submit');
action('shareForm','accessStatus',async event=>{
  if (!current) throw Error('Open a client report version first.');
  const values=Object.fromEntries(new FormData(event.target));
  await api('reports/'+current.id+'/share',{email:values.email,version:current.version,revoke:values.action==='revoke'});
  text('accessStatus',values.action==='revoke'?'Report access revoked.':'This report version is available to the client account.');
},'submit');

try {
  session=await api('session').catch(()=>null);
  if (!session) $('signin').hidden=false;
  else {
    const client=session.role==='client', creator=session.admin || session.role==='creator';
    $('workspace').hidden=false;
    $('staffArea').hidden=$('reportNav').hidden=client;
    $('mainNav').hidden=client;
    $('generate').hidden=!creator;
    $('startLink').hidden=!creator;
    $('accessAdmin').hidden=!session.admin;
    if (!client) {
      catalog=await api('reports/catalog');
      optionList($('reportType'),Object.entries(catalog.types));
      $('reportType').value='product';
      optionList($('format'),catalog.formats.map(format=>[format.key,format.title]));
      optionList($('audience'),Object.entries(catalog.audiences));
      for (const [index,label] of ['Industry or subindustry','Category','Product','Product variety'].entries()) {
        const field=element('label',label), select=document.createElement('select');
        select.id='taxonomy-'+index;
        taxonomySelects.push(select);
        select.addEventListener('change',()=>{
          taxonomySelects.slice(index+1).forEach(item=>{item.value='';});
          scopeOptions();
        });
        field.append(select);$('taxonomySelectors').append(field);
      }
      for(const [index,key] of geographicLevels.entries()) {
        const field=element('label',key[0].toUpperCase()+key.slice(1)),select=document.createElement('select');
        select.id='geo-'+key;
        select.addEventListener('change',()=>{
          geographicLevels.slice(index+1).forEach(level=>{$('geo-'+level).value='';});
          scopeOptions();
        });
        field.append(select);$('geographySelectors').append(field);
      }
      optionList($('importTopic'),catalog.taxonomy.map(node=>[JSON.stringify(node.path),pathLabel(node.path)]),'Select a topic');
      scopeOptions();dashboard();resetSections();showStep();await importHistory();
    }
    await loadReports();
    const query=new URLSearchParams(location.search);
    if (query.get('report')) await openReport(query.get('report'),query.get('version'));
  }
} catch(error) {text('status',error.message);}
