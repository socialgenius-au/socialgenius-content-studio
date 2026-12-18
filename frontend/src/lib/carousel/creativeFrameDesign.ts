import {resolveColor,type BrandTokens,type PostPage,type PostElement,type CreativeFrameOverlay,type ImageElement,type ShapeElement} from '../postDocument'
import {colorFields,harmonyColor,normalizeColor,recolorPage,type ColorMode} from './creativeColors'
import {creativeFramePreset,type CreativeFramePreset} from './creativeFrameCatalog'
type Path=(string|number)[]
export interface FrameTarget {key:string;owner:string|null;name:string;path:Path;frame?:CreativeFrameOverlay;element?:ShapeElement|ImageElement}
export function frameTargets(page:PostPage):FrameTarget[]{
 const out:FrameTarget[]=[{key:'canvas',owner:null,name:'Entire post · canvas frame',path:['creativeFrame'],frame:page.creativeFrame}]
 const walk=(els:PostElement[],path:Path,owner?:string,anc='')=>els.forEach((e,i)=>{
  if(e.locked||!e.visible)return
  const at=[...path,i],top=owner??e.id,name=anc+e.name
  if(e.type==='group')walk(e.children,[...at,'children'],top,name+' / ')
  else if((e.type==='shape'&&e.shape!=='line'&&!e.shape.startsWith('line-arrow'))||(e.type==='image'&&e.source.kind!=='qr'))out.push({key:e.id,owner:top,name:path.length>1?name:name+' · '+(e.type==='image'?'photo':'shape'),path:[...at,'creativeFrame'],frame:e.creativeFrame,element:e})
 })
 walk(page.elements,['elements'])
 return out
}
export const presetCreativeFrame=(p:CreativeFramePreset):CreativeFrameOverlay=>({id:p.id,primary:p.primary,accent:p.accent,opacity:1,thickness:p.thickness,inset:p.inset,gap:p.gap,corner:p.corner})
export function applyCreativeFrame(page:PostPage,key:string,frame:CreativeFrameOverlay|undefined,mode:ColorMode,tokens?:BrandTokens,channel:'primary'|'accent'='primary'):PostPage{
 const target=frameTargets(page).find(t=>t.key===key)
 if(!target||frame&&!creativeFramePreset(frame.id))return page
 const fields=colorFields(page,tokens),path=[...target.path,channel]
 const oldField=fields.find(f=>f.path.length===path.length&&path.every((p,i)=>f.path[i]===p))
 const surface=target.path.slice(0,-1)
 const ownerField=fields.find(f=>target.owner===null?f.path[0]==='background':surface.every((p,i)=>f.path[i]===p)&&['frameFill','fill'].includes(String(f.path[surface.length])))??fields.find(f=>f.owner===target.owner&&!f.path.includes('creativeFrame'))??fields[0]
 const anchor=oldField??ownerField
 const tint=frame&&normalizeColor(resolveColor(frame[channel],tokens))
 const same=target.frame&&frame&&JSON.stringify([target.frame.primary,target.frame.accent])===JSON.stringify([frame.primary,frame.accent])
 const coordinated=mode==='theme'&&anchor&&tint&&!same?recolorPage(page,anchor.key,oldField?tint:harmonyColor(anchor.color,tint),'theme',tokens):page
 const next=structuredClone(coordinated)
 let at=next as unknown as Record<string|number,unknown>
 for(const part of target.path.slice(0,-1))at=at[part] as Record<string|number,unknown>
 const k=target.path[target.path.length-1]
 if(frame)at[k]=structuredClone(frame)
 else delete at[k]
 return next
}
