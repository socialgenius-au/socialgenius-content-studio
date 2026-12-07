import {reportVisuals,removeRejectedVisuals} from '../automated-research/visuals.mjs';
import {mergeAutomatedResearch,readAutomatedResearch} from '../automated-research/routes.mjs';
import {auburnBusinessReport,auburnPilotId,auburnTitle,auburnTopic,loadAuburnPilot} from './auburn-pilot.mjs';
import {reviewSummary} from '../positioning/model.mjs';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {accessFor,recordPath} from '../assignments.mjs';
import {fail,hash} from '../research.mjs';
import {audiences,caseId,geographyOf,model,sections,settings,templates,types,within,withinReportPeriod} from './model.mjs';
import {createPdf} from './pdf.mjs';

const unauthorized=()=>Object.assign(new Error('Report access is restricted.'),{status:403});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const assertCreator=actor=>{if (!actor.admin && actor.role!=='creator') throw unauthorized();};
const notFound=()=>Object.assign(new Error('Report not found.'),{status:404});

async function dataFor(db,actor) {
  const access=await accessFor(db,actor);
  const taxonomy=(await db.query('SELECT path,label FROM taxonomy ORDER BY path')).rows.filter(row=>access.visible(row.path));
  const keywords=(await db.query('SELECT path,keyword AS key FROM keyword_scopes ORDER BY path,keyword')).rows.filter(row=>access.allowed(row.path));
  const observations=(await db.query(`SELECT payload || jsonb_build_object('id',id::text,'recordedAt',recorded_at) AS record
    FROM observations ORDER BY id DESC`)).rows.map(row=>row.record).filter(row=>actor.admin || access.allowed(recordPath(row)));
  return {taxonomy,keywords,observations,access};
}

async function build(db,actor,config) {
  const data=await dataFor(db,actor);
  if (config.path.length && !data.taxonomy.some(item=>item.path.length===config.path.length && within(item.path,config.path))) {
    fail('Choose a topic available to your account.');
  }
  if (!actor.admin && !data.access.allowed(config.path)) fail('Choose an assigned research topic.');
  const result=model(config,data);
  const evidence=(await db.query(`SELECT id::text,path,kind,subject,source,source_ref,observed_on,geography,details,state
    FROM positioning_evidence WHERE visibility='team' AND state IN ('verified source-backed','client-confirmed')
      AND expires_on IS NULL AND source_policy IN ('first_party','client_permission','licensed')
      ORDER BY id DESC LIMIT 1000`)).rows.filter(row=>within(row.path,config.path)&&data.access.allowed(row.path)&&
        (!config.geography||row.geography===config.geography||(!row.geography&&['benchmark','expert','heritage'].includes(row.kind)))&&withinReportPeriod(config,new Date(row.observed_on).toISOString().slice(0,7))&&
        (!config.sources.length||config.sources.includes(row.source))&& !Object.keys(config.places || {}).length &&
        (!config.keywords.length||config.keywords.some(term=>term.toLowerCase()===String(row.details.keyword||'').toLowerCase())));
  const permittedEvidence=config.publicMarket?evidence.filter(row=>row.state==='verified source-backed' &&
    row.source_ref==='https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg' && row.kind==='benchmark'):evidence;
  const lookup={preferences:['review','rating','culture'],authority:['expert','influencer','heritage'],
    benchmark:['benchmark'],performance:['performance'],supply:['competitor'],intent:['question','ai','seo','local']};
  for(const section of result.sections) {
    const items=permittedEvidence.filter(row=>lookup[section.key]?.includes(row.kind));
    if(!items.length)continue;
    if(section.key==='preferences'){
      const sample=reviewSummary(items);
      section.lines=sample.filter(group=>group.sampleSize).flatMap(group=>[
        group.level+' feedback · '+group.sampleSize+' coded samples; results apply to this sample only.',
        ...group.aspects.map(aspect=>aspect.aspect+' · '+aspect.mentions+'/'+group.sampleSize+' samples ('+aspect.share+'%) · '+aspect.positive+' positive and '+aspect.negative+' negative'),
      ]);
    } else section.lines=[];
    for(const item of items.filter(row=>row.kind!=='review').slice(0,14)){
      section.lines.push([item.subject,item.kind,item.source,item.geography,
        [item.details.aspect,item.details.method,item.details.specialty,item.details.offer,item.details.metric,
          typeof item.details.value==='number'?item.details.value:null,item.details.unit].filter(value=>value!==null&&value!==undefined&&value!=='').join(' · ')].filter(Boolean).join(' · '));
    }
    if(section.key==='benchmark'&&items.some(item=>item.details.image==='/positioning-assets/biryani.jpg'&&
      item.source_ref==='https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg'))section.illustration='biryani-commons';
    section.refs=[...(section.refs||[]),...items.map(row=>'P'+row.id).slice(0,20)];
    if(result.readiness.requiringEvidence.includes(section.key)){
      result.readiness.requiringEvidence=result.readiness.requiringEvidence.filter(key=>key!==section.key);
      if(!result.readiness.available.includes(section.key))result.readiness.available.push(section.key);
    }
  }
  if (config.publicMarket) {
    const scopeNote='Preliminary public-market report. Imported readings require source validation before commercial use.';
    result.summary.sourceReported=result.summary.verified;
    result.summary.verified=0;
    result.readiness.commercialReady=false;
    result.findings.unshift({text:scopeNote,refs:[]});
    for (const section of result.sections) {
      section.lines=section.lines.map(line=>line.replace(/verified historical/gi,'matching historical')
        .replace(/verified terms/gi,'reported terms').replace(/verified search origins/gi,'reported search origins'));
      if (section.key==='summary') section.lines.unshift(scopeNote);
    }
  }
  result.evidence.push(...permittedEvidence.map(row=>({...row,id:'P'+row.id,
    industry:row.path[0],category:row.path[1],product:row.path[2],variety:row.path[3],classification:'Reviewed positioning evidence'})));
  if(config.automatedResearch) mergeAutomatedResearch(result,await readAutomatedResearch(db,config),config);
  if(config.automatedResearch)result.visuals=await reportVisuals(db,config.path);
  return result;
}

async function writeVersion(db,{id,actor,config,result,version,action}) {
  const {evidence,...document}=result;
  await db.query(`INSERT INTO intelligence_versions(report_id,version,actor,action,configuration,document,evidence)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[id,version,actor,action,config,document,JSON.stringify(evidence)]);
}

async function selectVersion(db,id,requested) {
  if (!uuid.test(id) || (requested!==undefined && (!/^\d{1,8}$/.test(String(requested)) || Number(requested)<1))) throw notFound();
  const {rows:[row]}=await db.query(`SELECT r.id,r.owner,r.title,r.status,v.version,v.actor,v.action,
    v.configuration,v.document,v.evidence,v.created_at AS "createdAt"
    FROM intelligence_reports r JOIN intelligence_versions v ON v.report_id=r.id
    WHERE r.id=$1 AND ($2::integer IS NULL OR v.version=$2) ORDER BY v.version DESC LIMIT 1`,[id,requested ?? null]);
  if (!row) throw notFound();
  row.title=row.configuration.title;
  await removeRejectedVisuals(db,row.document);
  return row;
}

async function authorized(db,actor,id,version,edit=false) {
  if (actor.role==='client') {
    if (edit || !uuid.test(id)) throw unauthorized();
    const grant=(await db.query('SELECT version FROM intelligence_grants WHERE report_id=$1 AND email=$2',[id,actor.email])).rows[0];
    if (!grant || (version!==undefined && Number(version)!==grant.version)) throw notFound();
    const row=await selectVersion(db,id,grant.version);
    row.evidence=[];
    row.document={...row.document, sections:row.document.sections.filter(s=>s.key!=='appendix').map(s=>({...s,refs:[]})),
      findings:row.document.findings.map(finding=>({...finding,refs:[]})),
      opportunity:row.document.opportunity.map(item=>({...item,refs:[]}))};
    return row;
  }
  const row=await selectVersion(db,id,version);
  if (actor.admin) return row;
  if (edit && actor.role!=='creator') throw unauthorized();
  if (row.owner!==actor.email && (edit || (row.owner!==null && actor.role!=='reviewer'))) throw unauthorized();
  const access=await accessFor(db,actor);
  if (!access.allowed(row.configuration.path) || row.evidence.some(item=>!access.allowed(recordPath(item)))) throw unauthorized();
  return row;
}

export async function initializeReports(db) {
  for (const [key,included] of Object.entries(templates)) {
    await db.query('INSERT INTO intelligence_templates VALUES($1,$2,$3) ON CONFLICT (key) DO UPDATE SET sections=excluded.sections',
      [key,key==='executive'?'Executive Business Report':'Comprehensive Intelligence Report',included]);
  }
  const original=Buffer.from((await readFile(new URL('./original-forecast.b64',import.meta.url),'utf8')).trim(),'base64');
  await db.query(`INSERT INTO research_imports(fingerprint,filename,original,result)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[hash(original),'Keyword Forecasts 2026-12-06 at 00_26_48.csv',original,{kind:'forecast',migration:'Original archived forecast'}]);
  const inserted=await db.query('INSERT INTO intelligence_reports(id,title) VALUES($1,$2) ON CONFLICT DO NOTHING',[caseId,'Biryani Market Intelligence']);
  const existing=await db.query('SELECT max(version) AS version FROM intelligence_versions WHERE report_id=$1',[caseId]);
  const prior=existing.rows[0].version;
  const migration=await db.query("INSERT INTO migrations VALUES ('positioning-case-report-v1') ON CONFLICT DO NOTHING");
  if (inserted.rowCount || (prior===1 && migration.rowCount)) {
    const config=settings({path:['Indian Non-Veg Restaurants','Rice dishes','Biryani'],geography:'Australia',
      title:'Biryani Market Intelligence',type:'product',audience:'internal'});
    const result=await build(db,{admin:true},config);
    await writeVersion(db,{id:caseId,actor:null,config,result,version:prior===1?2:1,action:'Acceptance case study'});
  }
  const pilot=await db.query('INSERT INTO intelligence_reports(id,title) VALUES($1,$2) ON CONFLICT DO NOTHING',[auburnPilotId,auburnTitle]);
  if (pilot.rowCount) {
    const data=await loadAuburnPilot();
    const config={...settings({publicMarket:true,path:auburnTopic,geography:data.geography,period:data.observedOn.slice(0,7),
      title:auburnTitle,format:'comprehensive'}),businessPilot:true};
    const result=auburnBusinessReport(data,config);
    config.sections=result.sections.map(section=>section.key);
    await writeVersion(db,{id:auburnPilotId,actor:null,config,result,version:1,action:'Reviewed public sources'});
  }
  const savedPilot=await selectVersion(db,auburnPilotId,1);
  return {id:savedPilot.id,version:savedPilot.version,observations:savedPilot.evidence.length};
}

export function addReportRoutes(app,{pool,transaction,write}) {
  const read=work=>transaction(work,'ISOLATION LEVEL REPEATABLE READ READ ONLY');
  app.get('/api/reports/catalog',async(req,res)=>{
    if (req.staff.role==='client') return res.json({client:true});
    const result=await read(async db=>{
      const data=await dataFor(db,req.staff);
      const dashboard=model(settings(),data).summary;
      const formats=(await db.query('SELECT key,title,sections FROM intelligence_templates ORDER BY key')).rows;
      return {taxonomy:data.taxonomy,keywords:data.keywords, dashboard,types,sections,audiences,formats,
        options:data.observations.map(row=>({path:recordPath(row),geo:row.geo,period:row.period,source:row.source,keyword:row.keyword,places:geographyOf(row)}))};
    });
    res.json(result);
  });
  app.post('/api/reports/preview',async(req,res)=>{
    assertCreator(req.staff);
    const configuration=settings(req.body);
    const result=await read(db=>build(db,req.staff,configuration));
    const {evidence,...document}=result;
    res.json({configuration,document,...(configuration.publicMarket?{evidence}: {})});
  });
  app.post('/api/reports',async(req,res)=>{
    assertCreator(req.staff);
    const configuration=settings(req.body);
    const result=await write(async db=>{
      const document=await build(db,req.staff,configuration), id=randomUUID();
      await db.query('INSERT INTO intelligence_reports(id,owner,title) VALUES($1,$2,$3)',[id,req.staff.email,configuration.title]);
      await writeVersion(db,{id,actor:req.staff.email,config:configuration,result:document,version:1,action:'Generated'});
      return selectVersion(db,id);
    });
    res.status(201).json(result);
  });
  app.get('/api/reports',async(req,res)=>{
    const rows=(await pool.query(`SELECT r.id,r.title,r.owner,r.modified_at AS "modifiedAt",
      g.version AS "grantedVersion" FROM intelligence_reports r
      LEFT JOIN intelligence_grants g ON g.report_id=r.id AND g.email=$1
      WHERE ($2::boolean OR ($3='client' AND g.email IS NOT NULL) OR
        ($3<>'client' AND (r.owner=$1 OR r.owner IS NULL OR $3='reviewer')))
      ORDER BY r.modified_at DESC LIMIT 500`,[req.staff.email,req.staff.admin,req.staff.role])).rows;
    const visible=await read(async db=>{
      const visible=[];
      for (const row of rows) {
        try {
          const report=await authorized(db,req.staff,row.id,row.grantedVersion ?? undefined);
          visible.push({id:row.id,title:report.title,version:report.version,modifiedAt:row.modifiedAt,isCase:row.id===caseId});
        } catch(error) { if (![403,404].includes(error.status)) throw error; }
      }
      return visible;
    });
    res.json(visible);
  });
  app.get('/api/reports/:id',async(req,res)=>{
    const report=await read(db=>authorized(db,req.staff,req.params.id,req.query.version));
    res.json(report);
  });
  app.get('/api/reports/:id/history',async(req,res)=>{
    if(req.staff.role==='client') throw unauthorized();
    await read(db=>authorized(db,req.staff,req.params.id));
    const versions=(await pool.query(`SELECT version,actor,action,created_at AS "createdAt" FROM intelligence_versions
      WHERE report_id=$1 ORDER BY version DESC`,[req.params.id])).rows;
    const exports=(await pool.query(`SELECT version,format,created_at AS "createdAt" FROM intelligence_exports
      WHERE report_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.params.id])).rows;
    res.json({versions,exports});
  });
  app.post('/api/reports/:id/version',async(req,res)=>{
    assertCreator(req.staff);
    const {id}=req.params,{action,expected,section,note,title}=req.body;
    if (!['edit','section','refresh','duplicate'].includes(action)) fail('Choose a report action.');
    const result=await write(async db=>{
      const current=await authorized(db,req.staff,id,undefined,action!=='duplicate');
      if (current.configuration.businessPilot && ['refresh','section'].includes(action)) {
        fail('This public business report is a dated evidence snapshot. A new source review is required.');
      }
      if (current.version!==expected) throw Object.assign(new Error('The report changed. Reopen the latest version.'),{status:409});
      const config={...current.configuration};
      if (typeof title==='string' && title.trim()) config.title=title.trim().slice(0,160);
      let document={...current.document,evidence:current.evidence}, target=id, version=current.version+1;
      if (action==='duplicate') {
        target=randomUUID();version=1;
        if (!title) config.title+=' · Copy';
        await db.query('INSERT INTO intelligence_reports(id,owner,title) VALUES($1,$2,$3)',[target,req.staff.email,config.title]);
      } else if (action==='refresh') {
        const fresh=await build(db,req.staff,config);
        document={...fresh,sections:fresh.sections.map(item=>({...item,note:current.document.sections.find(old=>old.key===item.key)?.note}))};
      } else {
        if (!document.sections.some(item=>item.key===section)) fail('Choose a section from this report.');
        document={...document,sections:document.sections.map(item=>item.key!==section?item:
          action==='edit'?{...item,note:typeof note==='string'?note.trim().slice(0,2500):''}:
          {...model(config,{observations:current.evidence,taxonomy:[],keywords:[]}).sections.find(generated=>generated.key===section),note:item.note})};
        if (action==='section') {
          // Rebuild from the immutable saved evidence and original scope context.
          const snapshot=(await db.query('SELECT document FROM intelligence_versions WHERE report_id=$1 AND version<=$2 AND action IN ($3,$4,$5,$6) ORDER BY version DESC LIMIT 1',
            [id,current.version,'Generated','Acceptance case study','refresh','duplicate'])).rows[0]?.document;
          const original=snapshot?.sections.find(item=>item.key===section);
          if (original) document.sections=document.sections.map(item=>item.key===section?{...original,note:item.note}:item);
        }
      }
      await db.query('UPDATE intelligence_reports SET title=$2,modified_at=now() WHERE id=$1',[target,config.title]);
      await writeVersion(db,{id:target,actor:req.staff.email,config,result:document,version,action});
      return selectVersion(db,target,version);
    });
    res.json(result);
  });
  app.post('/api/reports/:id/share',async(req,res)=>{
    if (!req.staff.admin) throw unauthorized();
    const report=await authorized(pool,req.staff,req.params.id,req.body.version);
    const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():'';
    if (req.body.revoke===true) {
      await pool.query('DELETE FROM intelligence_grants WHERE report_id=$1 AND email=$2',[report.id,email]);
    } else {
      if (report.configuration.audience!=='client') fail('Choose a client-audience report version.');
      if (!(await pool.query("SELECT 1 FROM staff WHERE email=$1 AND report_role='client' AND active AND NOT admin",[email])).rowCount) fail('Choose an active client viewer account.');
      await pool.query(`INSERT INTO intelligence_grants VALUES($1,$2,$3) ON CONFLICT(report_id,email)
        DO UPDATE SET version=excluded.version`,[report.id,email,report.version]);
    }
    res.json({updated:true});
  });
  app.get('/api/reports/:id/export/:format',async(req,res)=>{
    const format=req.params.format;
    if (!['pdf','json'].includes(format) || (format==='json' && req.staff.role==='client')) throw unauthorized();
    let report=await read(db=>authorized(db,req.staff,req.params.id,req.query.version));
    if (req.query.sections!==undefined) {
      const keys=String(req.query.sections).split(',');
      const included=report.document.sections.filter(section=>keys.includes(section.key));
      if (!included.length) fail('Select at least one export section.');
      report={...report,document:{...report.document,sections:included}};
    }
    const pdf=format==='pdf'?await createPdf(report):null;
    await pool.query('INSERT INTO intelligence_exports(report_id,version,actor,format) VALUES($1,$2,$3,$4)',
      [report.id,report.version,req.staff.email,format]);
    const name=report.title.replace(/[^a-z0-9]+/gi,'-').slice(0,75)+'-v'+report.version;
    if(pdf) res.attachment(name+'.pdf').send(pdf);
    else res.attachment(name+'.json').json(report);
  });
}
