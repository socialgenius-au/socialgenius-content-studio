import {resolveColor,type BrandTokens,type DocumentFormat,type PostPage,type PostDocument} from '../postDocument'
import {analysePixels,compositionQuality,proportionalCompositionAlternatives,recommendAdaptiveContrast,type VisualSamples} from './composition'
import {browserBackend} from './browserBackend'
import {createCarouselDocument} from './document'
import {collectImageUrls,drawSlide} from './rasterize'
import {localCompression,acceptCompression,textNeedsSpace} from './contentCompression'
import {withMediaToken} from '../../api/mediaAccess'

/** Sample the editable artwork below the selected text, using the existing export renderer. */
const cachedAnalysis=new WeakMap<PostPage,Map<string,Promise<VisualSamples>>>()
export function analyseComposition(page:PostPage,format:DocumentFormat,tokens?:BrandTokens,owner?:string):Promise<VisualSamples>{
 const key=JSON.stringify([format,tokens,owner]),entries=cachedAnalysis.get(page)??new Map<string,Promise<VisualSamples>>()
 cachedAnalysis.set(page,entries)
 const old=entries.get(key);if(old)return old
 const result=sampleComposition(page,format,tokens,owner).catch(e=>{entries.delete(key);throw e})
 entries.set(key,result);return result
}
async function sampleComposition(page:PostPage,format:DocumentFormat,tokens?:BrandTokens,owner?:string){
 const canvas=document.createElement('canvas')
 canvas.width=160;canvas.height=Math.max(24,Math.round(160*format.height/format.width))
 const c=canvas.getContext('2d');if(!c)throw Error('Canvas unavailable')
 const index=owner?page.elements.findIndex(e=>e.id===owner):-1
 const under=index>=0?page.elements.slice(0,index):page.elements.filter(e=>e.type!=='text')
 const doc={...createCarouselDocument({layouts:['cover']}),format,pages:[{...page,elements:under}]}
 const loader=browserBackend().loadImage
 const images=new Map(await Promise.all(collectImageUrls(doc,0).map(async url=>[url,await loader(withMediaToken(url))] as const)))
 if([...images.values()].some(v=>!v))throw Error('Photo pixels unavailable')
 await drawSlide(c,doc,0,{width:canvas.width,height:canvas.height,loadImage:loader,images,tokens})
 const result:VisualSamples=analysePixels(c.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)
 const primary=page.background.kind==='image'&&page.background.source.kind==='asset'?page.background.source.url:page.elements.find(e=>e.type==='image'&&e.role!=='brand_logo'&&e.source.kind==='asset')
 const url=typeof primary==='string'?primary:primary?.type==='image'&&primary.source.kind==='asset'?primary.source.url:undefined
 const picture=url?images.get(url):null
 if(picture?.width&&picture?.height)result.imageAspect=picture.width/picture.height
 return result
}

/** Local quality pass for NEW, expressly approved production only. Existing documents
 * are never automatically rearranged. A failed sample retains the original. */
export async function reviewNewComposition(doc:PostDocument,tokens?:BrandTokens):Promise<PostDocument>{
 const {ensureCreativeFonts}=await import('./loadCreativeFonts')
 try{await ensureCreativeFonts(doc.pages,tokens)}catch{return doc}
 const pages=await Promise.all(doc.pages.map(async page=>{
  try{
   const refined={...page,elements:page.elements.map(e=>{if(e.type!=='text'||!textNeedsSpace(e,doc.format,tokens))return e;const shorter=localCompression(e);return shorter?acceptCompression(e,shorter):e})}
   const samples=await analyseComposition(refined,doc.format,tokens)
   const issues=compositionQuality(refined,doc.format,tokens)
   const proposal=issues.length?proportionalCompositionAlternatives(refined,doc.format,samples,tokens)[0]:undefined
   const current=proposal&&compositionQuality(proposal.page,doc.format,tokens).length<issues.length?proposal.page:refined
   // Review actual artwork beneath each editable text after any geometry proposal.
   const elements=await Promise.all(current.elements.map(async el=>{
    if(el.type!=='text'||!el.visible||el.locked||el.composition?.readability||el.role==='brand_logo'||el.role==='decorative')return el
    const local=await analyseComposition(current,doc.format,tokens,el.id)
    const r=recommendAdaptiveContrast(el,doc.format,local,resolveColor(el.style.color,tokens))
    return r?{...el,composition:{mode:'independent' as const,...el.composition,readability:r}}:el
   }))
   return {...current,elements}
  }catch{return page}
 }))
 return {...doc,pages}
}
