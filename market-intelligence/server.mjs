import {initializeVisuals} from './automated-research/visuals.mjs';
import {addAutomatedResearchRoutes,initializeAutomatedResearch} from './automated-research/routes.mjs';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import pg from 'pg';
import { addPositioningRoutes, initializePositioning } from './positioning/routes.mjs';
import { addReportRoutes, initializeReports } from './reporting/routes.mjs';
import { addResearchImportRoutes } from './reporting/imports.mjs';
import { addProspectingRoutes } from './prospecting.mjs';
import { accessFor, recordPath, scopePath } from './assignments.mjs';
import { promisify } from 'node:util';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addScope, fail, hash, importRecords, linkKeywords, month, normalize, readResearch } from './research.mjs';

const local = process.env.LOCAL_HTTP === '1';
const cookie = local ? 'sgmi' : '__Host-sgmi';
const cookieOptions = { secure: !local, httpOnly: true, sameSite: 'strict', path: '/' };
const sessionMs = 12 * 3600_000;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=market_intelligence', max: 8, connectionTimeoutMillis: 5000,
});
pool.on('error', error => console.error('Idle PostgreSQL connection error', error.code));
const here = path => new URL(path, import.meta.url);
const seed = JSON.parse(readFileSync(here('seed.json'), 'utf8'));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeCompare = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

async function transaction(work, mode = '') {
  const db = await pool.connect();
  try {
    await db.query('BEGIN ' + mode);
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}
const write = work => transaction(async db => {
  await db.query('SELECT pg_advisory_xact_lock(168914301)');
  return work(db);
});

await write(async db => {
  await db.query(readFileSync(here('schema.sql'), 'utf8'));
  await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
  const marker = await db.query("INSERT INTO migrations VALUES ('historical-library-v1') ON CONFLICT DO NOTHING");
  if (!marker.rowCount) return;
  for (const [industry,categories] of Object.entries(seed.catalog)) {
    for (const [category, products] of Object.entries(categories)) {
      for (const [product, varieties] of Object.entries(products)) {
        const path = await addScope(db, [industry,category,product]);
        for (const variety of varieties) await addScope(db, [industry,category,product,variety]);
        await linkKeywords(db, path, [product,...varieties]);
      }
    }
  }
  for (const [category, product, keyword] of seed.keywords) {
    const labels = category.toLowerCase() === 'biryani'
      ? ['Indian Non-Veg Restaurants','Rice dishes','Biryani']
      : ['Restaurant keyword research',category,product];
    await linkKeywords(db, await addScope(db, labels), [keyword]);
  }
  const terms = Object.values(seed.batches).flatMap(batch => batch.split(','));
  await linkKeywords(db, await addScope(db, ['Indian Non-Veg Restaurants','Rice dishes','Biryani']), terms);
  await importRecords(db, seed.observations, null, true);
});

await write(initializePositioning);
await write(async db=>{
  await initializeAutomatedResearch(db);
  await initializeVisuals(db);
  for(const path of [['Dental Services','General dentistry','Dental check-up'],
    ['Beauty and Wellness','Hair salons','Hairdressing'],['Fitness','Training','Personal training'],
    ['Real Estate','Property services','Property management']])await addScope(db,path);
});
const reviewedPilot=await write(initializeReports);
console.info('Reviewed Auburn report stored in PostgreSQL',reviewedPilot);

const derive = promisify(scrypt);
const scryptOptions = { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 ** 2 };
const dummySalt = randomBytes(16).toString('hex');
let hashing = 0;
async function passwordKey(password, salt) {
  if (hashing >= 2) throw Object.assign(new Error('Try again shortly.'), { status: 429 });
  hashing++;
  try {
    return (await derive(password, salt, 64, scryptOptions)).toString('hex');
  } finally {
    hashing--;
  }
}
async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 14 || password.length > 200) fail('Use a password of 14 to 200 characters.');
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + await passwordKey(password, salt);
}
function emailOf(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!emailPattern.test(email) || email.length > 254) fail('Enter a valid email address.');
  return email;
}
const app = express();
if (!local) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req,res,next) => {
  res.set({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  if (!local) res.set('Strict-Transport-Security','max-age=31536000');
  next();
});
app.get('/health', async (req,res) => {
  await pool.query("SELECT 1 FROM migrations WHERE name='historical-library-v1'");
  res.json({status:'ready'});
});
app.use(express.static(fileURLToPath(here('public/')), { etag:false, lastModified:false }));
app.use('/api', (req,res,next) => {
  if (req.method === 'POST' && (!req.is('application/json') ||
      req.get('origin') !== (local ? 'http://' : 'https://') + req.get('host'))) {
    return res.status(403).json({error:'Same-origin JSON request required.'});
  }
  next();
}, express.json({ limit: '12mb' }));
const limit = rateLimit({ windowMs: 15 * 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false,
  message: {error:'Too many authentication attempts. Try again later.'} });
app.get('/api/setup', async (req,res) => {
  const {rowCount} = await pool.query('SELECT 1 FROM staff WHERE admin LIMIT 1');
  res.json({ available: !rowCount && (process.env.SETUP_TOKEN?.length ?? 0) >= 32 });
});
app.post('/api/setup', limit, async (req,res) => {
  const token = process.env.SETUP_TOKEN;
  if (!token || token.length < 32 || typeof req.body.token !== 'string' || !safeCompare(token,req.body.token)) {
    return res.status(403).json({error:'Setup is unavailable or the token is incorrect.'});
  }
  const email = emailOf(req.body.email);
  await write(async db => {
    if ((await db.query('SELECT 1 FROM staff WHERE admin LIMIT 1')).rowCount) fail('Administrator already configured.');
    await db.query('INSERT INTO staff(email,password_hash,admin) VALUES($1,$2,true)',[email,await passwordHash(req.body.password)]);
  });
  res.status(201).json({ created: true });
});
app.post('/api/login', limit, async (req,res) => {
  const email = emailOf(req.body.email);
  const password = req.body.password;
  if (typeof password !== 'string' || password.length > 200) fail('Invalid credentials.');
  const staff = (await pool.query('SELECT * FROM staff WHERE email=$1',[email])).rows[0];
  const [salt,expected] = staff?.password_hash.split(':') ?? [dummySalt,''];
  const actual = await passwordKey(password,salt);
  if (!staff?.active || !safeCompare(actual,expected)) return res.status(401).json({error:'Invalid credentials.'});
  const token = randomBytes(32).toString('hex');
  await pool.query('DELETE FROM sessions WHERE expires <= now()');
  await pool.query('INSERT INTO sessions VALUES($1,$2,$3)',[hash(token),email,new Date(Date.now()+sessionMs)]);
  res.cookie(cookie,token,{...cookieOptions,maxAge:sessionMs}).json({email,admin:staff.admin});
});

app.use('/api', async (req,res,next) => {
  const value = req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(cookie+'='))?.slice(cookie.length+1);
  if (!value || !/^[a-f0-9]{64}$/.test(value)) return res.status(401).json({error:'Sign in to continue.'});
  req.session = hash(value);
  req.staff = (await pool.query(`SELECT staff.email, staff.admin, staff.report_role AS role FROM sessions JOIN staff USING(email)
    WHERE token_hash=$1 AND expires>now() AND active`, [req.session])).rows[0];
  if (!req.staff) return res.status(401).json({error:'Sign in to continue.'});
  next();
});
app.use('/api',(req,res,next)=>{
  if(req.staff.role==='client' && !/^\/reports(?:\/|$)|^\/(session|logout|password)$/.test(req.path)) {
    return res.status(403).json({error:'Client access is limited to assigned reports.'});
  }
  next();
});
app.get('/api/session',(req,res) => res.json(req.staff));
addAutomatedResearchRoutes(app,{write,pool});
addReportRoutes(app,{pool,transaction,write});
addPositioningRoutes(app,{pool,transaction,write});
addResearchImportRoutes(app,{pool,write});
addProspectingRoutes(app,pool);
app.post('/api/logout', async (req,res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash=$1',[req.session]);
  res.clearCookie(cookie,cookieOptions).json({});
});
app.post('/api/password', limit, async (req,res) => {
  const current = req.body.current;
  if (typeof current !== 'string' || current.length > 200) fail('Invalid current password.');
  await write(async db => {
    const staff = (await db.query('SELECT password_hash FROM staff WHERE email=$1',[req.staff.email])).rows[0];
    const [salt,digest] = staff.password_hash.split(':');
    if (!safeCompare(await passwordKey(current,salt),digest)) fail('Invalid current password.');
    await db.query('UPDATE staff SET password_hash=$2 WHERE email=$1',[req.staff.email,await passwordHash(req.body.password)]);
    await db.query('DELETE FROM sessions WHERE email=$1',[req.staff.email]);
  });
  res.clearCookie(cookie,cookieOptions).json({});
});

app.use('/api/admin', (req,res,next) => req.staff.admin ? next() : res.status(403).json({error:'Administrator access required.'}));
app.get('/api/admin/staff', async (req,res) => res.json((await pool.query('SELECT email,admin,active,report_role AS role FROM staff ORDER BY email')).rows));
app.post('/api/admin/staff', async (req,res) => {
  const email = emailOf(req.body.email);
  if (email === req.staff.email) fail('Use Change password for your own account.');
  if (!['invite','disable','reset'].includes(req.body.action)) fail('Choose a staff action.');
  await write(async db => {
    const {action,password} = req.body;
    if (action === 'invite') {
      if (!(await db.query('INSERT INTO staff(email,password_hash) VALUES($1,$2) ON CONFLICT DO NOTHING',[email,await passwordHash(password)])).rowCount) fail('Account already exists.');
    } else {
      const result = action === 'disable'
        ? await db.query('UPDATE staff SET active=false WHERE email=$1 AND NOT admin',[email])
        : await db.query('UPDATE staff SET active=true,password_hash=$2 WHERE email=$1 AND NOT admin',[email,await passwordHash(password)]);
      if (!result.rowCount) fail('Staff account not found.');
      await db.query('DELETE FROM sessions WHERE email=$1',[email]);
    }
  });
  res.json({updated:true});
});

app.post('/api/admin/report-role',async(req,res)=>{
  const email=emailOf(req.body.email),role=req.body.role;
  if (!['creator','reviewer','client','researcher'].includes(role)) fail('Choose a report role.');
  await write(async db=>{
    const result=await db.query('UPDATE staff SET report_role=$2 WHERE email=$1 AND NOT admin',[email,role]);
    if(!result.rowCount) fail('Choose a staff or client account.');
    await db.query('DELETE FROM sessions WHERE email=$1',[email]);
  });
  res.json({updated:true});
});
app.get('/api/admin/research-assignments', async (req,res) => {
  res.json((await pool.query('SELECT path,email FROM research_assignments ORDER BY email,path')).rows);
});
app.post('/api/admin/research-assignments', async (req,res) => {
  const path=scopePath(req.body.path);
  if (!path.length) fail('Select a research topic.');
  const {action}=req.body;
  if (!['assign','remove'].includes(action)) fail('Select an assignment action.');
  const email=emailOf(req.body.email);
  await write(async db=>{
    if(action==='remove') {
      await db.query('DELETE FROM research_assignments WHERE path=$1 AND email=$2',[path,email]);
      return;
    }
    if (!(await db.query('SELECT 1 FROM staff WHERE email=$1 AND active AND NOT admin',[email])).rowCount) fail('Choose an active staff account.');
    if (!(await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[path])).rowCount) fail('Choose an existing research topic.');
    const result=await db.query(`INSERT INTO research_assignments(path,email) VALUES($1,$2)
      ON CONFLICT(path) DO UPDATE SET email=excluded.email WHERE research_assignments.email=excluded.email`,[path,email]);
    if (!result.rowCount) throw Object.assign(new Error('This exact topic is already assigned. Remove its current assignment before reassigning it.'),{status:409});
  });
  res.json({updated:true});
});

app.get('/api/library', async (req,res) => {
  res.json(await transaction(async db => {
    const access=await accessFor(db,req.staff);
    const taxonomy = (await db.query('SELECT path,label FROM taxonomy ORDER BY path')).rows
      .filter(row=>access.visible(row.path)).map(row=>({...row,editable:access.allowed(row.path)}));
    const keywords = (await db.query('SELECT path, keyword AS key, label FROM keyword_scopes JOIN keywords ON key=keyword ORDER BY path,key')).rows
      .filter(row=>access.allowed(row.path));
    const observations = (await db.query(`SELECT payload || jsonb_build_object('recordedAt',recorded_at,'id',id) AS record
      FROM observations ORDER BY id DESC`)).rows.map(row => row.record)
      .filter(row=>req.staff.admin || access.allowed(recordPath(row)));
    return {taxonomy,keywords,observations:observations.slice(0,10000),month:month(),count:observations.length};
  }, 'ISOLATION LEVEL REPEATABLE READ READ ONLY'));
});
app.post('/api/scope', async (req,res) => {
  const path = await write(async db => {
    (await accessFor(db,req.staff)).require(scopePath(req.body.labels));
    const path = await addScope(db, req.body.labels);
    await linkKeywords(db, path, req.body.keywords ?? []);
    return path;
  });
  res.json({path});
});
app.post('/api/preview', async (req,res) => {
  const scope = req.body.context || {};
  const context = Object.fromEntries(['industry','category','product','variety','geo','period','source'].map(key => [key,scope[key]]));
  (await accessFor(pool,req.staff)).require(recordPath(context));
  res.json(readResearch(req.body.text,context));
});
app.post('/api/import', async (req,res) => {
  res.json(await write(async db=>{
    (await accessFor(db,req.staff)).requireRows(req.body.rows);
    return importRecords(db,req.body.rows,req.staff.email);
  }));
});
app.get('/api/backup', async (req,res) => {
  const backup = await transaction(async db => {
    const access=await accessFor(db,req.staff);
    const paths = (await db.query('SELECT path,label FROM taxonomy ORDER BY cardinality(path),path')).rows;
    const labelByPath = new Map(paths.map(row => [JSON.stringify(row.path),row.label]));
    const labels = path => path.map((_,i) => labelByPath.get(JSON.stringify(path.slice(0,i+1))));
    const allowed=paths.filter(row=>access.allowed(row.path));
    const scopes = allowed.map(row => ({labels:labels(row.path),keywords:[]}));
    const scopeMap = new Map(allowed.map((row,i) => [JSON.stringify(row.path),scopes[i]]));
    for (const row of (await db.query('SELECT path,label FROM keyword_scopes JOIN keywords ON key=keyword ORDER BY key')).rows) {
      scopeMap.get(JSON.stringify(row.path))?.keywords.push(row.label);
    }
    const rows = (await db.query('SELECT payload FROM observations ORDER BY id')).rows.map(row => row.payload)
      .filter(row=>req.staff.admin || access.allowed(recordPath(row)));
    return {version:1,scopes,rows};
  }, 'ISOLATION LEVEL REPEATABLE READ READ ONLY');
  res.attachment('social-genius-research-backup.json').json(backup);
});
app.post('/api/restore', async (req,res) => {
  const backup = req.body;
  if (backup.version !== 1 || !Array.isArray(backup.scopes) || backup.scopes.length > 10000 || !Array.isArray(backup.rows)) fail('Choose a valid research backup.');
  res.json(await write(async db => {
    const access=await accessFor(db,req.staff);
    access.requireRows(backup.rows,true);
    for (const scope of backup.scopes) {
      access.require(scopePath(scope.labels));
      await linkKeywords(db,await addScope(db,scope.labels),scope.keywords);
    }
    return importRecords(db,backup.rows,req.staff.email,true);
  }));
});
app.use('/api', (req,res) => res.status(404).json({error:'Endpoint unavailable.'}));
app.use((error,req,res,next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error.code || error.name, error.message);
  res.status(status).json({error: status === 500 ? 'The request could not be completed.' : error.message});
});
const server = app.listen(Number(process.env.PORT || 3000),local?'127.0.0.1':'0.0.0.0');
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => server.close(() => pool.end()));
