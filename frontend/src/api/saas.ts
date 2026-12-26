import api from './client'
export const TOOLS=['post_creator','carousel_creator','reel_creator','communications','lead_hub','intelligence','brand_kit','manual_edit','preview','save','download','export'] as const
export const METRICS=['posts','carousels','slides','reels','ai_images','video_seconds','revisions','api_requests','communications','lead_hub','intelligence'] as const
export const label=(key:string)=>({post_creator:'Post Creator',carousel_creator:'Carousel Creator',reel_creator:'Reel Creator',brand_kit:'Brand Kit',manual_edit:'Manual editing',ai_images:'AI-generated images',video_seconds:'AI video seconds',api_requests:'External API requests',lead_hub:'Lead Hub',intelligence:'Business intelligence',communications:'Communication tools'} as Record<string,string>)[key]??key.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase())
export type Config = { features:Record<string,boolean>;allowances:Record<string,number|null>;alternatives:number;seat_limit:number;client_limit:number|null;brand_kit_limit:number|null;price_minor:number|null;seat_price_minor:number|null;currency:string|null;billing_period:'month'|'year'|null;trial_days:number|null;promotional_allowances:Record<string,number>;monthly_api_budget_micros:number|null;allowance_mode:'per_seat'|'pooled';revision_policy:'separate'|'post'|'included' }
export type Plan = {code:string;name:string;active:boolean;revision:number;config:Config}
export type Subscription = {id:string;name:string;plan_code:string;status:string;payment_status:string;starts_at:string;ends_at:string|null;renews_at:string|null;seats?:number;clients?:number;usage?:Usage}
export type Workspace = {id:string;name:string;subscription_id:string;ops_client_id:string|null;active:boolean;role?:string;manager?:boolean}
export type Usage = {units:Record<string,number>;budget_held_micros:number;actual_micros:number;requests:number;failed:number;unsettled:number;unknown_cost_requests:number}
export type Seat = {id:string;user_id:number|null;email:string;state:string;manager:boolean;invite_expires:string|null;grants:{workspace_id:string;role:string}[];usage:Usage}
export type Entitlement = {workspace:Workspace;subscription:Subscription;plan:Plan;role:string;seat_id:string;manager:boolean;period:string;generation_active:boolean;limits:Record<string,number|null>;remaining:Record<string,number|null>;usage:Usage;workspace_usage:Usage;available_seats:number}
export type Business = {subscription:Subscription;plan:Plan;period:string;usage:Usage;individual_usage:{user_id:number;username:string;usage:Usage}[];seats:Seat[];workspaces:(Workspace&{usage:Usage})[];audit:{action:string;actor_id:number;subject:string;created_at:string;details:Record<string,unknown>}[];billing:{action:string;created_at:string;snapshot:Record<string,unknown>}[]}
export const initialConfig=():Config=>({features:Object.fromEntries(TOOLS.map(k=>[k,false])),allowances:Object.fromEntries(METRICS.map(k=>[k,null])),alternatives:1,seat_limit:1,client_limit:1,brand_kit_limit:null,price_minor:null,seat_price_minor:null,currency:null,billing_period:null,trial_days:null,promotional_allowances:{},monthly_api_budget_micros:null,allowance_mode:'per_seat',revision_policy:'separate'})
export function errorMessage(e:unknown):string {
  const d=(e as {response?:{data?:{detail?:unknown}}}).response?.data?.detail
  if(typeof d==='string')return d
  if(d && typeof d==='object' && 'message' in d)return String(d.message)
  if(Array.isArray(d))return d.map(x=>String(x?.msg??'Invalid field')).join('; ')
  return e instanceof Error?e.message:'The request could not be completed.'
}
export const saasApi={
  me:async()=> (await api.get<{managed:boolean;administrator:boolean;workspaces:Workspace[]}>('/saas/me')).data,
  workspace:async(id:string)=>(await api.get<Entitlement>('/saas/workspaces/'+id)).data,
  plans:async()=>(await api.get<Plan[]>('/saas/admin/plans')).data,
  savePlan:async(plan:Plan,create:boolean)=>(await (create?api.post('/saas/admin/plans',{code:plan.code,name:plan.name,active:plan.active,config:plan.config}):api.put('/saas/admin/plans/'+plan.code,{code:plan.code,name:plan.name,active:plan.active,config:plan.config,expected_revision:plan.revision}))).data as Plan,
  users:async()=>(await api.get<{id:number;username:string;email:string}[]>('/saas/admin/users')).data,
  subscriptions:async()=>(await api.get<Subscription[]>('/saas/admin/subscriptions')).data,
  createSubscription:async(body:Record<string,unknown>)=>(await api.post('/saas/admin/subscriptions',body)).data,
  updateSubscription:async(id:string,body:Record<string,unknown>)=>(await api.patch('/saas/admin/subscriptions/'+id,body)).data,
  business:async(id:string)=>(await api.get<Business>('/saas/subscriptions/'+id)).data,
  createWorkspace:async(id:string,body:Record<string,unknown>)=>(await api.post('/saas/subscriptions/'+id+'/workspaces',body)).data,
  invite:async(id:string,body:Record<string,unknown>,seat?:string)=>(await api.post<{invitation_token:string}>('/saas/subscriptions/'+id+'/seats'+(seat?'/'+seat+'/reassign':''),body)).data,
  updateSeat:async(id:string,seat:string,body:Record<string,unknown>)=>(await api.patch('/saas/subscriptions/'+id+'/seats/'+seat,body)).data,
  accept:async(token:string)=>(await api.post('/saas/invitations/accept',{token})).data,
  register:async(token:string,username:string,password:string)=>(await api.post('/saas/invitations/register',{token,username,password})).data,
}
