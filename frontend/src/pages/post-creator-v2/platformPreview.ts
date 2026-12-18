import type { PostDocument } from '../../lib/postDocument'
import { allFormatOptions, customFormat, resizeDocument } from '../../lib/carousel/formats'

/**
 * A platform preview is a proportional fit of the authored composition, not a
 * new layout. Resizing text independently from its background, image or
 * decorations changes the design (and can detach CTA labels from buttons).
 * Safe-area guides are advisory; the expanded preview remains editable.
 */
export function adaptPreview(doc:PostDocument,platform:string):PostDocument {
  const target=platform==='TikTok'?'9:16':platform==='Instagram'?'4:5':platform==='X'?'16:9':'1:1'
  const option=allFormatOptions().find(o=>o.platformLabel.toLowerCase()===platform.toLowerCase()&&o.ratio===target)
  const dims=platform==='TikTok'?[1080,1920]:platform==='Instagram'?[1080,1350]:platform==='X'?[1600,900]:[1080,1080]
  const format=option?{platformKey:option.platformKey,formatKey:option.formatKey,width:option.width,height:option.height,ratio:option.ratio}:customFormat(dims[0],dims[1])

  // Same aspect: preserve the original layout and every style exactly.
  if(doc.format.width*format.height===doc.format.height*format.width) return {...doc,format}
  const fitted=resizeDocument(doc,format,'fit')

  // When a full-bleed photograph needs padding, extend that photograph behind
  // the fitted original. Do not change its crop, text styles or layer order.
  return {...fitted,pages:fitted.pages.map(page=>{
    const master=doc.pages.find(p=>p.id===page.id)
    const hero=master?.elements.find(e=>e.type==='image'&&e.visible&&e.width>=.95&&typeof e.height==='number'&&e.height>=.95)
    return hero?.type==='image'?{
      ...page,background:{kind:'image',source:hero.source,fit:'cover',focal:hero.focal,adjust:{...hero.adjust,blur:.035,brightness:48},overlay:{color:'#17110C',opacity:.48}},
    }:page
  })}
}
