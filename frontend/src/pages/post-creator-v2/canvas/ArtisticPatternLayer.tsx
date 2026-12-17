import type {CSSProperties} from 'react'
import type {ArtisticPatternOverlay,BrandTokens} from '../../../lib/postDocument'
import {artisticPatternPreset} from '../../../lib/carousel/artisticPatternCatalog'
import {patternTileCss} from '../../../lib/carousel/artisticPatternPaint'
export default function ArtisticPatternLayer({pattern,tokens,clip}:{pattern:ArtisticPatternOverlay;tokens?:BrandTokens;clip?:CSSProperties}){
 const p=artisticPatternPreset(pattern.id)
 if(!p||pattern.opacity<=0)return null
 const w=pattern.scale*(1+pattern.spacing)*100,h=w*p.height/p.width
 return <div aria-hidden data-artistic-pattern={pattern.id} style={{position:'absolute',inset:0,overflow:'hidden',pointerEvents:'none',opacity:pattern.opacity,...clip}}>
  <div style={{position:'absolute',width:'300cqmax',height:'300cqmax',left:'50%',top:'50%',transform:`translate(-50%,-50%) rotate(${pattern.rotation}deg)`,backgroundImage:patternTileCss(pattern,tokens),backgroundSize:`${w}cqmin ${h}cqmin`,backgroundPosition:`calc(50% + ${pattern.position.x*100}cqmin) calc(50% + ${pattern.position.y*100}cqmin)`}}/>
 </div>
}
