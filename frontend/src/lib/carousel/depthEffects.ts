// Intelligent Shadows: stored independently of existing text and image shadows.
// Lengths are fractions of the canvas shorter side; directions are clockwise from right.
import type { BrandTokens, DepthEffect, DepthStyle, PostElement, PostPage } from '../postDocument'
import { harmonyColor, pageColors } from './creativeColors'
import {hexToHsv} from './colorWheel'

export const DEPTH_STYLES: readonly {id:DepthStyle;label:string;distance:number;blur:number;spread:number;opacity:number}[] = [
  {id:'soft',label:'Soft Shadow',distance:.012,blur:.016,spread:0,opacity:.38},
  {id:'floating',label:'Floating Effect',distance:.034,blur:.028,spread:.004,opacity:.48},
  {id:'hard',label:'Hard Shadow',distance:.018,blur:0,spread:0,opacity:.75},
  {id:'glow',label:'Glow Effect',distance:0,blur:.022,spread:.008,opacity:.7},
  {id:'layered',label:'Layered Depth',distance:.025,blur:.012,spread:.004,opacity:.58},
  {id:'inner',label:'Inner Shadow',distance:.012,blur:.014,spread:.002,opacity:.55},
]
export const DEPTH_MAX = .1
export function recommendedColors(page:PostPage, style:DepthStyle, tokens?:BrandTokens):string[]{
  const seeds=pageColors(page,tokens,16).sort((a,b)=>hexToHsv(b).s-hexToHsv(a).s)
  const base=style==='glow'?'#d8d8d8':'#303030'
  return [...new Set([...(seeds.length?seeds:['#777777']).map(seed=>harmonyColor(base,seed)),style==='glow'?'#ffffff':'#000000'])]
}
export function coordinatedDirection(page:PostPage,except?:string):number{
  const all=(els:PostElement[]):DepthEffect|undefined=>{
    for(const el of els){
      if(el.id!==except&&el.depthEffect?.linked)return el.depthEffect
      if(el.type==='group'){const nested=all(el.children);if(nested)return nested}
    }
  }
  return all(page.elements)?.direction??45
}
export function depthPreset(page:PostPage,style:DepthStyle,prior?:DepthEffect,tokens?:BrandTokens):DepthEffect{
  const {distance,blur,spread,opacity}=DEPTH_STYLES.find(p=>p.id===style)!
  const mode=prior?.mode??'coordinated'
  return {style,distance,blur,spread,opacity,direction:prior?.direction??coordinatedDirection(page),linked:prior?.linked??true,mode,color:mode==='coordinated'?recommendedColors(page,style,tokens)[0]:prior!.color}
}
/** Update selected effect and its linked lighting direction in one immutable undoable page edit.
 * Rejoining uses the existing system; unlinked effects are not touched. */
export function changeDepth(page:PostPage,id:string,next:DepthEffect|undefined):PostPage{
  const selected=page.elements.find(e=>e.id===id)
  if(!selected||selected.locked||!selected.visible)return page
  const direction=next?.linked && selected.depthEffect && !selected.depthEffect.linked
    ? coordinatedDirection(page,id) : next?.direction
  const walk=(els:PostElement[]):PostElement[]=>els.map(el=>{
    if(el.id===id)return {...el,depthEffect:next?{...next,direction:direction!}:undefined}
    if(el.locked)return el
    let updated=el
    if(next?.linked&&el.depthEffect?.linked)updated={...el,depthEffect:{...el.depthEffect,direction:direction!}}
    if(el.type==='group')updated={...updated,children:walk(el.children)} as PostElement
    return updated
  })
  return {...page,elements:walk(page.elements)}
}
export function surpriseColor(random:()=>number=Math.random):string{
  return '#'+Math.floor(Math.max(0,Math.min(.999999999,random()))*0x1000000).toString(16).padStart(6,'0')
}
/** The identical alpha-mask SVG primitives are used by preview, SVG and raster exports.
 * Dilation expands the actual visible silhouette (not its bounding rectangle). Inner shadow
 * is the original alpha minus the shifted/blurred eroded alpha, clipped to the silhouette. */
export function depthFilterMarkup(id:string,e:DepthEffect,S:number,W:number,H:number,rotation=0):string{
  const n=(x:number)=>Number(x.toFixed(4))
  const theta=(e.direction-rotation)*Math.PI/180
  const dx=Math.cos(theta)*e.distance*S,dy=Math.sin(theta)*e.distance*S
  const pad=S*.65
  const parts:string[]=[]
  const layer=(i:number,dist:number,blur:number,spread:number,opacity:number,inner=false)=>{
    const a='m'+i,b='b'+i,o='o'+i,f='f'+i,m='s'+i
    if(spread>0)parts.push(`<feMorphology in="SourceAlpha" operator="${inner?'erode':'dilate'}" radius="${n(spread*S)}" result="${a}"/>`)
    if(blur>0)parts.push(`<feGaussianBlur in="${spread>0?a:'SourceAlpha'}" stdDeviation="${n(blur*S/2)}" result="${b}"/>`)
    parts.push(`<feOffset in="${blur>0?b:spread>0?a:'SourceAlpha'}" dx="${n(dx*dist)}" dy="${n(dy*dist)}" result="${o}"/>`)
    if(inner)parts.push(`<feComposite in="SourceAlpha" in2="${o}" operator="out" result="i${i}"/>`)
    parts.push(`<feFlood flood-color="${/#(?:[0-9a-f]{6})$/i.test(e.color)&&e.color.length===7?e.color:'#000000'}" flood-opacity="${n(opacity)}" result="${f}"/><feComposite in="${f}" in2="${inner?'i'+i:o}" operator="in" result="${m}"/>`)
    return m
  }
  const masks=e.style==='layered'?[layer(0,1.6,e.blur*1.8,e.spread,e.opacity*.55),layer(1,.55,e.blur*.5,e.spread*.5,e.opacity)]:
    [layer(0,1,e.blur,e.spread,e.opacity,e.style==='inner')]
  const nodes=(e.style==='inner'?['SourceGraphic',...masks]:[...masks,'SourceGraphic']).map(value=>`<feMergeNode in="${value}"/>`).join('')
  return `<filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="${n(-pad)}" y="${n(-pad)}" width="${n(W+pad*2)}" height="${n(H+pad*2)}" color-interpolation-filters="sRGB">${parts.join('')}<feMerge>${nodes}</feMerge></filter>`
}
