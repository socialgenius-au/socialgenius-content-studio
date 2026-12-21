import {transparentLogoPixels} from './logoTransparency'
import {normalizeColor} from './creativeColors'
import {hslHex} from './paletteIntelligence'
import type {KitColors} from './brandKit'
export type LogoVariant='brand'|'white'|'black'|'gold'
const rgb=(hex:string)=>normalizeColor(hex)?.slice(1,7).match(/../g)?.map(v=>parseInt(v,16))??[]
const d=(a:number[],b:number[])=>a.reduce((n,v,i)=>n+(v-b[i])**2,0)
export const paletteFingerprint=(colors:KitColors)=>[colors.primary,colors.secondary,colors.accent].map(c=>normalizeColor(c??'')??'').join('/')
export function logoVariantPixels(input:Uint8ClampedArray,width:number,height:number,colors:KitColors,tolerance=24){
 const inks=[colors.primary,colors.secondary,colors.accent].map(c=>rgb(c??''))
 if(inks.some(c=>c.length!==3))throw Error('Save primary, secondary and accent colours in the Brand Kit first.')
 const clean=transparentLogoPixels(input,width,height,tolerance)
 let l=width,r=-1,t=height,b=-1
 const buckets=new Map<string,{color:number[];count:number}>()
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(clean[i+3]<4)continue;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);if(clean[i+3]>230){const c=Array.from(clean.slice(i,i+3)),key=c.map(v=>Math.round(v/24)).join(',');const old=buckets.get(key);if(old)old.count++;else buckets.set(key,{color:c,count:1})}}
 if(r<l||b<t)throw Error('No logo remains; lower the colour tolerance.')
 // Distinct solid ink clusters; order by perceptual brightness (dark primary, mid secondary, light accent).
 const clusters:number[][]=[]
 for(const {color} of [...buckets.values()].sort((a,b)=>b.count-a.count)){if(clusters.every(c=>d(c,color)>45**2))clusters.push(color);if(clusters.length===3)break}
 if(!clusters.length)clusters.push(inks[0])
 const brightness=(c:number[])=>c[0]*.2126+c[1]*.7152+c[2]*.0722
 clusters.sort((a,b)=>brightness(a)-brightness(b))
 const accent=inks[2],range=Math.max(...accent)-Math.min(...accent),light=(Math.max(...accent)+Math.min(...accent))/510
 // Gold is a separately labelled creative variant, coordinated in tone with the saved accent.
 const gold=rgb(hslHex(44,Math.max(48,range/2.55),Math.max(40,Math.min(68,light*100))))
 const w=r-l+1,h=b-t+1
 const output=Object.fromEntries((['brand','white','black','gold'] as const).map(kind=>[kind,new Uint8ClampedArray(w*h*4)])) as Record<LogoVariant,Uint8ClampedArray>
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const src=((y+t)*width+x+l)*4,dst=(y*w+x)*4,alpha=clean[src+3]
  if(!alpha)continue
  const c=Array.from(clean.slice(src,src+3)),index=clusters.reduce((best,v,i)=>d(c,v)<d(c,clusters[best])?i:best,0)
  const map={brand:inks[index],white:[255,255,255],black:[0,0,0],gold}
  for(const kind of Object.keys(output) as LogoVariant[])output[kind].set([...map[kind],alpha],dst)
 }
 return {width:w,height:h,variants:output,sourceMatte:clean.some((v,i)=>i%4===3&&v!==input[i])}
}

import type {ImageElement,PostDocument,PostElement} from '../postDocument'
import type {KitLogo} from './brandKit'
export function approvedLogoPatch(element:ImageElement,logo:KitLogo):Partial<ImageElement>{
 const c=element.composition
 return {role:'brand_logo',source:{kind:'asset',assetId:logo.asset_id,url:logo.url},frameFill:undefined,fit:'contain',...(c?.container?{composition:{...c,container:{...c.container,fillOpacity:0}}}:{})}
}
export function applyMatchingLogo(doc:PostDocument,source:ImageElement,logo:KitLogo):PostDocument{
 const matches=(e:ImageElement)=>e.id===source.id||(e.source.kind==='asset'&&source.source.kind==='asset'&&((e.source.assetId!=null&&e.source.assetId===source.source.assetId)||e.source.url===source.source.url))
 const walk=(elements:PostElement[]):PostElement[]=>elements.map(e=>e.locked?e:e.type==='group'?{...e,children:walk(e.children)}:e.type==='image'&&matches(e)?{...e,...approvedLogoPatch(e,logo)}:e)
 return {...doc,pages:doc.pages.map(p=>({...p,elements:walk(p.elements)}))}
}
