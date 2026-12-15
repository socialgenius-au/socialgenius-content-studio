import {resolveColor,type BrandTokens,type TextureOverlay} from '../postDocument'
import type {Ctx2D,DrawableImage} from './rasterize'
import {textureUrl} from './textureCatalog'

/** Browser raster tile tint; saved documents retain only the preset ID and editable pigment. */
const tileCache=new WeakMap<object,Map<string,HTMLCanvasElement>>()
function tintedTile(img:DrawableImage,tint:string,intensity:number):HTMLCanvasElement|null{
 if(typeof document==='undefined')return null
 let cache=tileCache.get(img)
 if(!cache){cache=new Map();tileCache.set(img,cache)}
 const key=tint+':'+intensity
 const hit=cache.get(key);if(hit)return hit
 const tile=document.createElement('canvas');tile.width=img.width;tile.height=img.height
 const c=tile.getContext('2d');if(!c)return null
 for(let i=0;i<intensity;i++)c.drawImage(img as CanvasImageSource,0,0)
 c.globalCompositeOperation='source-in';c.fillStyle=tint;c.fillRect(0,0,tile.width,tile.height)
 if(cache.size>=12)cache.clear()
 cache.set(key,tile);return tile
}
/** Caller clips the surface; rotate the repeated tile about the surface centre. */
export function drawTexture(ctx:Ctx2D,texture:TextureOverlay,b:{x:number;y:number;w:number;h:number},S:number,images:Map<string,DrawableImage|null>,tokens?:BrandTokens){
 const url=textureUrl(texture.id),img=url?images.get(url):null
 if(!img||texture.opacity<=0)return
 const tint=resolveColor(texture.tint,tokens),size=S*texture.scale,extent=Math.hypot(b.w,b.h)/2+size
 const x=-size/2+texture.position.x*S,y=-size/2+texture.position.y*S
 ctx.save()
 ctx.globalAlpha*=texture.opacity
 ctx.translate(b.x+b.w/2,b.y+b.h/2);ctx.rotate(texture.rotation*Math.PI/180)
 if(ctx.drawTexturePattern)ctx.drawTexturePattern(img,tint,texture.intensity,texture.blend,size,x,y,extent)
 else{
  const tile=tintedTile(img,tint,texture.intensity)
  if(tile){
   ctx.globalCompositeOperation=texture.blend==='normal'?'source-over':texture.blend
   const startX=x+Math.floor((-extent-x)/size)*size,startY=y+Math.floor((-extent-y)/size)*size
   for(let ty=startY;ty<extent;ty+=size)for(let tx=startX;tx<extent;tx+=size)ctx.drawImage(tile,0,0,tile.width,tile.height,tx,ty,size,size)
  }
 }
 ctx.restore()
}
