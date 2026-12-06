import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import { mkdtemp, appendFile, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';

const temp = await mkdtemp('/tmp/sgmi-postgres-');
const password = randomBytes(20).toString('hex');
const setupToken = randomBytes(32).toString('hex');
const pg = new EmbeddedPostgres({databaseDir:temp,user:'postgres',password,port:54902,persistent:true,onLog:()=>{},onError:console.error});
const origin='http://127.0.0.1:54903';
async function request(path,body,cookie,requestOrigin=origin) {
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
    headers:{...(body===undefined?{}:{Origin:requestOrigin,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},
    body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const api=(path,body,cookie)=>request('/api/'+path,body,cookie);
let app;
async function start(database) {
  app=spawn('node',['server.mjs'],{cwd:new URL('../',import.meta.url),stdio:['ignore','inherit','inherit'],
    env:{...process.env,DATABASE_URL:'postgres://postgres:'+password+'@127.0.0.1:54902/'+database,SETUP_TOKEN:setupToken,LOCAL_HTTP:'1',PORT:'54903'}});
  for (let i=0;i<150;i++) {
    if (app.exitCode !== null) throw Error('Application startup failed');
    if (await request('/health').then(result=>result.status===200).catch(()=>false)) return;
    await wait(100);
  }
  throw Error('Application did not become ready');
}
async function stop() {
  if (app && app.exitCode===null) {
    const done=new Promise(resolve=>app.once('exit',resolve));
    app.kill('SIGTERM');
    await done;
  }
}
const owner={email:'owner@example.test',password:'Temporary secure owner password 8911'};
const staff={email:'staff@example.test',password:'Temporary secure staff password 8911'};
async function setup() {
  assert.equal((await api('setup')).data.available,true);
  assert.equal((await api('setup',{...owner,token:setupToken})).status,201);
  const result=await api('login',owner);
  assert.equal(result.status,200);
  assert.ok(result.cookie);
  return result.cookie;
}

try {
  await pg.initialise();
  await appendFile(temp+'/postgresql.conf', "\nunix_socket_directories = ''\n");
  await pg.start();
  const client=pg.getPgClient();
  await client.connect();
  console.log((await client.query('SHOW server_version')).rows[0]);
  await client.end();
  await pg.createDatabase('source');
  await pg.createDatabase('recovery');
  await start('source');
  assert.equal((await api('library')).status,401);
  assert.equal((await request('/api/setup',{},null,'https://example.test')).status,403);
  const admin=await setup();
  assert.equal((await api('setup')).data.available,false);
  const pilotId='67ad6234-7c53-4cda-bcfd-a7be491a2144';
  assert.equal((await api('reports/'+pilotId)).status,401);
  const pilot=(await api('reports/'+pilotId+'?version=1',undefined,admin)).data;
  assert.match(pilot.title,/Student Biryani Auburn/);
  assert.equal(pilot.document.sections.length,18);
  assert.equal(pilot.document.summary.businessesResearched,3);
  assert.equal(pilot.document.summary.verified,13);
  assert.equal(pilot.document.summary.keywordCount,0);
  assert.equal(pilot.document.sections.find(section=>section.key==='competitors').table.rows.length,3);
  assert.ok(pilot.document.findings.every(finding=>finding.refs.every(ref=>pilot.evidence.some(row=>row.id===ref))));
  assert.equal(new Set(pilot.evidence.map(row=>row.id)).size,pilot.evidence.length);
  assert.ok(pilot.evidence.every(row=>row.geo==='Auburn' && row.source_ref.startsWith('https://')));
  const pilotPdf=await fetch(origin+'/api/reports/'+pilotId+'/export/pdf?version=1',{headers:{Cookie:admin}});
  assert.equal(pilotPdf.status,200);
  assert.equal(Buffer.from(await pilotPdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await api('reports/'+pilotId+'/version',{action:'refresh',expected:1},admin)).status,400);
  console.log('PASS seeded Auburn report, 18 chapters, evidence traceability, private access and PDF');

  assert.equal((await api('admin/staff',{action:'invite',...staff},admin)).status,200);
  const second=(await api('login',staff)).cookie;
  assert.ok(second);
  assert.notEqual(second,admin);
  assert.equal((await api('admin/staff',undefined,second)).status,403);
  assert.deepEqual((await api('library',undefined,second)).data.taxonomy,[]);
  const assign=(path,email=staff.email,action='assign')=>api('admin/research-assignments',{path,email,action},admin);
  assert.equal((await assign(['Indian Non-Veg Restaurants'])).status,200);
  assert.equal((await api('admin/research-assignments',undefined,second)).status,403);
  const seeded=(await api('library',undefined,admin)).data;
  const limited=(await api('library',undefined,second)).data;
  assert.ok(limited.taxonomy.every(node=>node.path[0]==='indian non-veg restaurants'));
  assert.ok(limited.observations.every(item=>item.kind==='prototype'));
  assert.equal((await api('scope',{labels:['Nepalese Takeaways']},second)).status,403);
  assert.equal(seeded.observations.filter(row=>row.kind==='prototype').length,25);
  assert.equal(seeded.observations.filter(row=>row.kind==='forecast').length,8);
  assert.equal(seeded.observations.filter(row=>row.kind==='historical').length,0);
  assert.ok(seeded.keywords.length>500);
  console.log('PASS private shared library, admin setup, staff permissions, source migration');
  const scope=['Hospitality test','Rice dishes','Biryani','Chicken biryani'];
  assert.equal((await api('scope',{labels:scope,keywords:['Chicken biryani',' chicken   biryani ']},admin)).status,200);
  assert.equal((await assign([scope[0]])).status,200);
  const context={industry:scope[0],category:scope[1],product:scope[2],variety:scope[3],
    geo:'Sydney',period:seeded.month,source:'Acceptance verification'};
  const parsed=await api('preview',{context,text:'Keyword,Avg. monthly searches,Competition\nchicken biryani,120,Low'},admin);
  assert.equal(parsed.status,200);
  const row=parsed.data[0];
  assert.equal((await api('import',{rows:[{...row,industry:'Nepalese Takeaways'}]},second)).status,403);
  assert.equal((await api('preview',{context:{...context,industry:'Nepalese Takeaways'},text:'Keyword,Avg. monthly searches\nchicken momo,120'},second)).status,403);
  const other={email:'other@example.test',password:'Temporary secure other password 8911'};
  assert.equal((await api('admin/staff',{action:'invite',...other},admin)).status,200);
  assert.equal((await assign([scope[0]],other.email)).status,409);
  assert.equal((await assign(['Indian Non-Veg Restaurants','Rice dishes'],other.email)).status,200);
  const excluded=(await api('library',undefined,second)).data;
  assert.equal(excluded.observations.length,0);
  const otherCookie=(await api('login',other)).cookie;
  const nested=(await api('library',undefined,otherCookie)).data;
  assert.ok(nested.taxonomy.some(node=>node.path.length===1&&!node.editable));
  assert.equal(nested.observations.length,25);
  assert.equal((await api('backup',undefined,second)).data.rows.length,0);
  assert.equal((await api('restore',{version:1,scopes:[],rows:[{...row,industry:'Nepalese Takeaways'}]},second)).status,403);
  console.log('PASS administrator-wide access, assignment collisions, nested reservations and scoped reads, imports and exports');
  const workbook=new ExcelJS.Workbook();
  const main=workbook.addWorksheet('All Prospects');
  main.addRows([['Staff','Business name','Suburb','Business phone'],
    ['Sameena','Example Kitchen','Parramatta','02 5550 1234']]);
  workbook.addWorksheet('Qualified Prospects').addRows([['Business name'],['Example Kitchen']]);
  workbook.addWorksheet('Work Progress').addRows([
    ['Zone','Suburb','Industry','Keywords','Status','Notes'],
    ['Zone 2','Parramatta','Restaurants','restaurant','Completed','Previously researched'],
  ]);
  const legacy=await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
  const sharedStrings=await legacy.file('xl/sharedStrings.xml').async('string');
  const workbookStrings=[...sharedStrings.matchAll(/<si><t>([^<]*)<\/t><\/si>/g)].map(match=>match[1]);
  for (const sheet of legacy.file(/^xl\/worksheets\/sheet\d+\.xml$/)) {
    const xml=await sheet.async('string');
    legacy.file(sheet.name,xml.replace(/<row r="(\d+)"[^>]*>/g,'<row r="$1">').replace(/<c r="([A-Z]+)(\d+)" t="s"><v>(\d+)<\/v><\/c>/g,
      (cell,column,row,index)=>'<c t="inlineStr"><is><t>'+workbookStrings[Number(index)]+'</t></is></c>'));
  }
  const original=await legacy.generateAsync({type:'nodebuffer'});
  const file=original.toString('base64');
  const upload={staff:'Sameena',name:'Sameena_Prospects.xlsx',file};
  assert.equal((await api('prospecting/workbooks')).status,401);
  assert.equal((await api('prospecting/workbooks',{...upload,staff:'Iqra'},second)).status,400);
  const uploaded=await api('prospecting/workbooks',upload,second);
  assert.deepEqual(uploaded.data,{alreadySaved:false,imported:1,duplicates:0,progress:1});
  assert.equal((await api('prospecting/workbooks',upload,admin)).data.alreadySaved,true);
  main.getCell('D2').value='+61 2 5550 1234';
  const different=Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64');
  assert.deepEqual((await api('prospecting/workbooks',{...upload,file:different},second)).data,
    {alreadySaved:false,imported:0,duplicates:1,progress:0});
  const saved=(await api('prospecting/workbooks',undefined,admin)).data;
  const originalId=saved.find(item=>item.imported_records===1).id;
  const downloaded=await fetch(origin+'/api/prospecting/workbooks/'+originalId,{headers:{Cookie:admin}});
  assert.equal(downloaded.status,200);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),original);
  const sharedProspect=(await api('prospecting',undefined,admin)).data;
  assert.equal(sharedProspect.records[0].name,'Example Kitchen');
  assert.equal(Object.values(sharedProspect.tasks)[0].status,'Completed');
  console.log('PASS Excel archival, cross-account retrieval, staff attribution, progress and deduplication');
  const duplicates=await Promise.all([api('import',{rows:[row]},admin),
    api('import',{rows:[{...row,geo:'sydney',keyword:'CHICKEN  BIRYANI'}]},second)]);
  assert.deepEqual(duplicates.map(item=>item.data.inserted).sort(),[0,1]);
  assert.deepEqual(duplicates.map(item=>item.data.duplicates).sort(),[0,1]);
  const bad=await api('import',{rows:[{...row,volume:'130'},{...row,volume:'bad'}]},admin);
  assert.equal(bad.status,400);
  assert.equal((await api('import',{rows:[{...row,volume:'125'},{...row,period:'2027-01',volume:'140'}]},admin)).data.inserted,2);
  const shared=(await api('library',undefined,second)).data;
  assert.equal(shared.observations.filter(item=>item.kind==='historical').length,3);
  assert.equal(shared.observations.find(item=>item.kind==='historical'&&item.period===seeded.month).volume,'125');
  assert.ok(!shared.observations.some(item=>item.volume==='130'));
  console.log('PASS independent sessions share research, concurrent deduplication, atomic validation, revisions and monthly retention');
  const caseReport='b172a110-2500-4815-ae10-202612060001';
  const caseLoaded=(await api('reports/'+caseReport,undefined,admin)).data;
  assert.equal(caseLoaded.document.summary.verified,0);
  assert.equal(caseLoaded.document.summary.unverified,25);
  assert.equal(caseLoaded.document.summary.forecast,0);
  const output=await fetch(origin+'/api/reports/'+caseReport+'/export/pdf?version=1',{headers:{Cookie:admin}});
  assert.equal(output.status,200);
  const casePdf=Buffer.from(await output.arrayBuffer());
  assert.equal(casePdf.subarray(0,5).toString(),'%PDF-');
  const outputDir=process.env.REPORT_TEST_ARTIFACTS;
  if(outputDir) await writeFile(outputDir+'/Biryani-Market-Intelligence.pdf',casePdf);
  const csv=Buffer.from('Keyword,Avg. monthly searches,Search origin,Country,State,City\nTest range,10 - 100,Sydney,Australia,NSW,Sydney\nTest count,120,Sydney,Australia,NSW,Sydney\nBad row,missing,Sydney,Australia,NSW,Sydney\n').toString('base64');
  const options={kind:'historical',file:csv,name:'synthetic-test.csv',provider:'Acceptance test',geo:'Sydney',
    period:'2026-12',path:scope,save:true};
  const classified=await api('research-files',options,admin);
  assert.equal(classified.data.inserted,2);
  assert.equal(classified.data.quarantine.length,1);
  assert.equal((await api('research-files',options,admin)).data.alreadySaved,true);
  const fixture=await api('research-files',{...options,period:'2026-11',
    file:Buffer.from('Keyword,Avg. monthly searches\nTest count,100\n').toString('base64')},admin);
  assert.equal(fixture.data.inserted,1);
  const reportInput={path:scope,geography:'Sydney',period:'2026-12',comparison:'2026-11',
    title:'Synthetic Sydney report validation',sections:['summary','demand','trends','gaps'],sources:['Acceptance test']};
  for (const [index,type] of ['industry','category','product','variety'].entries()) {
    const response=await api('reports/preview',{...reportInput,path:scope.slice(0,index+1),type},second);
    assert.equal(response.status,200);
    assert.equal(response.data.document.summary.verified,2);
    assert.equal(response.data.document.summary.ranges,1);
    assert.equal(response.data.document.sections.find(s=>s.key==='trends').comparison[0].change,20);
  }
  const denied=await api('reports/preview',{...reportInput,path:['Nepalese Takeaways']},second);
  assert.equal(denied.status,400);
  const empty=await api('reports/preview',{...reportInput,geography:'Melbourne'},admin);
  assert.equal(empty.data.document.summary.verified,0);
  const specific=await api('reports/preview',{...reportInput,places:{country:'Australia',state:'NSW',city:'Sydney'}},admin);
  assert.equal(specific.data.document.summary.verified,2);
  const absent=await api('reports/preview',{...reportInput,places:{suburb:'Auburn'}},admin);
  assert.equal(absent.data.document.summary.verified,0);
  const importRows=(await api('research-files',undefined,admin)).data;
  assert.ok(importRows.some(row=>row.result.kind==='forecast'));
  assert.ok(importRows.some(row=>row.result.quarantine?.length===1));
  const generated=(await api('reports',{...reportInput,audience:'client'},second)).data;
  assert.equal(generated.version,1);
  const edited=await api('reports/'+generated.id+'/version',{action:'edit',expected:1,section:'summary',note:'Approved test note'},second);
  assert.equal(edited.data.version,2);
  assert.equal(edited.data.document.sections[0].note,'Approved test note');
  const old=(await api('reports/'+generated.id+'?version=1',undefined,second)).data;
  assert.equal(old.document.sections[0].note,undefined);
  assert.equal((await api('reports/'+generated.id+'/version',{action:'refresh',expected:1},second)).status,409);
  assert.equal((await api('reports/'+generated.id+'/version',{action:'section',section:'summary',expected:2},second)).data.version,3);
  assert.equal((await api('reports/'+generated.id+'/version',{action:'refresh',expected:3},second)).data.version,4);
  const duplicate=(await api('reports/'+generated.id+'/version',{action:'duplicate',expected:4},second)).data;
  assert.notEqual(duplicate.id,generated.id);
  assert.equal(duplicate.version,1);
  const guest={email:'client@example.test',password:'Temporary client credentials 8291'};
  assert.equal((await api('admin/staff',{action:'invite',...guest},admin)).status,200);
  assert.equal((await api('admin/report-role',{email:guest.email,role:'client'},admin)).status,200);
  const guestCookie=(await api('login',guest)).cookie;
  assert.equal((await api('library',undefined,guestCookie)).status,403);
  assert.equal((await api('reports/'+generated.id,undefined,guestCookie)).status,404);
  assert.equal((await api('reports/'+generated.id+'/share',{version:2,email:guest.email},admin)).status,200);
  const sharedClient=(await api('reports/'+generated.id,undefined,guestCookie)).data;
  assert.equal(sharedClient.version,2);
  assert.deepEqual(sharedClient.evidence,[]);
  assert.equal((await api('reports/'+generated.id+'?version=4',undefined,guestCookie)).status,404);
  assert.equal((await api('reports/'+generated.id+'/share',{version:2,email:guest.email,revoke:true},admin)).status,200);
  assert.equal((await api('reports/'+generated.id,undefined,guestCookie)).status,404);
  console.log('PASS reporting scope and geography filters, range and comparison accuracy, quarantine, immutable versions, PDF and client grant isolation');
  const topicPath=['indian non-veg restaurants','rice dishes','biryani'];
  assert.equal((await api('positioning/catalog')).status,401);
  const biryaniPosition=await api('positioning/topic',{path:topicPath},admin);
  assert.equal(biryaniPosition.data.tasks.length,18);
  assert.equal(biryaniPosition.data.summary.verifiedTerms,0);
  assert.ok(biryaniPosition.data.evidence.some(row=>row.kind==='benchmark'));
  const review={path:topicPath,kind:'review',subject:'Permitted synthetic preference test',source:'Controlled survey test',
    reference:'fixture reference',rights:'Owned synthetic test fixture',policy:'first_party',observed:'2026-12-06',
    details:{sample:'test01',level:'product',aspects:'taste:positive, wait time:negative, taste:positive',sampleLimit:'Two test samples; not population evidence'}};
  assert.equal((await api('positioning/evidence',review,second)).status,403);
  const first=(await api('positioning/evidence',review,admin)).data.id;
  assert.equal((await api('positioning/evidence',review,admin)).data.duplicate,true);
  const otherReview={...review,details:{...review.details,sample:'test02',aspects:'wait time:negative'}};
  const secondId=(await api('positioning/evidence',otherReview,admin)).data.id;
  const task=biryaniPosition.data.tasks.find(item=>item.stage==='review');
  const changes={status:'complete',evidenceId:first,expected:task.updated_at};
  assert.equal((await api('positioning/tasks/'+task.id,changes,admin)).status,400);
  for(const id of [first,secondId]) assert.equal((await api('positioning/evidence/'+id+'/verify',{state:'verified source-backed'},admin)).status,200);
  assert.equal((await api('positioning/tasks/'+task.id,changes,admin)).status,200);
  assert.equal((await api('positioning/tasks/'+task.id,changes,admin)).status,409);
  const refresh=(await api('positioning/topic',{path:topicPath},admin)).data;
  assert.ok(refresh.tasks.some(row=>row.title.includes('recurring product feedback about wait time')));
  const profile=refresh.reviews.find(row=>row.level==='product');
  assert.equal(profile.sampleSize,2);
  assert.equal(profile.aspects.find(row=>row.aspect==='taste').share,50);
  assert.equal(profile.aspects.find(row=>row.aspect==='wait time').negative,2);
  assert.equal((await api('positioning/evidence',{...review,policy:'public_reference'},admin)).status,400);
  const caseProfile=await api('reports/preview',{path:topicPath,sections:['benchmark','preferences','performance']},admin);
  assert.ok(caseProfile.data.document.sections.find(row=>row.key==='preferences').refs.includes('P'+first));
  const strategic=(await api('positioning/strategy',{path:topicPath,title:'Test positioning assessment',audience:'Local test customer',
    offer:'Test offer',goal:'Measure qualified enquiries',owner:'Account owner',evidenceIds:[first]},admin)).data;
  assert.equal(strategic.opportunities[0].evidenceId,first);
  assert.equal((await api('positioning/strategy/'+strategic.id,undefined,second)).status,404);
  assert.equal((await api('positioning/identity',{path:topicPath,name:'Biryani',attributes:'Rice dish',aliases:'Biriyani'},admin)).status,200);
  const durable=(await api('positioning/topic',{path:topicPath},admin)).data;
  assert.equal(durable.identity.canonical_name,'Biryani');
  assert.equal((await api('positioning/catalog',undefined,guestCookie)).status,403);
  console.log('PASS positioning scope, review denominators, evidence deduplication, verified task completion, strategy privacy and report traceability');
  const backup=(await api('backup',undefined,admin)).data;
  await stop();
  await pg.stop();
  await pg.start();
  await start('source');
  assert.deepEqual((await api('backup',undefined,admin)).data,backup);
  assert.equal((await api('prospecting/workbooks',undefined,admin)).data.length,2);
  assert.equal((await api('reports/'+caseReport,undefined,admin)).data.version,1);
  assert.equal((await api('reports/'+generated.id,undefined,admin)).data.version,4);
  assert.equal((await api('positioning/strategy/'+strategic.id,undefined,admin)).data.id,strategic.id);
  assert.equal((await api('reports/'+pilotId+'/history',undefined,admin)).data.versions.length,1);
  console.log('PASS application and database restart persistence');
  assert.equal((await api('admin/staff',{action:'disable',email:staff.email},admin)).status,200);
  assert.equal((await api('library',undefined,second)).status,401);
  await stop();
  await start('recovery');
  const recoverAdmin=await setup();
  const restored=await api('restore',backup,recoverAdmin);
  assert.deepEqual(restored.data,{inserted:6,duplicates:33});
  assert.deepEqual((await api('backup',undefined,recoverAdmin)).data,backup);
  assert.deepEqual((await api('restore',backup,recoverAdmin)).data,{inserted:0,duplicates:39});
  console.log('PASS isolated database recovery, restored taxonomy, exact backup round-trip, repeat restore deduplication');
} finally {
  await stop();
  await pg.stop().catch(()=>{});
  await rm(temp,{recursive:true,force:true});
}
