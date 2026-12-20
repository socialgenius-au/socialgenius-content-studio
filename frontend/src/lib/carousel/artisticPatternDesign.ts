import {resolveColor,type BrandTokens,type PostPage,type PostElement,type ArtisticPatternOverlay} from '../postDocument'
import {colorFields,harmonyColor,normalizeColor,recolorPage,type ColorMode} from './creativeColors'
import {artisticPatternPreset,type ArtisticPatternPreset} from './artisticPatternCatalog'
type Path=(string|number)[]
export interface PatternTarget {key:string;owner:string|null;name:string;path:Path;pattern?:ArtisticPatternOverlay}
export function artisticPatternTargets(page:PostPage):PatternTarget[]{
 const out:PatternTarget[]=[{key:'background',owner:null,name:'Canvas background',path:['artisticPattern'],pattern:page.artisticPattern}]
 const walk=(els:PostElement[],path:Path,owner?:string,anc='')=>els.forEach((e,i)=>{
  if(!e.visible||e.locked)return
  const at=[...path,i],top=owner??e.id,name=anc+e.name
  if(e.type==='group')walk(e.children,[...at,'children'],top,name+' / ')
  else if(e.type==='image'&&e.composition?.mode==='shape'&&e.composition.container)out.push({key:e.id,owner:top,name:name+' · shape pattern',path:[...at,'composition','container','artisticPattern'],pattern:e.composition.container.artisticPattern})
  else if(e.type==='shape'&&e.shape!=='line'&&!e.shape.startsWith('line-arrow'))out.push({key:e.id,owner:top,name,path:[...at,'artisticPattern'],pattern:e.artisticPattern})
 })
 walk(page.elements,['elements'])
 return out
}
export const presetArtisticPattern=(p:ArtisticPatternPreset):ArtisticPatternOverlay=>({id:p.id,colors:[...p.colors],opacity:.25,scale:p.scale,spacing:0,rotation:0,position:{x:0,y:0},strokeWidth:p.strokeWidth})
export function applyArtisticPattern(page:PostPage,key:string,pattern:ArtisticPatternOverlay|undefined,mode:ColorMode,tokens?:BrandTokens,channel:number|'ground'=0):PostPage{
 const target=artisticPatternTargets(page).find(t=>t.key===key)
 const preset=pattern&&artisticPatternPreset(pattern.id)
 if(!target||pattern&&(!preset||pattern.colors.length!==preset.paths.length))return page
 const fields=colorFields(page,tokens)
 const path=channel==='ground'?[...target.path,'ground']:[...target.path,'colors',channel]
 const oldField=fields.find(f=>f.path.length===path.length&&path.every((p,i)=>f.path[i]===p))
 const surface=target.path.slice(0,-1)
 const ownerField=fields.find(f=>target.owner===null?f.path[0]==='background':surface.every((p,i)=>f.path[i]===p)&&f.path[surface.length]==='fill')??fields.find(f=>f.owner===target.owner&&!f.path.includes('artisticPattern'))??fields[0]
 const anchor=oldField??ownerField
 const chosen=(pattern&&(channel==='ground'?pattern.ground:pattern.colors[channel]))??pattern?.colors[0]
 const tint=chosen&&normalizeColor(resolveColor(chosen,tokens))
 const same=target.pattern&&pattern&&target.pattern.id===pattern.id&&JSON.stringify(target.pattern.colors)===JSON.stringify(pattern.colors)&&JSON.stringify(target.pattern.ground)===JSON.stringify(pattern.ground)
 const coordinated=mode==='theme'&&anchor&&tint&&!same?recolorPage(page,anchor.key,oldField?tint:harmonyColor(anchor.color,tint),'theme',tokens):page
 const next=structuredClone(coordinated)
 let at=next as unknown as Record<string|number,unknown>
 for(const part of target.path.slice(0,-1))at=at[part] as Record<string|number,unknown>
 const k=target.path[target.path.length-1]
 if(pattern)at[k]=structuredClone(pattern)
 else delete at[k]
 return next
}
