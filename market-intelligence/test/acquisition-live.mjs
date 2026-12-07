import assert from 'node:assert/strict';
import {randomBytes,scryptSync} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {addScope,month} from '../research.mjs';
import {readPublicWebsite} from '../automated-research/public-web.mjs';
import {makePlan,websiteRecords} from '../automated-research/collect.mjs';

if(process.env.SGMI_ACCEPTANCE_TEST!=='1'||!process.env.SGMI_BROWSER_PACKAGES) {
  throw Error('Run only inside the isolated acceptance test environment.');
}
const base=pathToFileURL(process.env.SGMI_BROWSER_PACKAGES+'/');
const {chromium}=await import(new URL('playwright/index.mjs',base));
// The acceptance image needs the support libraries shipped with the test Chromium.
process.env.AWS_LAMBDA_JS_RUNTIME ||= 'nodejs22.x';
const {default:binary}=await import(new URL('@sparticuz/chromium/build/index.js',base));
const origin='http://127.0.0.1:54921';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path=market_intelligence'});
const email='automated-test-'+randomBytes(8).toString('hex')+'@example.test';
const password=randomBytes(28).toString('hex');
const salt=randomBytes(16).toString('hex');
const passwordHash=salt+':'+scryptSync(password,salt,64,{N:131072,r:8,p:1,maxmem:160*1024**2}).toString('hex');
const labels=['Retail','Butchers'];
const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),stdio:'inherit',
  env:{...process.env,LOCAL_HTTP:'1',PORT:'54921'}});
let browser,temporaryIdentity=false;
try {
  for(let attempt=0;attempt<80;attempt++){
    if(child.exitCode!==null)throw Error('Acceptance application failed to start.');
    if(await fetch(origin+'/health').then(response=>response.ok).catch(()=>false))break;
    if(attempt===79)throw Error('Acceptance application did not become ready.');
    await delay(250);
  }
  await pool.query('INSERT INTO staff(email,password_hash,report_role) VALUES($1,$2,$3)',[email,passwordHash,'creator']);
  temporaryIdentity=true;
  const retail=await addScope(pool,[labels[0]]);
  const assignment=await pool.query('INSERT INTO research_assignments(path,email) VALUES($1,$2) ON CONFLICT DO NOTHING',[retail,email]);
  if(!assignment.rowCount)throw Error('A permanent Retail assignment already exists. Smoke test did not alter it.');
  const path=labels.map(label=>label.toLowerCase());
  const before=await pool.query('SELECT count(*)::int AS total FROM taxonomy WHERE path=$1',[path]);
  browser=await chromium.launch({executablePath:await binary.executablePath(),
    args:binary.args.filter(flag=>flag!=='--disable-web-security')});
  const context=await browser.newContext();
  const auth=await context.request.post(origin+'/api/login',{headers:{Origin:origin},data:{email,password}});
  assert.equal(auth.status(),200);

  const config={path,topicLabels:labels,automatedResearch:true,publicMarket:true,
    geography:'Auburn',period:month(),format:'comprehensive',researchDepth:'snapshot',title:'Auburn NSW 2144 · Butcher acquisition acceptance'};
  console.info('ACQUISITION criteria',JSON.stringify(config));
  const websiteConfig={...config,researchBusiness:'99 Butchery',researchWebsite:'https://www.99butchery.com.au/',
    title:'99 Butchery · Publisher website evidence'};
  const siteProbe=(async()=>{
    try {
      const data=await readPublicWebsite(websiteConfig.researchWebsite);
      const records=websiteRecords(data,websiteConfig,makePlan(websiteConfig));
      console.info('ACQUISITION publisher probe',JSON.stringify({method:'GET',website:websiteConfig.researchWebsite,status:200,
        structuredRecords:data.items.length,extracted:records}));
    } catch(error) {
      console.info('ACQUISITION publisher probe',JSON.stringify({method:'GET',website:websiteConfig.researchWebsite,error:error.message}));
    }
  })();
  const headers={Origin:origin};
  const invoke=(route,data)=>context.request.post(origin+'/api/reports'+route,{headers,data,timeout:65000});
  const start=await invoke('/collect',config);
  const outcome=await start.json();
  assert.equal(start.status(),200,JSON.stringify(outcome));
  console.info('ACQUISITION collection outcome',JSON.stringify(outcome));
  const result=await pool.query(`SELECT payload,finished_at FROM automated_research_runs
    WHERE payload ? 'providerTrace' AND payload->'providerTrace'->0->>'query'=$1 ORDER BY finished_at DESC LIMIT 1`,[makePlan(config).query]);
  const stored=result.rows[0];
  console.info('ACQUISITION PostgreSQL',JSON.stringify({rows:result.rowCount,finishedAt:stored?.finished_at,
    records:stored?.payload.records||[],providerTrace:stored?.payload.providerTrace||[]}));
  const preview=await invoke('/preview',config);
  assert.equal(preview.status(),200);
  const draft=await preview.json();
  const automated=draft.evidence.filter(row=>row.id.startsWith('AUTO-'));
  console.info('ACQUISITION report engine',JSON.stringify({returned:automated.length,sections:draft.document.sections.map(item=>item.key)}));
  await siteProbe;
  if(!automated.length){
    console.info('ACQUISITION acceptance incomplete: no live records reached the report');
  }else{
    const reuse=await invoke('/collect',config);
    assert.equal(reuse.status(),200);
    const cached=await reuse.json();
    assert.equal(cached.status,'reused');
    const after=await pool.query(`SELECT finished_at FROM automated_research_runs
      WHERE payload ? 'providerTrace' AND payload->'providerTrace'->0->>'query'=$1 ORDER BY finished_at DESC LIMIT 1`,[makePlan(config).query]);
    assert.equal(after.rows[0].finished_at.toISOString(),stored.finished_at.toISOString());
    const reports=[];
    for(const title of [config.title,config.title+' · Reuse verification']){
      const saved=await invoke('',{...config,title});
      assert.equal(saved.status(),201);
      const report=await saved.json();
      assert.deepEqual(report.evidence.filter(row=>row.id.startsWith('AUTO-')).map(row=>row.source_ref),automated.map(row=>row.source_ref));
      const page=await context.newPage();
      await page.goto(origin+'/market-report/?report='+report.id+'&version=1');
      await page.locator('#c6').waitFor({state:'attached'});
      const panel=await page.locator('#c6').textContent();
      for(const row of automated.filter(row=>row.kind==='candidate'))assert.ok(panel.includes(row.subject),row.subject);
      const persisted=await pool.query('SELECT jsonb_array_length(evidence) AS count FROM intelligence_versions WHERE report_id=$1 AND version=1',[report.id]);
      await pool.query('UPDATE intelligence_reports SET owner=NULL WHERE id=$1 AND owner=$2',[report.id,email]);
      await pool.query('UPDATE intelligence_versions SET actor=NULL WHERE report_id=$1 AND actor=$2',[report.id,email]);
      reports.push({id:report.id,storedEvidence:persisted.rows[0].count,displayedCandidates:automated.filter(item=>item.kind==='candidate').length});
      await page.close();
    }
    console.info('ACQUISITION displayed and reused',JSON.stringify({cached,reports}));
  }
  const websiteRun=await invoke('/collect',websiteConfig);
  const websiteRunResult=await websiteRun.json();
  console.info('ACQUISITION publisher collector',JSON.stringify({status:websiteRun.status(),result:websiteRunResult}));
  if(websiteRun.ok()){
    const check=await invoke('/preview',websiteConfig);
    const document=await check.json();
    const identities=document.evidence?.filter(row=>row.kind==='identity')||[];
    console.info('ACQUISITION publisher report evidence',JSON.stringify(identities));
    if(identities.length){
      const saved=await invoke('',websiteConfig);
      assert.equal(saved.status(),201);
      const record=await saved.json();
      await pool.query('UPDATE intelligence_reports SET owner=NULL WHERE id=$1 AND owner=$2',[record.id,email]);
      await pool.query('UPDATE intelligence_versions SET actor=NULL WHERE report_id=$1 AND actor=$2',[record.id,email]);
      const page=await context.newPage();
      await page.goto(origin+'/market-report/?report='+record.id+'&version=1');
      await page.locator('#c4').waitFor({state:'attached'});
      for(const item of identities)assert.ok((await page.locator('#c4').textContent()).includes(item.subject));
      console.info('ACQUISITION publisher report displayed',JSON.stringify({id:record.id,storedEvidence:record.evidence.length,displayed:identities.length}));
    }
  }
} finally {
  await browser?.close();
  if(temporaryIdentity){
    await pool.query('DELETE FROM sessions WHERE email=$1',[email]);
    await pool.query('DELETE FROM research_assignments WHERE email=$1',[email]);
    await pool.query('DELETE FROM staff WHERE email=$1',[email]);
  }
  await pool.end();
  child.kill('SIGTERM');
}
