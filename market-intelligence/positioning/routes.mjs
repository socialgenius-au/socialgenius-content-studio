import {accessFor,recordPath,scopePath} from '../assignments.mjs';
import {fail,hash,normalize} from '../research.mjs';
import {within} from '../reporting/model.mjs';
import {biryani,kinds,kindFields,stages,stageKinds,policies,evidenceInput,reviewSummary,visibilitySummary,demandBands,strategyFor} from './model.mjs';

const denied=()=>Object.assign(new Error('Access is restricted to your assigned topics.'),{status:403});
const missing=()=>Object.assign(new Error('The selected record is unavailable.'),{status:404});
const conflict=()=>Object.assign(new Error('This record changed. Refresh the workspace and try again.'),{status:409});
const identifier=value=>typeof value==='string'&&/^[1-9]\d{0,16}$/.test(value);
const str=(value,size=160)=>typeof value==='string'?value.trim().slice(0,size):'';
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const seedTaskTitles={
  expert:'Identify recognised biryani experts with attributable credentials and methods.',
  influencer:'Sample Sydney-relevant biryani content and record platform metrics with capture dates.',
  review:'Code a permitted sample of product and provider review aspects separately.',
  demand:'Locate the original historical Keyword Planner export or collect comparable Australian readings.',
  geography:'Verify Sydney search settings and distinguish Auburn and other destination terms.',
  benchmark:'Gather authorised photographs and assess presentation separately from taste.',
  heritage:'Find source-backed regional styles and established brands to benchmark.',
};
const safe=section=>section.role==='client'?Promise.reject(denied()):Promise.resolve();
function pathOf(value) {
  const path=scopePath(value);
  if(!path.length)fail('Choose a research topic.');
  return path;
}
async function pathAccess(db,staff,path,exact=true) {
  const access=await accessFor(db,staff);
  if(exact)access.require(path);
  else if(!access.visible(path))throw denied();
  return access;
}
async function log(db,staff,path,action,target) {
  await db.query('INSERT INTO positioning_audit(actor,path,action,target) VALUES($1,$2,$3,$4)',[staff.email,path,action,String(target)]);
}
async function seedJourney(db,path,custom={}) {
  for(const [stage,title] of stages) {
    await db.query('INSERT INTO positioning_tasks(path,stage,title) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [path,stage,custom[stage] || title]);
  }
}
export async function initializePositioning(db) {
  const exists=await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[biryani]);
  if(!exists.rowCount)return;
  const mark=await db.query("INSERT INTO migrations VALUES ('positioning-journey-v1') ON CONFLICT DO NOTHING");
  if(mark.rowCount) {
    await seedJourney(db,biryani,seedTaskTitles);
    const samples=[
      ['benchmark','Illustrative chicken biryani presentation','Wikimedia Commons · Chinchu.c',
        'https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg','licensed','CC BY-SA 4.0; resized copy under the same license.',null,
        {aspect:'Plate layout and visible accompaniments',method:'Visual image observation only',image:'/positioning-assets/biryani.jpg',rights:'CC BY-SA 4.0',
          principle:'Compare plate organisation and accompaniment presentation. Taste and authenticity cannot be assessed from this photograph.'}],
      ['heritage','Paradise Food Court · Secunderabad heritage reference','Paradise Food Court · official history',
        'https://www.paradisefoodcourt.com/history.html','public_reference','Public reference and independently worded factual notes only.','2027-03-06',
        {region:'Secunderabad, India',history:'The brand dates its cafe to 1953 and its restaurant biryani service to the early 1960s.',
          principle:'Make regional provenance explicit where the business can substantiate it. No Australian demand inference.'}],
      ['expert','Sanjeev Kapoor · Hyderabadi mutton biryani reference','Sanjeev Kapoor · official recipe',
        'https://www.sanjeevkapoor.com/Recipe/Hyderabadi-Biryani-KhaanaKhazana.html','public_reference','Public reference and independently worded factual notes only.','2027-03-06',
        {credentials:'Named author of the published recipe and method.',specialty:'Hyderabadi mutton biryani prepared using dum cooking.',
          principle:'Record cooking method as a product attribute. Test against the local business’s capacity and quality standards.'}],
    ];
    for(const [kind,subject,source,reference,policy,rights,expiry,details] of samples) {
      await db.query(`INSERT INTO positioning_evidence(path,kind,subject,source,source_ref,source_policy,rights_note,observed_on,
        expires_on,visibility,state,details,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,'2026-12-06',$8,'team','verified source-backed',$9,$10)`,
        [biryani,kind,subject,source,reference,policy,rights,expiry,details,hash(reference)]);
    }
  }
}
const notExpired="(expires_on IS NULL OR expires_on>=((now() AT TIME ZONE 'Australia/Sydney')::date))";
async function scopedEvidence(db,staff,path,access) {
  const scope=path.length?'path[1:cardinality($2::text[])]=$2':'$2::text[] IS NOT NULL';
  const rows=(await db.query(`SELECT id::text,path,kind,subject,source,source_ref,source_policy,rights_note,observed_on,expires_on,
    geography,geography_type,visibility,state,details,researcher,verified_by,created_at
    FROM positioning_evidence WHERE ${notExpired} AND (visibility='team' OR researcher=$1)
      AND ${scope} ORDER BY id DESC LIMIT 3000`,[staff.email,path])).rows;
  return rows.filter(row=>access.allowed(row.path));
}
export function addPositioningRoutes(app,{pool,transaction,write}) {
  app.use('/api/positioning',(req,res,next)=>safe(req.staff).then(()=>next(),next));
  app.get('/api/positioning/catalog',async(req,res)=>{
    const staff=req.staff;
    const result=await transaction(async db=>{
      const access=await accessFor(db,staff);
      const taxonomy=(await db.query('SELECT path,label FROM taxonomy ORDER BY path')).rows
        .filter(row=>access.visible(row.path)).map(row=>({...row,editable:access.allowed(row.path)}));
      const recent=(await scopedEvidence(db,staff,[],access)).filter(row=>row.visibility==='team'||row.researcher===staff.email).slice(0,12);
      const tasks=(await db.query('SELECT id::text,path,title,status,assignee,due_on FROM positioning_tasks ORDER BY updated_at DESC')).rows
        .filter(row=>access.allowed(row.path));
      const resume=(await db.query('SELECT task_id::text FROM positioning_resume WHERE email=$1',[staff.email])).rows[0]?.task_id;
      return {taxonomy,kinds,kindFields,stages,policies,discoveries:recent,taskCounts:Object.fromEntries(
        ['pending','in progress','awaiting verification','complete','not applicable'].map(status=>[status,tasks.filter(task=>task.status===status).length])),
        resume:tasks.find(task=>task.id===resume&&!['complete','not applicable'].includes(task.status)) ||
          tasks.find(task=>task.assignee===staff.email&&!['complete','not applicable'].includes(task.status)) || null};
    },'ISOLATION LEVEL REPEATABLE READ READ ONLY');
    res.json(result);
  });

  app.post('/api/positioning/topic',async(req,res)=>{
    const path=pathOf(req.body.path),staff=req.staff;
    const result=await transaction(async db=>{
      const access=await pathAccess(db,staff,path,false);
      const evidence=await scopedEvidence(db,staff,path,access);
      const tasks=(await db.query(`SELECT t.id::text,t.path,t.stage,t.title,t.status,t.reason,t.assignee,t.due_on,t.updated_at,t.evidence_id::text
        FROM positioning_tasks t WHERE path=$1 ORDER BY id`,[path])).rows.filter(row=>access.allowed(row.path));
      const history=(await db.query(`SELECT id::text,payload FROM observations
        ORDER BY id DESC LIMIT 10000`)).rows.map(row=>({...row.payload,id:row.id})).filter(row=>{
        const topic=recordPath(row);
        return within(topic,path)&&access.allowed(topic);
      });
      const keywords=(await db.query('SELECT path,k.keyword,l.label FROM keyword_scopes k JOIN keywords l ON l.key=k.keyword')).rows
        .filter(row=>within(row.path,path)&&access.allowed(row.path));
      const strategy=(await db.query('SELECT id::text,title,assessment,created_at FROM positioning_strategy WHERE path=$1 AND owner=$2 ORDER BY id DESC LIMIT 100',
        [path,staff.email])).rows;
      const identity=(await db.query(`SELECT p.id::text,p.canonical_name,p.aliases,p.attributes
        FROM positioning_product_identity p JOIN positioning_product_links l ON l.product_id=p.id WHERE l.path=$1`,[path])).rows[0] || null;
      const audit=staff.admin?(await db.query(`SELECT actor,action,target,created_at FROM positioning_audit WHERE path=$1 ORDER BY id DESC LIMIT 35`,[path])).rows:[];
      const measured=history.filter(row=>row.kind==='historical');
      const manual=evidence.filter(row=>row.kind==='demand'&&row.state==='verified source-backed').map(row=>(
        {id:'E'+row.id,keyword:row.details.keyword,volume:row.details.volume,period:row.details.period,geo:row.geography,source:row.source,path:row.path}));
      const uniqueKeywords=[...new Map(keywords.map(row=>[row.keyword,row.label])).values()].sort();
      const summary={
        archived:history.filter(row=>row.kind==='prototype').length,
        forecasts:history.filter(row=>row.kind==='forecast').length,
        verifiedTerms:new Set([...measured,...manual].map(row=>normalize(row.keyword || '')).filter(Boolean)).size,
        dueForReview:evidence.filter(row=>row.state==='staff observation').length,
        historicalOrigin:[...new Set(measured.map(row=>row.geo).filter(geo=>geo&&geo!=='Unspecified'))],
        queryDestinations:[...new Set(history.map(row=>row.destination).filter(value=>value&&value!=='Unspecified'))],
      };
      return {evidence,tasks,strategy,summary,identity,audit,keywords:uniqueKeywords,
        reviews:reviewSummary(evidence.filter(row=>row.state!=='research hypothesis'&&row.state!=='conflicting evidence')),
        visibility:visibilitySummary(evidence.filter(row=>row.state!=='research hypothesis'&&row.state!=='conflicting evidence')),
        bands:demandBands([...manual,...measured])};
    },'ISOLATION LEVEL REPEATABLE READ READ ONLY');
    res.json(result);
  });

  app.post('/api/positioning/evidence',async(req,res)=>{
    const path=pathOf(req.body.path),value=evidenceInput(req.body),staff=req.staff;
    const id=await write(async db=>{
      await pathAccess(db,staff,path);
      if(!(await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[path])).rowCount)throw missing();
      if(value.expires && !(await db.query("SELECT $1::date>=((now() AT TIME ZONE 'Australia/Sydney')::date) AS valid",[value.expires])).rows[0].valid) fail('The permission expiry date has passed.');
      const identity=value.kind==='review'?[path,value.kind,value.source,value.details.sample,value.visibility]:
        [path,value.kind,value.subject,value.source,value.reference,value.observed,value.geography,
          value.geoType,Object.entries(value.details).sort(),value.visibility];
      const fingerprint=hash(JSON.stringify(identity).toLowerCase());
      const duplicate=await db.query(`SELECT id::text FROM positioning_evidence WHERE fingerprint=$1
        AND (visibility='team' OR researcher=$2)`,[fingerprint,staff.email]);
      if(duplicate.rowCount)return {id:duplicate.rows[0].id,duplicate:true};
      const result=await db.query(`INSERT INTO positioning_evidence
        (path,kind,subject,source,source_ref,source_policy,rights_note,observed_on,expires_on,geography,geography_type,
          visibility,state,details,fingerprint,researcher)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id::text`,
        [path,value.kind,value.subject,value.source,value.reference,value.policy,value.rights,value.observed,value.expires,
          value.geography,value.geoType,value.visibility,value.state,value.details,fingerprint,staff.email]);
      const id=result.rows[0].id;
      await log(db,staff,path,'captured evidence',id);
      return {id,duplicate:false};
    });
    res.status(id.duplicate?200:201).json(id);
  });
  app.post('/api/positioning/evidence/:id/verify',async(req,res)=>{
    const staff=req.staff,id=req.params.id,state=req.body.state;
    if(!identifier(id))throw missing();
    if(!staff.admin&&staff.role!=='reviewer')throw denied();
    if(!['verified source-backed','conflicting evidence','staff observation'].includes(state))fail('Choose a valid review decision.');
    await write(async db=>{
      const row=(await db.query(`SELECT path FROM positioning_evidence WHERE id=$1 AND visibility='team' AND ${notExpired}`,[id])).rows[0];
      if(!row)throw missing();
      await pathAccess(db,staff,row.path);
      await db.query('UPDATE positioning_evidence SET state=$2,verified_by=$3 WHERE id=$1',[id,state,staff.email]);
      await log(db,staff,row.path,state,id);
      if(state==='verified source-backed') {
        const evidence=(await scopedEvidence(db,staff,row.path,await accessFor(db,staff)))
          .filter(item=>item.visibility==='team'&&item.state==='verified source-backed');
        for(const group of reviewSummary(evidence))for(const aspect of group.aspects.filter(item=>item.negative>=2)) {
          const title='Validate recurring '+group.level+' feedback about '+aspect.aspect;
          const task=await db.query(`INSERT INTO positioning_tasks(path,stage,title,updated_by)
            VALUES($1,'preferences',$2,$3) ON CONFLICT DO NOTHING RETURNING id`,[row.path,title,staff.email]);
          if(task.rowCount)await log(db,staff,row.path,'suggested research from coded samples',task.rows[0].id);
        }
      }
    });
    res.json({updated:true});
  });

  app.post('/api/positioning/journey',async(req,res)=>{
    const path=pathOf(req.body.path);
    await write(async db=>{
      await pathAccess(db,req.staff,path);
      if(!(await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[path])).rowCount)throw missing();
      await seedJourney(db,path);
    });
    res.json({updated:true});
  });
  app.post('/api/positioning/tasks',async(req,res)=>{
    const staff=req.staff,path=pathOf(req.body.path),stage=str(req.body.stage),title=str(req.body.title,220);
    if(!Object.hasOwn(stageKinds,stage)||!title)fail('Choose a research stage and enter a task title.');
    const id=await write(async db=>{
      await pathAccess(db,staff,path);
      if(!(await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[path])).rowCount)throw missing();
      const row=(await db.query(`INSERT INTO positioning_tasks(path,stage,title,updated_by) VALUES($1,$2,$3,$4)
        ON CONFLICT(path,stage,title) DO NOTHING RETURNING id::text`,[path,stage,title,staff.email])).rows[0];
      if(row)await log(db,staff,path,'created research task',row.id);
      return row?.id || null;
    });
    res.status(id?201:200).json({id});
  });
  app.post('/api/positioning/tasks/:id',async(req,res)=>{
    const staff=req.staff,id=req.params.id,{status,evidenceId,expected}=req.body,reason=str(req.body.reason,600);
    if(!identifier(id))throw missing();
    if(!['pending','in progress','awaiting verification','complete','not applicable'].includes(status))fail('Choose a valid task status.');
    if(status==='not applicable'&&!reason)fail('Explain why this stage does not apply.');
    if(['complete','awaiting verification'].includes(status)&&!identifier(evidenceId))fail('Link evidence for this task.');
    await write(async db=>{
      const task=(await db.query('SELECT * FROM positioning_tasks WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!task)throw missing();
      if(expected!==task.updated_at.toISOString())throw conflict();
      await pathAccess(db,staff,task.path);
      if(evidenceId) {
        if(!identifier(evidenceId))fail('Select a valid evidence reference.');
        const row=(await db.query(`SELECT path,kind,state FROM positioning_evidence WHERE id=$1 AND visibility='team' AND ${notExpired}`,[evidenceId])).rows[0];
        if(!row||!within(row.path,task.path)||!stageKinds[task.stage].includes(row.kind))fail('Link relevant shared evidence from this topic or a subtopic.');
        await pathAccess(db,staff,row.path);
        if(status==='complete'&&!['verified source-backed','client-confirmed'].includes(row.state))fail('Evidence must be verified or client-confirmed before completion.');
      }
      let assignee=task.assignee;
      if(req.body.assignee!==undefined) {
        if(!staff.admin)throw denied();
        assignee=str(req.body.assignee).toLowerCase()||null;
        if(assignee) {
          const account=(await db.query("SELECT email,admin,report_role AS role FROM staff WHERE email=$1 AND active AND report_role<>'client'",[assignee])).rows[0];
          if(!account||(await accessFor(db,account)).allowed(task.path)!==true)fail('Assign this task to an active staff member with topic access.');
        }
      }
      const due=req.body.due||null;
      if(due&&!date(due))fail('Use a valid due date.');
      await db.query(`UPDATE positioning_tasks SET status=$2,reason=$3,evidence_id=$4,assignee=$5,due_on=$6,
        updated_by=$7,updated_at=clock_timestamp() WHERE id=$1`,[id,status,reason,evidenceId||null,assignee,due,staff.email]);
      await db.query(`INSERT INTO positioning_resume(email,task_id) VALUES($1,$2)
        ON CONFLICT(email) DO UPDATE SET task_id=excluded.task_id`,[staff.email,id]);
      await log(db,staff,task.path,'task '+status,id);
    });
    res.json({updated:true});
  });

  app.post('/api/positioning/identity',async(req,res)=>{
    if(!req.staff.admin)throw denied();
    const path=pathOf(req.body.path),name=str(req.body.name);
    if(path.length<3||!name)fail('Select a product or variety and enter its canonical name.');
    const terms=value=>[...new Set(str(value,600).split(',').map(item=>item.trim()).filter(Boolean))].slice(0,30);
    await write(async db=>{
      if(!(await db.query('SELECT 1 FROM taxonomy WHERE path=$1',[path])).rowCount)throw missing();
      const key=normalize(name);
      const result=await db.query(`INSERT INTO positioning_product_identity(canonical_name,canonical_key,aliases,attributes)
        VALUES($1,$2,$3,$4) ON CONFLICT(canonical_key) DO UPDATE SET
        aliases=ARRAY(SELECT DISTINCT unnest(positioning_product_identity.aliases||excluded.aliases)),
        attributes=ARRAY(SELECT DISTINCT unnest(positioning_product_identity.attributes||excluded.attributes)) RETURNING id`,
        [name,key,terms(req.body.aliases),terms(req.body.attributes)]);
      await db.query('INSERT INTO positioning_product_links VALUES($1,$2) ON CONFLICT(path) DO UPDATE SET product_id=excluded.product_id',[path,result.rows[0].id]);
      await log(db,req.staff,path,'linked canonical product',result.rows[0].id);
    });
    res.json({updated:true});
  });
  app.post('/api/positioning/strategy',async(req,res)=>{
    const staff=req.staff,path=pathOf(req.body.path);
    if(!staff.admin&&staff.role!=='creator')throw denied();
    const assessment=Object.fromEntries(['title','audience','offer','goal','capability','owner'].map(key=>[key,str(req.body[key],key==='capability'?600:180)]));
    if(!assessment.title || !assessment.audience || !assessment.offer || !assessment.goal || !assessment.owner)fail('Enter a title, customer, offer, measurable goal and responsible person.');
    const scores=['relevance','ability','effort'].map(name=>String(req.body[name] ?? ''));
    if(scores.some(Boolean)){
      if(scores.some(value=>!(/^[1-5]$/.test(value))))fail('Provide all three prioritisation inputs on a scale of 1–5.');
      assessment.prioritisation=Object.fromEntries(['relevance','ability','effort'].map((name,index)=>[name,Number(scores[index])]));
    }
    if(!Array.isArray(req.body.evidenceIds)||req.body.evidenceIds.length>20||req.body.evidenceIds.some(id=>!identifier(id)))fail('Select up to 20 evidence records.');
    const result=await write(async db=>{
      const access=await pathAccess(db,staff,path);
      const selected=(await scopedEvidence(db,staff,path,access)).filter(row=>req.body.evidenceIds.includes(row.id));
      if(selected.length!==new Set(req.body.evidenceIds).size)throw denied();
      const id=(await db.query('INSERT INTO positioning_strategy(owner,path,title,assessment,evidence_ids) VALUES($1,$2,$3,$4,$5) RETURNING id::text',
        [staff.email,path,assessment.title,assessment,selected.map(row=>row.id)])).rows[0].id;
      await log(db,staff,path,'created private strategy',id);
      return {id,assessment,...strategyFor(assessment,selected)};
    });
    res.status(201).json(result);
  });
  app.get('/api/positioning/strategy/:id',async(req,res)=>{
    const staff=req.staff,id=req.params.id;
    if(!identifier(id))throw missing();
    const result=await transaction(async db=>{
      const plan=(await db.query('SELECT id::text,path,assessment,evidence_ids FROM positioning_strategy WHERE id=$1 AND owner=$2',[id,staff.email])).rows[0];
      if(!plan)throw missing();
      const access=await pathAccess(db,staff,plan.path);
      const items=(await scopedEvidence(db,staff,plan.path,access)).filter(row=>plan.evidence_ids.map(String).includes(row.id));
      return {id,assessment:plan.assessment,missingEvidence:plan.evidence_ids.length-items.length,...strategyFor(plan.assessment,items)};
    },'ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if(req.query.format==='json')res.attachment('social-genius-strategy-'+id+'.json');
    res.json(result);
  });
}
