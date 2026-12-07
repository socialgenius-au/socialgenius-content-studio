import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';

export const normalize = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export const hash = value => createHash('sha256').update(value).digest('hex');
export const fields = ['keyword','volume','change','yoy','competition','share','low','high'];
export const month = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit',
}).format(new Date());
const isVolume = value => /^\d[\d,.]*[km]?(?:\s*[–—-]\s*\d[\d,.]*[km]?)?$/i.test(value);
const monthly = /^\d{4}-(0[1-9]|1[0-2])$/;
export function fail(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

export function readResearch(text, context) {
  if (typeof text !== 'string' || !text.trim()) fail('Paste research or choose a file.');
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  const header = lines.findIndex(line => /keyword/i.test(line) && /avg\.? monthly searches|average monthly searches|\bvolume\b/i.test(line));
  let rows = [];
  if (header >= 0) {
    const patterns = [/^keyword$/, /avg\.? monthly searches|average monthly searches|^volume$/, /three month change|3.month change|^change$/, /yoy change|year.over.year|^yoy$/, /^competition$/, /ad impression share|^share$/, /top of page bid.*low|^low$/, /top of page bid.*high|^high$/];
    try {
      const delimiter = lines[header].includes('\t') ? '\t' : ',';
      const [columns, ...values] = parse(lines.slice(header).join('\n'), { delimiter, skip_empty_lines: true, trim: true });
      const indexes = patterns.map(pattern => columns.findIndex(column => pattern.test(column.toLowerCase())));
      rows = values.map(row => indexes.map(index => row[index] || ''));
    } catch {
      fail('The CSV or TSV has invalid quotes or inconsistent columns.');
    }
  } else {
    const flat = lines.map(line => line.trim()).filter(Boolean);
    for (let index = 0; index + 7 < flat.length; index += 8) {
      rows.push(flat.slice(index, index + 8));
    }
    if (rows.length * 8 !== flat.length) fail('Use a historical metrics export or eight lines per keyword.');
  }
  if (!rows.length || rows.length > 5000 || rows.some(([key, volume]) => !key || !isVolume(volume))) {
    fail('Expected 1–5,000 historical keyword rows with a reported search count or range.');
  }
  return rows.map(row => ({
    ...Object.fromEntries(fields.map((field, index) => [field, row[index] || ''])),
    ...context, kind: 'historical',
  }));
}

export function cleanRecord(raw, preserve = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Invalid observation.');
  const kind = raw.kind || 'historical';
  if (!(preserve ? ['historical','prototype','commercial','forecast','trends','menu','competitor','geographic','sales','support'] : ['historical','commercial']).includes(kind)) {
    fail('Unsupported observation type.');
  }
  const allowed = [...fields,'geo','period','source','destination','industry','category','product','variety',
    'country','state','city','suburb','latitude','longitude','scope','vendors','units','revenue','evidence','reportedPeriod','sourceFile','forecast','score','batch','group','price','competitor','availability'];
  const payload = { kind };
  for (const key of allowed) {
    if (raw[key] === undefined || raw[key] === null || raw[key] === '') continue;
    if (key === 'forecast' && preserve && typeof raw[key] === 'object' && !Array.isArray(raw[key])) {
      if (Object.entries(raw[key]).some(([name,value]) => name.length > 120 || typeof value !== 'string' || value.length > 2000)) fail('Invalid forecast.');
      payload[key] = Object.fromEntries(Object.entries(raw[key]).sort(([a],[b]) => a.localeCompare(b)));
      continue;
    }
    if (!['string','number'].includes(typeof raw[key]) || String(raw[key]).length > (key === 'batch' || key === 'evidence' ? 2000 : 250)) fail('Invalid ' + key + '.');
    const value = String(raw[key]).trim();
    if (value) payload[key] = value;
  }
  if (!payload.geo || !payload.period || (!preserve && !monthly.test(payload.period))) fail('Enter a geography and a research month.');
  if (['historical','prototype','trends'].includes(kind) && !payload.keyword) fail('A keyword is required.');
  if (kind === 'historical' && (!payload.volume || !isVolume(payload.volume))) fail('A reported search count or range is required.');
  if (kind === 'commercial') {
    if (!payload.evidence || !['vendors','units','revenue'].some(key => key in payload)) fail('Enter a figure and its evidence source.');
    for (const field of ['vendors','units','revenue']) {
      if (field in payload && !(field === 'revenue' ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(payload[field])) fail('Commercial figures must be nonnegative.');
    }
  }
  const dimensions = ['industry','category','product','variety'];
  const path = [];
  for (const dimension of dimensions) {
    if (!payload[dimension]) break;
    path.push(payload[dimension]);
  }
  const identity = Object.fromEntries(Object.entries(payload).filter(([key]) =>
    kind !== 'historical' || ![...dimensions,'scope','destination','sourceFile'].includes(key)
  ).map(([key,value]) => [key, ['geo','period','keyword','source'].includes(key) ? normalize(value) : value]));
  return { payload, path, fingerprint: hash(JSON.stringify(identity)) };
}

export async function addScope(db, labels) {
  if (!Array.isArray(labels) || !labels.length || labels.length > 4 ||
      labels.some(label => typeof label !== 'string' || !label.trim() || label.length > 120)) fail('Enter an industry and up to three nested labels.');
  const path = labels.map(normalize);
  for (let i = 0; i < path.length; i++) {
    await db.query('INSERT INTO taxonomy(path,label) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [path.slice(0,i+1),labels[i].trim()]);
  }
  return path;
}

export async function linkKeywords(db, path, labels) {
  if (!Array.isArray(labels) || labels.length > 5000 ||
      labels.some(label => typeof label !== 'string' || !label.trim() || label.length > 250)) fail('Invalid keyword list.');
  for (const label of new Map(labels.map(label => [normalize(label),label.trim()])).values()) {
    const key = normalize(label);
    await db.query('INSERT INTO keywords(key,label) VALUES ($1,$2) ON CONFLICT DO NOTHING',[key,label]);
    if (path) await db.query('INSERT INTO keyword_scopes(path,keyword) VALUES ($1,$2) ON CONFLICT DO NOTHING',[path,key]);
  }
}

export async function importRecords(db, rows, email, preserve = false) {
  if (!Array.isArray(rows) || rows.length > 10000) fail('Import up to 10,000 observations per file.');
  const records = rows.map(row => cleanRecord(row, preserve));
  let inserted = 0;
  for (const {payload,path,fingerprint} of records) {
    const scope = path.length ? await addScope(db, path) : null;
    const keyword = payload.keyword ? normalize(payload.keyword) : null;
    if (keyword) await linkKeywords(db, scope, [payload.keyword]);
    const result = await db.query(
      'INSERT INTO observations(kind,keyword,geography,period,payload,fingerprint,staff_email) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (fingerprint) DO NOTHING',
      [payload.kind,keyword,normalize(payload.geo),normalize(payload.period),payload,fingerprint,email]);
    inserted += result.rowCount;
  }
  return { inserted, duplicates: rows.length - inserted };
}

export const isButcherScope=path=>/\bbutchers?\b/i.test(path[1]||'');
export const containsPork=value=>/\bpork\b/i.test(String(value??''));
