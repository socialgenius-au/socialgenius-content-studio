import {colorFields,normalizeColor,harmonyColor} from './creativeColors'
import {contrastRatio,readableOn,mixHex,type KitColors} from './brandKit'
import {semanticTextRole} from './textRoles'
import {recommendAdaptiveContrast,type DetailSample} from './composition'
import {resolveColor,type BrandTokens,type PostDocument,type PostElement,type PostPage} from '../postDocument'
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
export type PaletteLocks=[boolean,boolean,boolean]
export type PaletteOptions={anchors?:Palette['colors'];locked?:PaletteLocks;count?:number;photoLuminance?:number;photoDetail?:number}
const families:[string,number,number,number,number,string][]=[
 ['Corporate / professional',215,42,95,28,'corporate business technology professional finance'],
 ['Luxury / premium',42,45,12,50,'premium luxury sophisticated fashion'],
 ['Soft / pastel',310,35,94,35,'soft beauty wellness bridal calm'],
 ['Bright / energetic',48,88,92,195,'energy celebration event food fun'],
 ['Bold / vibrant',285,85,18,155,'bold launch youth promotion'],
 ['Natural / organic',125,40,93,35,'organic natural food sustainable packaging'],
 ['Warm',22,66,94,35,'warm hospitality food autumn'],
 ['Cool',195,60,94,65,'cool technology water calm'],
 ['Monochromatic',205,12,93,0,'minimal elegant'],
 ['Complementary',220,65,94,180,'contrast attention'],
 ['Analogous',145,55,94,30,'harmony balance'],
 ['Triadic',275,65,94,120,'creative diversity'],
 ['Split-complementary',15,65,94,150,'dynamic creative'],
 ['Industrial / graphite',200,23,18,45,'industrial machinery manufacturing packaging'],
 ['Vintage / muted',32,32,88,155,'heritage vintage classic'],
 ['Contemporary / minimal',170,18,97,85,'modern contemporary clean'],
 ['Artistic / jewel',270,72,21,115,'artistic expressive art'],
 ['Fashion editorial',350,33,92,170,'fashion editorial style'],
 ['Playful',195,72,93,110,'playful family children'],
 ['Festive',12,84,19,145,'festive event holiday'],
 ['Cinematic',222,40,14,160,'cinematic dramatic film'],
 ['Earthy / natural',40,40,87,95,'earthy outdoors natural'],
 ['Neutral with accent',28,12,95,220,'neutral simple minimal'],
 ['Tonal / deep',150,50,15,0,'contrast masculine premium'],
]
export function paletteAnchors(kit:KitColors={},current:string[]=[]):Palette['colors']{
 const primary=clean(kit.primary)||clean(kit.background)||clean(current[0])||'#f6f2ea'
 const secondary=clean(kit.secondary)||clean(kit.text)||current.map(clean).find(c=>c&&contrastRatio(primary,c)>=4.5)||readableOn(primary)
 const accent=clean(kit.accent)||current.map(clean).find(c=>c&&c!==primary&&c!==secondary)||hslHex(hueOf(primary)+150,60,45)
 return [primary,secondary,accent]
}
/** Local ranked recommendations plus a distinct exploration library. Brand Respect
 * uses only approved hues and their explicitly labelled tonal/neutral variants. */
export function paletteSuggestions(mode:PaletteMode,kit:KitColors={},context='',options:PaletteOptions={}):Palette[]{
 const brand=[kit.primary,kit.secondary,kit.accent,kit.background,kit.text].map(clean).filter((v):v is string=>!!v)
 if(mode==='respect'&&!brand.length)return []
 const anchors=options.anchors??paletteAnchors(kit),locks=options.locked??[false,false,false]
 if(locks.every(Boolean))return []
 const count=Math.min(100,Math.max(20,options.count??20)),seed=clean(kit.primary)||brand[0]||anchors[0],hue=hueOf(seed)
 const out: (Palette&{score:number;order:number})[]=[],seen=new Set<string>()
 const terms=context.toLowerCase(),changed=locks.flatMap((v,i)=>v?[]:[i]),fixed=locks.findIndex(Boolean)
 const fixedHue=fixed>=0?hueOf(anchors[fixed]):hue,offsets=[180,30,120,150,0,60,-30,-120,-150,90,-60,15,-15,45,-45,75,-75,135,-135,165,-165]
 const add=(name:string,colors:Palette['colors'],reason:string,score:number)=>{
  const next=colors.map((c,i)=>locks[i]?anchors[i]:c) as Palette['colors']
  // A low-contrast anchor is retained; semantic application derives supporting ink.
  if(!locks[1]&&contrastRatio(next[0],next[1])<3)next[1]=mixHex(next[1],readableOn(next[0]),.78)
  const key=next.map(c=>c.toLowerCase()).join('/')
  if(seen.has(key))return
  seen.add(key);out.push({name,colors:next,reason,score:score+(contrastRatio(next[0],next[1])>=4.5?.6:0),order:out.length})
 }
 if(mode==='respect'){
  const base=[...new Set(brand)]
  const tones=(c:string,i:number)=>i===0?c:mixHex(c,i%2?'#ffffff':'#000000',Math.min(.97,.035+Math.floor((i-1)/2)*.022))
  for(let i=0;i<Math.max(240,count*5);i++){
   const p=base[i%base.length],a=base[(i+1)%base.length],q=base[(i+2)%base.length],tone=Math.floor(i/base.length)
   const colors:Palette['colors']=[tones(p,tone%96),tone%3===0?q:tones(q,(tone+5)%96),tones(a,(tone*3+1)%96)]
   if(i===0)colors[2]=clean(kit.accent)||a
   if(changed.length===1){const k=changed[0];colors[k]=tones(base[i%base.length],tone%96)}
   add(i===0?'Brand signature':'Brand tonal combination '+(i+1),colors,'Approved brand hues with coordinated tints, shades and neutral text support.',i===0?10:0)
   if(out.length>=count+8)break
  }
 }else{
  for(let i=0;i<Math.max(families.length,count*4);i++){
   const [name,h,s,l,offset,words]=families[i%families.length],cycle=Math.floor(i/families.length),rel=offsets[i%offsets.length]
   const base=mode==='inspired'?hue+(cycle%2?rel/3:0):fixed>=0?fixedHue+rel:h+cycle*29
   const light=Math.max(10,Math.min(97,l+(cycle%3-1)*cycle*3))
   const colors:Palette['colors']=[hslHex(base,s*.65,light),hslHex(base+(name==='Triadic'?240:0),Math.min(s,40),light<40?95:17),hslHex(base+(fixed>=0?rel:offset),s,light<40?65:43)]
   if(changed.length===1){const k=changed[0],v=k===1?(i%2?14:90):k===0?(i%3===0?18:91):45;colors[k]=hslHex(fixedHue+rel+cycle*11,Math.max(18,s),v)}
   const score=words.split(' ').filter(w=>terms.includes(w)).length*3+((options.photoLuminance??.5)>.65&&light<40?.5:0)+((options.photoDetail??0)>.15&&s<50?.3:0)
   add(name+(cycle?' · variation '+(cycle+1):''),colors,(mode==='inspired'?'Brand-inspired harmony. ':'')+'Coordinated '+name.toLowerCase()+' colours; readable supporting ink where needed.',score)
   if(out.length>=count+8)break
  }
 }
 return out.sort((a,b)=>b.score-a.score||a.order-b.order).slice(0,count).map(({score,order,...p})=>p)
}
function at(obj:unknown,path:(string|number)[]){return path.reduce<unknown>((o,k)=>(o as Record<string|number,unknown>)[k],obj)}
function elementAt(page:PostPage,path:(string|number)[]):PostElement|undefined{
 let x:PostElement|undefined
 for(let i=0;i<path.length;i++)if(typeof path[i]==='number'&&['elements','children'].includes(String(path[i-1])))x=at(page,path.slice(0,i+1)) as PostElement
 return x
}
export function palettePage(page:PostPage,palette:Palette,scope:PaletteScope,owner:string|null,preserve:boolean,tokens?:BrandTokens,samples?:DetailSample[],format?:PostDocument['format']):PostPage{
 const result=structuredClone(page),[bg,fg,accent]=palette.colors
 for(const field of colorFields(page,tokens)){
  if(scope==='element'&&elementAt(page,field.path)?.id!==owner)continue
  if(scope==='section'&&field.owner!==owner)continue
  const raw=at(page,field.path)
  if(preserve&&typeof raw==='string'&&scope!=='element')continue
  const el=elementAt(page,field.path);if(el?.role==='brand_logo')continue
  const label=field.label.toLowerCase(),text=label.endsWith('· text'),cta=el?.role?.includes('cta')
  const semantic=el?.type==='text'?semanticTextRole(el):undefined
  const ink=contrastRatio(fg,bg)>=4.5?fg:readableOn(bg)
  const semanticInk=semantic==='statistic'||semantic==='label'||semantic==='header'?contrastRatio(accent,bg)>=4.5?accent:ink:ink
  const colour=text?(cta?readableOn(accent):semanticInk):cta?accent:label.includes('background')||label.includes('ground')?bg:label.includes('shadow')?harmonyColor(field.color,ink):label.includes('frame primary')?fg:accent
  const next=label.includes('gradient')?harmonyColor(field.color,colour):colour
  const parent=at(result,field.path.slice(0,-1)) as Record<string|number,unknown>
  parent[field.path[field.path.length-1]]=next+(field.color.length===9?field.color.slice(7):'')
 }
 // Only adjust newly recoloured ordinary text; never replace manual contrast/depth effects.
 if(format&&samples?.length&&(page.background.kind==='image'||page.elements.some(e=>e.type==='image'&&e.composition?.mode==='background'))){
  result.elements=result.elements.map((e,i)=>{
   const old=page.elements[i]
   if(e.type!=='text'||old?.type!=='text'||e.locked||!e.visible||e.composition?.readability||e.composition?.depthReveal||resolveColor(e.style.color,tokens)===resolveColor(old.style.color,tokens))return e
   const r=recommendAdaptiveContrast(e, format,samples!,resolveColor(e.style.color,tokens))
   return r?{...e,composition:{mode:'independent' as const,...e.composition,readability:r}}:e
  })
 }
 return result
}
export function paletteDocument(doc:PostDocument,pageId:string,ids:string[],palette:Palette,scope:PaletteScope,owner:string|null,preserve:boolean,tokens?:BrandTokens,samples?:Record<string,DetailSample[]>):PostDocument{
 return {...doc,pages:doc.pages.map(p=>(scope==='all'||(scope==='selected'?ids.includes(p.id):p.id===pageId))?palettePage(p,palette,scope,owner,preserve,tokens,samples?.[p.id],doc.format):p)}
}
