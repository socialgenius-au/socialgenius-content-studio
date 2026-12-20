/** Remove a uniform logo matte, including enclosed letter holes. Preserve existing alpha.
 * Estimate antialiased edge coverage against nearby solid ink rather than deleting those pixels.
 * This is intentionally not a photographic background remover. */
export function transparentLogoPixels(input:Uint8ClampedArray,width:number,height:number,tolerance=24):Uint8ClampedArray{
 if(width<2||height<2||input.length!==width*height*4)throw Error('Logo image is too small.')
 const output=new Uint8ClampedArray(input),corners=[0,width-1,(height-1)*width,width*height-1].map(p=>p*4)
 if(corners.every(i=>input[i+3]<10))return output
 if(corners.some(i=>input[i+3]<250))throw Error('The logo does not have a consistent solid background.')
 const matte=[0,1,2].map(c=>corners.reduce((sum,i)=>sum+input[i+c],0)/4)
 const dist=(i:number)=>Math.max(...matte.map((v,c)=>Math.abs(input[i+c]-v)))
 const tol=Math.max(0,Math.min(80,tolerance))
 if(corners.some(i=>dist(i)>Math.max(4,tol)))throw Error('The corners have different colours. Adjust tolerance or use the existing image masking tools.')
 // Use a tight clear-matte test for neighbours; tolerance is applied to residual unmatched matte pixels.
 const count=width*height,delta=new Uint8Array(count)
 for(let p=0;p<count;p++)delta[p]=Math.round(dist(p*4))
 for(let p=0;p<count;p++){
  const i=p*4,d=delta[p]
  if(input[i+3]!==255)continue
  if(d<=1){output[i+3]=0;continue}
  // Avoid altering solid ink or interiors. Only reconstruct an edge if an actual matte pixel
  // and a stronger, colour-consistent ink pixel are nearby.
  const x=p%width,y=Math.floor(p/width)
  let nearMatte=false, best:{alpha:number;rgb:number[];error:number}|undefined
  if(d<=Math.max(120,tol*3)){
   for(let dy=-2;dy<=2&&!nearMatte;dy++)for(let dx=-2;dx<=2;dx++){
    const nx=x+dx,ny=y+dy;if(nx>=0&&nx<width&&ny>=0&&ny<height&&delta[ny*width+nx]<=Math.max(2,Math.min(tol,8)))nearMatte=true
   }
   if(nearMatte)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
    const nx=x+dx,ny=y+dy;if(nx<0||nx>=width||ny<0||ny>=height)continue
    const q=ny*width+nx,j=q*4
    if(input[j+3]!==255||delta[q]<Math.max(d*1.2,tol+8,18))continue
    const ink=matte.map((v,c)=>input[j+c]-v),mixed=matte.map((v,c)=>input[i+c]-v)
    const a=ink.reduce((s,v,c)=>s+v*mixed[c],0)/ink.reduce((s,v)=>s+v*v,0)
    if(a<=0||a>=.96)continue
    const error=Math.max(...ink.map((v,c)=>Math.abs(mixed[c]-a*v)))
    if(error>Math.max(3,tol*.25)||best&&error>=best.error)continue
    best={alpha:a,rgb:[0,1,2].map(c=>(input[i+c]-(1-a)*matte[c])/a),error}
   }
  }
  if(best){best.rgb.forEach((v,c)=>{output[i+c]=v});output[i+3]=Math.round(best.alpha*255)}
  else if(d<=tol)output[i+3]=0
 }
 return output
}
