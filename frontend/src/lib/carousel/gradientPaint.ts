// A shared, editable paint model for CSS preview, canvas/video/PDF and SVG.
import {resolveColor,type Gradient,type BrandTokens,type Paint,type Point} from '../postDocument'
import {normalizeColor} from './creativeColors'
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const pct=(n:number)=>Math.round(n*10000)/100+'%'
const round=(n:number)=>Math.round(n*1000)/1000
export type RGBA=[number,number,number,number]
export type GradientLayer={type:'solid';color:string}|{type:'linear';angle:number;stops:{offset:number;color:string}[]}|{type:'radial';center:Point;stops:{offset:number;color:string}[]}
export function rgba(color:string):RGBA{
  const h=normalizeColor(color)??'#000000'
  return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16),h.length===9?parseInt(h.slice(7,9),16)/255:1]
}
export function rgbHex(c:RGBA):string{return '#'+c.slice(0,3).map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('')}
function withOpacity(color:string,opacity:number):string{
  if(opacity===1)return color // legacy exact colours preserved
  const c=rgba(color)
  return rgbHex(c)+Math.round(clamp(c[3]*opacity)*255).toString(16).padStart(2,'0')
}
export const sortedStops=(g:Gradient)=>[...g.stops].sort((a,b)=>a.offset-b.offset)
export function gradientLayers(g:Gradient,tokens?:BrandTokens):GradientLayer[]{
  const opacity=g.opacity??1,spread=g.spread??1,center=g.center??{x:.5,y:.5}
  const stops=sortedStops(g).map(s=>({offset:s.offset,color:resolveColor(s.color,tokens)}))
  if(g.mode==='mesh'){
    // An editable soft mesh made of overlapping circular fields, with an opaque/transparent base.
    // Offsets arrange the colour centres; angle rotates their arrangement; focal moves the cluster.
    const angle=(g.angle-90)*Math.PI/180
    const base=stops[stops.length-1]
    const layers:GradientLayer[]=[{type:'solid',color:withOpacity(base.color,opacity)}]
    for(let i=stops.length-2;i>=0;i--){
      const s=stops[i],d=(s.offset-.5)*.8,side=(i%2===0?-.22:.22)
      const point={x:clamp(center.x+d*Math.cos(angle)-side*Math.sin(angle)),y:clamp(center.y+d*Math.sin(angle)+side*Math.cos(angle))}
      layers.push({type:'radial',center:point,stops:[{offset:0,color:withOpacity(s.color,opacity)},{offset:.4*spread,color:withOpacity(s.color,opacity*.58)},{offset:spread,color:withOpacity(s.color,0)}]})
    }
    return layers
  }
  if(g.mode==='radial')return [{type:'radial',center,stops:stops.map(s=>({offset:clamp(s.offset*spread),color:withOpacity(s.color,opacity)}))}]
  return [{type:'linear',angle:g.angle,stops:stops.map(s=>({offset:clamp(.5+(s.offset-.5)*spread),color:withOpacity(s.color,opacity)}))}]
}
export function gradientCss(g:Gradient,tokens?:BrandTokens):string{
  return gradientLayers(g,tokens).reverse().map(layer=>{
    if(layer.type==='solid')return layer.color
    const stops=layer.stops.map(s=>s.color+' '+pct(s.offset)).join(', ')
    return layer.type==='linear'?'linear-gradient('+round(layer.angle)+'deg, '+stops+')':'radial-gradient(circle farthest-corner at '+pct(layer.center.x)+' '+pct(layer.center.y)+', '+stops+')'
  }).join(', ')
}
export function gradientLine(angleDeg:number,w:number,h:number){
  const a=angleDeg*Math.PI/180,dx=Math.sin(a),dy=-Math.cos(a),len=Math.abs(w*dx)+Math.abs(h*dy),cx=w/2,cy=h/2
  return {x0:cx-dx*len/2,y0:cy-dy*len/2,x1:cx+dx*len/2,y1:cy+dy*len/2}
}
export function radialGeometry(center:Point,w:number,h:number){
  const x=center.x*w,y=center.y*h
  return {x,y,r:Math.max(.0001,Math.hypot(Math.max(x,w-x),Math.max(y,h-y)))}
}
export function composite(top:RGBA,bottom:RGBA):RGBA{
  const a=top[3]+bottom[3]*(1-top[3]);if(a===0)return [0,0,0,0]
  return [(top[0]*top[3]+bottom[0]*bottom[3]*(1-top[3]))/a,(top[1]*top[3]+bottom[1]*bottom[3]*(1-top[3]))/a,(top[2]*top[3]+bottom[2]*bottom[3]*(1-top[3]))/a,a]
}
function mixStops(stops:{offset:number;color:string}[],t:number):RGBA{
  const first=stops[0],last=stops[stops.length-1]
  if(t<=first.offset)return rgba(first.color)
  if(t>=last.offset)return rgba(last.color)
  const i=stops.findIndex(s=>s.offset>t),left=stops[i-1],right=stops[i],f=clamp((t-left.offset)/Math.max(.00001,right.offset-left.offset))
  const a=rgba(left.color),b=rgba(right.color),alpha=a[3]*(1-f)+b[3]*f
  if(alpha===0)return [0,0,0,0]
  return [(a[0]*a[3]*(1-f)+b[0]*b[3]*f)/alpha,(a[1]*a[3]*(1-f)+b[1]*b[3]*f)/alpha,(a[2]*a[3]*(1-f)+b[2]*b[3]*f)/alpha,alpha]
}
/** The local colour at a sample point; photos are deliberately not sampled here. */
export function samplePaint(paint:Paint,x:number,y:number,w:number,h:number,tokens?:BrandTokens):RGBA{
  if(typeof paint==='string'||!('kind' in paint))return rgba(resolveColor(paint,tokens))
  let result:RGBA=[0,0,0,0]
  for(const layer of gradientLayers(paint,tokens)){
    if(layer.type==='solid'){result=composite(rgba(layer.color),result);continue}
    let t:number
    if(layer.type==='linear'){
      const l=gradientLine(layer.angle,w,h),dx=l.x1-l.x0,dy=l.y1-l.y0
      t=((x-l.x0)*dx+(y-l.y0)*dy)/Math.max(.0001,dx*dx+dy*dy)
    }else{
      const c=radialGeometry(layer.center,w,h);t=Math.hypot(x-c.x,y-c.y)/c.r
    }
    result=composite(mixStops(layer.stops,clamp(t)),result)
  }
  return result
}
