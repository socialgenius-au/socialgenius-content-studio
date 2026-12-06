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
const cases=[
  {name:'Batika Restaurant',site:'https://www.batika.com.au/',labels:['Nepalese Takeaways','Nepali restaurants']},
  {name:'Auburn Road Dental Surgery',site:'https://www.auburnroaddental.com.au/',labels:['Dental Services','Dental practices']},
];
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
  for(const example of cases){
    example.path=await addScope(pool,example.labels);
    await pool.query('INSERT INTO research_assignments(path,email) VALUES($1,$2)',[example.path,email]);
  }
  browser=await chromium.launch({executablePath:await binary.executablePath(),
    args:binary.args.filter(flag=>flag!=='--disable-web-security')});
  const context=await browser.newContext();
  const auth=await context.request.post(origin+'/api/login',{headers:{Origin:origin},data:{email,password}});
  assert.equal(auth.status(),200);
  const page=await context.newPage();
  let incomplete=0;
  for(const example of cases){
    await page.goto(origin+'/market-report/');
    await page.locator('#topic').locator('option').filter({hasText:example.labels.at(-1)}).first().waitFor({state:'attached'});
    await page.locator('#mode').selectOption('Existing business');
    await page.locator('#topic').selectOption(JSON.stringify(example.path));
    await page.locator('#biz').fill(example.name);
    await page.locator('#bizweb').fill(example.site);
    await page.locator('#geo').selectOption('Auburn');
    await page.locator('#period').fill(month());
    const saved=page.waitForResponse(response=>response.url().endsWith('/api/reports/collect'));
    await page.locator('#applyLibrary').click();
    const collected=await (await saved).json();
    await page.locator('#saveReport').waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.getElementById('saveReport').disabled);
    assert.equal(await page.locator('.chapter').count(),18);
    const summary=await page.locator('#c1').textContent();
    const sourceNotes=await page.locator('#c17').textContent();
    const sourceRecords=await page.locator('#c17 a[href^="https:"]').count();
    console.info('Automated customer UI acceptance',JSON.stringify({name:example.name,collection:collected,
      sourceRecords,summary:summary.slice(0,650),sourceNotes:sourceNotes.slice(0,1250)}));
    if(collected.status!=='completed'||!collected.observations||!sourceRecords)incomplete++;
  }
  if(incomplete)console.info('Automated customer UI cases without fresh qualifying observations:',incomplete);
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
