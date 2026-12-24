import type {DocumentFormat,PostDocument} from '../../lib/postDocument'
import {findPlatform} from '../../lib/platformFormats'
import {fitPlatformDocument} from '../post-creator-v2/platformPreview'
import {reelTokens} from './reelScenes'
import type {ReelMetadata} from './reelMaster'
export type ReelPreviewTarget={platformKey:string;formatKey?:string;width:number;height:number;safe:{top:number;right:number;bottom:number;left:number}}
/** Only known Reel-compatible platform formats, preserving source docs and timing. */
export function reelAdaptationFormat(target:ReelPreviewTarget):DocumentFormat {
 const key=target.platformKey==='google-business'?'google_business':target.platformKey
 const registry=findPlatform(key)
 const format=registry?.placements.find(p=>p.key===target.formatKey&&p.width===target.width&&p.height===target.height)
  ??registry?.placements.find(p=>p.mediaTypes.includes('video')&&p.width===target.width&&p.height===target.height)
 return {platformKey:key,formatKey:format?.key??'custom',width:target.width,height:target.height,ratio:format?.ratio??(target.width===target.height?'1:1':target.width>target.height?'16:9':'9:16')}
}
export function adaptReelGraphics(master:PostDocument,target:ReelPreviewTarget,meta:ReelMetadata){
 if(!Number.isInteger(target.width)||!Number.isInteger(target.height)||target.width<320||target.height<320||target.width>4096||target.height>4096)throw new Error('Unsupported temporary preview dimensions.')
 const source=structuredClone(master)
 const {top,right,bottom,left}=target.safe
 if(![top,right,bottom,left].every(n=>Number.isFinite(n)&&n>=0&&n<=45)||top+bottom>=90||left+right>=90)throw new Error('Invalid temporary preview safe area.')
 const adapted=fitPlatformDocument(source,reelAdaptationFormat(target),reelTokens(meta),{top:top/100,right:right/100,bottom:bottom/100,left:left/100})
 // A transparent native overlay must never be replaced by the still-post fitter's
 // blurred hero-image fill, because that fill would obscure independently timed footage.
 return {...adapted,pages:adapted.pages.map((p,i)=>source.pages[i].background.kind==='solid'&&source.pages[i].background.color==='#00000000'?{...p,background:source.pages[i].background}:p)}
}
