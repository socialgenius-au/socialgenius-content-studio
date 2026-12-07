import {overtureAuburn,overtureSource} from './overture.mjs';
import {containsPork,isButcherScope,normalize} from '../research.mjs';
import {readPublicWebsite,websiteURL} from './public-web.mjs';

const centre={
  'Greater Sydney':[-33.87,151.12,8500],'Western Sydney':[-33.819,150.995,6500],
  'South Western Sydney':[-33.92,150.92,6500],'Northern Sydney':[-33.791,151.144,6500],
  'Inner West':[-33.89,151.133,4500],'Eastern Suburbs':[-33.902,151.253,5200],
  'Southern Sydney':[-34.009,151.122,6000],'Canterbury–Bankstown':[-33.925,151.047,6500],
  'Northern Beaches':[-33.747,151.29,6000],'Sydney CBD':[-33.869,151.207,1400,'2000'],
  Auburn:[-33.85,151.031,2200,'2144'],Lakemba:[-33.92,151.075,1600,'2195'],
  Parramatta:[-33.817,151.003,2300,'2150'],'Harris Park':[-33.823,151.008,1300,'2150'],
  Wentworthville:[-33.807,150.974,1500,'2145'],Toongabbie:[-33.787,150.953,2100,'2146'],
  Lidcombe:[-33.864,151.047,2300,'2141'],
};
// Broad metropolitan discovery envelope, including outer Sydney and surrounds.
const greaterSydneyBounds='(-34.42,149.97,-32.98,151.68)';
const categories=[
  [/butcher|halal meat|meat shop/,'shop','butcher'],
  [/biryani|momos|restaurant|dosa|takeaway|cafe|food|catering|hospitality/,'amenity','restaurant|fast_food|cafe'],
  [/beauty|salon|skincare|facial|hairdresser|hair service/,'shop','beauty|hairdresser|cosmetics'],
  [/fitness|personal training|gym/,'leisure','fitness_centre|sports_centre'],
  [/real estate|property management/,'office','estate_agent'],
  [/retail|grocery|supermarket|convenience/,'shop','supermarket|convenience|general'],
  [/dental|dentist/,'amenity','dentist'],
  [/physio|medical|healthcare/,'healthcare','physiotherapist|clinic|doctor'],
];
const searchTerms=value=>normalize(String(value??'')).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,180):'';
const discoveryEndpoints=['https://overpass.private.coffee/api/interpreter','https://maps.vk.com/osm/tools/overpass/api/interpreter'];
const osmLicence='© OpenStreetMap contributors · ODbL';

export function makePlan(config) {
  const target=centre[config.geography];
  if(!target)return null;
  const [lat,lon,radius,postcode]=target;
  const [pattern,tag,values]=categories.find(([candidate])=>candidate.test(config.path.join(' ')))??[];
  const business=searchTerms(config.researchBusiness);
  const topic=searchTerms(config.path.at(-1));
  const cityWide=config.geography==='Greater Sydney';
  const dLat=radius/111200, dLon=dLat/Math.cos(lat*Math.PI/180);
  const box=cityWide?greaterSydneyBounds:'('+[lat-dLat,lon-dLon,lat+dLat,lon+dLon].map(v=>v.toFixed(5)).join(',')+')';
  const namePattern=(business||topic).split(' ').filter(Boolean).join('.*');
  const named=namePattern&&(business||!tag)?'nwr'+box+'["name"~'+JSON.stringify(namePattern)+',i];':'';
  const related=tag?values.split('|').map(value=>'nwr'+box+'["'+tag+'"="'+value+'"]["name"];').join(''):'';
  const limits={snapshot:[15,5,1],detailed:[40,12,2],comprehensive:[60,24,2]};
  const [directoryLimit,candidateLimit,websiteLimit]=limits[config.researchDepth]||limits.detailed;
  return {postcode,radius,cityWide,candidateLimit,websiteLimit,matchedCategory:pattern?.source||null,
    query:'[out:json][timeout:12];('+named+related+');out center qt '+directoryLimit+';'};
}

function inScope(locality,postcode,region,expectedPostcode) {
  if(!expectedPostcode)return false;
  const aliases=region==='Sydney CBD'?['sydney','sydney cbd']:[searchTerms(region)];
  return aliases.includes(searchTerms(locality))&&String(postcode)===expectedPostcode;
}

export function directoryRecords(elements,config,plan) {
  const exact=searchTerms(config.researchBusiness);
  const seen=new Set();
  const names=elements.flatMap(item=>{
    const t=item.tags??{};
    const label=compact(t.name);
    if((isButcherScope(config.path)&&containsPork(label))||!label||!Number.isSafeInteger(item.id)||!['node','way','relation'].includes(item.type) ||
      t.disused||t.abandoned||t.demolished) return [];
    const key=searchTerms(label)+'|'+searchTerms(t['addr:street'])+'|'+String(t['addr:housenumber']??'');
    if(seen.has(key))return [];
    seen.add(key);
    const locality=t['addr:suburb']||t['addr:city'];
    const localityMatch=inScope(locality,t['addr:postcode'],config.geography,plan.postcode);
    if(plan.postcode&&locality&&searchTerms(locality)!==searchTerms(config.geography)&&config.geography!=='Sydney CBD')return [];
    if(plan.postcode&&t['addr:postcode']&&t['addr:postcode']!==plan.postcode)return [];
    const category=compact(t.amenity||t.shop||t.office||t.leisure||t.healthcare);
    return [{label,category,location:[t['addr:housenumber'],t['addr:street'],locality,t['addr:postcode']].map(compact).filter(Boolean).join(' '),
      website:websiteURL(t.website||t['contact:website'])?.href||null,
      exact:!!exact&&searchTerms(label)===exact,localityMatch,
      source:'OpenStreetMap',source_ref:'https://www.openstreetmap.org/'+item.type+'/'+item.id,
      limitation:osmLicence+' · directory candidate; listing accuracy, current trading and product fit unconfirmed'+(category==='butcher'?' · halal status requires separate evidence':'')}];
  });
  return names.sort((a,b)=>Number(b.exact)-Number(a.exact)||Number(b.localityMatch)-Number(a.localityMatch)).slice(0,plan.candidateLimit);
}

export function websiteRecords(page,config,plan,labelHint='') {
  const target=searchTerms(labelHint||config.researchBusiness);
  const organisations=page.items.filter(item=>{
    const address=item.address;
    return compact(item.name)&&address&&typeof address==='object'&&
      (!target||searchTerms(item.name)===target)&&
      inScope(address.addressLocality,address.postalCode,config.geography,plan.postcode)&&
      (!address.addressCountry||['au','australia'].includes(searchTerms(address.addressCountry)))&&
      (!address.addressRegion||['nsw','new south wales'].includes(searchTerms(address.addressRegion)));
  });
  const unique=new Map(organisations.map(item=>[searchTerms(item.name)+'|'+searchTerms(item.address.streetAddress),item]));
  if(unique.size===0&&target&&plan.postcode&&page.visible) {
    const businessHeading=[page.title,...page.headings].some(title=>(' '+searchTerms(title)+' ').includes(' '+target+' '));
    const locality=searchTerms(config.geography);
    const address=new RegExp('(?:^| )'+locality+' (?:nsw |new south wales )?'+plan.postcode+'(?: |$)');
    if(businessHeading&&address.test(searchTerms(page.visible))) {
      const street=new RegExp('\\b(\\d+[A-Za-z]?(?:[–-]\\d+)?\\s+(?:[A-Za-z]+\\s+){1,5}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Parade|Pde))[, ]+'+
        config.geography+'[, ]+(?:(?:NSW|New South Wales)[, ]+)?'+plan.postcode+'\\b','i').exec(page.visible);
      return [{kind:'identity',subject:compact(labelHint||config.researchBusiness),source:'Publisher website · title and address text',
        source_ref:page.url,observation:street?'Publisher-listed address · '+street[0]:'Matching trading name and locality text · '+config.geography+' NSW '+plan.postcode,
        limitation:'Publisher address evidence. Independent ownership, current trading and Google Place ID require corroboration.'}];
    }
  }
  if(unique.size!==1)return [];
  const [item]=unique.values();
  const name=compact(item.name);
  const derived=[{kind:'identity',subject:name,source:'Publisher website · structured data',source_ref:page.url,
    observation:[item.address.streetAddress,item.address.addressLocality,item.address.postalCode].map(compact).filter(Boolean).join(', '),
    limitation:'Publisher-declared locality and identity. Google Place ID unconfirmed.'}];
  const rating=item.aggregateRating;
  const score=Number(rating?.ratingValue), count=Number(rating?.ratingCount??rating?.reviewCount);
  if(rating && Number.isFinite(score)&&score>=1&&score<=5&&Number(rating.bestRating??5)===5&&Number.isSafeInteger(count)&&count>0) {
    derived.push({kind:'rating',subject:name,source:'Publisher website · structured data',source_ref:page.url,
      observation:score+'/5 across '+count+' publisher-reported ratings',
      limitation:'Publisher-declared aggregate · provider and underlying sample unverified · no individual reviews analysed.'});
  }
  const butcher=isButcherScope(config.path);
  const topic=butcher?(config.path[3]||config.path[2]||''):config.path.at(-1);
  const topicWords=searchTerms(topic).split(' ').filter(Boolean);
  if(butcher&&config.path[3]){
    const parent=searchTerms(config.path[2]);
    if(!searchTerms(topic).includes(parent))topicWords.push(...parent.split(' '));
  }
  const names=new Set();
  for(const product of page.items) {
    const types=[product['@type']].flat();
    const title=compact(product.name);
    if(!types.some(type=>['Product','Service','MenuItem'].includes(type))||!title||
      (butcher?(containsPork(title)||!topicWords.every(word=>(' '+searchTerms(title)+' ').includes(' '+word+' '))):!searchTerms(title).includes(searchTerms(topic)))||names.has(searchTerms(title)))continue;
    names.add(searchTerms(title));
    const offers=[product.offers].flat().filter(Boolean);
    const prices=offers.flatMap(offer=>{
      const currency=compact(offer.priceCurrency);
      const price=String(offer.price??'');
      if(currency!=='AUD'||!/^\d{1,7}(?:\.\d{1,2})?$/.test(price))return [];
      return ['A$'+price+(String(offer.availability||'').endsWith('/InStock')?' · marked in stock':'')];
    });
    derived.push({kind:'offer',subject:name,source:'Publisher website · structured data',source_ref:page.url,
      observation:[title,...prices.slice(0,3)].join(' · '),limitation:'Publisher-declared offer. Check product scope and current price with the business.'});
    if(derived.length>=6)break;
  }
  return derived;
}

export async function osm(plan,endpoint,trace) {
  const url=new URL(endpoint);
  url.searchParams.set('data',plan.query);
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Accept:'application/json','User-Agent':'SocialGeniusResearch/1.0 (+https://market-intelligence-acceptance.up.railway.app/)'}});
  trace.httpStatus=response.status;
  if(!response.ok){await response.body?.cancel();throw Error('Overpass HTTP '+response.status);}
  let size=0;
  const chunks=[];
  for await(const part of response.body) {
    size+=part.length;
    if(size>300_000)throw Error('Overpass response exceeded byte limit.');
    chunks.push(Buffer.from(part));
  }
  const raw=Buffer.concat(chunks).toString();
  let data;
  try {data=JSON.parse(raw);} catch {
    const reason=raw.match(/(?:parse error|query timed out|runtime error|rate limit)/i)?.[0];
    throw Error('Overpass returned a non-JSON response'+(reason?' ('+reason.toLowerCase()+')':''));
  }
  if (!Array.isArray(data.elements)||data.remark) throw Error('Overpass returned an incomplete query response.');
  trace.rawCount=data.elements.length;
  return data.elements;
}

export async function collectResearch(config) {
  const plan=makePlan(config);
  if(!plan)return {records:[],issues:['The selected geography has no discovery coordinates.'],queries:[],providerTrace:[]};
  let candidates=[];
  const issues=[], providerTrace=[];
  for(const endpoint of discoveryEndpoints){
    const trace={provider:'Overpass',method:'GET',endpoint,query:plan.query,httpStatus:null,rawCount:0};
    providerTrace.push(trace);
    try {
      const raw=await osm(plan,endpoint,trace);
      candidates=directoryRecords(raw,config,plan);
      const selected=new Set(candidates.map(row=>row.source_ref));
      trace.rawSample=raw.slice(0,15).map(item=>({type:item.type,id:item.id,name:compact(item.tags?.name),
        street:compact(item.tags?.['addr:street']),number:compact(item.tags?.['addr:housenumber']),
        locality:compact(item.tags?.['addr:suburb']||item.tags?.['addr:city']),postcode:compact(item.tags?.['addr:postcode'])}));
      trace.accepted=candidates.length;
      trace.rejected=raw.filter(item=>!selected.has('https://www.openstreetmap.org/'+item.type+'/'+item.id)).map(item=>{
        const t=item.tags||{};
        const reason=!compact(t.name)?'Missing business name':t.disused||t.abandoned||t.demolished?'Inactive listing':
          ((plan.postcode&&t['addr:postcode']&&t['addr:postcode']!==plan.postcode)||
           (plan.postcode&&(t['addr:suburb']||t['addr:city'])&&searchTerms(t['addr:suburb']||t['addr:city'])!==searchTerms(config.geography)&&config.geography!=='Sydney CBD'))?
          'Address is outside selected locality':'Duplicate, excluded product, invalid identifier or sample limit';
        return {id:item.id,name:compact(t.name),reason};
      }).slice(0,20);
      if(candidates.length)break;
      issues.push(new URL(endpoint).hostname+': no eligible directory candidates; trying alternate source.');
    } catch(error) {
      trace.error=error.message==='fetch failed'?(error.cause?.code||'network request failed'):error.message;
      issues.push(new URL(endpoint).hostname+': '+trace.error);
    }
  }
  const site=websiteURL(config.researchWebsite)?.href;
  const websites=[...(site?[{website:site,label:config.researchBusiness}]:[]),
    ...candidates.filter(row=>row.website)];
  const approvedSites=[...new Map(websites.map(row=>[row.website,row])).values()].slice(0,plan.websiteLimit);
  const results=await Promise.allSettled(approvedSites.map(async row=>
    {const page=await readPublicWebsite(row.website);
      return {items:page.items.length,records:websiteRecords(page,config,plan,row.label)};
    }));
  const records=candidates.map(row=>({kind:'candidate',subject:row.label,source:row.source,source_ref:row.source_ref,
    observation:[row.category,row.location,row.exact?'exact name candidate':'directory candidate'].filter(Boolean).join(' · '),limitation:row.limitation}));
  for(const [i,result] of results.entries()){
    const trace={provider:'Publisher website',method:'GET',endpoint:approvedSites[i].website,httpStatus:result.status==='fulfilled'?200:null,
      rawCount:result.status==='fulfilled'?result.value.items:0,
      accepted:result.status==='fulfilled'?result.value.records.length:0,
      error:result.status==='rejected'?result.reason.message:undefined};
    providerTrace.push(trace);
    if(result.status==='fulfilled'&&result.value.records.length)records.push(...result.value.records);
    else issues.push(new URL(approvedSites[i].website).hostname+': '+(result.status==='rejected'?result.reason.message:
      'No unambiguous, geographically matching business markup.'));
  }
  if(process.env.SGMI_OVERTURE_INSPECTION==='1'&&config.geography==='Auburn'&&isButcherScope(config.path)&&!config.researchBusiness){
    const trace={provider:'Overture Maps inspection tiles',method:'HTTP range GET',endpoint:overtureSource,httpStatus:null,rawCount:0};
    providerTrace.push(trace);
    try{
      const rows=await overtureAuburn(trace);
      trace.httpStatus=206;
      trace.rawSample=rows.slice(0,15).map(({subject,street,locality,postcode,verification,source_id,category})=>({subject,street,locality,postcode,verification,source_id,category}));
      trace.accepted=rows.filter(row=>row.verification==='source_address_and_category').length;
      trace.unverified=rows.length-trace.accepted;
      const key=value=>searchTerms(value).replace(/\bhalal\b|\bmeats?\b|\bbutchery\b|\bbutchers?\b/g,'').replace(/\s+/g,' ').trim();
      const merged=new Map();
      for(const row of [...rows.filter(row=>row.verification==='source_address_and_category'),...records,...rows]){
        const identity=key(row.subject)||searchTerms(row.subject);
        const previous=merged.get(identity);
        if(!previous)merged.set(identity,row);
        else if(previous.source_ref!==row.source_ref||previous.source_id!==row.source_id){
          previous.additionalSources=[...(previous.additionalSources||[]),{source:row.source,ref:row.source_ref,id:row.source_id||null}];
        }
      }
      records.splice(0,records.length,...[...merged.values()].slice(0,plan.candidateLimit));
    }catch(error){
      trace.error=error.message;
      issues.push('Overture Maps · '+error.message);
    }
  }
  return {records,issues,providerTrace,queries:[
    plan.cityWide?'OpenStreetMap Overpass · capped sample across the Greater Sydney metropolitan discovery envelope. It includes surrounds and is not an official boundary or a complete census.':'OpenStreetMap Overpass · bounded locality query for business names and category tags',
    ...approvedSites.map(row=>'Publisher structured data · '+new URL(row.website).hostname),
  ]};
}
