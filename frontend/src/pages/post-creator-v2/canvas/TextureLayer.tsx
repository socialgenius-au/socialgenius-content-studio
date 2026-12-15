import type {CSSProperties} from 'react'
import {resolveColor,type TextureOverlay,type BrandTokens} from '../../../lib/postDocument'
import {textureUrl} from '../../../lib/carousel/textureCatalog'
/** A separate alpha-mask pigment layer. It never alters underlying image pixels or gradient stops. */
export default function TextureLayer({texture,tokens,clip}:{texture:TextureOverlay;tokens?:BrandTokens;clip?:CSSProperties}){
 const url=textureUrl(texture.id)
 if(!url||texture.opacity<=0)return null
 const size=texture.scale*100+'cqmin'
 const mask:CSSProperties={position:'absolute',inset:0,backgroundColor:resolveColor(texture.tint,tokens),maskImage:`url("${url}")`,maskRepeat:'repeat',maskSize:`${size} ${size}`,maskPosition:`calc(50% + ${texture.position.x*100}cqmin) calc(50% + ${texture.position.y*100}cqmin)`}
 return <div aria-hidden data-texture-id={texture.id} style={{position:'absolute',inset:0,overflow:'hidden',pointerEvents:'none',opacity:texture.opacity,mixBlendMode:texture.blend,...clip}}>
  <div style={{position:'absolute',inset:'-150%',width:'400%',height:'400%',transform:`rotate(${texture.rotation}deg)`}}>{Array.from({length:texture.intensity},(_,i)=><div key={i} style={mask}/>)}</div>
 </div>
}
