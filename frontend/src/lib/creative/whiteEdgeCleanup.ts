/** Remove light, nearly neutral pixels connected to the transparent exterior of
 * an already-cut-out image. Do not whiten, recolour, or globally delete logo
 * whites. Exterior white product features may also be affected: require preview. */
export function cleanWhiteEdgePixels(input:Uint8ClampedArray,width:number,height:number,strength=55):{pixels:Uint8ClampedArray;changed:number}{
 const count=width*height
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||count>12_000_000||input.length!==count*4)throw Error('Choose an image under 12 megapixels.')
 if(!Number.isFinite(strength))throw Error('Invalid cleanup strength.')
 const s=Math.max(0,Math.min(100,strength))/100
 const output=new Uint8ClampedArray(input)
 if(!s)return {pixels:output,changed:0}
 const minLight=252-64*s,maxChroma=9+34*s
 const visited=new Uint8Array(count),queue=new Int32Array(count)
 let head=0,tail=0,changed=0
 const pass=(p:number)=>{
  const i=p*4,r=input[i],g=input[i+1],b=input[i+2]
  if(input[i+3]<=8)return true
  const lo=Math.min(r,g,b),hi=Math.max(r,g,b)
  return lo>=minLight&&hi-lo<=maxChroma
 }
 const push=(p:number,seed=false)=>{
  if(visited[p]||!(seed?input[p*4+3]<=8:pass(p)))return
  visited[p]=1;queue[tail++]=p
 }
 // Seed only from actual exterior alpha; a solid white photo needs the full
 // background-removal workflow, not this cutout cleanup.
 for(let x=0;x<width;x++){push(x,true);push((height-1)*width+x,true)}
 for(let y=1;y<height-1;y++){push(y*width,true);push(y*width+width-1,true)}
 if(!tail)throw Error('This tool requires a transparent cutout. Use Remove BG first.')
 while(head<tail){
  const p=queue[head++],i=p*4,a=input[i+3],x=p%width
  if(a>8){
   const lo=Math.min(input[i],input[i+1],input[i+2]),chroma=Math.max(input[i],input[i+1],input[i+2])-lo
   // Feather the boundary on the least-white or most-coloured candidates.
   const light=Math.min(1,Math.max(0,(lo-minLight)/10)),neutral=Math.min(1,Math.max(0,(maxChroma-chroma)/6))
   output[i+3]=Math.round(a*(1-Math.min(light,neutral)))
   if(output[i+3]!==a)changed++
  }
  if(x>0)push(p-1);if(x<width-1)push(p+1);if(p>=width)push(p-width);if(p<count-width)push(p+width)
 }
 return {pixels:output,changed}
}
