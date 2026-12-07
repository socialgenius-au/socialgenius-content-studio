import {createHash} from 'node:crypto';
import {isButcherScope} from '../research.mjs';

const commons='https://commons.wikimedia.org';
const media='https://upload.wikimedia.org';
const text=value=>String(value??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,250);
const digest=value=>createHash('sha256').update(JSON.stringify([2,value])).digest('hex');
const licensePattern=/^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/(?:3\.0|4\.0)|publicdomain\/zero\/1\.0)\/?$/;

export function visualPlan(path) {
  if(!isButcherScope(path))return [];
  const [industry,category,product,cut]=path;
  const base={scope:[industry,category],kind:'industry',query:'butcher shop meat display',terms:['butcher']};
  const products=['chicken','beef','lamb','goat','fish'];
  const productPlan=name=>({scope:[industry,category,name],kind:'product',query:name+' raw meat',terms:[name]});
  if(!product||product==='halal meat')return [base,...products.map(productPlan)];
  if(!products.includes(product))return [base];
  const normalized=cut?.replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
  return [base,productPlan(product),...(normalized?.length?[{
    scope:path,kind:'variation',query:product+' '+cut,terms:[...new Set([product,...normalized])],
  }]:[])];
}

function canonicalHash(value){
  if(/^[a-f0-9]{40}$/i.test(value||''))return value.toLowerCase();
  if(!/^[a-z0-9]{1,31}$/i.test(value||''))return null;
  let number=0n;
  for(const char of value.toLowerCase())number=number*36n+BigInt(parseInt(char,36));
  const hex=number.toString(16);
  return hex.length<=40?hex.padStart(40,'0'):null;
}

export function eligibleVisual(page,plan) {
  const image=page.imageinfo?.[0];
  const sha1=canonicalHash(image?.sha1);
  const label=text(page.title?.replace(/^File:/,'').replace(/\.[a-z0-9]+$/i,'').replace(/_/g,' '));
  const words=new Set(label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  if(!image||!plan.terms.every(term=>words.has(term))||words.has('pork')||
    !['image/jpeg','image/png'].includes(image.mime)||image.width<640||image.height<320||
    !Number.isInteger(image.width)||!Number.isInteger(image.height)||!sha1)return null;
  const credit=text(image.extmetadata?.Artist?.value);
  const licence=text(image.extmetadata?.LicenseShortName?.value);
  const licenseUrl=text(image.extmetadata?.LicenseUrl?.value).replace(/^http:/,'https:').replace(/^\/\//,'https://');
  if(!credit||/^unknown$/i.test(credit)||!licence||!licensePattern.test(licenseUrl)||
    !image.thumburl?.startsWith(media+'/wikipedia/commons/')||!image.descriptionurl?.startsWith(commons+'/wiki/File:'))return null;
  return {id:'commons:'+sha1,sourceId:page.pageid,sha1,url:image.thumburl,
    sourceUrl:image.descriptionurl,licence,licenseUrl,credit,alt:label,width:image.width,height:image.height,
    provider:'Wikimedia Commons',kind:'Illustrative photograph',businessId:null,googlePlaceId:null,
    geography:null,binaryStorage:false,reportUsage:true,contentStudioUsage:false};
}

export function initializeVisuals(db) {
  return db.query(`CREATE TABLE IF NOT EXISTS research_visual_refs (
    id text PRIMARY KEY, asset jsonb NOT NULL, acquired_at timestamptz NOT NULL DEFAULT now(),
    rejected boolean NOT NULL DEFAULT false
  );
  CREATE TABLE IF NOT EXISTS research_visual_topics (
    scope text[] NOT NULL, id text REFERENCES research_visual_refs(id), kind text NOT NULL, PRIMARY KEY(scope,id)
  );
  CREATE TABLE IF NOT EXISTS research_visual_searches (
    key text PRIMARY KEY, attempted_at timestamptz NOT NULL DEFAULT now(), details jsonb NOT NULL
  );`);
}

async function discover(plan) {
  const url=new URL('/w/api.php',commons);
  url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',
    gsrnamespace:'6',gsrlimit:'12',gsrsearch:plan.query+' filetype:bitmap',prop:'imageinfo',
    iiprop:'url|size|mime|sha1|extmetadata',iiurlwidth:'800',
    iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl'});
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5500),
    headers:{'User-Agent':'SocialGeniusMarketIntelligence/1.0 (https://market-intelligence-acceptance.up.railway.app/)'}});
  if(!response.ok){await response.body?.cancel();throw Error('Commons HTTP '+response.status);}
  const payload=await response.json();
  if(payload.error)throw Error('Commons API '+text(payload.error.code));
  const pages=payload.query?.pages||[];
  return {eligible:pages.map(page=>eligibleVisual(page,plan)).filter(Boolean).slice(0,3),candidates:pages.length};
}

export async function acquireVisuals(write,path) {
  await Promise.all(visualPlan(path).map(async plan=>{
    const key=digest(plan);
    const claim=await write(async db=>{
      const {rows:[existing]}=await db.query(`SELECT attempted_at,
        attempted_at>now()-CASE WHEN (details->>'accepted')::int>0 THEN interval '7 days' ELSE interval '1 hour' END AS fresh
        FROM research_visual_searches WHERE key=$1`,[key]);
      if(existing?.fresh)return false;
      const count=await db.query("SELECT count(*)::int AS count FROM research_visual_searches WHERE attempted_at>now()-interval '1 day'");
      if(count.rows[0].count>=30)return false;
      await db.query(`INSERT INTO research_visual_searches(key,details) VALUES($1,$2)
        ON CONFLICT(key) DO UPDATE SET attempted_at=now(),details=excluded.details`,[key,{scope:plan.scope,query:plan.query,status:'running'}]);
      return true;
    });
    if(!claim)return;
    let result,error;
    try {result=await discover(plan);} catch(failure){error=failure.message;}
    await write(async db=>{
      let duplicates=0;
      for(const asset of result?.eligible||[]){
        const inserted=await db.query('INSERT INTO research_visual_refs(id,asset) VALUES($1,$2) ON CONFLICT DO NOTHING',[asset.id,asset]);
        if(!inserted.rowCount)duplicates++;
        await db.query('INSERT INTO research_visual_topics(scope,id,kind) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[plan.scope,asset.id,plan.kind]);
      }
      await db.query('UPDATE research_visual_searches SET details=$2 WHERE key=$1',[key,{scope:plan.scope,query:plan.query,
        status:error?'failed':'checked',error,accepted:result?.eligible.length||0,candidates:result?.candidates||0,duplicates,paidApiCost:0}]);
    });
  }));
}

export async function reportVisuals(db,path) {
  const plan=visualPlan(path);
  if(!plan.length)return null;
  const {rows}=await db.query(`SELECT t.scope,t.kind,t.id,r.asset FROM research_visual_topics t
    JOIN research_visual_refs r USING(id) WHERE NOT r.rejected AND t.scope[1:2]=$1 ORDER BY t.id`,[path.slice(0,2)]);
  const scopes=plan.map(entry=>JSON.stringify(entry.scope));
  const eligible=rows.filter(row=>scopes.includes(JSON.stringify(row.scope)));
  const industry=eligible.find(row=>row.kind==='industry');
  const product=eligible.find(row=>row.kind==='product'&&row.scope[2]===path[2]);
  const cut=eligible.find(row=>row.kind==='variation'&&row.scope[2]===path[2]&&row.scope[3]===path[3]);
  const images={};
  if(product||industry)images[0]=(product||industry).asset;
  if(cut||product)images[3]=(cut||product).asset;
  if(industry)images[5]=industry.asset;
  const {rows:logs}=await db.query("SELECT attempted_at,details FROM research_visual_searches WHERE key=ANY($1) ORDER BY attempted_at DESC",[plan.map(digest)]);
  return {images,coverage:plan.map(entry=>({kind:entry.kind,query:entry.query,count:eligible.filter(row=>JSON.stringify(row.scope)===JSON.stringify(entry.scope)).length})),
    logs,actualBusinessImages:0,actualCompetitorImages:0,binaryStorageBytes:0,paidApiCost:0};
}

export async function removeRejectedVisuals(db,document) {
  if(!document.visuals)return;
  const images=document.visuals.images;
  if(!Object.keys(images).length)return;
  const {rows}=await db.query('SELECT id FROM research_visual_refs WHERE NOT rejected AND id=ANY($1)',[Object.values(images).map(image=>image.id)]);
  const allowed=new Set(rows.map(row=>row.id));
  document.visuals.images=Object.fromEntries(Object.entries(images).filter(([,asset])=>allowed.has(asset.id)));
}
