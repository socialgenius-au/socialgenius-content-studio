import { useCallback, useEffect, useRef, useState } from 'react'
import type { CarouselServer, ServerCarousel } from '../../lib/carousel/serverStore'
import { createCarouselDocument } from '../../lib/carousel/document'
import { stripMediaToken } from '../../api/mediaAccess'
import type { Storyboard } from '../carousel-creator/carouselProduction'
import type { MasterPositioning } from '../../lib/creative/masterPositioning'
import type { AiLayout, AiPlan } from './aiPostDesign'

export const STRATEGY_ID='sg_strategy_room_v1'
export const SECTION_LABELS={objective:'Business objective',audience:'Target audience',positioning:'Positioning',differentiation:'Differentiation',message:'Core message',pillars:'Content pillars',voice:'Tone of voice',visual:'Visual direction',creative_dna:'Creative DNA',indicators:'Success indicators'} as const
export type Section=keyof typeof SECTION_LABELS
export const SECTIONS=Object.keys(SECTION_LABELS) as Section[]
export type Decisions=Record<Section,string>
export type Mode='quick'|'expert'
export type Reference={id:string;name:string;url:string;assetId?:number;note:string;analyse:boolean}
export type Direction={name:string;what:string;why:string;benefit:string;tradeoff:string;headline:string;visual:string;palette:AiPlan['palette'];layout:AiLayout}
export type Month={month:number;theme:string;objective:string}
export type Proposal={diagnosis:string;assumptions:string[];references:string;directions:Direction[];recommendation:number;decisions:Decisions;months:Month[]}
export const ENRICH_FIELDS={brandPower:'Dimension of Brand Power',knowledgeDomains:'Knowledge domains',pillars:'Primary and secondary content pillars',motivations:'Audience motivations',creativeApproach:'Creative approach',desiredResponse:'Desired audience response',indicators:'Success indicators',researchRequirements:'Research requirements',platformAdaptations:'Platform and format recommendations',knowledgeArticle:'Knowledge Centre article recommendation'} as const
export type EnrichField=keyof typeof ENRICH_FIELDS
export type Topic={month:number;title:string;objective:string;audience:string;message:string;visual:string;cta:string;platform:string;format:'Post'|'Carousel'|'Reel'}
export type Entry=Topic&{finalisation?:import('./directorFinalisation').CalendarFinalisation;publicationTime?:string;publicationTimezone?:string;enrichment?:Partial<Record<EnrichField,string>>;id:string;version:number;approved:boolean;createDate:string;publishDate:string;projectId?:string;carouselProjectId?:string;reelProjectId?:number;reelStatus?:'draft'|'in-progress'|'ready-for-review'|'approved';legacyCoverProjectId?:string;storyboard?:Storyboard;status:'planned'|'created'|'reviewed'|'published'}
export type Approved={version:number;brand:string;brandKitId?:number;approvedAt:string;decisions:Decisions;months:Month[];direction:string;duration:number;references:Reference[];start:string;frequency:number}
export type StrategyData={positioningProfiles?:Record<string,MasterPositioning[]>;mode:Mode;brand:string;brandKitId?:number;idea:string;situation:string;duration:number;frequency:number;start:string;references:Reference[];feedback:string;discussion:{role:'client'|'ai';text:string;at:string}[];proposal:Proposal|null;direction:number|null;decisions:Decisions;owners:Partial<Record<Section,'ai'|'client'|'joint'>>;accepted:Section[];months:Month[];versions:Approved[];entries:Entry[];calendarVersions:number[];snoozed:Record<string,string>}
export const dateKey=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
const parseDate=(s:string)=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12)}
export const addDays=(s:string,n:number)=>{const d=parseDate(s);d.setDate(d.getDate()+n);return dateKey(d)}
export const uid=()=>globalThis.crypto?.randomUUID?.()??('s'+Date.now().toString(36)+Math.random().toString(36).slice(2))
export const emptyDecisions=()=>Object.fromEntries(SECTIONS.map(k=>[k,''])) as Decisions
export function blankStrategy():StrategyData{return {mode:'quick',brand:'',idea:'',situation:'I have an objective but need ideas',duration:6,frequency:4,start:dateKey(),references:[],feedback:'',discussion:[],proposal:null,direction:null,decisions:emptyDecisions(),owners:{},accepted:[],months:[],versions:[],entries:[],calendarVersions:[],snoozed:{}}}
export const approvedVersion=(s:StrategyData)=>s.versions[s.versions.length-1]
export const readyToApprove=(s:StrategyData)=>!!s.brand.trim()&&SECTIONS.every(k=>s.decisions[k].trim()&&(s.mode==='quick'||s.accepted.includes(k)))&&s.months.length===s.duration&&s.months.every((m,i)=>m.month===i+1&&m.theme.trim()&&m.objective.trim())
export function acceptStrategy(s:StrategyData):StrategyData {
 if(!readyToApprove(s))throw Error('Complete the decisions and monthly objectives before approval.')
 const version=(approvedVersion(s)?.version??0)+1
 const snapshot:Approved={version,brand:s.brand,brandKitId:s.brandKitId,approvedAt:new Date().toISOString(),decisions:{...s.decisions},months:s.months.map(m=>({...m})),direction:s.direction===null?'Client-defined':s.proposal?.directions[s.direction]?.name??'Client-defined',duration:s.duration,references:s.references.map(r=>({...r})),start:s.start,frequency:s.frequency}
 return {...s,accepted:[...SECTIONS],versions:[...s.versions,snapshot]}
}
export function applyProposal(s:StrategyData,p:Proposal):StrategyData{
 const base={...s,proposal:p,discussion:[...s.discussion,{role:'client' as const,text:s.feedback||s.idea,at:new Date().toISOString()},{role:'ai' as const,text:p.diagnosis,at:new Date().toISOString()}],feedback:''}
 if(s.mode==='expert')return base
 const decisions={...p.decisions},owners:StrategyData['owners']={}
 for(const k of SECTIONS){if(s.accepted.includes(k)||s.owners[k]==='client'){decisions[k]=s.decisions[k];owners[k]=s.owners[k]??'client'}else owners[k]='ai'}
 return {...base,decisions,owners,months:p.months.slice().sort((a,b)=>a.month-b.month),direction:p.recommendation,accepted:s.accepted.filter(k=>decisions[k]===s.decisions[k])}
}
export function buildEntries(topics:Topic[],approved:Approved):Entry[]{
 return topics.map((t,i)=>{const base=parseDate(approved.start);const month=new Date(base.getFullYear(),base.getMonth()+t.month-1,1,12);const last=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();const first=t.month===1?base.getDate():1;const inMonth=topics.filter(x=>x.month===t.month);const index=topics.slice(0,i).filter(x=>x.month===t.month).length;const day=first+Math.round(index*Math.max(0,last-first)/Math.max(1,inMonth.length));month.setDate(day);const publishDate=dateKey(month);return {...t,id:uid(),version:approved.version,approved:false,createDate:[approved.start,addDays(publishDate,-2)].sort()[1],publishDate,status:'planned'}})
}
export const dueEntries=(s:StrategyData,today=dateKey())=>s.entries.filter(e=>e.approved&&s.calendarVersions.includes(e.version)&&e.status==='planned'&&e.createDate<=today&&(!s.snoozed[e.id]||s.snoozed[e.id]<today)).sort((a,b)=>a.createDate.localeCompare(b.createDate))
export const plannedProjectId=(id:string)=>'sg_plan_'+id
export function postIdea(entry:Entry,s:Approved){return ['Create the approved '+entry.format.toLowerCase()+' concept: '+entry.title,'Objective: '+entry.objective,'Message: '+entry.message,'CTA: '+entry.cta,'Visual: '+entry.visual,'Positioning: '+s.decisions.positioning,'Voice: '+s.decisions.voice,'Creative DNA: '+s.decisions.creative_dna,'Core message: '+s.decisions.message,...Object.entries(entry.enrichment??{}).map(([k,v])=>ENRICH_FIELDS[k as EnrichField]+': '+v),'Follow the brand kit. Do not invent factual claims. Research requirements are pending, not verified evidence.'].join('\n')}
const clean=(s:StrategyData):StrategyData=>({...s,references:s.references.map(r=>({...r,url:stripMediaToken(r.url)})),versions:s.versions.map(v=>({...v,references:v.references.map(r=>({...r,url:stripMediaToken(r.url)}))}))})
export function readStrategy(doc:ServerCarousel):StrategyData {
 const v=doc.document.context.workflow?.strategyRoom as StrategyData|undefined
 if(!v||!Array.isArray(v.versions)||!Array.isArray(v.entries)||!Array.isArray(v.references)||!v.decisions)throw Error('The strategy record could not be read. It has not been overwritten.')
 return clean({...blankStrategy(),...v,decisions:{...emptyDecisions(),...v.decisions}})
}
/** One private account record in existing versioned server storage; no browser-only strategy data. */
export function useStrategyRoom(server:CarouselServer){
 const [data,setState]=useState<StrategyData>(blankStrategy)
 const [loading,setLoading]=useState(true),[status,setStatus]=useState<'loading'|'saved'|'dirty'|'saving'|'error'>('loading'),[error,setError]=useState('')
 const current=useRef(data),record=useRef<ServerCarousel|null>(null),last=useRef(JSON.stringify(data)),ready=useRef(false),queue=useRef<Promise<boolean>>(Promise.resolve(true))
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
 const load=useCallback(async()=>{setLoading(true);setStatus('loading');setError('');ready.current=false
  try{const r=await server.get(STRATEGY_ID);const d=readStrategy(r);record.current=r;current.current=d;last.current=JSON.stringify(d);setState(d);ready.current=true;setStatus('saved')}
  catch(e){if((e as {kind?:string})?.kind==='not_found'){const d=blankStrategy();record.current=null;current.current=d;last.current=JSON.stringify(d);setState(d);ready.current=true;setStatus('saved')}else{setError(e instanceof Error?e.message:'Could not load strategy');setStatus('error')}}
  finally{setLoading(false)}
 },[server])
 useEffect(()=>{void load()},[load])
 const save=useCallback(()=>{
  if(timer.current){clearTimeout(timer.current);timer.current=null}
  queue.current=queue.current.catch(()=>false).then(async()=>{
   if(!ready.current)return false
   const d=clean(current.current),serialized=JSON.stringify(d)
   if(serialized===last.current){setStatus('saved');return true}
   setStatus('saving');setError('')
   try{
    const existing=record.current
    const base=existing?.document??{...createCarouselDocument({title:'Strategy Room (private)',layouts:['statement']}),id:STRATEGY_ID}
    const doc={...base,revision:base.revision+1,updatedAt:new Date().toISOString(),context:{...base.context,workflow:{...base.context.workflow,strategyRoom:d}}}
    if(existing){const ack=await server.update(STRATEGY_ID,doc,{expectedVersion:existing.version,themeId:existing.themeId,activeSlideId:doc.pages[0].id});record.current={...existing,document:doc,version:ack.version}}
    else record.current=await server.create(doc,{themeId:'forest',activeSlideId:doc.pages[0].id})
    last.current=serialized
    setStatus(JSON.stringify(clean(current.current))===serialized?'saved':'dirty');return true
   }catch(e){setError(e instanceof Error?e.message:'Strategy could not be saved');setStatus('error');return false}
  })
  return queue.current
 },[server])
 const change=useCallback((fn:(s:StrategyData)=>StrategyData)=>{const next=fn(current.current);current.current=next;setState(next);setStatus('dirty');if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{void save()},800);return next},[save])
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(ready.current&&JSON.stringify(clean(current.current))!==last.current)e.preventDefault()};window.addEventListener('beforeunload',warn);return()=>{window.removeEventListener('beforeunload',warn);if(timer.current)clearTimeout(timer.current)}},[])
 return {data,change,save,load,loading,status,error,current,ready:ready.current}
}
export type StrategyStore=ReturnType<typeof useStrategyRoom>
