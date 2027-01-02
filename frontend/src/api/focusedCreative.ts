import api from './client'

export type CreativeTask='post'|'carousel'|'carousel_slide'|'post_image'|'carousel_image'|'reel'
export type CreativeRequest={
 task:CreativeTask;brand_kit_id?:number;topic_id?:string;idea?:string;brand?:string;audience?:string;
 layout?:'auto'|'editorial'|'gallery'|'modern';aspect?:'portrait'|'square'|'landscape';max_slides?:number;
 project_id?:string;slide_id?:string;draft_id?:number;revision?:number;
 scenes?:{sceneId:string;role:'hook'|'message'|'action';seconds:number;approved:boolean;heading:string;script:string;visual:string}[];
 target_scene?:string;prompt?:string
}
export type CreativeStatus={configured:boolean;image_enabled:boolean;reason?:string;tools?:Record<string,boolean>;quota:Record<string,{used:number;limit:number}>}
type Quote={quote:string;request_key:string;ceiling_micros:number;model:string;price_version:string;units:Record<string,number>;warnings:string[];remaining:Record<string,number|null>}
export class CreativeCancelled extends Error {constructor(){super('Generation cancelled. Nothing was sent to OpenAI.')}}
export const focusedCreativeStatus=()=>api.get<CreativeStatus>('/generate/creative/status')
/** Each click quotes first; neither quote nor cancel sends a provider request. No retry. */
export async function focusedCreative<T>(request:CreativeRequest):Promise<T>{
 const {data:q}=await api.post<Quote>('/generate/creative/quote',request)
 const cap=(q.ceiling_micros/1_000_000).toFixed(6)
 const units=Object.entries(q.units).map(([k,n])=>k.replace(/_/g,' ')+': '+n+' (remaining '+(q.remaining[k]??'policy controlled')+')').join('\n')
 if(!window.confirm('OpenAI · '+q.model+'\nMaximum reserved cost: USD $'+cap+'\n'+units+'\nPricing '+q.price_version+'\n'+q.warnings.join('\n')+'\nConfirm this single request? Failed or uncertain requests may still be charged.'))throw new CreativeCancelled()
 const request_key=q.request_key
 let data:any
 try{data=(await api.post('/generate/creative/confirm',{request,quote:q.quote,request_key},{timeout:180000})).data}
 catch(e){
  if((e as {response?:unknown}).response)throw e
  try{data=(await api.get('/generate/creative/result/'+request_key)).data}
  catch{throw Error('Provider outcome is unknown. Request key '+request_key+'. Check usage before retrying.')}
 }
 if(!data.result)throw Error('No proposal returned. Request '+data.usage_id+' is '+data.state+'. Check usage before retrying. Existing work is unchanged.')
 return data.result as T
}
