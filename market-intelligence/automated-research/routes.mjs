import {acquireVisuals} from './visuals.mjs';
import {rateLimit} from 'express-rate-limit';
import {accessFor,scopePath} from '../assignments.mjs';
import {addScope,hash,isButcherScope,month} from '../research.mjs';
import {settings} from '../reporting/model.mjs';
import {collectResearch} from './collect.mjs';

const currentMonth=()=>month();
const collectionVersion='public-web-v4';
const digest=config=>hash(JSON.stringify([config.path,config.geography,config.period,config.researchBusiness.toLowerCase(),config.researchWebsite,...(config.researchDepth&&config.researchDepth!=='detailed'?[config.researchDepth]:[]),...(config.geography==='Greater Sydney'?['city-envelope-v1']:[]),...(isButcherScope(config.path)?['butcher-inspection-v3']:[])]));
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

async function recentScan(db,config) {
  const row=(await db.query(`SELECT payload,finished_at FROM automated_research_runs
    WHERE scope_key=$1 AND finished_at>=now()-interval '7 days'`,[digest(config)])).rows[0];
  return row?.payload ? {...row.payload,finishedAt:row.finished_at} : null;
}
async function reusedIndustry(db,config) {
  if(!isButcherScope(config.path)||config.path.length<3||config.researchBusiness||config.researchWebsite)return null;
  for(const researchDepth of [config.researchDepth,'snapshot','detailed','comprehensive']){
    const scan=await recentScan(db,{...config,researchDepth,path:config.path.slice(0,2)});
    const records=scan?.records.filter(row=>row.kind==='candidate')||[];
    if(records.length)return {...scan,records,reusedIndustry:true,
      issues:['Reused eligible butcher directory records. Product availability, pricing and demand remain separate evidence.']};
  }
  return null;
}
export async function readAutomatedResearch(db,config) {
  if(!config.automatedResearch||config.period!==currentMonth())return null;
  const exact=await recentScan(db,config);
  return exact?.records.length?exact:(await reusedIndustry(db,config))||exact;
}

export function addAutomatedResearchRoutes(app,{write,pool}) {
  app.get('/api/visual-intelligence',async(req,res)=>{
    if(!req.staff.admin)return res.status(403).json({error:'Administrator access required.'});
    const [assets,searches]=await Promise.all([
      pool.query(`SELECT r.*,ARRAY(SELECT array_to_string(scope,' / ') FROM research_visual_topics t WHERE t.id=r.id) AS topics FROM research_visual_refs r ORDER BY acquired_at DESC LIMIT 100`),
      pool.query('SELECT attempted_at,details FROM research_visual_searches ORDER BY attempted_at DESC LIMIT 100'),
    ]);
    res.json({assets:assets.rows,searches:searches.rows,binaryStorageBytes:0,paidApiCost:0});
  });
  app.get('/api/research-acquisition',async(req,res)=>{
    if(!req.staff.admin)return res.status(403).json({error:'Administrator access required.'});
    const {rows}=await pool.query(`SELECT finished_at,payload->'providerTrace' AS providers,
      jsonb_array_length(payload->'records') AS stored
      FROM automated_research_runs WHERE payload ? 'providerTrace'
      ORDER BY finished_at DESC LIMIT 40`);
    res.json({runs:rows,paidApiCost:0,googlePlaces:'No authorised service connection with a verified monetary ceiling'});
  });
  app.post('/api/visual-intelligence/review',async(req,res)=>{
    if(!req.staff.admin)return res.status(403).json({error:'Administrator access required.'});
    const {id,rejected}=req.body;
    if(typeof id!=='string'||typeof rejected!=='boolean')return res.status(400).json({error:'Select an asset and review action.'});
    const changed=await write(db=>db.query('UPDATE research_visual_refs SET rejected=$2 WHERE id=$1',[id,rejected]));
    res.status(changed.rowCount?200:404).json({updated:!!changed.rowCount});
  });
  app.post('/api/reports/collect',rateLimit({windowMs:60_000,limit:4,standardHeaders:'draft-7',legacyHeaders:false,
    message:{error:'Wait one minute before starting more research.'}}),async(req,res)=>{
    if(!canResearch(req.staff))return res.status(403).json({error:'Report creator permission required.'});
    const config=settings({...req.body,publicMarket:true,automatedResearch:true});
    const labels=req.body.topicLabels;
    if(labels!==undefined && JSON.stringify(scopePath(labels))!==JSON.stringify(config.path)){
      return res.status(400).json({error:'Topic labels must match the requested research scope.'});
    }
    const key=digest(config);
    const job=await write(async db=>{
      (await accessFor(db,req.staff)).require(config.path);
      const exists=await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[config.path]);
      if(!exists.rowCount&&!labels)return {status:'invalid'};
      const topicCreated=!exists.rowCount;
      if(topicCreated)await addScope(db,labels);
      if(config.period!==currentMonth())return {status:'historical',topicCreated,
        message:'Showing matching saved research for the selected month. Live discovery can record current observations only.'};
      const industry=await reusedIndustry(db,config);
      if(industry)return {status:'reused',topicCreated,observations:industry.records.length};
      const {rows:[cached]}=await db.query(`SELECT payload,
        finished_at>now()-CASE WHEN jsonb_array_length(coalesce(payload->'records','[]'::jsonb))>0
          THEN interval '7 days' ELSE interval '15 minutes' END AS fresh,
        finished_at IS NULL AND started_at>now()-interval '45 seconds' AS busy
        FROM automated_research_runs WHERE scope_key=$1`,[key]);
      if(cached?.fresh&&(cached.payload.records.length||cached.payload.collectionVersion===collectionVersion))return {status:'reused',topicCreated,observations:cached.payload.records.length};
      if(cached?.busy)return {status:'running',topicCreated};
      const usage=await db.query(`INSERT INTO automated_research_requests(day,requests)
        VALUES ((now() AT TIME ZONE 'Australia/Sydney')::date,1)
        ON CONFLICT(day) DO UPDATE SET requests=automated_research_requests.requests+1
        WHERE automated_research_requests.requests<20 RETURNING requests`);
      if(!usage.rowCount)return {status:'limit',topicCreated};
      const {rows:[claim]}=await db.query(`INSERT INTO automated_research_runs(scope_key,started_at)
        VALUES ($1,clock_timestamp()) ON CONFLICT(scope_key) DO UPDATE
        SET started_at=excluded.started_at,finished_at=NULL,payload=NULL RETURNING started_at::text AS started`,[key]);
      return {status:'started',topicCreated,started:claim.started};
    });
    if(job.status==='invalid')return res.status(400).json({error:'Choose an existing topic.'});
    const visualWork=job.status==='running'?Promise.resolve():acquireVisuals(write,config.path).catch(error=>console.warn('Visual acquisition failed',error.message));
    if(job.status!=='started'){
      await visualWork;
      return res.json(job);
    }
    let payload;
    try {[payload]=await Promise.all([collectResearch(config),visualWork]);}
    catch {payload={records:[],issues:['Collection paused after an unexpected provider response.'],queries:[]};}
    const saved=await write(db=>db.query(`UPDATE automated_research_runs SET payload=$1,finished_at=now()
      WHERE scope_key=$2 AND started_at=$3::timestamptz`,[{...payload,collectionVersion},key,job.started]));
    return res.json({status:saved.rowCount?'completed':'superseded',topicCreated:job.topicCreated,observations:payload.records.length});
  });
}

export function mergeAutomatedResearch(result,scan,config) {
  const ensure=(key,title)=>{
    let section=result.sections.find(item=>item.key===key);
    if(!section){section={key,title,lines:[],refs:[]};result.sections.push(section);}
    return section;
  };
  const fallback='Staff alternatives: use Command Centre for independently corroborated identities, current prices and permitted review observations. Use Research imports for original Sydney-targeted Keyword Planner or Trends exports.';
  if(isButcherScope(config.path)&&config.path[2]){
    const [, , product,cut]=config.path;
    const term=cut&&!cut.includes(product)?product+' '+cut:cut||product;
    ensure('demand','Local search demand').lines.push('Suggested search term for a geographically targeted demand export · '+term+' · '+config.geography);
  }
  if(!scan){
    ensure('gaps','Research gaps and alternatives').lines.push(fallback);
    return;
  }
  const recordedOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(scan.finishedAt));
  const rows=scan.records.map((row,index)=>({...row,id:'AUTO-'+(index+1),observed_on:recordedOn,geo:config.geography,
    period:config.period,industry:config.path[0],category:config.path[1],product:config.path[2],variety:config.path[3],
    classification:row.verification==='source_address_and_category'?'Source-backed address and category':row.kind==='candidate'?'Directory candidate':'Publisher-reported observation'}));
  result.evidence.push(...rows);
  const candidates=rows.filter(row=>row.kind==='candidate'), identities=rows.filter(row=>row.kind==='identity'), offers=rows.filter(row=>row.kind==='offer');
  const ratings=rows.filter(row=>row.kind==='rating');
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
  display('ratings','Publisher-reported reputation',ratings,'Permitted customer-rating evidence is unavailable.');
  const geography=ensure('geography','Discovery geography');
  geography.lines.push(config.geography==='Greater Sydney'?'City-wide directory discovery uses a metropolitan envelope and can include surrounding locations. Check each address before attributing it to Sydney.':'Directory discovery used the selected Sydney reference point. Exact suburb attribution requires address evidence.');
  if(offers.length) {
    const refs=offers.map(row=>row.id).slice(0,5);
    const action='Check current prices and conditions for the observed offers before using them in comparisons or campaign copy.';
    result.opportunity.push({text:action,refs,status:'Research task'});
    for(const [key,title,line] of [
      ['opportunities','Opportunities',action],
      ['positioning','Positioning','Use the observed offer wording as a starting point and test a clear statement of what the customer receives.'],
      ['marketing','Content recommendations','Check the offer facts and publish the actual inclusions and ordering or booking steps.'],
      ['roadmap','Action roadmap','Confirm current offer and location details first. Recheck the same source before planning an offer test.'],
    ]) {
      const section=ensure(key,title);
      section.lines.push(line);
      section.refs=[...(section.refs||[]),...refs];
    }
  }
  const gaps=ensure('gaps','Research gaps and alternatives');
  gaps.lines.push(...scan.queries,...scan.issues,fallback);
  const appendix=ensure('appendix','Source activity and permissions');
  appendix.lines.push('OpenStreetMap directory records retain © OpenStreetMap contributors and ODbL attribution. Publisher markup is reduced to structured descriptions, price and location observations. No review text or full webpage is stored.');
  if(scan.providerTrace?.length){
    appendix.lines.push(...scan.providerTrace.map(item=>[item.provider,item.endpoint,
      'HTTP '+(item.httpStatus??'unavailable'),item.rawCount+' received',
      item.accepted===undefined?null:item.accepted+' passed candidate checks',item.error].filter(Boolean).join(' · ')));
  }
  if(scan.reusedIndustry)appendix.lines.push('Directory records reused from the matching industry scope.');
  appendix.refs=[...(appendix.refs||[]),...rows.map(row=>row.id)];
  result.summary.observations+=rows.length;
  result.summary.automated={candidates:candidates.length,publisherRecords:reportable.length,offers:offers.length};
}
