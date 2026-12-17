import type {ArtisticPatternOverlay,BrandTokens} from '../postDocument'
import type {Ctx2D} from './rasterize'
import {patternGeometry,patternPaint,type PatternPaint} from './artisticPatternPaint'
const cache=new Map<string,HTMLCanvasElement>()
function tile(a:PatternPaint,w:number,h:number){
 const factor=Math.min(1,2048/Math.max(w,h))
 const W=Math.max(1,Math.ceil(w*factor)),H=Math.max(1,Math.ceil(h*factor))
 const key=JSON.stringify([a.p.id,a.colors,a.ground,a.gapX,a.gapY,a.stroke,W,H])
 const hit=cache.get(key);if(hit)return hit
 const c=document.createElement('canvas');c.width=W;c.height=H
 const ctx=c.getContext('2d');if(!ctx)return null
 ctx.scale(W/a.width,H/a.height)
 if(a.ground){ctx.fillStyle=a.ground;ctx.fillRect(0,0,a.width,a.height)}
 ctx.translate(a.gapX/2,a.gapY/2);ctx.beginPath();ctx.rect(0,0,a.p.width,a.p.height);ctx.clip()
 ctx.lineWidth=a.stroke
 ctx.lineCap=a.p.mode==='stroke-join'?'round':'butt';ctx.lineJoin=a.p.mode==='stroke-join'?'round':'miter'
 a.p.paths.forEach((paths,i)=>{ctx.fillStyle=a.colors[i];ctx.strokeStyle=a.colors[i];paths.forEach(d=>{const path=new Path2D(d);if(a.p.mode==='fill')ctx.fill(path);else ctx.stroke(path)})})
 if(cache.size>=12)cache.clear();cache.set(key,c);return c
}
export function drawArtisticPattern(ctx:Ctx2D,pattern:ArtisticPatternOverlay,b:{x:number;y:number;w:number;h:number},S:number,tokens?:BrandTokens){
 const a=patternPaint(pattern,tokens);if(!a||pattern.opacity<=0)return
 const {w,h,x,y}=patternGeometry(a.p,pattern,S)
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return
 const extent=Math.hypot(b.w,b.h)/2+Math.max(w,h)
 ctx.save();ctx.globalAlpha*=pattern.opacity;ctx.translate(b.x+b.w/2,b.y+b.h/2);ctx.rotate(pattern.rotation*Math.PI/180)
 if(ctx.drawArtisticPattern)ctx.drawArtisticPattern(a,w,h,x,y,extent)
 else if(typeof document!=='undefined'&&typeof Path2D!=='undefined'){
  const c=tile(a,w,h),native=ctx as CanvasRenderingContext2D
  if(c){
   const brush=typeof native.createPattern==='function'?native.createPattern(c,'repeat'):null
   if(brush&&typeof brush.setTransform==='function'&&typeof DOMMatrix!=='undefined'){
    brush.setTransform(new DOMMatrix().translate(x,y).scale(w/c.width,h/c.height));ctx.fillStyle=brush;ctx.fillRect(-extent,-extent,extent*2,extent*2)
   }else for(let ty=y+Math.floor((-extent-y)/h)*h;ty<extent;ty+=h)for(let tx=x+Math.floor((-extent-x)/w)*w;tx<extent;tx+=w)ctx.drawImage(c,0,0,c.width,c.height,tx,ty,w,h)
  }
 }
 ctx.restore()
}
