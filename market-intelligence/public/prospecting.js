const $=id=>document.getElementById(id);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let db={records:[],tasks:{},revision:0};
let DATA;
let editing=null;
let saving=false;
const stages=['New','Researching','Qualified','Awaiting consent','Ready to contact','Contacted','Replied','Follow-up','Appointment booked','Won','Lost','Do not contact'];const defs=[['name','Business name','text'],['zone','Zone','text'],['suburb','Suburb','text'],['industry','Industry','text'],['sourceUrl','Source page URL','url'],['source','Discovery source',['Google Maps','Google Search','Yellow Pages','Facebook','Instagram','LinkedIn','True Local','Other']],['type','Premises',['Unknown','Storefront','Office / clinic','Service area','Hybrid','Online only']],['address','Business address','text'],['category','Listed category','text'],['state','State','text'],['postcode','Postcode','text'],['rating','Google rating','text'],['reviews','Review count','text'],['hours','Visible opening status','text'],['plusCode','Plus code','text'],['gbpUrl','GBP link','url'],['gbp','GBP status',['Not checked','Found – appears complete','Found – issues observed','Not found','Unable to verify','Not applicable']],['gbpNotes','GBP findings / evidence','textarea'],['website','Website URL','url'],['webStatus','Website status',['Not checked','Working','Issues observed','Not found','Unable to verify']],['webNotes','Website findings / evidence','textarea'],['facebook','Facebook URL','url'],['instagram','Instagram URL','url'],['owner','Decision-maker / role','text'],['phone','Business phone','tel'],['email','Business email','email'],['contactSource','Contact source / evidence','text'],['priority','Priority',['Unassessed','A+','A','B','C']],['service','Recommended service','text'],['consent','Marketing consent',['Unknown – hold outreach','Express consent','Inferred – documented basis','Opted out']],['consentEvidence','Consent evidence / date','textarea'],['stage','Pipeline stage',stages],['lastContact','Last contact date','date'],['method','Contact method',['None','Email','Phone','Other']],['followup','Next follow-up','date'],['appointment','Appointment (Sydney time)','datetime-local'],['notes','Communication history / next action','textarea']];
function opts(el,arr){el.innerHTML=arr.map(v=>'<option>'+esc(v)+'</option>').join('')}async function request(body, path='') {
  const response = await fetch('/api/prospecting'+path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {status:response.status});
  return data;
}
async function persist(next) {
  if (saving) return false;
  saving=true;
  try {
    db=await request({...next, revision:db.revision});
    $('notice').textContent='Saved to the shared workspace.';
    render();
    return true;
  } catch(error) {
    savedMessage(error.message || 'Save failed. Please try again.',false);
    return false;
  } finally {
    saving=false;
  }
}
function savedMessage(message,ok=true){let el=$('saveMessage');el.textContent=message;el.classList.toggle('error',!ok);el.classList.remove('hide')}function rows(){return DATA[$('staff').value][$('zone').value]}function current(){return rows().find(r=>r[0]===$('suburb').value&&r[2]===$('industry').value)}function key(z,r){return [$('staff').value,z,r[0],r[1]].join('|')}function setup(){opts($('zone'),Object.keys(DATA[$('staff').value]));zoneChange();render()}function zoneChange(){opts($('suburb'),[...new Set(rows().map(r=>r[0]))]);subChange()}function subChange(){opts($('industry'),rows().filter(r=>r[0]===$('suburb').value).map(r=>r[2]));indChange()}function indChange(){opts($('keyword'),current()[3].split(';').map(s=>s.trim()));searchLinks();let t=db.tasks[key($('zone').value,current())]||{};$('taskstatus').value=t.status||'Not started';$('tasknote').value=t.note||''}function searchLinks(){let q=$('keyword').value+' '+$('suburb').value+' NSW Australia',e=encodeURIComponent(q),g='https://www.google.com.au/search?q=';$('query').textContent=q;let links=[['Google Maps','https://www.google.com/maps/search/?api=1&query='+e],['Google Search',g+e],['Yellow Pages',g+encodeURIComponent('site:yellowpages.com.au '+q)],['Facebook',g+encodeURIComponent('site:facebook.com '+q)],['Instagram',g+encodeURIComponent('site:instagram.com '+q)],['LinkedIn',g+encodeURIComponent('site:linkedin.com/company '+q)],['True Local',g+encodeURIComponent('site:truelocal.com.au '+q)]];$('sources').innerHTML=links.map(([n,u])=>`<a class="btn secondary" target="_blank" rel="noopener noreferrer" href="${esc(u)}">${n} ↗</a>`).join('')}async function saveTask(){const taskKey=key($('zone').value,current());await persist({...db,tasks:{...db.tasks,[taskKey]:{status:$('taskstatus').value,note:$('tasknote').value}}});}function tab(t){$('editor').classList.add('hide');for(let x of ['discover','register','progress'])$(x).classList.toggle('hide',x!==t);render()}function newProspect(id){editing=id||null;$('raw').value='';$('sourceurl').value='';$('captureStatus').textContent='';let r=id?db.records.find(x=>x.id===id):{zone:$('zone').value,suburb:$('suburb').value,industry:$('industry').value};$('editorTitle').textContent=id?'Edit prospect':'Add prospect';$('fields').innerHTML=defs.map(([k,n,t])=>`<label class="${t==='textarea'?'wide':''}">${n}${Array.isArray(t)?`<select name="${k}">${t.map(v=>`<option ${v===r[k]?'selected':''}>${esc(v)}</option>`).join('')}</select>`:t==='textarea'?`<textarea name="${k}">${esc(r[k])}</textarea>`:`<input name="${k}" type="${t}" value="${esc(r[k])}" ${k==='name'?'required':''}>`}</label>`).join('');$('editor').classList.remove('hide');$('editor').scrollIntoView({behavior:'smooth'})}function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')} $('form').onsubmit=async e=>{e.preventDefault();if(saving)return;let r=Object.fromEntries(new FormData(e.target));if(!r.name.trim())return;let dup=db.records.find(x=>x.id!==editing&&((norm(x.name)===norm(r.name)&&norm(x.suburb)===norm(r.suburb))||(r.phone&&norm(x.phone)===norm(r.phone))||(r.email&&String(x.email||'').toLowerCase()===r.email.toLowerCase())));if(dup&&!confirm('Possible duplicate: '+dup.name+'. Save anyway?'))return;if(['Contacted','Ready to contact'].includes(r.stage)&&(!['Express consent','Inferred – documented basis'].includes(r.consent)||!r.consentEvidence.trim())){alert('Record consent and its evidence before marking outreach ready or contacted.');return}if(r.consent==='Opted out')r.stage='Do not contact';r.id=editing||crypto.randomUUID().replaceAll('-','');r.staff=editing?db.records.find(x=>x.id===editing).staff:$('staff').value;r.updated=new Date().toISOString();const records=db.records.slice();const idx=records.findIndex(x=>x.id===r.id);if(idx>=0)records[idx]=r;else records.push(r);if(!await persist({...db,records}))return;$('editor').classList.add('hide');if(e.submitter?.value==='next'){tab('discover');newProspect()}else{tab('register');$('filter').value='';$('stagefilter').value='All stages';render()}savedMessage('✓ Saved business: '+r.name+' — '+mine().length+' prospect(s) in your register.')};async function remove(id){if(confirm('Delete this prospect from the shared register?'))await persist({...db,records:db.records.filter(r=>r.id!==id)});}function mine(){return db.records.filter(r=>r.staff===$('staff').value)}function assignments(){return Object.entries(DATA[$('staff').value]).flatMap(([z,rs])=>rs.map(r=>({z,r,k:key(z,r)})))}function resume(i){let a=assignments()[i];$('zone').value=a.z;zoneChange();$('suburb').value=a.r[0];subChange();$('industry').value=a.r[2];indChange();tab('discover')}function render(){let m=mine(),a=assignments(),done=a.filter(x=>['Completed','No results'].includes(db.tasks[x.k]?.status)).length;$('stats').innerHTML=[['Searches remaining',a.length-done],['Searches completed',done],['Prospects',m.length],['Contacted / replied',m.filter(r=>['Contacted','Replied','Follow-up','Appointment booked','Won'].includes(r.stage)).length],['Appointments',m.filter(r=>r.stage==='Appointment booked').length],['Follow-ups due',m.filter(r=>r.followup&&r.followup<=new Date().toLocaleDateString('en-CA')&&!['Won','Lost','Do not contact'].includes(r.stage)).length]].map(([n,v])=>`<div class="stat"><b>${v}</b>${n}</div>`).join('');let f=$('filter').value.toLowerCase(),s=$('stagefilter').value;let visible=m.filter(r=>(s==='All stages'||r.stage===s)&&Object.values(r).join(' ').toLowerCase().includes(f));let first=['name','phone','address','suburb','postcode','category','website','email','instagram','facebook','gbp','webStatus','stage','priority','followup'];let cols=[...first.map(k=>defs.find(d=>d[0]===k)),...defs.filter(d=>!first.includes(d[0]))];$('recordHeaders').innerHTML='<tr><th>No.</th>'+cols.map(d=>'<th>'+esc(d[1])+'</th>').join('')+'<th>Actions</th></tr>';$('recordCount').textContent=visible.length+' of '+m.length+' saved businesses';$('records').innerHTML=visible.map((r,i)=>`<tr><td>${i+1}</td>${cols.map(([k])=>`<td>${esc(r[k])||'—'}</td>`).join('')}<td><button class="secondary" data-action="newProspect" data-arg="${r.id}">Edit</button><button class="secondary" data-action="remove" data-arg="${r.id}">Delete</button></td></tr>`).join('')||`<tr><td colspan="${cols.length+2}">No matching prospects yet.</td></tr>`;let tile=$('stats').children[2];tile.classList.add('clickable');tile.tabIndex=0;tile.setAttribute('role','button');tile.onclick=()=>{$('filter').value='';$('stagefilter').value='All stages';tab('register')};tile.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tile.click()}};$('tasks').innerHTML=a.map((x,i)=>`<tr><td>${esc(x.z)}</td><td>${esc(x.r[0])}</td><td>${esc(x.r[2])}</td><td>${esc(db.tasks[x.k]?.status||'Not started')}</td><td>${esc(db.tasks[x.k]?.note||'')}</td><td><button class="secondary" data-action="resume" data-arg="${i}">Open</button></td></tr>`).join('')}
function download(data,name,type){let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}function backup() {
  const {records,tasks}=db;
  download(JSON.stringify({records,tasks},null,2),'SocialGenius-backup.json','application/json');
}
$('restore').onchange=async e=>{
  try {
    const file=e.target.files[0];
    if(!file) return;
    if(file.size>10_000_000) throw Error('Choose a JSON backup under 10 MB.');
    const backup=JSON.parse(await file.text());
    if(!Array.isArray(backup.records)||!backup.tasks||typeof backup.tasks!=='object'||Array.isArray(backup.tasks)) {
      throw Error('Invalid prospecting backup.');
    }
    const records=new Map(backup.records.map(record=>[record.id,record]));
    for(const record of db.records) records.set(record.id,record);
    if(await persist({...db,records:[...records.values()],tasks:{...backup.tasks,...db.tasks}})) {
      indChange();
      savedMessage('Backup merged into the shared register.');
    }
  } catch(error) {
    savedMessage(error.message || 'Invalid backup file.',false);
  } finally {
    e.target.value='';
  }
};
// Minimal standards-compliant XLSX using uncompressed ZIP and inline strings.
async function exportExcel(force=false){let xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));let ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';let sheet=rows=>`<worksheet xmlns="${ns}"><sheetData>${rows.map((r,i)=>`<row r="${i+1}">${r.map(v=>`<c t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;let files={'[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,'_rels/.rels':`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Prospects" sheetId="1" r:id="rId1"/><sheet name="Search progress" sheetId="2" r:id="rId2"/></sheets></workbook>`,'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,'xl/worksheets/sheet1.xml':sheet([['Staff',...defs.map(d=>d[1])],...mine().map(r=>[r.staff,...defs.map(d=>r[d[0]])])]),'xl/worksheets/sheet2.xml':sheet([['Zone','Suburb','Industry','Keywords','Status','Notes'],...assignments().map(x=>[x.z,x.r[0],x.r[2],x.r[3],db.tasks[x.k]?.status||'Not started',db.tasks[x.k]?.note||''])])};let groups=[['All Prospects',mine()],['Qualified Prospects',mine().filter(r=>['Qualified','Awaiting consent','Ready to contact','Contacted','Replied','Follow-up','Appointment booked','Won'].includes(r.stage))],['Contacted',mine().filter(r=>r.lastContact||['Contacted','Replied','Follow-up','Appointment booked','Won'].includes(r.stage))],['Pending Contact',mine().filter(r=>['Qualified','Awaiting consent','Ready to contact'].includes(r.stage))],['Follow-ups',mine().filter(r=>r.followup&&!['Won','Lost','Do not contact'].includes(r.stage))],['Appointments',mine().filter(r=>r.stage==='Appointment booked')]];let names=[...groups.map(g=>g[0]),'Work Progress'];let progressXML=files['xl/worksheets/sheet2.xml'];groups.forEach(([n,rs],i)=>files[`xl/worksheets/sheet${i+1}.xml`]=sheet([['Staff',...defs.map(d=>d[1])],...rs.map(r=>[r.staff,...defs.map(d=>r[d[0]])])]));files['xl/worksheets/sheet7.xml']=progressXML;files['xl/workbook.xml']=`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${names.map((n,i)=>`<sheet name="${n}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`;files['xl/_rels/workbook.xml.rels']=`<Relationships xmlns="${pkg}">${names.map((n,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`;files['[Content_Types].xml']=files['[Content_Types].xml'].replace('</Types>',names.slice(2).map((n,i)=>`<Override PartName="/xl/worksheets/sheet${i+3}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>');let enc=new TextEncoder(),out=[],central=[],offset=0;let u=(n,b)=>Array.from({length:b},(_,i)=>(n>>>8*i)&255),crc=a=>{let c=-1;for(let b of a){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^-1)>>>0};for(let [name,content] of Object.entries(files)){let n=enc.encode(name),d=enc.encode(content),c=crc(d),common=[...u(20,2),...u(0,2),...u(0,2),...u(0,4),...u(c,4),...u(d.length,4),...u(d.length,4),...u(n.length,2),...u(0,2)],h=new Uint8Array([...u(0x04034b50,4),...common,...n]);out.push(h,d);central.push(new Uint8Array([...u(0x02014b50,4),...u(20,2),...common,...u(0,2),...u(0,2),...u(0,2),...u(0,4),...u(offset,4),...n]));offset+=h.length+d.length}let size=central.reduce((s,a)=>s+a.length,0),end=new Uint8Array([...u(0x06054b50,4),...u(0,4),...u(central.length,2),...u(central.length,2),...u(size,4),...u(offset,4),...u(0,2)]);let blob=new Blob([...out,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});await writeWorkbook(blob,force)}

function resumeNext(){let i=assignments().findIndex(x=>!['Completed','No results'].includes(db.tasks[x.k]?.status));if(i>=0)resume(i);else alert('All assigned searches completed.');}
async function pasteCapture(){try{$('raw').value=await navigator.clipboard.readText();parseCapture()}catch(e){$('raw').focus();$('captureStatus').textContent='Clipboard permission unavailable. Press Ctrl+V in the box, then Arrange into business fields.'}}
function extractBusiness(raw,src=''){
let lines=raw.split(/\r?\n/).map(l=>l.replace(/[\uE000-\uF8FF]/g,'').replace(/\*\*/g,'').replace(/^#+\s*/,'').replace(/\u00a0|\u202f/g,' ').trim()).filter(Boolean);
let label=re=>lines.map(l=>l.match(re)).find(Boolean)?.[1]||'';
let noise=/^(?:directions|save|nearby|send to phone|share|your maps history|add a label|overview|reviews|about|[·•]+)$/i;
let out={name:label(/^(?:business name|name):\s*(.+)$/i)||lines.find(l=>!noise.test(l)&&! /^(?:https?:|www\.|address:|phone:|email:|website:|\d|\()/i.test(l))||''};
let addr=label(/^address:\s*(.+)$/i)||lines.find(l=>/\bNSW\s*\d{4}\b/i.test(l))||'';out.address=addr;let m=addr.match(/\bNSW\s*(\d{4})\b/i);if(m){out.state='NSW';out.postcode=m[1];let parts=addr.split(',');if(parts.length>1)out.suburb=parts.at(-1).replace(/\s+NSW\s*\d{4}.*$/i,'').trim()}
out.phone=raw.match(/(?:\+61\s*(?:\(0\)\s*)?[23478]|\(?0[23478]\)?)[\s.-]*\d{4}[\s.-]*\d{4}\b|\b(?:13\s*\d{2}\s*\d{2}|1[38]00\s*\d{3}\s*\d{3})\b/)?.[0]||'';out.email=raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]||'';
out.reviews=raw.match(/\(([\d,]+)\)/)?.[1]||'';out.rating=lines.map(l=>l.match(/^([1-5](?:\.\d+)?)\s*(?:★|\([\d,]+\)|$)/)).find(Boolean)?.[1]||'';out.hours=lines.find(l=>/^(?:Open|Closed)(?:\s|$)/i.test(l))||'';out.plusCode=raw.match(/\b[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/i)?.[0]||'';
let ni=lines.indexOf(out.name);out.category=label(/^category:\s*(.+)$/i)||lines.slice(ni+1).find(l=>!noise.test(l)&&! /^(?:\d|\(|Open\b|Closed\b|https?:|www\.)/i.test(l)&&!l.includes('NSW')&&!l.includes('@')&&!l.includes('](')&&!l.includes('.com'))||'';
let urls=[src,...(raw.match(/https?:\/\/[^\s<>\])]+/gi)||[]),...(raw.match(/\b(?:www\.|instagram\.com\/|facebook\.com\/)[^\s<>\])]+/gi)||[])].filter(Boolean);for(let u of urls){u=u.replace(/[),.;]+$/,'');if(!/^https?:/i.test(u))u='https://'+u;if(/google\.[^/]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(u))out.gbpUrl=u;else if(/facebook\.com/i.test(u))out.facebook=u;else if(/instagram\.com/i.test(u))out.instagram=u;else if(!/google\.|linkedin\.com|truelocal\.com|yellowpages\.com\.au/i.test(u))out.website=u}out.sourceUrl=src;out.contactSource=src;return out;
}
function parseCapture(){let raw=$('raw').value.trim();if(!raw){$('captureStatus').textContent='Paste the business paragraph first.';return}let f=$('form').elements,out=extractBusiness(raw,$('sourceurl').value.trim());for(let [k,v] of Object.entries(out)){if(v&&f[k])f[k].value=v} $('captureStatus').textContent='Business details arranged. Review the fields below, then Save & Next. Missing information is not assumed absent.';}
function fileDB(){return new Promise((resolve,reject)=>{let r=indexedDB.open('sg-export-handles',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function handleStore(key,value){let d=await fileDB();return new Promise((resolve,reject)=>{let t=d.transaction('files',value?'readwrite':'readonly'),r=value?t.objectStore('files').put(value,key):t.objectStore('files').get(key);t.oncomplete=()=>{d.close();resolve(r.result)};t.onerror=()=>{d.close();reject(t.error)}})}
async function writeWorkbook(blob,force){let staff=$('staff').value,name=staff+'_Prospects.xlsx';try{if(!window.showSaveFilePicker)throw Error('Permanent file access unavailable in this browser');let h=!force?await handleStore(staff).catch(()=>null):null;if(!h){h=await showSaveFilePicker({suggestedName:name,types:[{description:'Excel workbook',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx']}}]});}else if(await h.queryPermission({mode:'readwrite'})!=='granted'&&await h.requestPermission({mode:'readwrite'})!=='granted')throw Error('File permission denied');let w=await h.createWritable();await w.write(blob);await w.close();await handleStore(staff,h).catch(()=>{});$('exportStatus').textContent='Updated '+h.name+' at '+new Date().toLocaleString();}catch(e){if(e.name==='AbortError')return;$('exportStatus').textContent='Could not update permanent workbook: '+e.message+'. Close Excel and retry, or choose the existing file again.';if(confirm('Download a copy instead? This may create a duplicate file.')){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}}}

async function showWorkbooks() {
  const staff=$('staff').value;
  const rows=await request(undefined,'/workbooks');
  if (staff!==$('staff').value) return;
  const items=rows.filter(row=>row.staff_name===staff).map(row=>{
    const item=document.createElement('li');
    const link=document.createElement('a');
    link.href='/api/prospecting/workbooks/'+row.id;
    link.textContent=row.file_name;
    const date=new Intl.DateTimeFormat('en-AU',{dateStyle:'medium',timeZone:'Australia/Sydney'}).format(new Date(row.uploaded_at));
    item.append(link,document.createTextNode(' · '+date+' · '+row.imported_records+' prospects and '+row.imported_tasks+' progress entries imported'));
    return item;
  });
  if (!items.length) {
    const empty=document.createElement('li');
    empty.textContent='No workbooks uploaded for '+staff+' yet.';
    items.push(empty);
  }
  $('workbookList').replaceChildren(...items);
}
function refreshWorkbooks() {
  if ($('workbookImport').open) showWorkbooks().catch(error=>{$('workbookStatus').textContent=error.message;});
}
function fileBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(new Error('Could not read the selected workbook.'));
    reader.readAsDataURL(file);
  });
}
$('workbookImport').addEventListener('toggle',refreshWorkbooks);
$('workbookForm').addEventListener('submit',async event=>{
  event.preventDefault();
  if (saving) return;
  const file=$('workbookFile').files[0], staff=$('staff').value;
  if (!file || !/\.xlsx$/i.test(file.name) || file.size>5_000_000) {
    $('workbookStatus').textContent='Choose an .xlsx workbook under 5 MB.';
    return;
  }
  saving=true;
  $('workbookSubmit').disabled=true;
  $('workbookStatus').textContent='Uploading workbook to '+staff+'…';
  try {
    const result=await request({staff,name:file.name,file:await fileBase64(file)},'/workbooks');
    $('workbookForm').reset();
    $('workbookStatus').textContent=result.alreadySaved
      ? 'This workbook is already stored under '+staff+'.'
      : 'Workbook saved under '+staff+'. '+result.imported+' prospects and '+result.progress+
        ' progress entries imported. '+result.duplicates+' duplicate prospects skipped.';
    db=await request();
    indChange();
    render();
    await showWorkbooks();
  } catch(error) {
    $('workbookStatus').textContent=error.message || 'Workbook upload failed.';
  } finally {
    saving=false;
    $('workbookSubmit').disabled=false;
  }
});

const actions = {
  tab,saveTask,newProspect,resumeNext,pasteCapture,parseCapture,exportExcel,backup,remove,resume,
  cancel:()=> $('editor').classList.add('hide'),
};
document.querySelector('main').addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');
  if(!button) return;
  const action=actions[button.dataset.action];
  action?.(button.dataset.arg==='true'?true:button.dataset.arg);
});

try {
  db=await request();
  const assignmentsResponse=await fetch('/api/prospecting/assignments');
  if(!assignmentsResponse.ok) throw Error('Could not load search assignments. Refresh to retry.');
  DATA=await assignmentsResponse.json();
  $('signIn').hidden=true;
  $('loadStatus').hidden=true;
  document.querySelector('main').hidden=false;
  $('raw').addEventListener('paste',()=>setTimeout(parseCapture,0));opts($('staff'),Object.keys(DATA).sort());opts($('stagefilter'),['All stages',...stages]);$('staff').onchange=()=>{$('editor').classList.add('hide');setup();refreshWorkbooks()};$('zone').onchange=zoneChange;$('suburb').onchange=subChange;$('industry').onchange=indChange;$('keyword').onchange=searchLinks;$('filter').oninput=render;$('stagefilter').onchange=render;setup();
} catch(error) {
  $('loadStatus').textContent=error.status===401
    ? 'Sign in to the Research Centre to open the prospecting workspace.'
    : error.message || 'Could not load the workspace. Refresh to retry.';
}
