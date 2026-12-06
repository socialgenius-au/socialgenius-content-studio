import {rateLimit} from 'express-rate-limit';
import {accessFor} from '../assignments.mjs';
import {hash,month} from '../research.mjs';
import {settings} from '../reporting/model.mjs';
import {collectResearch} from './collect.mjs';

const currentMonth=()=>month();
const digest=config=>hash(JSON.stringify([config.path,config.geography,config.period,config.researchBusiness.toLowerCase(),config.researchWebsite]));
const canResearch=staff=>staff.admin||staff.role==='creator';

export function initializeAutomatedResearch(db) {
  return db.query(`CREATE TABLE IF NOT EXISTS automated_research_runs (
    scope_key text PRIMARY KEY,
    started_at timestamptz NOT NULL,
    finished_at timestamptz,
    payload jsonb
  );
  CREATE TABLE IF NOT EXISTS automated_research_requests (
    day date PRIMARY KEY,
    requests integer NOT NULL CHECK (requests BETWEEN 1 AND 20)
  );`);
}

export async function readAutomatedResearch(db,config) {
  if(!config.automatedResearch||config.period!==currentMonth())return null;
  const row=(await db.query(`SELECT payload,finished_at FROM automated_research_runs
    WHERE scope_key=$1 AND finished_at>=now()-interval '7 days'`,[digest(config)])).rows[0];
  return row?.payload ? {...row.payload,finishedAt:row.finished_at} : null;
}

export function addAutomatedResearchRoutes(app,{write}) {
  app.post('/api/reports/collect',rateLimit({windowMs:60_000,limit:4,standardHeaders:'draft-7',legacyHeaders:false,
    message:{error:'Wait one minute before starting more research.'}}),async(req,res)=>{
    if(!canResearch(req.staff))return res.status(403).json({error:'Report creator permission required.'});
    const config=settings({...req.body,publicMarket:true,automatedResearch:true});
    if(config.period!==currentMonth())return res.json({status:'historical',message:'Live discovery records current observations only. Matching saved research and historical imports are still available.'});
    const key=digest(config);
    const job=await write(async db=>{
      (await accessFor(db,req.staff)).require(config.path);
      const exists=await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[config.path]);
      if(!exists.rowCount)return {status:'invalid'};
      const {rows:[cached]}=await db.query(`SELECT payload,
        finished_at>now()-CASE WHEN jsonb_array_length(coalesce(payload->'records','[]'::jsonb))>0
          THEN interval '7 days' ELSE interval '15 minutes' END AS fresh,
        finished_at IS NULL AND started_at>now()-interval '45 seconds' AS busy
        FROM automated_research_runs WHERE scope_key=$1`,[key]);
      if(cached?.fresh)return {status:'reused',observations:cached.payload.records.length};
      if(cached?.busy)return {status:'running'};
      const usage=await db.query(`INSERT INTO automated_research_requests(day,requests)
        VALUES ((now() AT TIME ZONE 'Australia/Sydney')::date,1)
        ON CONFLICT(day) DO UPDATE SET requests=automated_research_requests.requests+1
        WHERE automated_research_requests.requests<20 RETURNING requests`);
      if(!usage.rowCount)return {status:'limit'};
      const {rows:[claim]}=await db.query(`INSERT INTO automated_research_runs(scope_key,started_at)
        VALUES ($1,clock_timestamp()) ON CONFLICT(scope_key) DO UPDATE
        SET started_at=excluded.started_at,finished_at=NULL,payload=NULL RETURNING started_at::text AS started`,[key]);
      return {status:'started',started:claim.started};
    });
    if(job.status==='invalid')return res.status(400).json({error:'Choose an existing topic.'});
    if(job.status!=='started')return res.json(job);
    let payload;
    try {payload=await collectResearch(config);}
    catch {payload={records:[],issues:['Collection paused after an unexpected provider response.'],queries:[]};}
    const saved=await write(db=>db.query(`UPDATE automated_research_runs SET payload=$1,finished_at=now()
      WHERE scope_key=$2 AND started_at=$3::timestamptz`,[payload,key,job.started]));
    return res.json({status:saved.rowCount?'completed':'superseded',observations:payload.records.length});
  });
}

export function mergeAutomatedResearch(result,scan,config) {
  const ensure=(key,title)=>{
    let section=result.sections.find(item=>item.key===key);
    if(!section){section={key,title,lines:[],refs:[]};result.sections.push(section);}
    return section;
  };
  const fallback='Staff alternatives: use Command Centre for independently corroborated identities, current prices and permitted review observations. Use Research imports for original Sydney-targeted Keyword Planner or Trends exports.';
  if(!scan){
    ensure('gaps','Research gaps and alternatives').lines.push(fallback);
    return;
  }
  const recordedOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(scan.finishedAt));
  const rows=scan.records.map((row,index)=>({...row,id:'AUTO-'+(index+1),observed_on:recordedOn,geo:config.geography,
    period:config.period,industry:config.path[0],category:config.path[1],product:config.path[2],variety:config.path[3],
    classification:row.kind==='candidate'?'Directory candidate':'Publisher-reported observation'}));
  result.evidence.push(...rows);
  const candidates=rows.filter(row=>row.kind==='candidate'), identities=rows.filter(row=>row.kind==='identity'), offers=rows.filter(row=>row.kind==='offer');
  const reportable=rows.filter(row=>row.kind!=='candidate');
  const facts=[candidates.length+' directory candidates · '+identities.length+' address-matched website records · '+offers.length+' topic-matched offers.',
    'Directory results are a bounded discovery sample. Category matches and publisher claims require independent confirmation before commercial use.'];
  const summary=ensure('summary','Executive evidence summary');
  summary.lines.push(...facts);
  summary.refs=[...(summary.refs||[]),...rows.map(row=>row.id).slice(0,12)];
  result.findings.push({text:facts[0],refs:rows.map(row=>row.id)});
  const display=(key,title,items,empty)=>{
    const section=ensure(key,title);
    section.lines.push(...(items.length?items.map(row=>row.subject+' · '+row.observation+' · '+row.limitation):[empty]));
    section.refs=[...(section.refs||[]),...items.map(row=>row.id)];
  };
  display('business','Publisher-reported business details',identities,
    'No unambiguous name and exact locality/postcode match was found in permitted publisher markup.');
  display('competitors','Directory discovery candidates',candidates,'No directory candidates passed discovery checks.');
  display('products','Product and offer evidence',offers,'No matching advertised offer with attributable structured data was found.');
  display('discoverability','Public web presence',identities,'A branch-specific public website could not be corroborated automatically.');
  const gaps=ensure('gaps','Research gaps and alternatives');
  gaps.lines.push(...scan.queries,...scan.issues,fallback);
  const appendix=ensure('appendix','Source activity and permissions');
  appendix.lines.push('OpenStreetMap directory records retain © OpenStreetMap contributors and ODbL attribution. Publisher markup is reduced to structured descriptions, price and location observations. No review text or full webpage is stored.');
  appendix.refs=[...(appendix.refs||[]),...rows.map(row=>row.id)];
  result.summary.observations+=rows.length;
  result.summary.automated={candidates:candidates.length,publisherRecords:reportable.length,offers:offers.length};
}
