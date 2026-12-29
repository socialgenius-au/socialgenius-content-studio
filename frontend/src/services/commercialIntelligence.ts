import api from '../api/client'
export const COMMERCIAL_INTELLIGENCE_ENABLED = import.meta.env.VITE_COMMERCIAL_INTELLIGENCE_ENABLED === 'true'
export const CI_CATEGORIES = [
  ['industry','Industry Intelligence'],['competitor','Competitor Intelligence'],['business','Business Intelligence'],
  ['opportunity','Market Opportunity Intelligence'],['audience','Customer and Audience Intelligence'],
] as const
export type Category = typeof CI_CATEGORIES[number][0]
export type Market = {country:string;state:string;city:string;region:string;industry:string;sub_industry:string}
export type EvidenceKind = 'verified'|'observation'|'estimate'|'hypothesis'|'recommendation'
export type Evidence = {value:string;kind:EvidenceKind;sources:string[];observation_date:string|null;confidence:'high'|'medium'|'low'|'unknown'}
export type Finding = Evidence & {title:string}
export const COMPETITOR_FIELDS = [
  ['target_audience','Target audience'],['market_positioning','Positioning'],['unique_selling_proposition','Unique selling proposition'],
  ['products_services','Products & services'],['published_pricing','Published pricing'],['business_revenue_models','Business / revenue model'],
  ['marketing_channels','Marketing channels'],['social_media_presence','Social media'],['content_themes_formats','Content strategy'],
  ['customer_acquisition','Customer acquisition'],['lead_generation','Lead generation'],['observed_strengths','Observed strengths'],
  ['potential_weaknesses','Potential weaknesses'],['differentiation_opportunities','Differentiation opportunities'],
] as const
export type CompetitorField = typeof COMPETITOR_FIELDS[number][0]
export type Competitor = {business_name:string;website:string|null;geographical_market:string;classification:'direct'|'indirect'|'alternative';sources:string[];confidence:Evidence['confidence'];observation_date:string|null} & Partial<Record<CompetitorField,Evidence|null>>
export type Structured = {schema_version:1;findings:Finding[];competitors:Competitor[];opportunities:Finding[];audiences:Finding[];recommendations:Finding[]}
export type OriginalFile = {name:string;sha256:string;size:number;mime:string;role:'visual'|'source'|'structured';pages:number}
export type ReportSummary = {id:string;series_key:string;title:string;category:Category;market:Market;private_owner_id:number|null;version:number;status:'draft'|'submitted'|'approved'|'rejected';research_date:string;review_months:3|6;next_review_date:string;files:OriginalFile[];notes:string;source_urls:string[];review_notes:string|null;reviewed_at:string|null}
export type Report = ReportSummary & {structured:Structured}
export type ContextReport = Pick<Report,'id'|'title'|'category'|'version'|'research_date'|'market'|'next_review_date'|'structured'|'source_urls'> & {visibility:'private'|'shared'}
export type IntelligenceContext = {reports:ContextReport[]}
export type Workspace = {owner_id:number;name:string;kind:'workspace'|'account'}
export type Refresh = {id:string;owner_id:number;requested_by:number;report_id:string;baseline_version:number;market:Market;category:Category;status:'requested'|'fulfilled';created_at:string;resolved_at:string|null;resolved_report_id:string|null;already_requested?:boolean}
export type DownloadAccess = {mode:'subscribe'|'paid'|'administrator';remaining:number|null;used:number;limit:number|null;request_status:'requested'|'approved'|'rejected'|null;can_download:boolean;updates_opt_in:boolean}
export type DownloadRequest = {id:string;report_id:string;subscription_id:string;requested_by:number;status:'requested'|'approved'|'rejected';created_at:string;decided_at:string|null;review_notes:string|null;username?:string;title?:string;version?:number}
export type ResearchAccessAdmin = {registered_readers:number;interest_count:number;download_count:number;request_count:number;interests:{actor_id:number;username:string;email:string;report_id:string;title:string;version:number;views:number;updates_opt_in:boolean;last_seen_at:string}[];downloads:{id:string;actor_id:number;username:string;report_id:string;title:string;version:number;subscription_id:string|null;file_index:number|null;created_at:string}[];requests:DownloadRequest[]}
const ROOT='/commercial-intelligence'
const params=(owner?:number|null)=>owner?{owner_id:owner}:{}
export const commercialIntelligence = {
  context:async(owner?:number|null,signal?:AbortSignal)=>(await api.get<IntelligenceContext>(ROOT+'/context',{params:params(owner),signal})).data,
  reports:async(owner?:number|null,admin=false,history=false)=>(await api.get<ReportSummary[]>(ROOT+'/reports',{params:{...params(owner),administration:admin,history}})).data,
  report:async(id:string,owner?:number|null)=>(await api.get<Report>(ROOT+'/reports/'+id,{params:params(owner)})).data,
  market:async(owner?:number|null)=>(await api.get<{market:Market|null}>(ROOT+'/market',{params:params(owner)})).data,
  owners:async()=>(await api.get<Workspace[]>(ROOT+'/admin/workspaces')).data,
  assign:async(owner:number,market:Market)=>(await api.put(ROOT+'/admin/markets/'+owner,market)).data,
  validate:async(form:FormData)=>(await api.post<{valid:boolean;visual_pages:number;competitors:number;opportunities:number;audiences:number;scope:string}>(ROOT+'/admin/validate',form,{headers:{'Content-Type':'multipart/form-data'}})).data,
  import:async(form:FormData)=>(await api.post<Report>(ROOT+'/admin/import',form,{headers:{'Content-Type':'multipart/form-data'}})).data,
  submit:async(id:string)=>(await api.post<Report>(ROOT+'/admin/reports/'+id+'/submit')).data,
  review:async(id:string,approve:boolean,notes:string,visual_reviewed:boolean,confidentiality_reviewed:boolean)=>(await api.post<Report>(ROOT+'/admin/reports/'+id+'/'+(approve?'approve':'reject'),{notes,visual_reviewed,confidentiality_reviewed})).data,
  downloadAccess:async(id:string,owner?:number|null)=>(await api.get<DownloadAccess>(ROOT+'/reports/'+id+'/download-access',{params:params(owner)})).data,
  requestDownload:async(id:string,owner?:number|null)=>(await api.post<DownloadRequest>(ROOT+'/reports/'+id+'/download-requests',null,{params:params(owner)})).data,
  updates:async(id:string,opt_in:boolean,owner?:number|null)=>(await api.put<{updates_opt_in:boolean}>(ROOT+'/reports/'+id+'/updates',{opt_in},{params:params(owner)})).data,
  accessAdmin:async(offset=0)=>(await api.get<ResearchAccessAdmin>(ROOT+'/admin/access',{params:{limit:100,offset}})).data,
  decideDownload:async(id:string,approve:boolean,notes:string)=>(await api.post<DownloadRequest>(ROOT+'/admin/download-requests/'+id+'/decision',{approve,notes})).data,
  downloadReport:async(id:string,owner?:number|null)=>(await api.get<Blob>(ROOT+'/reports/'+id+'/download',{params:params(owner),responseType:'blob'})).data,
  original:async(id:string,index:number,owner?:number|null)=>(await api.get<Blob>(ROOT+'/reports/'+id+'/files/'+index,{params:params(owner),responseType:'blob'})).data,
  page:async(id:string,index:number,page:number,width:number,owner?:number|null,signal?:AbortSignal)=>(await api.get<Blob>(ROOT+'/reports/'+id+'/files/'+index+'/pages/'+page,{params:{...params(owner),width},responseType:'blob',signal})).data,
  refresh:async(id:string,owner?:number|null)=>(await api.post<Refresh>(ROOT+'/reports/'+id+'/refresh',null,{params:params(owner)})).data,
  refreshRequests:async()=>(await api.get<Refresh[]>(ROOT+'/admin/refresh-requests')).data,
}
export function marketLabel(m:Market) {return [m.region,m.city,m.state,m.country].filter((s,i,a)=>s&&a.indexOf(s)===i).join(' · ')}
export const categoryLabel=(key:Category)=>CI_CATEGORIES.find(([k])=>k===key)?.[1]??key
export function ciError(e:unknown):string{
  const d=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
  if(typeof d==='string')return d
  if(Array.isArray(d))return d.map(x=>(x.loc??[]).join('.')+': '+x.msg).join(' · ')
  if(d&&typeof d==='object'&&'message' in d)return String(d.message)
  return e instanceof Error?e.message:'Request could not be completed.'
}
// Journey stage previews draw only from the current, authorised approved-context response.
// An evidence array can contribute to a different category than its parent report.
export function researchStagePreview(context:IntelligenceContext,reports:ReportSummary[],category:Category){
 const key={industry:'findings',competitor:'competitors',business:'recommendations',opportunity:'opportunities',audience:'audiences'}[category] as keyof Omit<Structured,'schema_version'>
 const matching=context.reports.filter(r=>r.category===category||r.structured[key].length>0&&(category!=='industry'||r.category==='industry'))
 const summary=matching.reduce((n,r)=>n+r.structured[key].length,0)
 const byId=new Map(reports.filter(r=>r.status==='approved').map(r=>[r.id,r]))
 const selected=matching.map(r=>byId.get(r.id)).find(r=>r?.files.some(f=>f.pages>0))??matching.map(r=>byId.get(r.id)).find(Boolean)
 return {source:matching.length?'live' as const:'projected' as const,report:selected,reportCount:matching.length,evidenceCount:summary}
}
export function researchReferences(context:IntelligenceContext,kind:'audiences'|'opportunities'|'findings'|'recommendations'){
  return context.reports.flatMap(report=>report.structured[kind].map(finding=>({report,finding})))
}
export function evidenceLabel(e:Evidence){return e.kind==='verified'?'Verified finding':e.kind==='observation'?'Observation':e.kind==='estimate'?'Estimate':e.kind==='hypothesis'?'Hypothesis':'Research recommendation'}

// Deliberately send only a bounded selection of complete, labelled evidence rows
// if the user explicitly opts into the existing AI provider. Never send original
// reports, notes, or source documents; report/version provenance stays attached.
export function compactResearchContext(ctx:IntelligenceContext, limit=30000){
  const evidence:unknown[]=[];let budget=0,omitted=0
  const add=(row:unknown)=>{const size=JSON.stringify(row).length;if(budget+size>limit){omitted++;return}evidence.push(row);budget+=size}
  for(const r of ctx.reports){
    const provenance={report_id:r.id,title:r.title,version:r.version,research_date:r.research_date,visibility:r.visibility}
    for(const key of ['findings','audiences','opportunities','recommendations'] as const)
      for(const finding of r.structured[key])add({provenance,section:key,...finding})
    for(const c of r.structured.competitors)
      for(const [key] of COMPETITOR_FIELDS)if(c[key])add({provenance,section:'competitor',business_name:c.business_name,field:key,evidence:c[key]})
  }
  return {evidence,omitted,interpretation:'Imported research, not AI-generated facts. Preserve evidence kind, confidence, source and observation date; distinguish AI recommendations from findings. Missing data is unknown.'}
}
