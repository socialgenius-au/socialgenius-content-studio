import assert from 'node:assert/strict';
import {randomBytes,scryptSync} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {addScope,month} from '../research.mjs';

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
const labels=['Retail','Butchers','Halal Meat'];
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
  const page=await context.newPage();
  await page.goto(origin+'/market-report/');
  await page.waitForFunction(()=>document.querySelector('#industryTopics option[value="Retail"]'));
  assert.equal(await page.locator('#biz').isVisible(),false);
  assert.equal(await page.locator('#bizweb').isVisible(),false);
  for(const [i,id] of ['industry','category','product'].entries())await page.locator('#'+id).fill(labels[i]);
  assert.equal(await page.locator('#geo').inputValue(),'Greater Sydney');
  await page.locator('#geoArea').selectOption('Western Sydney');
  assert.equal(await page.locator('#geo').inputValue(),'Western Sydney');
  await page.locator('#geoSuburb').selectOption('Auburn');
  assert.equal(await page.locator('#geo').inputValue(),'Auburn');
  await page.locator('#period').fill('2026-12');
  await page.locator('#depth').selectOption('Comprehensive');
  for(const product of ['Chicken','Lamb','Goat','Fish','Beef']){
    assert.equal(await page.locator('#productTopics option[value="'+product+'"]').count(),1);
  }
  assert.equal(await page.locator('#productTopics option[value="Pork"]').count(),0);
  await page.locator('#product').fill('Chicken');
  for(const cut of ['Chicken breast','Boneless chicken','Bone-in chicken']){
    assert.equal(await page.locator('#variationTopics option[value="'+cut+'"]').count(),1);
  }
  await page.locator('#product').fill('');
  const categoryResponse=page.waitForResponse(response=>response.url().endsWith('/api/reports/preview'));
  await page.locator('#applyLibrary').click();
  const categoryPreview=await categoryResponse;
  assert.equal(categoryPreview.status(),200);
  assert.deepEqual((await categoryPreview.json()).configuration.path,['retail','butchers']);
  await page.waitForFunction(()=>!document.getElementById('saveReport').disabled);
  await page.locator('#product').fill(labels[2]);
  await page.locator('#periodMode').selectOption('60');
  assert.equal(await page.locator('#periodStart').isVisible(),false);
  await page.locator('#periodMode').selectOption('custom');
  await page.locator('#periodStart').fill('2024-07');
  const collectedResponse=page.waitForResponse(response=>response.url().endsWith('/api/reports/collect'));
  const previewResponse=page.waitForResponse(response=>response.url().endsWith('/api/reports/preview'));
  await page.locator('#applyLibrary').click();
  const response=await collectedResponse;
  const collected=await response.json();
  assert.equal(response.status(),200,JSON.stringify(collected));
  const preview=await previewResponse;
  const report=await preview.json();
  assert.equal(preview.status(),200,JSON.stringify(report));
  assert.equal(report.document.visuals.coverage.length,6);
  assert.ok(Object.values(report.document.visuals.images).every(image=>image.kind==='Illustrative photograph'&&!image.businessId));
  console.info('Butcher visual pilot',JSON.stringify({visuals:report.document.visuals,reportScope:report.configuration.path}));

  await page.waitForFunction(()=>!document.getElementById('saveReport').disabled);
  assert.equal(await page.locator('.chapter').count(),18);
  assert.deepEqual(report.configuration.path,path);
  assert.equal(report.configuration.researchDepth,'comprehensive');
  assert.equal(report.configuration.geography,'Auburn');
  assert.equal(report.configuration.period,'2026-12');
  assert.equal(report.configuration.periodStart,'2024-07');
  assert.equal(report.document.sections.find(section=>section.key==='demand').table.rows.length,30);
  assert.equal(report.configuration.researchBusiness,'');
  const after=await pool.query('SELECT count(*)::int AS total FROM taxonomy WHERE path=$1',[path]);
  assert.equal(after.rows[0].total,1);
  if(before.rows[0].total===0)assert.equal(collected.topicCreated,true);
  const duplicate=await context.request.post(origin+'/api/reports/collect',{headers:{Origin:origin},data:{
    ...report.configuration,topicLabels:labels,
  }});
  assert.equal(duplicate.status(),200);
  assert.equal((await pool.query('SELECT count(*)::int AS total FROM taxonomy WHERE path=$1',[path])).rows[0].total,1);
  const fish=['retail','butchers','fish'];
  await page.locator('#product').fill('Fish');
  const fishResponse=page.waitForResponse(result=>result.url().endsWith('/api/reports/preview'));
  await page.locator('#applyLibrary').click();
  const fishPreview=await fishResponse;
  assert.equal(fishPreview.status(),200);
  const fishReport=await fishPreview.json();
  const illustration=fishReport.document.visuals.images[3];
  if(illustration){
    await page.locator('#nav button').nth(3).click();
    await page.locator('#c3 img.reportphoto').waitFor();
    const second=await context.request.post(origin+'/api/reports/preview',{headers:{Origin:origin},data:{
      ...fishReport.configuration,geography:'Lidcombe',
    }});
    assert.equal(second.status(),200);
    const other=await second.json();
    assert.deepEqual(other.configuration.path,fish);
    assert.equal(other.document.visuals.images[3].id,illustration.id);
    const matching=await pool.query('SELECT count(*)::int AS total FROM research_visual_refs WHERE id=$1',[illustration.id]);
    assert.equal(matching.rows[0].total,1);
    console.info('Visual placement and reuse PASS',JSON.stringify({suburbs:['Auburn','Lidcombe'],chapter:4,asset:illustration}));
  } else console.info('Visual placement and reuse unavailable: no eligible Fish illustration');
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
