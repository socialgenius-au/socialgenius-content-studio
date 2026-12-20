import type {BrandTokens,DocumentFormat,PostPage} from '../postDocument'
import {analysePixels} from './composition'
import {browserBackend} from './browserBackend'
import {createCarouselDocument} from './document'
import {collectImageUrls,drawSlide} from './rasterize'
import {withMediaToken} from '../../api/mediaAccess'

/** Sample the editable artwork below the selected text, using the existing export renderer. */
export async function analyseComposition(page:PostPage,format:DocumentFormat,tokens?:BrandTokens,owner?:string){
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
 return analysePixels(c.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)
}
