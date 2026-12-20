// Gradient design presets, editable target paths, colour coordination and conservative contrast checks.
import {resolveColor,type PostPage,type Gradient,type GradientStop,type Paint,type BrandTokens,type ColorRef,type DocumentFormat,type PostElement,type TextStyle} from '../postDocument'
import {colorFields,harmonyColor,normalizeColor,recolorPage,type ColorMode} from './creativeColors'
import {rgba,rgbHex,composite,samplePaint,type RGBA} from './gradientPaint'
import {elementBox} from './geometry'
import {polygonOf} from './shapes'

export const GRADIENT_PALETTES=[
 {name:'Champagne',seed:'#b08b45',colors:['#fffdf6','#eee1ce','#d6c2a3']},
 {name:'Rosewood',seed:'#aa536a',colors:['#fff6f4','#eed3d9','#cca0ae']},
 {name:'Lavender',seed:'#8068ad',colors:['#faf7ff','#e6ddf4','#c8b6e0']},
 {name:'Eucalyptus',seed:'#44786b',colors:['#f8f9ee','#dce9db','#a9c2ad']},
 {name:'Ocean',seed:'#287d80',colors:['#f2f8fa','#d4e7ed','#9fbccf']},
 {name:'Terracotta',seed:'#b26647',colors:['#fff7ee','#f4dcc9','#d7a58b']},
 {name:'Midnight',seed:'#344b82',colors:['#26334d','#354b6d','#1d2438']},
 {name:'Plum',seed:'#78476b',colors:['#faf0f5','#e8cde0','#c5a0bd']},
 {name:'Olive',seed:'#687447',colors:['#f9f6e8','#e5e5cc','#b7bd91']},
 {name:'Coral',seed:'#cb775f',colors:['#fff6ef','#f6dccc','#e4ac99']},
 {name:'Cocoa',seed:'#846046',colors:['#fbf3e9','#e6d3c0','#bc9e86']},
 {name:'Silver',seed:'#697785',colors:['#f9fafc','#e2e7ec','#adb8c8']},
] as const
export type GradientPalette=typeof GRADIENT_PALETTES[number]
export const GRADIENT_STYLES=['Linear','Radial','Multi-colour','Spotlight','Metallic','Soft mesh'] as const
export type GradientStyle=typeof GRADIENT_STYLES[number]
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const literal=(color:ColorRef,tokens?:BrandTokens)=>normalizeColor(resolveColor(color,tokens))??'#ffffff'
const stops=(colors:readonly string[]):GradientStop[]=>colors.map((color,i)=>({offset:i/(colors.length-1),color}))
export function gradientPreset(p:GradientPalette,style:GradientStyle):Gradient{
 const [a,b,c]=p.colors
 const common={kind:'gradient' as const,angle:135,spread:1,opacity:1}
 if(style==='Radial')return {...common,mode:'radial',center:{x:.35,y:.3},stops:stops([a,b,c])}
 if(style==='Spotlight')return {...common,mode:'radial',center:{x:.28,y:.24},spread:.82,stops:[{offset:0,color:a},{offset:.25,color:a},{offset:.68,color:b},{offset:1,color:c}]}
 if(style==='Metallic')return {...common,mode:'linear',angle:110,stops:[{offset:0,color:c},{offset:.24,color:b},{offset:.45,color:a},{offset:.54,color:b},{offset:.78,color:c},{offset:1,color:a}]}
 if(style==='Soft mesh')return {...common,mode:'mesh',center:{x:.5,y:.45},stops:stops([a,harmonyColor(b,p.seed),c])}
 if(style==='Multi-colour')return {...common,mode:'linear',angle:145,stops:stops([a,b,harmonyColor(c,p.seed),c])}
 return {...common,mode:'linear',stops:stops([a,b,c])}
}
type Path=(string|number)[]
export interface GradientTarget {key:string;owner:string|null;name:string;path:Path;paint?:Paint}
export function gradientTargets(page:PostPage):GradientTarget[]{
 const bg=page.background
 const result:GradientTarget[]=[{key:'background',owner:null,name:'Canvas background',path:['background'],paint:bg.kind==='solid'?bg.color:bg.kind==='gradient'?bg:bg.kind==='pattern'?bg.background:undefined}]
 const walk=(els:PostElement[],path:Path,owner?:string,parents='')=>els.forEach((e,i)=>{
  if(e.locked||!e.visible)return
  const at=[...path,i],top=owner??e.id,name=parents+e.name
  if(e.type==='group')walk(e.children,[...at,'children'],top,name+' / ')
  else if(e.type==='image'&&e.composition?.mode==='shape'&&e.composition.container)result.push({key:e.id,owner:top,name:name+' · shape fill',path:[...at,'composition','container','fill'],paint:e.composition.container.fill})
  else if(e.type==='shape'&&e.shape!=='line')result.push({key:e.id,owner:top,name:name+' · fill',path:[...at,'fill'],paint:e.fill})
  else if(e.type==='text'&&e.box?.fill)result.push({key:e.id,owner:top,name:name+' · text box',path:[...at,'box','fill'],paint:e.box.fill})
 })
 walk(page.elements,['elements'])
 return result
}
export function isGradient(p:Paint|undefined):p is Gradient{return !!p&&typeof p==='object'&&'kind' in p}
export function initialGradient(target:GradientTarget,tokens?:BrandTokens):Gradient{
 if(isGradient(target.paint))return structuredClone(target.paint)
 if(!target.paint)return gradientPreset(GRADIENT_PALETTES[0],'Linear')
 const color=literal(target.paint,tokens).slice(0,7),c=rgba(color)
 const mix=(white:boolean,t:number)=>rgbHex([c[0]*(1-t)+(white?255:0)*t,c[1]*(1-t)+(white?255:0)*t,c[2]*(1-t)+(white?255:0)*t,1])
 return {kind:'gradient',mode:'linear',angle:135,stops:stops([mix(true,.25),color,mix(false,.12)])}
}
function setAt(object:PostPage,path:Path,value:unknown){
 let v:unknown=object
 for(const p of path.slice(0,-1))v=(v as Record<string|number,unknown>)[p]
 ;(v as Record<string|number,unknown>)[path[path.length-1]]=value
}
function samePrefix(path:Path,prefix:Path){return prefix.every((p,i)=>p===path[i])}
export function changeGradientStop(g:Gradient,index:number,color:string,linked:boolean,tokens?:BrandTokens):Gradient{
 const value=normalizeColor(color)
 if(!g.stops[index]||!value)return g
 return {...g,stops:g.stops.map((s,i)=>i===index?{...s,color:value.slice(0,7)+(literal(s.color,tokens).slice(7))}:linked?{...s,color:harmonyColor(literal(s.color,tokens),value)+literal(s.color,tokens).slice(7)}:s)}
}
export function gradientSeed(g:Gradient,tokens?:BrandTokens):string{
 // Pick the strongest pigment; neutral gradients retain their neutral styling.
 return g.stops.map(s=>literal(s.color,tokens).slice(0,7)).sort((a,b)=>{
   const chroma=(s:string)=>{const c=rgba(s).slice(0,3);return Math.max(...c)-Math.min(...c)}
   return chroma(b)-chroma(a)
 })[0]??'#a38a53'
}
export function applyGradient(page:PostPage,targetKey:string,g:Gradient,mode:ColorMode,tokens?:BrandTokens,seed=gradientSeed(g,tokens)):PostPage{
 const target=gradientTargets(page).find(t=>t.key===targetKey)
 if(!target)return page
 const fields=colorFields(page,tokens)
 const anchor=fields.find(f=>samePrefix(f.path,target.path))??fields.find(f=>f.owner===null)??fields[0]
 const coordinated=mode==='theme'&&anchor?recolorPage(page,anchor.key,harmonyColor(anchor.color,seed),'theme',tokens):page
 const next=structuredClone(coordinated)
 setAt(next,target.path,structuredClone(g))
 return next
}

const lin=(n:number)=>{const c=n/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}
const luminance=(c:RGBA)=>.2126*lin(c[0])+.7152*lin(c[1])+.0722*lin(c[2])
export function contrastRatio(a:RGBA,b:RGBA){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
const white:RGBA=[255,255,255,1]
function contains(e:PostElement,u:number,v:number):boolean{
 if(u<0||v<0||u>1||v>1)return false
 if(e.type==='shape'){
  if(e.shape==='ellipse')return (u-.5)**2+(v-.5)**2<=.25
  const poly=polygonOf(e.shape)
  if(poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [x,y]=poly[i],[xx,yy]=poly[j]
    if((y>v)!==(yy>v)&&u<(xx-x)*(v-y)/(yy-y)+x)inside=!inside
  }return inside}
 }
 return true
}
function backdrop(page:PostPage,format:DocumentFormat,x:number,y:number,before:number,tokens?:BrandTokens):RGBA|null{
 const bg=page.background,W=format.width,H=format.height
 let result:RGBA|null=bg.kind==='solid'?composite(rgba(literal(bg.color,tokens)),white):bg.kind==='gradient'?composite(samplePaint(bg,x*W,y*H,W,H,tokens),white):null
 if((page.texture&&page.texture.opacity>0)||(page.artisticPattern&&page.artisticPattern.opacity>0))result=null // a texture adds a spatially varying pigment; review visually
 for(let i=0;i<=before;i++){
  const e=page.elements[i];if(!e.visible)continue
  const bounds=elementBox(e,format),w=bounds.w*W,h=bounds.h*H
  if(w<=0||h<=0)continue
  const dx=(x-bounds.x-bounds.w/2)*W,dy=(y-bounds.y-bounds.h/2)*H,theta=-e.rotation*Math.PI/180
  const u=(dx*Math.cos(theta)-dy*Math.sin(theta))/w+.5,v=(dx*Math.sin(theta)+dy*Math.cos(theta))/h+.5
  if(!contains(e,u,v))continue
  if(e.type==='image'||e.type==='group'){result=null;continue}
  const paint=e.type==='shape'?e.fill:e.box?.fill
  if(paint){
    const c=samplePaint(paint,u*w,v*h,w,h,tokens);c[3]*=e.opacity
    result=c[3]>=.999?c:result?composite(c,result):null
  }
  if(e.type==='shape'&&((e.texture&&e.texture.opacity>0)||(e.artisticPattern&&e.artisticPattern.opacity>0)))result=null
 }
 return result
}
interface TextContrast {id:string;name:string;locked:boolean;style:TextStyle;backdrops:RGBA[];opacity:number;unknown:boolean;index:number;shape:boolean}
function textContrast(page:PostPage,format:DocumentFormat,tokens?:BrandTokens):TextContrast[]{
 return page.elements.flatMap((e,index)=>{
  if(!e.visible)return []
  const style=e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined
  if(!style||(e.type==='text'&&e.role==='decorative'))return []
  const b=elementBox(e,format),backdrops:RGBA[]=[]
  let unknown=false
  for(const px of [.18,.5,.82])for(const py of [.18,.5,.82]){
   const bg=backdrop(page,format,b.x+b.w*px,b.y+b.h*py,index,tokens)
   if(bg)backdrops.push(bg);else unknown=true
  }
  return [{id:e.id,name:e.name,locked:e.locked,style,backdrops,opacity:e.opacity,unknown,index,shape:e.type==='shape'}]
 })
}
const score=(color:RGBA,entry:TextContrast)=>Math.min(...entry.backdrops.map(bg=>contrastRatio(composite([color[0],color[1],color[2],color[3]*entry.opacity],bg),bg)))
export function reviewGradientContrast(page:PostPage,format:DocumentFormat,tokens?:BrandTokens){
 const entries=textContrast(page,format,tokens)
 return {low:entries.filter(e=>e.backdrops.length&&score(rgba(literal(e.style.color,tokens)),e)<4.5).map(e=>e.name),unknown:entries.some(e=>e.unknown)||page.elements.some(e=>e.visible&&e.type==='group')}
}
/** Adjust only unlocked text pigment towards a readable tone. No geometry,
 * fonts, pictures, or locks change. Mixed/photo backdrops still need review. */
export function improveGradientContrast(page:PostPage,format:DocumentFormat,tokens?:BrandTokens):PostPage{
 const next=structuredClone(page)
 for(const entry of textContrast(page,format,tokens)){
  if(entry.locked||entry.unknown||!entry.backdrops.length)continue
  const hue=rgba(literal(entry.style.color,tokens)),original=score(hue,entry)
  if(original>=4.5)continue
  let best=hue,bestScore=original
  for(let i=1;i<=32;i++){
   const t=i/32
   let found:RGBA|null=null
   for(const end of [0,255]){
    const color:RGBA=[hue[0]*(1-t)+end*t,hue[1]*(1-t)+end*t,hue[2]*(1-t)+end*t,hue[3]]
    const r=score(color,entry)
    if(r>bestScore){best=color;bestScore=r}
    if(r>=4.55){found=color;break}
   }
   if(found){best=found;break}
  }
  if(bestScore>original){
   const color=rgbHex(best)+literal(entry.style.color,tokens).slice(7)
   const el=next.elements[entry.index]
   if(el.type==='text')el.style.color=color
   else if(el.type==='shape'&&el.text)el.text.style.color=color
  }
 }
 return next
}
