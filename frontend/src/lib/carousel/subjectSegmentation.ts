// Dependency-free, local foreground proposals. This is image segmentation, not
// a semantic classifier. A user must review the editable contours before applying.
import type {Point} from '../postDocument'
export interface SubjectProposal {points:Point[]; coverage:number}
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
export function segmentSubjects(pixels:Uint8ClampedArray,w:number,h:number,sensitivity=.5):SubjectProposal[]{
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<4||h<4||w*h>65536||pixels.length!==w*h*4)return []
 const dist=(i:number,j:number)=>Math.hypot(pixels[i*4]-pixels[j*4],pixels[i*4+1]-pixels[j*4+1],pixels[i*4+2]-pixels[j*4+2])/441.7
 const border:number[]=[]
 for(let x=0;x<w;x+=Math.max(1,Math.floor(w/24)))border.push(x,(h-1)*w+x)
 for(let y=0;y<h;y+=Math.max(1,Math.floor(h/24)))border.push(y*w,y*w+w-1)
 const score=new Float32Array(w*h)
 for(let i=0;i<score.length;i++){
   const x=i%w,y=Math.floor(i/w)
   let best=1,second=1,third=1
   for(const b of border){const d=dist(i,b);if(d<best){third=second;second=best;best=d}else if(d<second){third=second;second=d}else if(d<third)third=d}
   // Border colour novelty and a weak centre prior. Transparent pixels never become subjects.
   score[i]=pixels[i*4+3]<64?0:(best+second+third)/3+Math.max(0,1-Math.hypot((x/w-.5)*1.5,(y/h-.5)*1.5))*.035
 }
 const sorted=Array.from(score).sort((a,b)=>a-b)
 const threshold=Math.max(.055,sorted[Math.floor(sorted.length*(.73-.27*clamp(sensitivity,0,1)))]*.82)
 let mask=Uint8Array.from(score,v=>v>threshold?1:0)
 // Close small gaps and discard isolated noise at a bounded working resolution.
 for(let pass=0;pass<2;pass++){
  const next=mask.slice()
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;let n=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)n+=mask[i+dy*w+dx]
   next[i]=pass===0?(n>=4?1:0):(n>=5?1:0)}
  mask=next
 }
 const seen=new Uint8Array(w*h),components:number[][]=[]
 for(let start=0;start<mask.length;start++){
  if(!mask[start]||seen[start])continue
  const q=[start];seen[start]=1
  for(let k=0;k<q.length;k++){const i=q[k],x=i%w,y=Math.floor(i/w)
   for(const j of [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1])if(j>=0&&mask[j]&&!seen[j]){seen[j]=1;q.push(j)}
  }
  if(q.length>=Math.max(9,w*h*.008)&&q.length<w*h*.88)components.push(q)
 }
 // Trace oriented grid boundary edges; internal holes are not currently represented.
 return components.sort((a,b)=>b.length-a.length).slice(0,6).flatMap(q=>{
  const set=new Set(q),edges=new Map<number,number[]>(),stride=w+1
  const edge=(a:number,b:number)=>{const list=edges.get(a)??[];list.push(b);edges.set(a,list)}
  for(const i of q){const x=i%w,y=Math.floor(i/w),a=y*stride+x,b=a+1,c=b+stride,d=a+stride
   if(y===0||!set.has(i-w))edge(a,b)
   if(x===w-1||!set.has(i+1))edge(b,c)
   if(y===h-1||!set.has(i+w))edge(c,d)
   if(x===0||!set.has(i-1))edge(d,a)
  }
  const loops:number[][]=[]
  while(edges.size){const start=edges.keys().next().value!;let at=start;const loop=[start]
   for(let k=0;k<w*h*4;k++){const list=edges.get(at);if(!list?.length)break;const next=list.pop()!;if(!list.length)edges.delete(at);at=next;if(at===start)break;loop.push(at)}
   if(at===start&&loop.length>=3)loops.push(loop)
  }
  const area=(loop:number[])=>Math.abs(loop.reduce((n,a,i)=>{const b=loop[(i+1)%loop.length];return n+(a%stride)*Math.floor(b/stride)-(b%stride)*Math.floor(a/stride)},0))
  const contour=loops.sort((a,b)=>area(b)-area(a))[0];if(!contour)return []
  const corners=contour.filter((b,i)=>{const a=contour[(i+contour.length-1)%contour.length],c=contour[(i+1)%contour.length];return b-a!==c-b})
  const pts=(corners.length<=128?corners:Array.from({length:128},(_,i)=>corners[Math.floor(i*corners.length/128)])).map(i=>({x:(i%stride)/w,y:Math.floor(i/stride)/h}))
  return pts.length>=3?[{points:pts,coverage:q.length/(w*h)}]:[]
 })
}
