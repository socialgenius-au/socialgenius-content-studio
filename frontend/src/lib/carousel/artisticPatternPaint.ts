import {resolveColor,type BrandTokens,type ArtisticPatternOverlay} from '../postDocument'
import {normalizeColor} from './creativeColors'
import {artisticPatternPreset,type ArtisticPatternPreset} from './artisticPatternCatalog'
const safeColor=(s:string)=>normalizeColor(s)??'#777777'
export function patternPaint(pattern:ArtisticPatternOverlay,tokens?:BrandTokens){
 const p=artisticPatternPreset(pattern.id)
 if(!p)return null
 const colors=p.paths.map((_,i)=>safeColor(resolveColor(pattern.colors[i]??p.colors[i],tokens)))
 const ground=pattern.ground===undefined?undefined:safeColor(resolveColor(pattern.ground,tokens))
 const gapX=p.width*pattern.spacing,gapY=p.height*pattern.spacing
 return {p,colors,ground,gapX,gapY,width:p.width+gapX,height:p.height+gapY,stroke:Math.min(p.width,p.height)*pattern.strokeWidth}
}
export type PatternPaint=NonNullable<ReturnType<typeof patternPaint>>
export function patternTileMarkup(a:PatternPaint):string{
 const {p,colors,ground,gapX,gapY,width,height,stroke}=a
 return (ground?`<rect width="${width}" height="${height}" fill="${ground}"/>`:'')+
 `<svg x="${gapX/2}" y="${gapY/2}" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}" overflow="hidden">`+
 p.paths.map((paths,i)=>`<g ${p.mode==='fill'?`fill="${colors[i]}"`:`fill="none" stroke="${colors[i]}" stroke-width="${stroke}"${p.mode==='stroke-join'?' stroke-linecap="round" stroke-linejoin="round"':''}`}>${paths.map(d=>`<path d="${d}"/>`).join('')}</g>`).join('')+'</svg>'
}
export function patternTileCss(pattern:ArtisticPatternOverlay,tokens?:BrandTokens){
 const a=patternPaint(pattern,tokens);if(!a)return 'none'
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${a.width}" height="${a.height}" viewBox="0 0 ${a.width} ${a.height}">${patternTileMarkup(a)}</svg>`
 return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
export function patternGeometry(p:ArtisticPatternPreset,pattern:ArtisticPatternOverlay,S:number){
 const w=S*pattern.scale*(1+pattern.spacing),h=w*p.height/p.width
 return {w,h,x:-w/2+pattern.position.x*S,y:-h/2+pattern.position.y*S}
}
