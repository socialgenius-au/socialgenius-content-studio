import type {Background,ImageElement,PostElement,PostPage} from '../postDocument'

/** An explicitly designated, full-canvas plate from a structured package.
 * Never infer a background from an ordinary full-size photograph. */
export function isImportedBackdrop(e:PostElement):e is ImageElement{
 return e.type==='image'&&e.origin==='imported'&&e.role==='background_graphic'&&
  e.composition?.mode==='independent'&&e.x===0&&e.y===0&&e.width===1&&e.height===1&&e.rotation===0
}

/** Canvas paint replacement must reveal the new colour. Keep the source as a
 * hidden editable layer so the photo can be restored later, including on reopen. */
export function revealCanvasPaint(page:PostPage,background:Background):PostPage{
 if(page.elements.some(e=>isImportedBackdrop(e)&&e.visible&&e.locked))return page
 return {...page,background,elements:page.elements.map(e=>isImportedBackdrop(e)&&e.visible?{...e,visible:false}:e)}
}
