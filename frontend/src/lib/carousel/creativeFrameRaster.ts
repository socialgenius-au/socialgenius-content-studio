import type {CreativeFrameOverlay,BrandTokens} from '../postDocument'
import {frameArtwork,RECT_FRAME,type FrameSurface} from './creativeFramePaint'
import type {Ctx2D} from './rasterize'
// No images or remote resources: the same paths are painted by screen SVG, native canvas and editable SVG export.
export function drawCreativeFrame(ctx:Ctx2D,frame:CreativeFrameOverlay,b:{x:number;y:number;w:number;h:number},surface:FrameSurface=RECT_FRAME,tokens?:BrandTokens){
 const art=frameArtwork(frame,b.w,b.h,surface,tokens);if(!art)return
 ctx.save();ctx.translate(b.x,b.y);ctx.globalAlpha*=art.opacity
 if(ctx.drawCreativeFrame)ctx.drawCreativeFrame(art)
 else if(typeof Path2D!=='undefined'){
  const native=ctx as CanvasRenderingContext2D
  native.clip(new Path2D(art.clip))
  native.lineJoin='round'
  for(const p of art.items){const path=new Path2D(p.d);if(p.fill){native.fillStyle=p.color;native.fill(path)}else{native.strokeStyle=p.color;native.lineWidth=p.stroke;native.lineCap=p.cap??'round';native.setLineDash(p.dash??[]);native.stroke(path)}}
 }
 ctx.restore()
}
