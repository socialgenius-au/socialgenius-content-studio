// Paint-only design recolouring. Uses perceptual OKLCH lightness to retain the
// original composition's tonal hierarchy. All changes are local to this page.
import {resolveColor,type CreativeFrameOverlay,type ArtisticPatternOverlay,type BrandTokens,type ColorRef,type Paint,type PostElement,type PostPage,type TextStyle} from '../postDocument'

import { revealCanvasPaint } from './importedBackdrop'

type Path = (string|number)[]
export interface ColorField {key:string;path:Path;owner:string|null;label:string;color:string}
export type ColorMode = 'theme'|'element'
export interface Harmony {name:string;seed:string}
export const HARMONIES:readonly Harmony[]=[
  {name:'Olive & sage',seed:'#687447'},{name:'Midnight blue',seed:'#344b82'},
  {name:'Rosewood',seed:'#aa536a'},{name:'Lavender silk',seed:'#8068ad'},
  {name:'Terracotta',seed:'#b26647'},{name:'Ocean teal',seed:'#287d80'},
  {name:'Champagne gold',seed:'#b08b45'},{name:'Pomegranate',seed:'#a43c50'},
  {name:'Peacock',seed:'#236d9a'},{name:'Cocoa & linen',seed:'#846046'},
  {name:'Coral blush',seed:'#cb775f'},{name:'Eucalyptus',seed:'#44786b'},
  {name:'Plum velvet',seed:'#78476b'},{name:'Slate & silver',seed:'#697785'},
  {name:'Espresso',seed:'#55463d'},{name:'Monochrome',seed:'#777777'},
]

export function normalizeColor(value:string):string|null {
  if(!/^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value))return null
  let h=value.slice(1).toLowerCase()
  if(h.length<=4)h=h.split('').map(c=>c+c).join('')
  return '#'+h
}
const rgbHex=(color:string)=>normalizeColor(color)?.slice(0,7)??null
const alpha=(color:string)=>normalizeColor(color)?.slice(7)??''

/** Enumerate ONLY editable paints, never images, source paths, content or geometry.
 *  Owner is the top level element id; nested fields retain distinct paths. */
export function colorFields(page:PostPage,tokens?:BrandTokens):ColorField[]{
  const out:ColorField[]=[]
  // Element IDs, not array positions, identify paint fields after layer reordering.
  const keyFor=(path:Path)=>{
    let current:unknown=page
    const parts=path.map((part,i)=>{
      current=(current as Record<string|number,unknown>)[part]
      return typeof part==='number'&&(path[i-1]==='elements'||path[i-1]==='children')?(current as PostElement).id:part
    })
    return JSON.stringify(parts)
  }
  const add=(value:ColorRef|undefined,path:Path,owner:string|null,label:string)=>{
    if(value===undefined)return
    const color=normalizeColor(resolveColor(value,tokens))
    if(color)out.push({key:keyFor(path),path,owner,label,color})
  }
  const paint=(value:Paint|undefined,path:Path,owner:string|null,label:string)=>{
    if(value&&typeof value==='object'&&'kind' in value&&value.kind==='gradient'){
      value.stops.forEach((s,i)=>add(s.color,[...path,'stops',i,'color'],owner,label+' · gradient '+(i+1)))
    }else add(value as ColorRef|undefined,path,owner,label)
  }
  const style=(value:TextStyle,path:Path,owner:string,label:string)=>{
    add(value.color,[...path,'color'],owner,label+' · text')
    add(value.stroke?.color,[...path,'stroke','color'],owner,label+' · outline')
    add(value.shadow?.color,[...path,'shadow','color'],owner,label+' · shadow')
  }
  const artistic=(pattern:ArtisticPatternOverlay|undefined,path:Path,owner:string|null,label:string)=>{
    pattern?.colors.forEach((color,i)=>add(color,[...path,'colors',i],owner,label+' · motif '+(i+1)))
    add(pattern?.ground,[...path,'ground'],owner,label+' · pattern ground')
  }
  const frame=(value:CreativeFrameOverlay|undefined,path:Path,owner:string|null,label:string)=>{
    add(value?.primary,[...path,'primary'],owner,label+' · frame primary')
    add(value?.accent,[...path,'accent'],owner,label+' · frame accent')
  }
  const bg=page.background,p=['background']
  if(bg.kind==='solid')add(bg.color,[...p,'color'],null,'Canvas background')
  else if(bg.kind==='gradient')paint(bg,p,null,'Canvas background')
  else if(bg.kind==='pattern'){add(bg.background,[...p,'background'],null,'Pattern background');add(bg.color,[...p,'color'],null,'Pattern colour')}
  else if(bg.kind==='image')add(bg.overlay?.color,[...p,'overlay','color'],null,'Background image overlay')
  frame(page.creativeFrame,['creativeFrame'],null,'Canvas')
  artistic(page.artisticPattern,['artisticPattern'],null,'Canvas pattern')
  add(page.texture?.tint,['texture','tint'],null,'Canvas texture tint')
  const walk=(elements:PostElement[],path:Path,parent?:string,ancestor='')=>elements.forEach((e,i)=>{
    if(e.locked||!e.visible)return
    const at=[...path,i],owner=parent??e.id,label=ancestor+e.name
    if(e.type==='group')walk(e.children,[...at,'children'],owner,label+' / ')
    else if(e.type==='text'){
      style(e.style,[...at,'style'],owner,label)
      paint(e.box?.fill,[...at,'box','fill'],owner,label+' · text box')
      add(e.box?.stroke?.color,[...at,'box','stroke','color'],owner,label+' · box border')
    }else if(e.type==='shape'){
      paint(e.fill,[...at,'fill'],owner,label+' · fill')
      frame(e.creativeFrame,[...at,'creativeFrame'],owner,label)
      artistic(e.artisticPattern,[...at,'artisticPattern'],owner,label)
      add(e.texture?.tint,[...at,'texture','tint'],owner,label+' · texture tint')
      add(e.stroke?.color,[...at,'stroke','color'],owner,label+' · border')
      if(e.text)style(e.text.style,[...at,'text','style'],owner,label)
    }else if(e.type==='image'){add(e.frameFill,[...at,'frameFill'],owner,label+' · frame');frame(e.creativeFrame,[...at,'creativeFrame'],owner,label)
      const c=e.composition?.mode==='shape'?e.composition.container:undefined
      if(c){const path=[...at,'composition','container'];paint(c.fill,[...path,'fill'],owner,label+' · shape fill');add(c.border?.color,[...path,'border','color'],owner,label+' · shape border');add(c.texture?.tint,[...path,'texture','tint'],owner,label+' · shape texture');artistic(c.artisticPattern,[...path,'artisticPattern'],owner,label)}
    }
    // Photo pixels and QR colours are intentionally not remapped.
  })
  walk(page.elements,['elements'])
  return out
}

type Lch={l:number;c:number;h:number}
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n))
const rad=(h:number)=>h*Math.PI/180
const hue=(h:number)=>(h%360+360)%360
const linear=(c:number)=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4
const srgb=(c:number)=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055
function toLch(hex:string):Lch{
  const rgb=(rgbHex(hex)??'#000000').slice(1).match(/../g)!.map(x=>linear(parseInt(x,16)/255))
  const [r,g,b]=rgb
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  const L=.2104542553*l+.793617785*m-.0040720468*s
  const a=1.9779984951*l-2.428592205*m+.4505937099*s,bb=.0259040371*l+.7827717662*m-.808675766*s
  return {l:clamp(L),c:Math.hypot(a,bb),h:hue(Math.atan2(bb,a)*180/Math.PI)}
}
function fromLch({l,c,h}:Lch):string{
  const channel=(chroma:number)=>{
    const a=chroma*Math.cos(rad(h)),b=chroma*Math.sin(rad(h))
    const ll=(l+.3963377774*a+.2158037573*b)**3,mm=(l-.1055613458*a-.0638541728*b)**3,ss=(l-.0894841775*a-1.291485548*b)**3
    return [4.0767416621*ll-3.3077115913*mm+.2309699292*ss,-1.2684380046*ll+2.6097574011*mm-.3413193965*ss,-.0041960863*ll-.7034186147*mm+1.707614701*ss]
  }
  // Reduce chroma rather than clip individual channels to keep the intended hue.
  let low=0,high=c,v=channel(c)
  if(v.some(x=>x<0||x>1)){
    for(let i=0;i<18;i++){const mid=(low+high)/2; if(channel(mid).every(x=>x>=0&&x<=1))low=mid;else high=mid}
    v=channel(low)
  }
  return '#'+v.map(x=>Math.round(clamp(srgb(x))*255).toString(16).padStart(2,'0')).join('')
}

/** A preset changes the selected hue at the original lightness, so dark text
 * remains dark and light backgrounds remain light. */
export function harmonyColor(original:string,seed:string):string{
  const a=toLch(original),b=toLch(seed)
  return fromLch({l:a.l,c:b.c<.004?0:clamp(Math.max(a.c*.86,b.c*.68),0,.20),h:b.h})
}

function setAt(object:PostPage,path:Path,value:string){
  let at:unknown=object
  for(const part of path.slice(0,-1))at=(at as Record<string|number,unknown>)[part]
  ;(at as Record<string|number,unknown>)[path[path.length-1]]=value
}

/** In coordinated mode all equivalent colours get the same new pigment, while
 * related colours rotate with it; other tones retain perceptual lightness.
 * Locked/hidden artwork is excluded. Individual mode changes exactly one field. */
export function recolorPage(page:PostPage,key:string,choice:string,mode:ColorMode,tokens?:BrandTokens,owners?:readonly string[]):PostPage{
  const fields=colorFields(page,tokens).filter(f=>!owners||f.owner!==null&&owners.includes(f.owner)),target=fields.find(f=>f.key===key),next=rgbHex(choice)
  if(!target||!next)return page
  const old=rgbHex(target.color)!
  if(old===next)return target.path[0]==='background'?revealCanvasPaint(page,page.background):page
  const source=toLch(old),dest=toLch(next)
  const anchorHue=source.c>.008?source.h:toLch(fields.reduce((best,f)=>toLch(f.color).c>toLch(best.color).c?f:best,target).color).h
  const mapped=new Map<string,string>([[old,next]])
  const result=structuredClone(page)
  for(const field of fields){
    if(mode==='element'&&field.key!==key)continue
    const base=rgbHex(field.color)!
    let color=mapped.get(base)
    if(!color){
      const v=toLch(base)
      if(dest.c<.004)color=fromLch({l:v.l,c:0,h:0})
      else if(v.l<.035||v.l>.985)color=base // keep pure blacks and whites
      else{
        const distance=(v.h-anchorHue+540)%360-180
        const h=dest.h+distance
        // Neutrals remain restrained, and highly saturated accents are not amplified without limit.
        const chroma=clamp(v.c*(source.c>.02?clamp(dest.c/source.c,.55,1.5):1)+Math.min(dest.c*.20,.018),0,.24)
        color=fromLch({l:v.l,c:chroma,h})
      }
      mapped.set(base,color)
    }
    if(color!==base)setAt(result,field.path,color+alpha(field.color))
  }
  // Intelligent shadows follow whole-design palette changes only in coordinated mode.
  // Independent/experimental effects are intentionally excluded from palette correction.
  if(mode==='theme'){
    const recolour=(els:PostElement[])=>els.forEach(e=>{
      if(e.locked||!e.visible)return
      if(e.depthEffect?.mode==='coordinated')e.depthEffect={...e.depthEffect,color:harmonyColor(e.depthEffect.color,next)}
      if(e.type==='group')recolour(e.children)
    })
    recolour(owners?result.elements.filter(e=>owners.includes(e.id)):result.elements)
  }
  return target.path[0]==='background'?revealCanvasPaint(result,result.background):result
}

export function pageColors(page:PostPage,tokens?:BrandTokens,limit=8):string[]{
  return [...new Set(colorFields(page,tokens).map(f=>rgbHex(f.color)!).filter(Boolean))].slice(0,limit)
}

export function colorLightnessChange(a:string,b:string):number{return Math.abs(toLch(a).l-toLch(b).l)}
