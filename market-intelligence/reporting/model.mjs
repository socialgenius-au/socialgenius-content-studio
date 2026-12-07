import {containsPork,isButcherScope} from '../research.mjs';
import { fail, month, normalize } from '../research.mjs';
import { recordPath, scopePath } from '../assignments.mjs';

export const sections = {
  summary:'Executive summary', hierarchy:'Industry structure', demand:'Industry demand',
  products:'Category and product intelligence', varieties:'Product variety intelligence',
  geography:'Geographic intelligence', intent:'Customer search behaviour',
  trends:'Market trends and seasonality', supply:'Competition and market supply',
  matrix:'Market opportunity matrix', opportunities:'Commercial opportunities',
  positioning:'Business positioning', marketing:'Marketing recommendations',
  roadmap:'90-day roadmap', preferences:'Customer preferences and reputation', authority:'Experts, influencers and heritage',
  benchmark:'Product benchmarking', performance:'How to measure progress', gaps:'Research gaps and next steps', appendix:'Evidence and methodology',
};
export const types = {
  industry:'Industry Intelligence Report', category:'Category Intelligence Report',
  product:'Product Intelligence Report', variety:'Product Variety Intelligence Report',
  geography:'Geographic Market Intelligence Report', client:'Client Business Growth Report',
  comparative:'Market Trends and Comparative Report',
};
export const audiences = {internal:'Internal Research and Intelligence',client:'Client Business Report',management:'Management and Strategic Planning'};
export const templates = {
  executive:['summary','products','geography','opportunities','positioning','marketing','roadmap','performance','gaps'],
  comprehensive:Object.keys(sections),
};
export const geoLevels=['country','state','city','suburb'];
export function geographyOf(row) {
  const recorded=Object.fromEntries(geoLevels.map(key=>[key,row[key] || '']));
  // Older rows may only have a source origin. Recognize a country only when explicitly named.
  if (!recorded.country && /^(Australia|New Zealand|India|Pakistan|Nepal|United States|United Kingdom|Canada)$/i.test(row.geo || '')) recorded.country=row.geo;
  return recorded;
}
export const caseId='b172a110-2500-4815-ae10-202612060001';
const sampleMonth=/^\d{4}-(0[1-9]|1[0-2])$/;
export const within=(path,ancestor)=>ancestor.length<=path.length && ancestor.every((part,index)=>part===path[index]);
const unique=values=>[...new Set(values.filter(Boolean))];
const number=value=>typeof value==='string' && /^\d+(?:,\d{3})*(?:\.\d+)?$/.test(value.trim()) ? Number(value.replaceAll(',','')) : null;
const tag=(value,max=160)=>typeof value==='string'?value.trim().slice(0,max):'';
const tags=(items,count)=>Array.isArray(items)?unique(items.slice(0,count).map(value=>tag(value,250))):[];
const parseMagnitude = value=>{
  const suffix=value.at(-1).toLowerCase();
  const multiplier=suffix==='k'?1000:suffix==='m'?1000000:1;
  const numeric=number(multiplier===1?value:value.slice(0,-1));
  return numeric===null?null:numeric*multiplier;
};
export function volume(value) {
  if (typeof value!=='string') return null;
  const parts=value.trim().split(/\s*[-–—]\s*/);
  if (parts.length>2 || (parts.length===1 && !/^\d[\d,]*$/.test(parts[0]))) return null;
  const values=parts.map(parseMagnitude);
  if (values.some(item=>item===null || !Number.isFinite(item))) return null;
  if (parts.length===1) return {min:values[0],max:values[0],exact:true};
  if (values[1]<values[0]) return null;
  return {min:values[0],max:values[1],exact:false};
}
export function forecastFields(row) {
  const f=row.forecast || {};
  return { impressions:number(f['Estimated Impressions']),clicks:number(f['Estimated Clicks']),
    estimatedCost:number(f['Estimated Cost']),cpc:number(f['Estimated Average CPC']),
    currency:f['Account Currency'] || null,forecastPeriod:row.reportedPeriod || row.period || null,
    geographicScope:f.Location || (row.geo!=='Unspecified'?row.geo:null),campaign:f.Campaign || null,
    segmentation:f.Segmentation || null };
}
export function kindOf(row) {
  return row.kind==='commercial'?(row.units!==undefined||row.revenue!==undefined?'sales':'competitor'):row.kind;
}
function monthIndex(value) {
  const [year,month]=value.split('-').map(Number);
  return year*12+month-1;
}
export function withinReportPeriod(config,value) {
  if(config.periodStart)return sampleMonth.test(value||'')&&value>=config.periodStart&&value<=config.period;
  return !config.period||value===config.period;
}
function reportMonths(config) {
  if(!config.periodStart)return [];
  return Array.from({length:monthIndex(config.period)-monthIndex(config.periodStart)+1},(_,offset)=>{
    const index=monthIndex(config.periodStart)+offset;
    return String(Math.floor(index/12)).padStart(4,'0')+'-'+String(index%12+1).padStart(2,'0');
  });
}

export function settings(input={}) {
  if (!input || typeof input!=='object') fail('Invalid report configuration.');
  const type=Object.hasOwn(types,input.type)?input.type:'product';
  const audience=Object.hasOwn(audiences,input.audience)?input.audience:'internal';
  const format=Object.hasOwn(templates,input.format)?input.format:audience==='internal'?'comprehensive':'executive';
  const path=scopePath(input.path || []);
  const period=tag(input.period,40), comparison=tag(input.comparison,40);
  const periodStart=tag(input.periodStart,40);
  if(periodStart&&(!sampleMonth.test(periodStart)||!sampleMonth.test(period)||periodStart>period||
    period>month()||monthIndex(period)-monthIndex(periodStart)>=60||comparison)){
    fail('Select an inclusive range of up to 60 months ending no later than the current month.');
  }
  const selected=Array.isArray(input.sections)?tags(input.sections,32).filter(key=>Object.hasOwn(sections,key)):templates[format];
  if (!selected.length) fail('Select at least one report section.');
  if (comparison && (!period || comparison===period)) fail('Choose a distinct comparison period.');
  const publicMarket=input.publicMarket===true;
  const geography=tag(input.geography,150);
  if(publicMarket&&isButcherScope(path)&&path.slice(2).some(containsPork))fail('Pork is excluded from butcher research.');
  if (publicMarket && (path.length<(input.automatedResearch===true?1:3) || !sampleMonth.test(period) || !/^(Greater Sydney|Western Sydney|South Western Sydney|Northern Sydney|Inner West|Eastern Suburbs|Southern Sydney|Canterbury–Bankstown|Northern Beaches|Sydney CBD|Auburn|Lakemba|Parramatta|Harris Park|Wentworthville|Toongabbie|Lidcombe)$/.test(geography))) {
    fail('Select a library product, a Sydney geography and an observation month.');
  }
  return {type,audience,format,path,period,periodStart,comparison,sections:selected,publicMarket,
    researchDepth:['snapshot','detailed','comprehensive'].includes(input.researchDepth)?input.researchDepth:'detailed',
    automatedResearch:publicMarket && input.automatedResearch===true,
    researchBusiness:publicMarket?tag(input.researchBusiness,100):'',
    researchWebsite:publicMarket?tag(input.researchWebsite,400):'',
    title:tag(input.title) || [path.at(-1),types[type]].filter(Boolean).join(' · '),
    client:tag(input.client),classification:['Confidential','Internal','Client distribution'].includes(input.classification)?input.classification:'Confidential',
    geography,
    places:Object.fromEntries(geoLevels.flatMap(key=>{const value=tag(input.places?.[key],150);return value?[[key,value]]:[];})),
    sources:tags(input.sources,30),keywords:tags(input.keywords,250)};
}
const intentRules=[['Catering',/\bcatering|wedding|party packs?/i],['Wholesale',/\bwholesale|bulk\b/i],
  ['Delivery',/\bdelivery|deliver\b/i],['Takeaway',/\btakeaway|take away|pickup\b/i],
  ['Purchase',/\border|buy|price|deals?\b/i],['Comparison',/\bbest|vs\b|reviews?\b/i],
  ['Informational',/\brecipe|how to|what is|calories\b/i],['Local',/\bnear me|nearby\b/i]];
const intentOf=row=>row.destination && row.destination!=='Unspecified'?'Local':
  intentRules.find(([,pattern])=>pattern.test(row.keyword || ''))?.[0] || 'Product discovery';

export function model(config,data) {
  const {taxonomy,keywords,observations}=data;
  const butcher=config.publicMarket&&isButcherScope(config.path);
  const porkPath=path=>butcher&&path.slice(2).some(containsPork);
  const filter=row=>within(recordPath(row),config.path)
    && !porkPath(recordPath(row)) && !(butcher&&containsPork(row.keyword))
    && (!config.geography || normalize(row.geo || '')===normalize(config.geography))
    && Object.entries(config.places || {}).every(([key,value])=>normalize(geographyOf(row)[key])===normalize(value))
    && (!config.sources.length || config.sources.includes(row.source))
    && (!config.keywords.length || config.keywords.map(normalize).includes(normalize(row.keyword || '')));
  const available=observations.filter(row=>filter(row) && (!config.publicMarket ||
    (['historical','trends'].includes(row.kind) && !row.units && !row.revenue &&
      (!row.country || normalize(row.country)==='australia') &&
      (!row.state || ['nsw','new south wales'].includes(normalize(row.state))))));
  const rows=available.filter(row=>withinReportPeriod(config,row.period) || row.period===config.comparison);
  const historical=rows.filter(row=>row.kind==='historical' && row.keyword && row.geo && row.geo!=='Unspecified' && volume(row.volume));
  const distinct=new Map();
  for (const row of historical) {
    const key=[row.keyword,row.geo,row.period,row.source || ''].map(normalize).join('|');
    if (!distinct.has(key)) distinct.set(key,{...row,metric:volume(row.volume)});
  }
  const demand=[...distinct.values()];
  const primary=demand.filter(row=>withinReportPeriod(config,row.period));
  const locationGroups=new Map();
  for(const row of primary) {
    const key=JSON.stringify([normalize(row.keyword),row.source,row.period]);
    if(!locationGroups.has(key)) locationGroups.set(key,[]);
    locationGroups.get(key).push(row);
  }
  const places=[...locationGroups.values()].filter(group=>new Set(group.map(row=>row.geo)).size>=2)
    .sort((a,b)=>b.length-a.length)[0] || [];
  const coordinates=places.filter(row=>row.latitude!==undefined && row.longitude!==undefined)
    .filter(row=>Math.abs(Number(row.latitude))<=90 && Math.abs(Number(row.longitude))<=180)
    .map(row=>({label:row.geo,lat:Number(row.latitude),lon:Number(row.longitude),volume:row.volume,id:row.id}));
  const ranges=primary.filter(row=>!row.metric.exact);
  const exact=primary.filter(row=>row.metric.exact);
  const periodRows=rows.filter(row=>withinReportPeriod(config,row.period));
  const prototype=periodRows.filter(row=>row.kind==='prototype');
  const expected=unique(keywords.filter(item=>within(item.path,config.path)&&!porkPath(item.path)&&!(butcher&&containsPork(item.key))).map(item=>item.key))
    .filter(key=>!config.keywords.length || config.keywords.map(normalize).includes(key));
  const measured=new Set(primary.map(row=>normalize(row.keyword)));
  const gaps=expected.filter(key=>!measured.has(key));
  const covered=expected.length-gaps.length;
  const stale=primary.filter(row=>sampleMonth.test(row.period) && row.period<month()).length;
  const missing=periodRows.filter(row=>row.kind==='forecast' && (!row.keyword || !forecastFields(row).geographicScope)).length;
  const origins=unique(primary.map(row=>row.geo));
  const destinations=unique(periodRows.filter(row=>row.destination!=='Unspecified').map(row=>row.destination));
  const periods=unique(available.filter(row=>row.kind==='historical').map(row=>row.period)).sort();
  const supplies=periodRows.filter(row=>['commercial','competitor','menu','sales','geographic'].includes(row.kind));
  const intent=new Map();
  for (const row of [...prototype,...primary]) {
    if (row.keyword && !intent.has(normalize(row.keyword))) intent.set(normalize(row.keyword),intentOf(row));
  }
  const intentCounts=Object.entries(Object.fromEntries([...intent.values()].map(key=>[key,0])));
  for (const item of intentCounts) item[1]=[...intent.values()].filter(key=>item[0]===key).length;
  const compare=[];
  if (config.comparison) {
    const previous=new Map(demand.filter(row=>row.period===config.comparison && row.metric.exact)
      .map(row=>[[row.keyword,row.geo,row.source || ''].map(normalize).join('|'),row]));
    for (const row of exact) {
      const baseline=previous.get([row.keyword,row.geo,row.source || ''].map(normalize).join('|'));
      if (baseline) compare.push({keyword:row.keyword,current:row.metric.min,previous:baseline.metric.min,
        change:baseline.metric.min>0?100*(row.metric.min-baseline.metric.min)/baseline.metric.min:null,
        geo:row.geo,source:row.source,currentId:row.id,previousId:baseline.id});
    }
  }
  const descendants=taxonomy.filter(item=>within(item.path,config.path)&&!porkPath(item.path));
  const productPaths=new Map();
  for (const item of taxonomy.filter(item=>item.path.length===3)) {
    const product=item.path[2];
    if (!productPaths.has(product)) productPaths.set(product,[]);
    productPaths.get(product).push(item.path);
  }
  const sharedProducts=unique(descendants.filter(item=>item.path.length===3).map(item=>item.path[2]))
    .filter(product=>new Set(productPaths.get(product).map(path=>path[0])).size>1);
  const matched=exact.flatMap(row=>{
    const path=recordPath(row);
    if (path.length!==3 || normalize(row.keyword)!==path[2]) return [];
    const suppliers=supplies.find(item=>item.kind==='commercial' && item.evidence &&
      item.period===row.period && item.geo===row.geo && number(item.vendors)!==null &&
      recordPath(item).length===3 && within(recordPath(item),path));
    return suppliers?[{label:row.keyword,demand:row.metric.min,sellers:number(suppliers.vendors),
      geo:row.geo,period:row.period,source:row.source,evidence:suppliers.evidence,refs:[row.id,suppliers.id]}]:[];
  });
  const candidateMarkets=new Map();
  for (const point of matched) {
    const key=JSON.stringify([point.geo,point.period,point.source,point.evidence]);
    if(!candidateMarkets.has(key)) candidateMarkets.set(key,[]);
    candidateMarkets.get(key).push(point);
  }
  const points=[...candidateMarkets.values()].find(items=>items.length>=4) || [];
  const median=values=>{
    const sorted=values.sort((a,b)=>a-b);
    return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.ceil((sorted.length-1)/2)])/2;
  };
  const matrix=points.length?{points,x:median(points.map(item=>item.demand)),y:median(points.map(item=>item.sellers))}:null;
  const measuredPaths=new Set(primary.flatMap(row=>recordPath(row).map((_,i)=>JSON.stringify(recordPath(row).slice(0,i+1)))));
  const counts=[1,2,3,4].map(depth=>descendants.filter(item=>item.path.length===depth && measuredPaths.has(JSON.stringify(item.path))).length);
  const recent=periodRows.map(row=>row.recordedAt).filter(Boolean).sort().at(-1) || null;
  const coverage=expected.length?Math.round(100*covered/expected.length):null;
  const label=descendants.find(item=>item.path.length===config.path.length)?.label || config.path.at(-1) || 'Selected market';
  const evidenceIds=ids=>unique(ids.map(row=>String(row.id || '')).filter(Boolean)).slice(0,8);
  const verifiedRefs=evidenceIds(primary), archiveRefs=evidenceIds(prototype);
  const findings=[
    {text:primary.length?primary.length+' comparable-key demand readings after deduplicating keyword, origin, period and source.':'No verified historical keyword search measurements match this selection.', refs:verifiedRefs},
    {text:coverage===null?'No keyword target is recorded for this scope.':covered+' of '+expected.length+' scoped keywords have historical measurements ('+coverage+'% coverage).',refs:verifiedRefs},
    ...(prototype.length?[{text:prototype.length+' prototype observations are retained as unverified research leads.',refs:archiveRefs}]:[]),
    ...(destinations.length?[{text:'Location terms reference '+destinations.join(', ')+'. These references describe destinations, not search origins.',refs:evidenceIds(periodRows.filter(row=>destinations.includes(row.destination)))}]:[]),
    {text:compare.length?compare.length+' exact, matched period comparisons are available.':'No exact matched-period comparison is available for the selected settings.',refs:compare.flatMap(row=>[String(row.previousId),String(row.currentId)]).slice(0,8)},
  ].slice(0,5);
  const candidate=intentCounts.sort((a,b)=>b[1]-a[1])[0]?.[0];
  const opportunity=[
    {text:primary.length?'Validate offer fit using verified terms and a small campaign test. Search demand is a signal, with sales conversion still to be measured.':'Verify demand for '+label+' with a historical Keyword Planner export before prioritising an offer.',refs:verifiedRefs,status:primary.length?'Evidence-informed test':'Research task'},
    {text:candidate?'Test content for '+candidate.toLowerCase()+' intent after checking actual product availability and queries.':'Classify customer intent after collecting keyword evidence.',refs:evidenceIds([...primary,...prototype]),status:'Hypothesis'},
    {text:destinations.length?'Check fulfilment and competitor availability in '+destinations.slice(0,4).join(', ')+'.':'Collect suburb-specific availability and fulfilment evidence.',refs:evidenceIds(periodRows.filter(row=>destinations.includes(row.destination))),status:'Research task'},
  ];
  const summary={label,counts,observations:rows.length,verified:primary.length,exact:exact.length,ranges:ranges.length,
    expected:expected.length,covered,coverage,stale,unverified:prototype.length,forecast:periodRows.filter(row=>row.kind==='forecast').length,
    incompleteForecasts:missing,origins,destinations,periods,recent,keywordCount:measured.size,supplyCount:supplies.length};
  const metrics=primary.slice(0,100).map(row=>({id:row.id,keyword:row.keyword,geo:row.geo,period:row.period,source:row.source,
    volume:row.volume,metric:row.metric,change:row.change,yoy:row.yoy,competition:row.competition,low:row.low,high:row.high}));
  const evidence=rows.slice(0,3000).map(row=>({...row,classification:kindOf(row),...(row.kind==='forecast'?{forecastMetrics:forecastFields(row)}:{})}));
  const comparability='Compare like-for-like research using the same keyword, source, place and period definition. Keyword variants can overlap. Search counts and ranges do not measure revenue, market share or sales.';
  const gapLines=[
    ...(gaps.length?[gaps.length+' scoped keywords still need verified historical measurements. Start with '+gaps.slice(0,8).join(', ')+'.']:[]),
    ...(stale?[stale+' measured readings predate the current Sydney research month.']:[]),
    ...(!supplies.length?['Collect verified provider counts, availability, pricing or sales evidence for the selected market.']:[]),
    ...(!compare.length?['Import at least two like-for-like periods for comparative trend analysis.']:[]),
    ...(!origins.length?['Capture the source geography separately from location words used in queries.']:[]),
    ...(prototype.length?['Verify prototype ranges against the original Keyword Planner export.']:[]),
  ];
  const months=reportMonths(config);
  const monthlyCounts=new Map();
  for(const reading of primary)monthlyCounts.set(reading.period,(monthlyCounts.get(reading.period)||0)+1);
  const monthlyTrendMonths=new Set(periodRows.filter(row=>row.kind==='trends'&&/^\d{1,3}$/.test(row.score)&&Number(row.score)<=100).map(row=>row.period));
  const monthlyCoverage=months.length?{columns:['Month','Historical demand readings','Trends evidence'],
    rows:months.map(value=>[value,monthlyCounts.has(value)?String(monthlyCounts.get(value)):'No matching data',
      monthlyTrendMonths.has(value)?'Available':'No matching data'])}:null;
  const relativeInterest=periodRows.filter(row=>row.kind==='trends' && /^\d{1,3}$/.test(row.score) && Number(row.score)<=100);
  const content={
    summary:{lines:findings.map(item=>item.text),refs:findings.flatMap(item=>item.refs),callout:opportunity.map(item=>item.text)},
    hierarchy:{nodes:descendants.slice(0,160),lines:descendants.slice(0,22).map(item=>'  '.repeat(Math.max(0,item.path.length-config.path.length))+item.label),
      callout:['The database uses a four-level taxonomy. Shared search terms are counted once within the chosen scope.',...sharedProducts.slice(0,8).map(product=>'Shared product name across industries · '+product)]},
    demand:{lines:[comparability,primary.length?'The chart shows individual reported values on a common linear scale.':'Verified demand data is unavailable for this scope.'],chart:metrics.slice(0,config.periodStart?100:16),...(monthlyCoverage?{table:monthlyCoverage}:{})},
    products:{lines:[...metrics.slice(0,18).map(row=>row.keyword+' · '+row.volume+' searches/month · '+row.geo+' · '+row.period+
      (row.competition?' · Ads competition '+row.competition:'')+(row.low||row.high?' · Ads bids '+[row.low,row.high].filter(Boolean).join(' to '):'')).concat(
      metrics.length?[]:['Historical product demand and bids are unverified for this selection.']),
      'Advertising competition measures advertiser activity and is separate from market supply.'],refs:verifiedRefs},
    varieties:{lines:[...descendants.filter(item=>item.path.length===4).slice(0,20).map(item=>item.label),
      'Product and regional style classifications can overlap. No combined variety market share is calculated.',...(!primary.length?['Verify the demand for each priority variety before ranking it.']:[])],refs:verifiedRefs},
    geography:{chart:places.slice(0,14).map(row=>({...row,keyword:row.keyword+' · '+row.geo})),
      coordinates:coordinates.length>1?coordinates:[],
      lines:[origins.length?'Verified search origins · '+origins.join(', '):'Verified geographic demand readings are unavailable.',
      destinations.length?'Query destinations · '+destinations.join(', '):'No explicit destination locations are recorded.',
      'Origin, query destination, business location, availability and sales location are distinct evidence fields.'],refs:evidenceIds(periodRows.filter(row=>row.destination || row.kind==='historical'))},
    intent:{lines:[...intentCounts.map(([key,count])=>key+' · '+count+' distinct terms'), 'Intent is a rule-based interpretation of terms. Advisory hypotheses must be validated with traffic and enquiries.'],
      bars:intentCounts.map(([label,value])=>({label,value})),units:'distinct observed keyword phrases',
      callout:['Discover → Compare → Order: connect product information, local proof and ordering options.'],refs:evidenceIds([...primary,...prototype])},
    trends:{lines:[...relativeInterest.slice(0,config.periodStart?120:24).map(row=>[row.keyword,row.period,row.geo,row.source,row.score+' / 100 relative interest'].join(' · ')),...compare.slice(0,20).map(row=>row.keyword+' · '+row.previous+' → '+row.current+(row.change===null?' · baseline zero':' · '+row.change.toFixed(1)+'%')),
      ...metrics.filter(row=>row.change || row.yoy).slice(0,12).map(row=>row.keyword+' · source-reported 3-month '+(row.change || 'unavailable')+' · YoY '+(row.yoy || 'unavailable')),
      'Forecasts are separate from historical observations. No seasonality is inferred without multi-year comparable readings.'],comparison:compare.slice(0,14),refs:[...evidenceIds(relativeInterest),...compare.flatMap(row=>[row.previousId,row.currentId])]},
    supply:{lines:supplies.length?supplies.slice(0,14).map(row=>[row.geo,row.period,row.vendors?'Recorded sellers '+row.vendors:'',row.units?'Units '+row.units:'',row.revenue?'Revenue AUD '+row.revenue:'',row.evidence || row.source].filter(Boolean).join(' · ')):
      ['No verified market-supply or sales observations are available. Google Ads competition is reported separately.'],refs:evidenceIds(supplies)},
    matrix:{lines:matrix?['Scope · '+points[0].geo+' · '+points[0].period+' · '+points[0].source,
      'Cohort medians · '+matrix.x+' searches/month and '+matrix.y+' verified sellers. Thresholds are relative to this matched sample.',
      'Supply source/sample · '+points[0].evidence,
      ...points.map(item=>item.label+' · '+item.demand+' searches/month · '+item.sellers+' verified sellers')]:
      ['Demand versus competition is unscored. At least four product-level exact demand readings need matched seller counts from the same sample.',
      'Growth opportunity · Competitive market · Niche opportunity · Lower priority'],matrix,refs:points.flatMap(item=>item.refs)},
    opportunities:{lines:opportunity.map(item=>item.status+' · '+item.text),refs:opportunity.flatMap(item=>item.refs)},
    positioning:{lines:[label+' positioning hypothesis: make the product, service area and ordering route explicit.',
      candidate?'Test whether '+candidate.toLowerCase()+' intent communicates a meaningful difference.':'Interview customers and review enquiries to identify genuine buying criteria.',
      'Check competitor menus and actual service capability before claiming differentiation.'],refs:evidenceIds([...primary,...prototype])},
    marketing:{lines:['Google Business Profile and local SEO · Match verified menu and service information to the strongest relevant queries.',
      'Website, GEO and AEO · Answer fulfilment, availability, pricing and ordering questions with explicit facts.',
      'Posts, reels and carousels · Test one evidenced product or intent theme and measure enquiries.',
      'Paid advertising · Use the verified terms in a limited test after validating conversion tracking and budget.',
      'Retention · Compare repeat orders and feedback before expanding campaign themes.'],refs:evidenceIds([...primary,...prototype])},
    roadmap:{lines:['Days 1–30 · Verify '+label+' demand, product availability and priority locations.',
      'Days 31–60 · Publish a product page and test one measurable intent-led campaign.',
      'Days 61–90 · Evaluate enquiries and order conversion before expanding.',
      'Monthly · Refresh comparable keyword evidence and review growth, coverage and risks.']},
    preferences:{lines:['No report-eligible review samples are linked to this scope. Code permitted feedback and record sample limitations before inferring preferences.']},
    authority:{lines:['Document credentials, capture dates, source permissions and transferable practices before using expert, influencer or heritage evidence.']},
    benchmark:{lines:['Use an authorised benchmark reference and a defined assessment method. Visual evidence can support presentation observations; taste requires separate evidence.']},
    performance:{lines:['Record the baseline period, reporting channel, definitions and data source before launching a test.',
      'Review discoverability, enquiries, completed orders and customer feedback as separate measures.']},
    gaps:{lines:gapLines.length?gapLines:['No gaps surfaced by the current scope rules. Review evidence quality before drawing commercial conclusions.']},
    appendix:{lines:[comparability,'Historical readings are deduplicated by keyword, search origin, period and source. The newest saved revision is used.',
      'Coverage denominator is the count of distinct library keywords matching the selected topic and optional keywords. Archived prototypes and forecasts do not count.',
      'Evidence IDs refer to immutable saved observations. See Export supporting data for the evidence snapshot.',
      ...(missing?[missing+' selected forecast rows have an unspecified keyword or geographic scope. Undefined fields remain unavailable.']:[])]},
  };
  if (config.audience==='client') content.summary.callout=opportunity.slice(0,2).map(item=>item.text);
  if (config.audience==='management') content.summary.callout=[gapLines[0] || 'Review scope coverage before allocating investment.',...opportunity.slice(0,2).map(item=>item.text)];
  return {summary,findings,opportunity,evidence,sections:config.sections.map(key=>({key,title:sections[key],...content[key]})),
    gaps,readiness:{
      available:config.sections.filter(key=>!['demand','products','trends','supply','matrix','geography'].includes(key) ||
        (['demand','products'].includes(key)&&primary.length) || (key==='trends'&&compare.length) ||
        (key==='supply'&&supplies.length) || (key==='matrix'&&matrix) || (key==='geography'&&origins.length)),
      requiringEvidence:config.sections.filter(key=>(['demand','products'].includes(key)&&!primary.length) ||
        (key==='trends'&&!compare.length) || (key==='supply'&&!supplies.length) ||
        (key==='matrix'&&!matrix) || (key==='geography'&&!origins.length)),
    },quality:{missing,stale,unverified:prototype.length},scope:{period:config.period,periodStart:config.periodStart,comparison:config.comparison,geography:config.geography,places:config.places,sources:config.sources}};
}
