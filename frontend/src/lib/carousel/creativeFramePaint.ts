import type {BrandTokens,CreativeFrameOverlay,ImageElement,ShapeElement} from '../postDocument'
import {resolveColor} from '../postDocument'
import {normalizeColor} from './creativeColors'
import {creativeFramePreset} from './creativeFrameCatalog'
import {polygonOf} from './shapes'

export interface FrameSurface {kind:'rect'|'ellipse'|'polygon';radius?:number;points?:[number,number][]}
export const RECT_FRAME:FrameSurface={kind:'rect'}
export function frameSurface(el:ShapeElement|ImageElement,shortSide:number):FrameSurface{
 const kind=el.type==='shape'?el.shape:el.mask??'none'
 if(kind==='ellipse'||kind==='circle')return {kind:'ellipse'}
 const points=polygonOf(kind)
 if(points)return {kind:'polygon',points}
 return {kind:'rect',radius:(kind==='rounded'&&!el.cornerRadius ? .04 : (el.cornerRadius??0))*shortSide}
}
export interface FramePrimitive {d:string;color:string;stroke:number;fill:boolean;dash?:number[];cap?:'round'|'butt'}
export interface FrameArtwork {clip:string;items:FramePrimitive[];opacity:number}
const n=(v:number)=>String(Math.round(v*1000)/1000)
const pt=(x:number,y:number)=>n(x)+' '+n(y)
const line=(x:number,y:number,a:number,b:number)=>'M '+pt(x,y)+' L '+pt(a,b)
const poly=(points:[number,number][],close=true)=>points.length?'M '+points.map(([x,y])=>pt(x,y)).join(' L ')+(close?' Z':''):''
const diamond=(x:number,y:number,r:number)=>poly([[x,y-r],[x+r,y],[x,y+r],[x-r,y]])
const circle=(x:number,y:number,r:number)=>'M '+pt(x-r,y)+' A '+pt(r,r)+' 0 1 0 '+pt(x+r,y)+' A '+pt(r,r)+' 0 1 0 '+pt(x-r,y)+' Z'
function rectPath(x:number,y:number,w:number,h:number,r=0){
 r=Math.max(0,Math.min(r,w/2,h/2))
 if(!r)return poly([[x,y],[x+w,y],[x+w,y+h],[x,y+h]])
 return 'M '+pt(x+r,y)+' H '+n(x+w-r)+' Q '+pt(x+w,y)+' '+pt(x+w,y+r)+' V '+n(y+h-r)+' Q '+pt(x+w,y+h)+' '+pt(x+w-r,y+h)+' H '+n(x+r)+' Q '+pt(x,y+h)+' '+pt(x,y+h-r)+' V '+n(y+r)+' Q '+pt(x,y)+' '+pt(x+r,y)+' Z'
}
function contour(surface:FrameSurface,w:number,h:number,inset:number,radius:number){
 const x=inset,y=inset,W=Math.max(.001,w-2*inset),H=Math.max(.001,h-2*inset)
 if(surface.kind==='ellipse')return 'M '+pt(x,y+H/2)+' A '+pt(W/2,H/2)+' 0 1 0 '+pt(x+W,y+H/2)+' A '+pt(W/2,H/2)+' 0 1 0 '+pt(x,y+H/2)+' Z'
 if(surface.kind==='polygon'&&surface.points)return poly(surface.points.map(([a,b])=>[x+a*W,y+b*H]))
 return rectPath(x,y,W,H,Math.max(radius,(surface.radius??0)-inset))
}
/** Every style is generated from the actual surface dimensions (not a fixed bitmap). */
export function frameArtwork(frame:CreativeFrameOverlay,w:number,h:number,surface:FrameSurface=RECT_FRAME,tokens?:BrandTokens):FrameArtwork|null{
 const p=creativeFramePreset(frame.id),s=Math.min(w,h)
 if(!p||!Number.isFinite(s)||s<=0||frame.opacity<=0)return null
 const primary=normalizeColor(resolveColor(frame.primary,tokens))??'#665a46',accent=normalizeColor(resolveColor(frame.accent,tokens))??'#bba36c'
 const t=Math.max(.05,s*frame.thickness),g=s*frame.gap
 const m=Math.min(s*.25,Math.max(t/2+.001,s*frame.inset)),r=Math.min(s*.22,s*frame.corner)
 const X=w-m,Y=h-m
 const items:FramePrimitive[]=[]
 const add=(d:string,color=primary,stroke=t,dash?:number[],cap:'round'|'butt'='round')=>{if(d)items.push({d,color,stroke,fill:false,dash,cap})}
 const fill=(d:string,color=accent)=>items.push({d,color,stroke:0,fill:true})
 const ring=(offset=0,color=primary,stroke=t,dash?:number[],rad=0,cap:'round'|'butt'='round')=>{const inset=Math.min(s*.44,m+offset);add(contour(surface,w,h,inset,rad),color,stroke,dash,cap)}
 const corners=(fn:(x:number,y:number,dx:number,dy:number)=>void)=>{fn(m,m,1,1);fn(X,m,-1,1);fn(X,Y,-1,-1);fn(m,Y,1,-1)}
 const cornerLine=(x:number,y:number,dx:number,dy:number,length=r,offset=0)=>poly([[x+dx*offset,y+dy*(length+offset)],[x+dx*offset,y+dy*offset],[x+dx*(length+offset),y+dy*offset]],false)
 const edgeSamples=(pitch:number,fn:(x:number,y:number,horizontal:boolean,i:number)=>void)=>{
  const a=Math.max(1,Math.min(120,Math.round((X-m)/pitch))),b=Math.max(1,Math.min(120,Math.round((Y-m)/pitch)))
  for(let i=0;i<a;i++){const x=m+(i+.5)*(X-m)/a;fn(x,m,true,i);fn(x,Y,true,i)}
  for(let i=0;i<b;i++){const y=m+(i+.5)*(Y-m)/b;fn(m,y,false,i);fn(X,y,false,i)}
 }
 let id=p.id
 // When the photograph is re-masked, ornament styles become an elegant double contour.
 // This keeps the selected style stored and restores its full detail when a rectangle returns.
 if(surface.kind!=='rect'&&!p.contour)id='double'
 switch(id){
  case 'hairline':case 'bold':ring();break
  case 'double':ring();ring(g,accent,t*.72);break
  case 'triple':ring();ring(g,accent,t*.65);ring(g*2,primary,t*.7);break
  case 'rounded':ring(0,primary,t,undefined,r);break
  case 'dashed':ring(0,primary,t,[Math.max(t*2,g),Math.max(t,g*.55)]);break
  case 'stitch':ring(0,primary,t,[Math.max(t*2,g),Math.max(t,g*.55)],0,'butt');ring(g,accent,t*.45);break
  case 'beaded':ring(0,primary,t,[.001,Math.max(t*2,g)]);ring(g,accent,t*.4);break
  case 'crop':corners((x,y,dx,dy)=>add(cornerLine(x,y,dx,dy)));break
  case 'corner-double':corners((x,y,dx,dy)=>{add(cornerLine(x,y,dx,dy));add(cornerLine(x,y,dx,dy,r*.67,g),accent,t*.65)});break
  case 'top-bottom':add(line(m,m,X,m));add(line(m,Y,X,Y));add(line(m,m+g,X,m+g),accent,t*.6);add(line(m,Y-g,X,Y-g),accent,t*.6);break
  case 'side-rules':add(line(m,m,m,Y));add(line(X,m,X,Y));add(line(m+g,m,m+g,Y),accent,t*.6);add(line(X-g,m,X-g,Y),accent,t*.6);break
  case 'offset':add(rectPath(m,m,w-2*m-g,h-2*m-g));add(rectPath(m+g,m+g,w-2*m-g,h-2*m-g),accent,t*.65);break
  case 'open-edge':add(poly([[m,m+r],[m,m],[X,m],[X,Y-r]],false));add(poly([[X,Y-r*.5],[X,Y],[m,Y],[m,m+r*1.5]],false),accent,t*.6);break
  case 'deco-chamfer':{
   const chamfer=(q:number,R:number)=>poly([[q+R,q],[w-q-R,q],[w-q,q+R],[w-q,h-q-R],[w-q-R,h-q],[q+R,h-q],[q,h-q-R],[q,q+R]])
   add(chamfer(m,r));add(chamfer(Math.min(s*.4,m+g),r*.75),accent,t*.65);break
  }
  case 'deco-stepped':{
   ring();corners((x,y,dx,dy)=>{const a=r*.42;add(poly([[x+dx*g,y+dy*r],[x+dx*g,y+dy*a],[x+dx*a,y+dy*a],[x+dx*a,y+dy*g],[x+dx*r,y+dy*g]],false),accent,t*.75);add(cornerLine(x,y,dx,dy,r*.45,g*1.7),primary,t*.65)});break
  }
  case 'deco-fan':ring(0,primary,t*.6);corners((x,y,dx,dy)=>{for(let i=0;i<=5;i++){const a=Math.PI/2*i/5;add(line(x+dx*g,y+dy*g,x+dx*r*Math.cos(a),y+dy*r*Math.sin(a)),i%2?accent:primary,t*.65)}});break
  case 'deco-diamond':ring();ring(g,accent,t*.5);corners((x,y,dx,dy)=>{add(diamond(x+dx*g*1.5,y+dy*g*1.5,r*.25),accent,t*.8)});for(const [x,y] of [[w/2,m],[w/2,Y],[m,h/2],[X,h/2]])fill(diamond(x,y,r*.15));break
  case 'deco-sun':ring(g,accent,t*.65);corners((x,y,dx,dy)=>{for(let i=0;i<=8;i++){const a=Math.PI/2*i/8;add(line(x+dx*r*.16*Math.cos(a),y+dy*r*.16*Math.sin(a),x+dx*r*Math.cos(a),y+dy*r*Math.sin(a)),primary,t*.55)}fill(circle(x+dx*g*.35,y+dy*g*.35,t*1.3))});break
  case 'deco-arch':{
   const arch=(q:number)=>{const rr=Math.min(r*2,(w-2*q)/2,(h-2*q)/2);return 'M '+pt(q,h-q)+' V '+n(q+rr)+' Q '+pt(q,q)+' '+pt(q+rr,q)+' H '+n(w-q-rr)+' Q '+pt(w-q,q)+' '+pt(w-q,q+rr)+' V '+n(h-q)+' Z'}
   add(arch(m));add(arch(Math.min(s*.4,m+g)),accent,t*.65);break
  }
  case 'heritage-flourish':ring(0,primary,t*.55);corners((x,y,dx,dy)=>{
   add('M '+pt(x+dx*r,y+dy*g)+' C '+pt(x+dx*r*.45,y+dy*g)+' '+pt(x+dx*g,y+dy*r*.7)+' '+pt(x+dx*g,y+dy*r)+' M '+pt(x+dx*r*.75,y+dy*g*1.5)+' Q '+pt(x+dx*r*.25,y+dy*r*.25)+' '+pt(x+dx*g*1.5,y+dy*r*.75),accent,t*.8)
   fill(diamond(x+dx*r*.28,y+dy*r*.28,r*.095))
  });break
  case 'heritage-scallop':{
   ring(g,accent,t*.5)
   const a=Math.max(2,Math.min(120,Math.round((X-m)/Math.max(g*2,r*.5)))),b=Math.max(2,Math.min(120,Math.round((Y-m)/Math.max(g*2,r*.5))))
   for(let i=0;i<a;i++){const x=m+i*(X-m)/a,z=m+(i+1)*(X-m)/a;add('M '+pt(x,m)+' Q '+pt((x+z)/2,m+g)+' '+pt(z,m));add('M '+pt(x,Y)+' Q '+pt((x+z)/2,Y-g)+' '+pt(z,Y))}
   for(let i=0;i<b;i++){const y=m+i*(Y-m)/b,z=m+(i+1)*(Y-m)/b;add('M '+pt(m,y)+' Q '+pt(m+g,(y+z)/2)+' '+pt(m,z));add('M '+pt(X,y)+' Q '+pt(X-g,(y+z)/2)+' '+pt(X,z))}
   break
  }
  case 'heritage-vine':ring(0,primary,t*.55);edgeSamples(Math.max(g*3,r*.32),(x,y,H,i)=>{const sign=i%2?1:-1,L=Math.max(t*3,g*.8);const a=H?x+L*sign:x+(x<w/2?L:-L),b=H?y+(y<h/2?L:-L):y+L*sign;const d='M '+pt(x,y)+' Q '+pt(a,y)+' '+pt(a,b)+' Q '+pt(x,b)+' '+pt(x,y)+' Z';add(d,accent,t*.65)});break
  case 'heritage-scroll':ring(0,primary,t*.6);corners((x,y,dx,dy)=>{
   add('M '+pt(x+dx*r,y+dy*g)+' C '+pt(x+dx*r*.1,y+dy*g)+' '+pt(x+dx*g,y+dy*r*.1)+' '+pt(x+dx*g,y+dy*r)+' C '+pt(x+dx*g,y+dy*r*.48)+' '+pt(x+dx*r*.9,y+dy*r*.45)+' '+pt(x+dx*r*.5,y+dy*r*.25),accent,t*.8)
   fill(circle(x+dx*r*.5,y+dy*r*.25,t*1.3))
  });break
  case 'heritage-rosette':ring(0,primary,t*.55);corners((x,y,dx,dy)=>{const cx=x+dx*g*1.25,cy=y+dy*g*1.25;for(let i=0;i<8;i++){const a=i*Math.PI/4;add(circle(cx+Math.cos(a)*r*.16,cy+Math.sin(a)*r*.16,r*.105),accent,t*.65)}fill(circle(cx,cy,t*1.2))});break
  case 'heritage-trellis':ring(0,primary,t*.55);ring(g*1.5,accent,t*.55);edgeSamples(Math.max(g*2.2,r*.25),(x,y,H,i)=>{const xx=H?x:x+(x<w/2?g*.75:-g*.75),yy=H?y+(y<h/2?g*.75:-g*.75):y;add(diamond(xx,yy,g*.68),i%2?primary:accent,t*.6)});break
  case 'ticket':ring(0,primary,t*.55);ring(g,accent,t*.45,[t*.8,g]);edgeSamples(Math.max(g*3.5,r*.65),(x,y)=>fill(circle(x,y,Math.max(t*1.2,g*.28))));break
  case 'squiggle':{
   const wave=(a:number,b:number,c:number,d:number,H:boolean)=>{const length=Math.hypot(c-a,d-b),k=Math.max(2,Math.min(120,Math.round(length/Math.max(g*2,.001))));let str='M '+pt(a,b);for(let i=0;i<k;i++){const f=(i+.5)/k,j=(i+1)/k,step=(i%2?1:-1)*g*.48;str+=' Q '+pt(a+(c-a)*f+(H?0:step),b+(d-b)*f+(H?step:0))+' '+pt(a+(c-a)*j,b+(d-b)*j)}return str}
   add(wave(m,m,X,m,true));add(wave(m,Y,X,Y,true),accent);add(wave(m,m,m,Y,false));add(wave(X,m,X,Y,false),accent);break
  }
  case 'checker':ring(0,accent,t);ring(0,primary,t,[Math.max(g,t*2),Math.max(g,t*2)],0,'butt');break
  case 'ribbon':ring(g,primary,t*.55);corners((x,y,dx,dy)=>{fill(poly([[x,y+dy*r],[x,y+dy*r*.64],[x+dx*r*.64,y],[x+dx*r,y]]));add(cornerLine(x,y,dx,dy,r),primary,t*.6)});break
 }
 return {clip:contour(surface,w,h,0,0),items,opacity:frame.opacity}
}
