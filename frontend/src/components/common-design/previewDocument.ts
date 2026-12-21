// The editable document (not the saved project or a rendered thumbnail) is the
// source of truth for the artwork. Track slides by ID so reorders and deletions
// cannot silently show a different slide at the old numeric index.
import type {BrandKit} from '../../lib/carousel/brandKit'
import type {PostDocument,PostElement,PostPage} from '../../lib/postDocument'

export type PreviewPosition={pageId?:string;index:number}
export function previewPosition(doc:PostDocument|undefined,index:number,pageId?:string):PreviewPosition{
 const pages=doc?.pages??[]
 const found=pageId?pages.findIndex(p=>p.id===pageId):-1
 const resolved=found>=0?found:Math.max(0,Math.min(pages.length-1,index))
 return {index:resolved,pageId:pages[resolved]?.id}
}

function logoUrl(elements:PostElement[]):string|undefined{
 // Topmost visible brand logo wins; hidden groups/objects do not supply a profile image.
 for(let i=elements.length-1;i>=0;i--){
  const e=elements[i]
  if(!e.visible||e.opacity===0)continue
  if(e.type==='group'){
   const url=logoUrl(e.children)
   if(url)return url
  }else if(e.type==='image'&&e.role==='brand_logo'&&e.source.kind==='asset'&&e.source.url)return e.source.url
 }
 return undefined
}

/** A specifically assigned profile photo is separate from the creative artwork.
 * Otherwise use the live logo, rather than assuming the Brand Kit's first logo
 * (often the original, boxed master) is the one currently in use. */
export function previewProfileUrl(doc:PostDocument|undefined,page:PostPage|undefined,kit:BrandKit|null|undefined):string|undefined{
 const explicit=kit?.kit.assets.find(a=>/profile (picture|photo|image)|avatar/i.test(a.label))?.url
 return explicit||logoUrl(page?.elements??[])||doc?.pages.map(p=>logoUrl(p.elements)).find(Boolean)||kit?.kit.logos[0]?.url
}
