const $ = id => document.getElementById(id);
const clean = value => value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const dimensions = ['industry','category','product','variety'];
const fields = ['kind','keyword','geo','period','volume','change','yoy','competition','share','low','high','source','destination',...dimensions,'recordedAt'];
const stages = ['Industry discovery','Category discovery','Product demand','Variety demand','Purchase intent','Price & occasions','Destination demand','Regional styles','Shared library'];
const places = ['auburn','lakemba','wentworthville','parramatta','toongabbie','sydney'];
const regional = ['hyderabadi','pakistani','sindhi','karachi','bombay','lucknowi','dum','kacchi','kolkata','thalassery'].map(style => style+' biryani');
let library, session, pending = [], setup = false, previewVersion = 0;
const say = (id,text) => { $(id).textContent = text; };
async function api(path, body) {
  const response = await fetch('/api/'+path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && session) {
      session = undefined;
      $('workspace').hidden = true;
      $('login').hidden = false;
      say('authStatus','Your session expired. Sign in again.');
    }
    throw Error(data.error || 'Request failed.');
  }
  return data;
}
function action(id,status,handler,event='click') {
  $(id).addEventListener(event,async e => {
    e.preventDefault();
    try { await handler(); }
    catch(error) { say(status,error.message); }
  });
}
function matchingPath(a,b) { return b.every((part,index) => a[index] === part); }
function activePath() { return dimensions.map(id => $(id).value).filter(Boolean); }
function labels() { return activePath().map((_,i) => $(dimensions[i]).selectedOptions[0].text); }
function context() {
  return {...Object.fromEntries(labels().map((label,i)=>[dimensions[i],label])),
    geo:$('geo').value.trim(), period:$('period').value, source:$('source').value.trim()};
}
function selectTree() {
  for (const [i,id] of dimensions.entries()) {
    const parent = dimensions.slice(0,i).map(dimension => $(dimension).value).filter(Boolean);
    const previous = $(id).value;
    const nodes = parent.length === i ? library.taxonomy.filter(node => node.path.length === i+1 && matchingPath(node.path,parent)) : [];
    $(id).replaceChildren(new Option(i ? 'All '+['','categories','products','varieties'][i] : 'Select an industry',''),
      ...nodes.map(node => new Option(node.label,node.path.at(-1))));
    if ([...$(id).options].some(option => option.value === previous)) $(id).value = previous;
  }
}
function keywords() {
  const path = activePath(), names = labels();
  if (!path.length) return [];
  const root = clean(names.at(-1));
  const nodes = depth => library.taxonomy.filter(node => node.path.length === depth && matchingPath(node.path,path.slice(0,depth-1))).map(node=>node.label);
  const terms = [
    [root,root+' near me','best '+root,root+' takeaway',root+' delivery',root+' menu'],
    nodes(2),nodes(3),nodes(4),
    [root,root+' near me','best '+root,root+' takeaway',root+' delivery','order '+root+' online',root+' restaurant'],
    [root+' price','cheap '+root,root+' deals',root+' family pack',root+' catering',root+' bulk'],
    places.map(place=>root+' '+place), root.includes('biryani') ? regional : [],
    library.keywords.filter(row=>matchingPath(row.path,path)).map(row=>row.label),
  ];
  return [...new Set((terms[Number($('batch').value)] || []).map(clean).filter(Boolean))];
}
function researched() {
  const {geo,period} = context();
  return new Map(library.observations.filter(row=> row.kind==='historical' && clean(row.geo)===clean(geo) && row.period===period)
    .reverse().map(row=>[clean(row.keyword),row]));
}
function words() { return [...new Set($('words').value.split(/\r?\n/).map(clean).filter(Boolean))]; }
function show() {
  $('words').value = keywords().join('\n');
  say('scope',labels().join(' → '));
  updateScopeControls();
  progress();
}
function progress() {
  if (!library) return;
  const terms = words(), latest = researched();
  const rows = terms.map(term=>latest.get(term)).filter(Boolean);
  say('progress',rows.length+' / '+terms.length+' keywords saved for this origin and month');
  say('coverage',rows.length+' / '+terms.length+' selected terms researched · '+$('geo').value);
  const exact = rows.filter(row=>/^\d[\d,]*$/.test(row.volume));
  const value = row=>Number(row.volume.replaceAll(',',''));
  const total = exact.reduce((sum,row)=>sum+value(row),0);
  const chart = $('chart');
  chart.replaceChildren();
  if (total && exact.length===terms.length) {
    const colors=['#d5af55','#72a997','#a783c7','#cb805e','#7a9cce','#999'];
    let position=0;
    const stops=exact.map((row,i)=>{
      const start=position;
      position+=100*value(row)/total;
      return colors[i%colors.length]+' '+start+'% '+position+'%';
    });
    const pie=document.createElement('div');
    pie.style.cssText='width:180px;height:180px;border-radius:50%;background:conic-gradient('+stops.join(',')+')';
    chart.append(pie);
    exact.forEach((row,i)=>{
      const line=document.createElement('p');
      line.style.color=colors[i%colors.length];
      line.textContent=row.keyword+' · '+(100*value(row)/total).toFixed(1)+'%';
      chart.append(line);
    });
  } else {
    chart.textContent=rows.length ? 'Exact shares require a reported count for every selected term.' : 'Import historical metrics to see demand for this batch.';
  }
  $('commercial').replaceChildren(...library.observations.filter(row=>row.kind==='commercial' &&
    clean(row.geo)===clean($('geo').value) && row.period===$('period').value).map(row=>{
    const line=document.createElement('p');
    line.textContent=[row.scope,row.vendors && 'Sellers: '+row.vendors,row.units && 'Units: '+row.units,
      row.revenue && 'AUD: '+row.revenue,row.evidence].filter(Boolean).join(' · ');
    return line;
  }));
}
function table(target,rows,columns,details=false) {
  const table=document.createElement('table');
  const header=table.createTHead().insertRow();
  for (const name of columns) {
    const th=document.createElement('th');
    th.scope='col';
    th.textContent=name;
    header.append(th);
  }
  if (details) {
    const th=document.createElement('th');
    th.textContent='Details';
    header.append(th);
  }
  const body=table.createTBody();
  for (const row of rows) {
    const tr=body.insertRow();
    for (const name of columns) tr.insertCell().textContent=row[name] ?? '';
    if (details) {
      const button=document.createElement('button');
      button.textContent='View';
      button.onclick=()=>{
        const pre=document.createElement('pre');
        pre.textContent=JSON.stringify(row,null,2);
        $('archiveDetails').replaceChildren(pre);
        $('archiveDetails').scrollIntoView({block:'nearest'});
      };
      tr.insertCell().append(button);
    }
  }
  $(target).replaceChildren(table);
}
function render() {
  const query=clean($('filter').value), kind=$('kind').value;
  const rows=library.observations.filter(row=>(!kind || row.kind===kind) && clean(JSON.stringify(row)).includes(query));
  say('count',Math.min(rows.length,250)+' shown · '+rows.length+' matching · '+library.count+' archived observations');
  table('records',rows.slice(0,250),fields,true);
}
function updateScopeControls() {
  const path=activePath();
  const editable=Boolean(session?.admin || (path.length && library.taxonomy.some(node=>
    node.editable && node.path.length===path.length && matchingPath(node.path,path))));
  for (const button of ['saveTerms','ingestButton','saveButton','saveEvidenceButton']) $(button).disabled=!editable;
  const message=$('researchAccess');
  message.hidden=Boolean(session?.admin);
  if (session?.admin) return;
  message.textContent=!library.taxonomy.length
    ? 'Your account has no research assignments yet. Ask your administrator to assign a topic.'
    : editable ? 'You are working in an assigned research topic.'
      : 'Choose an assigned category, product or variety to add research.';
}
function topicLabel(path) {
  return path.map((part,i)=>library.taxonomy.find(node=>
    node.path.length===i+1 && matchingPath(path,node.path))?.label || part).join(' → ');
}
function assignmentOptions() {
  const topic=$('assignmentTopic'), previous=topic.value;
  topic.replaceChildren(new Option('Select a topic',''),...library.taxonomy.map(node=>
    new Option(topicLabel(node.path),JSON.stringify(node.path))));
  if ([...topic.options].some(option=>option.value===previous)) topic.value=previous;
}
async function reload() {
  library=await api('library');
  selectTree();
  if (session?.admin) assignmentOptions();
  updateScopeControls();
  $('period').value ||= library.month;
  render();
  progress();
}
async function staffList() {
  if (!session?.admin) return;
  const accounts=await api('admin/staff');
  say('staffList',accounts.map(account=>account.email+' ('+(account.admin?'administrator':account.active?'active':'disabled')+')').join(' · '));
  const accountSelect=$('assignmentEmail'), previous=accountSelect.value;
  accountSelect.replaceChildren(new Option('Select staff',''),...accounts.filter(account=>!account.admin && account.active)
    .map(account=>new Option(account.email,account.email)));
  if ([...accountSelect.options].some(option=>option.value===previous)) accountSelect.value=previous;
  const assignments=await api('admin/research-assignments');
  $('assignmentList').replaceChildren(...assignments.map(({path,email})=>{
    const item=document.createElement('li');
    item.textContent=email+' · '+topicLabel(path)+' ';
    const remove=document.createElement('button');
    remove.type='button';
    remove.textContent='Remove assignment';
    remove.addEventListener('click',async()=>{
      try {
        await api('admin/research-assignments',{path,email,action:'remove'});
        await staffList();
        say('accountStatus','Research assignment removed.');
      } catch(error) { say('accountStatus',error.message); }
    });
    item.append(remove);
    return item;
  }));
}
async function enter() {
  if (session.role==='client') { location.replace('/reports.html'); return; }
  await reload();
  if (!$('industry').value && $('industry').options.length > 1) {
    $('industry').selectedIndex = 1;
    selectTree();
  }
  show();
  $('login').hidden=true;
  $('workspace').hidden=false;
  $('staffAdmin').hidden=$('assignmentShortcut').hidden=!session.admin;
  say('signedIn',session.email);
  await staffList();
}
$('batch').replaceChildren(...stages.map((label,i)=>new Option(String(i+1).padStart(2,'0')+' '+label,i)));
for (const id of dimensions) $(id).addEventListener('change',()=>{
  const index=dimensions.indexOf(id);
  dimensions.slice(index+1).forEach(child=>{ $(child).value=''; });
  selectTree();
  $('batch').value=String([0,1,2,3,4][activePath().length]);
  show();
});
for (const id of ['period','geo','words']) $(id).addEventListener('input',progress);
$('batch').addEventListener('change',show);
document.querySelectorAll('[data-load]').forEach(button=>button.addEventListener('click',show));
$('filter').addEventListener('input',render);
$('kind').addEventListener('change',render);

action('setupToggle','authStatus',()=>{
  setup=!setup;
  $('setupLabel').hidden=!setup;
  $('token').required=setup;
  $('auth').querySelector('button').textContent=setup?'Create administrator':'Sign in';
});
action('auth','authStatus',async ()=>{
  const credentials={email:$('email').value,password:$('password').value};
  if (setup) {
    await api('setup',{...credentials,token:$('token').value});
    $('token').value='';
    $('token').required=false;
    $('setupLabel').hidden=$('setupToggle').hidden=true;
    setup=false;
    $('auth').querySelector('button').textContent='Sign in';
  }
  await api('login',credentials);
  session=await api('session');
  $('password').value='';
  say('authStatus','');
  await enter();
},'submit');
action('logout','accountStatus',async()=>{ await api('logout',{}); location.reload(); });
action('passwordForm','accountStatus',async()=>{
  await api('password',{current:$('current').value,password:$('newPassword').value});
  location.reload();
},'submit');
action('staffForm','accountStatus',async()=>{
  await api('admin/staff',{email:$('staffEmail').value,password:$('staffPassword').value,action:$('staffAction').value});
  $('staffPassword').value='';
  say('accountStatus','Staff access updated.');
  await staffList();
},'submit');
$('assignmentShortcut').addEventListener('click',()=>{$('accountDetails').open=true;});
action('assignmentForm','accountStatus',async()=>{
  await api('admin/research-assignments',{
    path:JSON.parse($('assignmentTopic').value),email:$('assignmentEmail').value,action:'assign',
  });
  await staffList();
  say('accountStatus','Research topic assigned.');
},'submit');
action('saveTerms','queueStatus',async()=>{
  await api('scope',{labels:labels(),keywords:words()});
  await reload();
  say('queueStatus','Keywords saved to the shared library.');
});
action('scopeForm','queueStatus',async()=>{
  const values=[...new FormData($('scopeForm')).values()].map(value=>value.trim());
  while (values.length && !values.at(-1)) values.pop();
  const {path}=await api('scope',{labels:values});
  await reload();
  path.forEach((value,index)=>{ $(dimensions[index]).value=value; selectTree(); });
  show();
  $('scopeForm').reset();
  say('queueStatus','Taxonomy updated.');
},'submit');
action('clearResearch','queueStatus',()=>{
  previewVersion++;
  pending=[];
  for (const field of [...dimensions,'geo','period','words','source','raw','csv','vendors','units','revenue','evidence']) {
    $(field).value='';
  }
  selectTree();
  $('batch').value='0';
  $('preview').replaceChildren();
  say('status','');
  show();
  say('queueStatus','Research form cleared. Select an industry to begin.');
  $('industry').focus();
});
action('refreshMonth','queueStatus',async()=>{
  await reload();
  $('period').value=library.month;
  progress();
  say('queueStatus','Review '+library.month+' coverage. Copy the missing keywords to Keyword Planner and import the historical metrics for this snapshot.');
});
action('copyButton','queueStatus',async()=>{
  await navigator.clipboard.writeText($('words').value);
  say('queueStatus','Keywords copied.');
});
action('missingButton','queueStatus',()=>{
  const latest=researched();
  $('words').value=words().filter(term=>!latest.has(term)).join('\n');
  progress();
});
async function decoded(file) {
  if (file.size>10_000_000) throw Error('Choose a file under 10 MB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const encoding=bytes[0]===255 && bytes[1]===254?'utf-16le':bytes[0]===254 && bytes[1]===255?'utf-16be':'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}
action('ingestButton','status',async()=>{
  pending=[];
  $('preview').replaceChildren();
  const version=++previewVersion;
  const file=$('csv').files[0];
  const input=context();
  if (!input.geo || !input.period || !input.source) throw Error('Enter the search origin, month, and source.');
  const rows=await api('preview',{context:input,text:file?await decoded(file):$('raw').value});
  if (version!==previewVersion) return;
  pending=rows;
  table('preview',pending.slice(0,250),fields);
  say('status',pending.length+' records ready to save for '+input.geo+' · '+input.period+'.');
});
action('saveButton','status',async()=>{
  if (!pending.length) throw Error('Parse research before saving.');
  const result=await api('import',{rows:pending});
  pending=[];
  $('preview').replaceChildren();
  say('status',result.inserted+' saved · '+result.duplicates+' duplicates skipped');
  await reload();
});
action('saveEvidenceButton','coverage',async()=>{
  const row={...context(),kind:'commercial',scope:labels().join(' → ')};
  for (const field of ['vendors','units','revenue','evidence']) row[field]=$(field).value;
  await api('import',{rows:[row]});
  await reload();
});
function download(name,contents,type) {
  const url=URL.createObjectURL(new Blob([contents],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
action('exportCSVButton','count',async()=>{
  const {rows}=await api('backup');
  const columns=[...fields.filter(field=>field!=='recordedAt'),'scope','vendors','units','revenue','evidence','reportedPeriod','score','batch','forecast'];
  const cell=value=>{
    const raw=typeof value==='object'?JSON.stringify(value):String(value??'');
    const safe=/^\s*[=+@-]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replaceAll('"','""')+'"';
  };
  download('market-intelligence.csv',[columns.join(','),...rows.map(row=>columns.map(column=>cell(row[column])).join(','))].join('\r\n'),'text/csv');
});
action('backupButton','count',async()=>{
  download('social-genius-research-backup.json',JSON.stringify(await api('backup'),null,2),'application/json');
});
action('restore','count',async()=>{
  try {
    const file=$('restore').files[0];
    if (!file) return;
    let backup=JSON.parse(await decoded(file));
    if (Array.isArray(backup)) {
      const rows=backup.map(row=>{
        if ('score' in row && row.batch) return {...row,geo:row.origin,period:row.month,kind:'trends'};
        if (row.evidence && !row.keyword) return {...row,kind:'commercial'};
        if (row.origin) return {...row,geo:row.origin,period:row.month,kind:'historical'};
        return {...row,kind:row.period==='2026-12-06 snapshot'?'prototype':'historical',
          source:row.source || 'Legacy browser backup'};
      });
      backup={version:1,scopes:[],rows};
    }
    const result=await api('restore',backup);
    await reload();
    say('count',result.inserted+' restored · '+result.duplicates+' duplicates skipped');
  } finally { $('restore').value=''; }
},'change');

try {
  session=await api('session').catch(()=>undefined);
  if (session) await enter();
  else $('setupToggle').hidden=!(await api('setup')).available;
} catch(error) { say('authStatus',error.message); }
