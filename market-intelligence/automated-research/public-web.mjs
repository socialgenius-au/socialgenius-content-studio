import {lookup} from 'node:dns/promises';
import {get} from 'node:https';
import {BlockList,isIP} from 'node:net';

const agent='SocialGeniusResearch/1.0 (+https://market-intelligence-acceptance.up.railway.app/)';
const blocked=new BlockList();
for (const [address,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) blocked.addSubnet(address,bits,'ipv4');

export function websiteURL(value) {
  try {
    const url=new URL(value);
    if (url.protocol==='https:' && !url.username && !url.password && !url.port && url.hostname.includes('.') &&
      !isIP(url.hostname) && !url.hostname.endsWith('.') && !/\.(local|internal|localhost|test|invalid)$/.test(url.hostname)) {
      url.hash='';
      url.search='';
      return url;
    }
  } catch { /* invalid URL */ }
  return null;
}

async function getPage(url,signal,maxBytes) {
  const {address}=await new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    if(signal.aborted)return abort();
    signal.addEventListener('abort',abort,{once:true});
    lookup(url.hostname,{family:4}).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
  if (blocked.check(address,'ipv4')) throw Error('Non-public website address');
  return new Promise((resolve,reject)=>{
    const request=get(url,{agent:false,signal,lookup:(_host,options,callback)=>{
      if(options.all) callback(null,[{address,family:4}]);
      else callback(null,address,4);
    },headers:{'User-Agent':agent,Accept:'text/html,text/plain;q=0.9'}},response=>{
      const chunks=[];
      let size=0;
      response.on('error',reject);
      response.on('data',chunk=>{
        size+=chunk.length;
        if(size>maxBytes) response.destroy(Error('Website response exceeded byte limit'));
        else chunks.push(chunk);
      });
      response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,text:Buffer.concat(chunks).toString()}));
    });
    request.on('error',reject);
  });
}

function robotsAllows(text,path) {
  let group, hasRules=false;
  const groups=[];
  for (const line of text.split(/\r?\n/)) {
    const field=/^\s*(user-agent|disallow|allow)\s*:\s*([^#]*)/i.exec(line);
    if (!field) continue;
    const [,kind,raw]=field;
    const value=raw.trim();
    if(kind.toLowerCase()==='user-agent') {
      if(!group||hasRules) {group={agents:[],rules:[]};groups.push(group);hasRules=false;}
      group.agents.push(value.toLowerCase());
    } else if(group) {
      hasRules=true;
      if(value) group.rules.push({allow:kind.toLowerCase()==='allow',value});
    }
  }
  const specific=groups.filter(group=>group.agents.some(name=>name!=='*' && name && 'socialgeniusresearch'.includes(name)));
  const groupsToUse=specific.length?specific:groups.filter(group=>group.agents.includes('*'));
  const rules=groupsToUse.flatMap(group=>group.rules).filter(rule=>{
    const value=rule.value.endsWith('$')?rule.value.slice(0,-1):rule.value;
    const pattern=value.split('*').map(part=>part.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&')).join('.*');
    return new RegExp('^'+pattern+(rule.value.endsWith('$')?'$':'')).test(path);
  }).sort((a,b)=>b.value.length-a.value.length||Number(b.allow)-Number(a.allow));
  return !rules.length||rules[0].allow;
}

export async function readPublicWebsite(input) {
  let url=websiteURL(input);
  const signal=AbortSignal.timeout(6500);
  for(let hop=0;hop<=2 && url;hop++){
    const robots=await getPage(new URL('/robots.txt',url),signal,96_000);
    if(robots.status!==404 && (robots.status!==200 || !robotsAllows(robots.text,url.pathname))) {
      throw Error('robots.txt disallows this path or could not be verified (HTTP '+robots.status+')');
    }
    const page=await getPage(url,signal,2_500_000);
    if([301,302,303,307,308].includes(page.status) && page.headers.location) {
      url=websiteURL(new URL(page.headers.location,url).href);
      continue;
    }
    if(page.status!==200||!/^text\/html\b/i.test(page.headers['content-type']||'')) throw Error('Website did not provide public HTML (HTTP '+page.status+')');
    if(/(?:noindex|noarchive|nosnippet|noai|noimageai)/i.test(page.headers['x-robots-tag']||'') ||
      /<meta\b[^>]*(?:robots|socialgeniusresearch)[^>]*(?:noindex|noarchive|nosnippet|noai)|<meta\b[^>]*(?:noindex|noarchive|nosnippet|noai)[^>]*(?:robots|socialgeniusresearch)/i.test(page.text)) {
      throw Error('Website published a restrictive robots directive');
    }
    return {url:url.href,items:structuredData(page.text),...basicPublisherDetails(page.text)};
  }
  throw Error('Website redirect could not be validated');
}

export function structuredData(html) {
  const items=[];
  const seen=new Set();
  function visit(value,depth=0) {
    if(!value || typeof value!=='object' || depth>9 || seen.size>=350)return;
    seen.add(value);
    if(value['@type'])items.push(value);
    for(const child of Object.values(value))visit(child,depth+1);
  }
  for(const script of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){
    try {visit(JSON.parse(script[1]));} catch { /* malformed publisher markup */ }
  }
  return items;
}

function basicPublisherDetails(html) {
  const clean=text=>text.replace(/<[^>]*>/g,' ').replace(/&amp;/gi,'&').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
  const title=clean(html.match(/<title\b[^>]*>([^<]{1,500})<\/title>/i)?.[1]||'');
  const headings=[...html.matchAll(/<h1\b[^>]*>([\s\S]{1,350}?)<\/h1>/gi)].slice(0,4).map(match=>clean(match[1]));
  const visible=clean(html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' '));
  return {title,headings,visible};
}
