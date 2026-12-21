import {colorFields,normalizeColor,harmonyColor} from './creativeColors'
import {contrastRatio,readableOn,type KitColors} from './brandKit'
import {semanticTextRole} from './textRoles'
import type {BrandTokens,PostDocument,PostElement,PostPage} from '../postDocument'
export type PaletteMode='respect'|'inspired'|'freedom'
export type PaletteScope='element'|'section'|'slide'|'selected'|'all'
export type Palette={name:string;colors:[string,string,string];reason:string}
export const PALETTE_MODES=[['respect','Respect Brand Kit'],['inspired','Brand-Inspired'],['freedom','Creative Freedom']] as const
const clean=(c?:string)=>c&&normalizeColor(c)?.slice(0,7)||undefined
export function hslHex(h:number,s:number,l:number){
 h=((h%360)+360)%360;s/=100;l/=100
 const a=s*Math.min(l,1-l),f=(n:number)=>{const k=(n+h/30)%12;return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')}
 return '#'+f(0)+f(8)+f(4)
}
function hueOf(hex:string){const [r,g,b]=hex.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;if(!d)return 0;return ((max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360}
export function paletteSuggestions(mode:PaletteMode,kit:KitColors={},context=''):Palette[]{
 const brand=[kit.primary,kit.secondary,kit.accent,kit.background,kit.text].map(clean).filter((v):v is string=>!!v)
 const seed=clean(kit.primary)||brand[0];const hue=seed?hueOf(seed):205
 if(mode==='respect'){
  if(!brand.length)return []
  return [...new Set(brand)].map((bg,i)=>{
   const fg=[...brand].sort((a,b)=>contrastRatio(b,bg)-contrastRatio(a,bg))[0]
   return {name:['Brand signature','Brand contrast','Brand accent','Brand neutral','Brand typography'][i]??'Brand colour',colors:[bg,contrastRatio(fg,bg)>=4.5?fg:readableOn(bg),brand.find(c=>c!==bg&&c!==fg)??fg],reason:'Saved Brand Kit colours; neutral text only where needed for contrast.'}
  })
 }
 const styles:[string,number,number,number,number,string][]=[
 ['Corporate / professional',215,42,95,28,'corporate business technology professional finance'],['Luxury / premium',42,45,12,50,'premium luxury sophisticated fashion'],['Soft / pastel',310,35,94,35,'soft beauty wellness bridal calm'],['Bright / energetic',48,88,92,195,'energy celebration event food fun'],['Bold / vibrant',285,85,18,155,'bold launch youth promotion'],['Natural / organic',125,40,93,35,'organic natural food sustainable packaging'],['Warm',22,66,94,35,'warm hospitality food autumn'],['Cool',195,60,94,65,'cool technology water calm'],['Monochromatic',205,12,93,0,'minimal elegant'],['Complementary',220,65,94,180,'contrast attention'],['Analogous',145,55,94,30,'harmony balance'],['Triadic',275,65,94,120,'creative diversity'],['Split-complementary',15,65,94,150,'dynamic creative']
 ]
 return styles.map(([name,h,s,l,offset,words])=>{
  const base=mode==='inspired'?hue:h,bg=hslHex(base,s*.65,l),accent=hslHex(base+offset,s,l<40?65:43),fg=hslHex(base+(name==='Triadic'?240:0),Math.min(s,35),l<40?95:17)
  return {name,colors:[bg,contrastRatio(bg,fg)>=4.5?fg:readableOn(bg),accent] as Palette['colors'],reason:mode==='inspired'?'Harmony based on current brand hue.':'Coordinated '+name.toLowerCase()+' palette.',score:words.split(' ').filter(w=>context.toLowerCase().includes(w)).length}
 }).sort((a,b)=>b.score-a.score)
}
function at(obj:unknown,path:(string|number)[]){return path.reduce<unknown>((o,k)=>(o as Record<string|number,unknown>)[k],obj)}
function elementAt(page:PostPage,path:(string|number)[]):PostElement|undefined{
 let x:PostElement|undefined
 for(let i=0;i<path.length;i++)if(typeof path[i]==='number'&&['elements','children'].includes(String(path[i-1])))x=at(page,path.slice(0,i+1)) as PostElement
 return x
}
export function palettePage(page:PostPage,palette:Palette,scope:PaletteScope,owner:string|null,preserve:boolean,tokens?:BrandTokens):PostPage{
 const result=structuredClone(page),[bg,fg,accent]=palette.colors
 for(const field of colorFields(page,tokens)){
  if(scope==='element'&&elementAt(page,field.path)?.id!==owner)continue
  if(scope==='section'&&field.owner!==owner)continue
  const raw=at(page,field.path)
  if(preserve&&typeof raw==='string'&&scope!=='element')continue
  const el=elementAt(page,field.path),label=field.label.toLowerCase(),text=label.endsWith('· text'),cta=el?.role?.includes('cta')
  const semantic=el?.type==='text'?semanticTextRole(el):undefined
  const semanticInk=semantic==='statistic'||semantic==='label'||semantic==='header'?contrastRatio(accent,bg)>=4.5?accent:fg:fg
  const colour=text?(cta?readableOn(accent):semanticInk):cta?accent:label.includes('background')||label.includes('ground')?bg:label.includes('shadow')?harmonyColor(field.color,fg):accent
  const next=label.includes('gradient')?harmonyColor(field.color,colour):colour
  const parent=at(result,field.path.slice(0,-1)) as Record<string|number,unknown>
  parent[field.path[field.path.length-1]]=next+(field.color.length===9?field.color.slice(7):'')
 }
 return result
}
export function paletteDocument(doc:PostDocument,pageId:string,ids:string[],palette:Palette,scope:PaletteScope,owner:string|null,preserve:boolean,tokens?:BrandTokens):PostDocument{
 return {...doc,pages:doc.pages.map(p=>(scope==='all'||(scope==='selected'?ids.includes(p.id):p.id===pageId))?palettePage(p,palette,scope,owner,preserve,tokens):p)}
}
