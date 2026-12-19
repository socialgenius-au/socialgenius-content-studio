// Local, deterministic approximation of stacked raster logos. The source is never modified.
export type RGB=[number,number,number]
export type Bounds={x:number;y:number;w:number;h:number}
export type Trace={w:number;h:number;labels:Int8Array;colors:[string,string,string,string];split1:number;split2:number;confident:boolean;crop:Bounds}
const distance=(a:RGB,b:RGB)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2
const median=(a:number[])=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]??255
const lum=(a:RGB)=>.2126*a[0]+.7152*a[1]+.0722*a[2]
const hex=(a:RGB)=>'#'+a.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('').toUpperCase()
export function traceLogo(pixels:Uint8ClampedArray,width:number,height:number):Trace {
 if(width<5||height<5||pixels.length!==width*height*4)throw Error('Invalid image.')
 const edge:RGB[]=[]
 let transparent=0
 const read=(i:number):RGB=>[pixels[i*4],pixels[i*4+1],pixels[i*4+2]]
 for(let y=0;y<height;y+=Math.max(1,Math.floor(height/150)))for(let x=0;x<width;x+=Math.max(1,Math.floor(width/150)))if(x<=2||y<=2||x>=width-4||y>=height-4){const i=y*width+x;if(pixels[i*4+3]<100)transparent++;else edge.push(read(i))}
 const bg:RGB=[median(edge.map(v=>v[0])),median(edge.map(v=>v[1])),median(edge.map(v=>v[2]))]
 const alphaBg=transparent>edge.length
 const raw=new Int8Array(width*height).fill(-1)
 let left=width,right=-1,top=height,bottom=-1
 const samples:RGB[]=[]
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x,a=pixels[i*4+3];if(a<100||(!alphaBg&&distance(read(i),bg)<65**2))continue;raw[i]=0;if(i%5===0)samples.push(read(i));left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}
 if(samples.length<12||right-left<5||bottom-top<5)throw Error('Could not isolate the logo. Try a clean, tightly cropped logo with a flat or transparent background.')
 const w=right-left+1,h=bottom-top+1
 // Quantise three foreground colours. Start with the darkest sample then farthest colours.
 const dark=samples.reduce((a,b)=>lum(a)<lum(b)?a:b)
 const centers:RGB[]=[dark]
 while(centers.length<3){const candidate=samples.reduce((best,c)=>Math.min(...centers.map(v=>distance(v,c)))>Math.min(...centers.map(v=>distance(v,best)))?c:best);centers.push(candidate)}
 for(let iter=0;iter<9;iter++){const sums=centers.map(()=>[0,0,0,0]);for(const p of samples){let k=0;for(let j=1;j<3;j++)if(distance(p,centers[j])<distance(p,centers[k]))k=j;for(let j=0;j<3;j++)sums[k][j]+=p[j];sums[k][3]++}sums.forEach((s,i)=>{if(s[3])centers[i]=[s[0]/s[3],s[1]/s[3],s[2]/s[3]]})}
 centers.sort((a,b)=>lum(a)-lum(b))
 const labels=new Int8Array(w*h).fill(-1),rows=new Uint32Array(h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y+top)*width+x+left;if(raw[i]<0)continue;const p=read(i);let k=0;for(let j=1;j<3;j++)if(distance(p,centers[j])<distance(p,centers[k]))k=j;labels[y*w+x]=k;rows[y]++}
 const groups:{start:number;end:number}[]=[]
 for(let y=0;y<h;y++)if(rows[y]>Math.max(1,w*.004)){const g=groups[groups.length-1];if(g&&y-g.end<=3)g.end=y;else groups.push({start:y,end:y})}
 const major=groups.filter(g=>g.end-g.start>=Math.max(2,h*.018))
 const confident=major.length===3
 const split1=confident?Math.round((major[0].end+major[1].start)*50/h):60
 const split2=confident?Math.round((major[1].end+major[2].start)*50/h):85
 return {w,h,labels,colors:[hex(centers[0]),hex(centers[1]),hex(centers[2]),hex(bg)],split1:Math.max(1,Math.min(97,split1)),split2:Math.max(split1+1,Math.min(99,split2)),confident,crop:{x:left,y:top,w,h}}
}
export function layers(t:Trace,split1:number,split2:number){
 const boundaries=[0,Math.round(t.h*split1/100),Math.round(t.h*split2/100),t.h]
 return boundaries.slice(0,3).map((start,g)=>{
  const end=boundaries[g+1],paths=['','',''],active=new Map<string,{x:number;y:number;w:number;h:number;k:number}>(),bounds:Bounds={x:t.w,y:end,w:0,h:0};let right=-1,bottom=-1;const counts=[0,0,0]
  const flush=(r:{x:number;y:number;w:number;h:number;k:number})=>{paths[r.k]+='M'+r.x+' '+r.y+'h'+r.w+'v'+r.h+'h-'+r.w+'Z'}
  for(let y=start;y<end;y++){const seen=new Set<string>();for(let x=0;x<t.w;){const k=t.labels[y*t.w+x];let e=x+1;while(e<t.w&&t.labels[y*t.w+e]===k)e++;if(k>=0){counts[k]+=e-x;bounds.x=Math.min(bounds.x,x);bounds.y=Math.min(bounds.y,y);right=Math.max(right,e);bottom=Math.max(bottom,y+1);const key=k+':'+x+':'+(e-x);seen.add(key);const r=active.get(key);if(r)r.h++;else active.set(key,{x,y,w:e-x,h:1,k})}x=e}
   for(const [key,r] of active)if(!seen.has(key)){flush(r);active.delete(key)}
  }
  for(const r of active.values())flush(r)
  bounds.w=Math.max(0,right-bounds.x);bounds.h=Math.max(0,bottom-bounds.y)
  const ink=counts.indexOf(Math.max(...counts))
  return {paths,bounds,ink}
 })
}
