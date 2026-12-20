import {resolveColor,type BrandTokens,type PostPage,type PostElement,type TextureOverlay} from '../postDocument'
import {colorFields,harmonyColor,normalizeColor,recolorPage,type ColorMode} from './creativeColors'
import {texturePreset,type TexturePreset} from './textureCatalog'
type Path=(string|number)[]
export interface TextureTarget {key:string;owner:string|null;name:string;path:Path;texture?:TextureOverlay}
export function textureTargets(page:PostPage):TextureTarget[]{
 const out:TextureTarget[]=[{key:'background',owner:null,name:'Canvas background',path:['texture'],texture:page.texture}]
 const walk=(els:PostElement[],path:Path,owner?:string,anc='')=>els.forEach((e,i)=>{
  if(!e.visible||e.locked)return
  const at=[...path,i],top=owner??e.id,name=anc+e.name
  if(e.type==='group')walk(e.children,[...at,'children'],top,name+' / ')
  else if(e.type==='image'&&e.composition?.mode==='shape'&&e.composition.container)out.push({key:e.id,owner:top,name:name+' · shape texture',path:[...at,'composition','container','texture'],texture:e.composition.container.texture})
  else if(e.type==='shape'&&e.shape!=='line'&&!e.shape.startsWith('line-arrow'))out.push({key:e.id,owner:top,name:name+' · texture',path:[...at,'texture'],texture:e.texture})
 })
 walk(page.elements,['elements'])
 return out
}
export const presetTexture=(p:TexturePreset):TextureOverlay=>({id:p.id,tint:p.tint,scale:p.scale,intensity:1,opacity:.32,rotation:0,position:{x:0,y:0},blend:'multiply'})
export function applyTexture(page:PostPage,key:string,texture:TextureOverlay|undefined,mode:ColorMode,tokens?:BrandTokens):PostPage{
 const target=textureTargets(page).find(t=>t.key===key)
 if(!target||texture&&!texturePreset(texture.id))return page
 const fields=colorFields(page,tokens)
 const oldTint=fields.find(f=>target.path.every((p,i)=>f.path[i]===p))
 const ownerField=fields.find(f=>f.owner===target.owner&&!f.path.includes('texture'))??fields.find(f=>f.owner===null&&!f.path.includes('texture'))??fields[0]
 const anchor=oldTint??ownerField
 const tint=texture?normalizeColor(resolveColor(texture.tint,tokens))?.slice(0,7):undefined
 // Geometry-only adjustments, and deletion, must not shift the rest of the design.
 const unchangedTint=target.texture&&texture&&resolveColor(target.texture.tint,tokens)===resolveColor(texture.tint,tokens)
 const coordinated=mode==='theme'&&anchor&&tint&&!unchangedTint?recolorPage(page,anchor.key,oldTint?tint:harmonyColor(anchor.color,tint),'theme',tokens):page
 const next=structuredClone(coordinated)
 let at=next as unknown as Record<string|number,unknown>
 for(const part of target.path.slice(0,-1))at=at[part] as Record<string|number,unknown>
 const k=target.path[target.path.length-1]
 if(texture)at[k]=structuredClone(texture)
 else delete at[k]
 return next
}
