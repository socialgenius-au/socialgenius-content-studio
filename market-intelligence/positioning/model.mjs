import {fail,normalize} from '../research.mjs';
import {volume} from '../reporting/model.mjs';

export const biryani=['indian non-veg restaurants','rice dishes','biryani'];
export const kinds={
  product:'Product and variety', demand:'Demand evidence', geography:'Geographic evidence',
  seo:'Organic search and SEO', question:'Customer questions and AEO', ai:'AI visibility and GEO',
  competitor:'Competitor intelligence', review:'Customer preference and reputation', rating:'Business or product rating',
  expert:'Recognised experts', influencer:'Trending influencers', heritage:'Heritage brands',
  benchmark:'Visual and product benchmarking', culture:'Emotional and cultural factors',
  local:'Local search and GBP', performance:'Performance measurement',
};
export const stages=[
  ['product','Understand the product'],['varieties','Discover product varieties'],['demand','Measure keyword demand'],
  ['geography','Separate search origins from destination queries'],['question','Collect customer questions'],
  ['competitor','Identify competitors and verify their offers'],['review','Analyse permitted ratings and reviews'],
  ['preferences','Identify recurring customer preferences'],['expert','Research recognised experts'],
  ['influencer','Sample relevant influencer content'],['heritage','Document heritage and established brands'],
  ['benchmark','Benchmark presentation and product quality'],['seo','Research organic visibility and topic clusters'],
  ['aeo','Map customer questions to answer content'],['ai','Sample AI visibility'],
  ['consolidate','Consolidate findings and flag conflicts'],['strategy','Prepare evidence-linked positioning and strategy'],
  ['report','Generate a decision report'],
];
export const stageKinds={product:['product'],varieties:['product'],demand:['demand'],geography:['geography'],
  question:['question'],competitor:['competitor'],review:['review','rating'],preferences:['review','culture'],
  expert:['expert'],influencer:['influencer'],heritage:['heritage'],benchmark:['benchmark'],
  seo:['seo','local'],aeo:['question'],ai:['ai'],consolidate:Object.keys(kinds),strategy:Object.keys(kinds),report:Object.keys(kinds)};
export const policies={
  first_party:'First-party research or owned content',
  client_permission:'Client authorised reuse',
  public_reference:'Public link or staff-derived factual observation',
  licensed:'Licensed source or documented platform permission',
};
const field=(key,label,type='text')=>({key,label,type});
const fields={
  product:[field('variant','Variety or attribute'),field('availability','Confirmed availability')],
  demand:[field('keyword','Keyword'),field('volume','Reported search count or range'),field('period','Measurement period'),field('network','Search network'),field('language','Language')],
  geography:[field('postcode','Postcode'),field('availability','Availability or delivery area')],
  seo:[field('keyword','Keyword'),field('intent','Search intent'),field('cluster','Topic cluster'),field('page','Existing or proposed page','url'),field('position','Observed organic position','number')],
  question:[field('intent','Customer intent'),field('cluster','Topic cluster'),field('frequency','Observed frequency','number'),field('answer','Existing or proposed answer'),field('facts','Client facts to confirm')],
  ai:[field('platform','Platform'),field('prompt','Exact prompt'),field('mode','Search mode or surface'),field('brand','Brand sampled'),field('mentioned','Brand mentioned','boolean'),field('cited','Brand cited','boolean'),field('citations','Citation URLs or references')],
  competitor:[field('business','Business'),field('offer','Observed product or service'),field('price','Observed price and currency'),field('availability','Availability and delivery')],
  review:[field('sample','Pseudonymous sample identifier'),field('level','Review scope (product or provider)'),field('aspects','Aspect and sentiment pairs (e.g. taste:positive, wait time:negative)'),field('sampleLimit','Sample method or limitations')],
  rating:[field('scope','Product or provider'),field('rating','Reported score','number'),field('ratingScale','Scale maximum','number'),field('sampleCount','Reported number of ratings','number')],
  expert:[field('credentials','Credentials and authority evidence'),field('specialty','Specialty'),field('principle','Transferable principle')],
  influencer:[field('platform','Platform'),field('views','Views at capture','number'),field('likes','Likes at capture','number'),field('audience','Observed audience')],
  heritage:[field('region','Regional tradition'),field('history','Documented heritage'),field('principle','Transferable principle')],
  benchmark:[field('aspect','Benchmark aspect'),field('method','Photo, in-person, or client assessment'),field('score','Observed score (1–5)','number'),field('image','Authorised image URL','url'),field('rights','Image rights or ownership')],
  culture:[field('theme','Cultural or emotional theme'),field('basis','What supports this interpretation')],
  local:[field('business','Business'),field('surface','GBP, Maps, or local result'),field('finding','Observed visibility or issue'),
    field('placeId','Confirmed Google Place ID'),field('address','Independently corroborated street address'),
    field('identitySource','Independent address source','url')],
  performance:[field('metric','Metric'),field('value','Observed value','number'),field('unit','Unit'),field('period','Reporting period'),field('baseline','Baseline','number')],
};
export const kindFields=fields;
const tag=(value,max=160)=>typeof value==='string'?value.trim().slice(0,max):'';
const safeURL=value=>{
  try {const url=new URL(value);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return '';return url.href;}catch{return '';}
};
const dateOnly=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const states=['staff observation','research hypothesis','client-confirmed'];
export function evidenceInput(body) {
  if(!Object.hasOwn(kinds,body.kind) || !Object.hasOwn(policies,body.policy)) fail('Choose a valid evidence type and source permission.');
  const {kind,policy}=body;
  const subject=tag(body.subject),source=tag(body.source),reference=tag(body.reference,350),
    rights=tag(body.rights,400),observed=body.observed,expires=body.expires || null;
  if(!subject || !source || !reference || !rights || !dateOnly(observed)) fail('Enter a subject, source, reference, permission basis and observation date.');
  if(expires && (!dateOnly(expires)||expires<observed)) fail('Expiry must follow the observation date.');
  if(policy==='public_reference' && expires===null) fail('Public-source references require an expiry date.');
  const state=states.includes(body.state)?body.state:'staff observation';
  if(state==='client-confirmed' && !['client_permission','first_party'].includes(policy)) fail('Client confirmation requires first-party or client permission.');
  const details={};
  for(const descriptor of fields[kind]) {
    const value=body.details?.[descriptor.key];
    if(value===undefined || value==='')continue;
    if(descriptor.type==='number') {
      if(!/^\d+(?:\.\d+)?$/.test(String(value)) || !Number.isFinite(Number(value))) fail('Enter a non-negative figure for '+descriptor.label+'.');
      details[descriptor.key]=Number(value);
    } else if(descriptor.type==='boolean') {
      if(!['yes','no'].includes(value))fail('Record yes or no for '+descriptor.label+'.');
      details[descriptor.key]=value==='yes';
    } else {
      const text=tag(value,600);
      if(descriptor.type==='url' && !safeURL(text))fail('Enter a valid web URL for '+descriptor.label+'.');
      details[descriptor.key]=text;
    }
  }
  if(kind==='review' && (!details.sample || !/^[a-z\d_-]{1,80}$/i.test(details.sample) || !['product','provider'].includes(details.level) ||
      !details.aspects || !details.sampleLimit)) fail('Use a pseudonymous sample ID, product or provider scope, coded aspects and a sample limitation.');
  if(kind==='review') aspectsOf(details.aspects,true);
  if(kind==='demand' && (!details.keyword || !volume(details.volume) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(details.period || '') || !tag(body.geography))) fail('Demand evidence needs a keyword, origin, valid range or count, and research month.');
  if(kind==='rating' && (!['product','provider'].includes(details.scope) || details.ratingScale<=0 || details.rating>details.ratingScale ||
      !Number.isInteger(details.sampleCount) || details.rating===undefined || details.ratingScale===undefined)) fail('Enter product or provider scope, score, rating scale and rating count.');
  if(kind==='ai' && (!details.platform || !details.prompt || typeof details.mentioned!=='boolean' ||
      typeof details.cited!=='boolean' || !details.mode || !details.brand)) fail('A visibility sample needs platform, exact prompt, surface, brand, and mention/citation outcomes.');
  if(kind==='benchmark' && (!details.aspect || !details.method || (details.score!==undefined && (details.score<1 || details.score>5)))) fail('Enter the observed aspect, assessment method, and a score from 1 to 5 if available.');
  if(details.image && (!details.rights || !['first_party','client_permission','licensed'].includes(policy))) fail('Document permission for the image before adding its URL.');
  if(kind==='performance' && (!details.metric || details.value===undefined || !details.unit || !details.period)) fail('Performance measurements need a metric, value, unit and period.');
  const geoTypes=['Search origin','Query destination','Business location','Product availability','Delivery area','Customer location','Sales location'];
  const geography=tag(body.geography),geoType=tag(body.geoType);
  if(geography&&!geoTypes.includes(geoType)) fail('Specify what the geographic location represents.');
  if(kind==='demand'&&geoType!=='Search origin')fail('Search demand must record the observed search origin.');
  if(kind==='local' && details.placeId) {
    const maps=safeURL(reference);
    const url=maps && new URL(maps);
    if(!/^[A-Za-z0-9_-]{10,300}$/.test(details.placeId) || !url || url.origin!=='https://www.google.com' ||
      !['/maps/search','/maps/search/'].includes(url.pathname) || url.searchParams.get('api')!=='1' ||
      !url.searchParams.get('query') || url.searchParams.get('query_place_id')!==details.placeId ||
      !details.business || !details.address || !details.identitySource || !geography || geoType!=='Business location') {
      fail('Record the business, independent address source, business locality, and a Google Maps Search URL with the matching query_place_id.');
    }
  }
  return {kind,policy,subject,source,reference,rights,observed,expires,state,details,geography,geoType,visibility:body.visibility==='private'?'private':'team'};
}
function aspectsOf(value,strict=false) {
  const groups=new Map();
  for(const item of value.split(',')) {
    const [label,sentiment,...rest]=item.split(':').map(normalize);
    if(!label || label.length>60 || !['positive','negative','neutral','mixed'].includes(sentiment) || rest.length) {
      if(strict) fail('Code each review aspect as name:positive, name:negative, name:neutral or name:mixed.');
      continue;
    }
    groups.set(label,groups.has(label)&&groups.get(label)!==sentiment?'mixed':sentiment);
  }
  return groups;
}
export function reviewSummary(items) {
  return ['product','provider'].map(level=>{
    const samples=new Map(), aspects=Object.create(null);
    for(const row of items.filter(row=>row.kind==='review'&&row.details.level===level)) {
      const id=normalize(row.source)+'|'+normalize(row.details.sample);
      if(!samples.has(id))samples.set(id,aspectsOf(row.details.aspects));
    }
    for(const sample of samples.values()) for(const [aspect,sentiment] of sample) {
      const counts=aspects[aspect] ||= {positive:0,negative:0,neutral:0,mixed:0,mentions:0};
      counts[sentiment]++;counts.mentions++;
    }
    return {level,sampleSize:samples.size,aspects:Object.entries(aspects).map(([aspect,counts])=>({aspect,...counts,
      share:samples.size?Math.round(100*counts.mentions/samples.size):null})).sort((a,b)=>b.mentions-a.mentions)};
  });
}
export function visibilitySummary(items) {
  const byPlatform=new Map();
  for(const row of items.filter(row=>row.kind==='ai')) {
    const key=[row.details.platform,row.details.brand,row.details.mode,row.geography || ''].join(' · ');
    const group=byPlatform.get(key) || {label:key,samples:0,mentions:0,citations:0,prompts:new Set()};
    group.samples++;group.mentions+=Number(row.details.mentioned);group.citations+=Number(row.details.cited);group.prompts.add(row.details.prompt);
    byPlatform.set(key,group);
  }
  return [...byPlatform.values()].map(item=>({...item,prompts:item.prompts.size}));
}
export function demandBands(rows) {
  const groups=new Map(),seen=new Set();
  for(const row of rows) {
    const metric=volume(row.volume);
    if(!metric || !row.keyword || !row.geo || row.geo==='Unspecified' || !row.source || !row.period) continue;
    const key=JSON.stringify([row.period,row.geo,row.source,row.path || []]);
    const termKey=JSON.stringify([key,normalize(row.keyword)]);
    if(seen.has(termKey))continue;
    seen.add(termKey);
    const collection=groups.get(key) || {period:row.period,origin:row.geo,source:row.source,bands:new Map()};
    const bandKey=metric.min+'|'+metric.max;
    const band=collection.bands.get(bandKey)||{...metric,terms:[]};
    band.terms.push({keyword:row.keyword,id:row.id});
    collection.bands.set(bandKey,band);groups.set(key,collection);
  }
  return [...groups.values()].map(item=>{
    const bands=[...item.bands.values()].sort((a,b)=>b.max-a.max || b.min-a.min);
    return {...item,bands,overlap:bands.some((band,i)=>bands.slice(i+1).some(other=>other.max>=band.min&&other.min<=band.max))};
  });
}
const advice={
  question:['Answer the observed question on the product page and brief a short FAQ video','Fact-check the response and track qualified enquiries from the updated page'],
  review:['Validate the coded preference with a fresh sample before changing the offer','Track the same aspect in a comparable post-change sample'],
  competitor:['Validate the competing offer and test a distinct product message','Track enquiry quality for the differentiated offer'],
  benchmark:['Test the observed benchmark feature in a side-by-side product trial','Compare feedback on the same attribute'],
  ai:['Add a fact-checked answer and repeat the same prompt on the same surface','Compare sampled mentions and citations by platform and prompt'],
  seo:['Consolidate related queries into one intent-matched landing page','Compare Search Console impressions and qualified clicks over matching periods'],
  influencer:['Test the observed content format with original creative','Track qualified actions alongside reach rather than treating views as demand'],
  expert:['Translate one evidenced technique into an original product test','Track results on a defined quality or experience criterion'],
  heritage:['Adapt a transferable principle with original presentation and attribution where applicable','Validate customer response without implying affiliation'],
  product:['Verify offer availability and publish consistent product information','Track product enquiries and completed orders separately'],
  geography:['Validate service capability at this location before targeting it','Track enquiries and orders by recorded service area'],
};
export function strategyFor(assessment,items) {
  const opportunities=items.filter(row=>Object.hasOwn(advice,row.kind)).slice(0,12).map(row=>{
    const [action,measure]=advice[row.kind];
    return {evidenceId:String(row.id),type:row.kind,subject:row.subject,action,measure,
      status:row.state==='verified source-backed'?'Evidence-informed test':'Hypothesis requiring verification',
      feasibility:assessment.capability || 'Confirm capacity, budget and service constraints before implementation'};
  });
  const estimate=assessment.prioritisation;
  const priority=estimate&&opportunities.some(item=>item.status==='Evidence-informed test')?{
    value:Math.round(100*(estimate.relevance+estimate.ability+(6-estimate.effort)-3)/12),...estimate,
    note:'Planning score from the entered inputs. Equal weight for commercial relevance, ability to deliver and ease of implementation. Validate before investment.',
  }:null;
  return {opportunities,priority,positioning:opportunities.length?
    'For '+assessment.audience+', test a clear '+assessment.offer+' promise supported by the selected evidence. Confirm the operational proof before publishing.':
    'Collect and verify evidence before selecting a positioning claim.',
    roadmap:[
      {period:'Days 1–30',action:'Confirm the customer, offer, capacity and baseline. Validate the referenced findings.',owner:assessment.owner,metric:'Baseline recorded and evidence gaps closed'},
      {period:'Days 31–60',action:'Run one product, discoverability or content test with an explicit audience.',owner:assessment.owner,metric:'Qualified enquiries, orders and feedback tracked separately'},
      {period:'Days 61–90',action:'Compare results against the baseline and retain changes that meet the goal.',owner:assessment.owner,metric:assessment.goal},
    ],
    briefs:opportunities.map(item=>({topic:item.subject,goal:assessment.goal,audience:assessment.audience,
      primaryFormat:item.type==='question'?'FAQ and short reel':item.type==='benchmark'?'Original comparison carousel':'Product or service landing page',
      variants:[
        {format:'Post',outline:['Lead with the evidenced topic: '+item.subject,'State a fact the client has approved','Invite one measurable next action']},
        {format:'Reel',outline:['Open with the customer need','Demonstrate one verified product or service detail','Show the next step with an accurate call to action']},
        {format:'Carousel',outline:['Define the question or comparison','Explain the evidence in plain language','List the decision criteria','Close with the next step']},
      ],
      evidenceIds:[item.evidenceId],productionNotes:item.action,measurement:item.measure,
      approvalNeeded:'Verify client facts, visual permissions and commercial feasibility before production.'})),
  };
}

