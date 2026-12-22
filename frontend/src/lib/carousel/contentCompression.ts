import type {TextElement,DocumentFormat,BrandTokens} from '../postDocument'
import {compositionTextHeight} from './composition'
import {elementBox} from './geometry'
const protectedText=(e:TextElement)=>e.locked||!e.visible||e.dynamic||/legal|disclaimer|copyright|terms|warning|mandatory|citation|source note/i.test(e.name)
export function textNeedsSpace(e:TextElement,format:DocumentFormat,tokens?:BrandTokens):boolean{
 if(protectedText(e))return false
 const b=elementBox(e,format)
 return compositionTextHeight(e,b.w,format,tokens)>b.h+.01||e.content.trim().split(/\s+/).length>38
}
const numbers=(s:string)=>[...s.matchAll(/\d+(?:[.,]\d+)*(?:\s*%|\s*[a-zA-Z]{1,3}\b)?/g)].map(x=>x[0]).sort().join('|')
/** Conservative local editing only; never truncate text to fit or invent factual claims. */
export function localCompression(e:TextElement):string|null{
 if(protectedText(e))return null
 const original=e.content
 let text=original.replace(/[ \t]+/g,' ').trim()
 const phrases:[RegExp,string][]=[
 [/\bin order to\b/gi,'to'],[/\bdue to the fact that\b/gi,'because'],[/\bat this point in time\b/gi,'now'],[/\bin the event that\b/gi,'if'],[/\bwith the exception of\b/gi,'except'],[/\bfor the purpose of\b/gi,'for'],[/\bin spite of the fact that\b/gi,'although'],[/\bprior to\b/gi,'before'],[/\bsubsequent to\b/gi,'after']
 ]
 for(const [pattern,replacement] of phrases)text=text.replace(pattern,m=>/^[A-Z]/.test(m)?replacement[0].toUpperCase()+replacement.slice(1):replacement)
 return text.length<original.length&&numbers(text)===numbers(original)?text:null
}
export function compressionPrompt(e:TextElement,format:DocumentFormat):string{
 const target=Math.max(8,Math.floor(e.content.trim().split(/\s+/).length*.72))
 return 'Propose a concise, natural rewrite for a '+format.ratio+' social creative. Aim for about '+target+' words; retain all facts, names, numbers, qualifications, caveats and commercial meaning; do not invent claims. Return ONLY JSON {"text":"...","requiresVerification":false}. Set requiresVerification true if any factual or meaning uncertainty. Source text: '+JSON.stringify(e.content)
}
export function parseCompression(e:TextElement,raw:string):string{
 if(protectedText(e))throw Error('This wording is protected.')
 const parsed=JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))
 const next=typeof parsed?.text==='string'?parsed.text.trim():''
 if(parsed?.requiresVerification!==false||!next||next.length>=e.content.length||numbers(next)!==numbers(e.content))throw Error('No safe shorter proposal. Preserve the original and allocate more space.')
 return next
}
export function acceptCompression(e:TextElement,text:string):TextElement{
 if(protectedText(e)||!text.trim()||numbers(text)!==numbers(e.content))return e
 return {...e,originalContent:e.originalContent??e.content,content:text}
}
export function restoreCompression(e:TextElement):TextElement{
 if(protectedText(e)||e.originalContent===undefined)return e
 const {originalContent,...rest}=e
 return {...rest,content:originalContent}
}
