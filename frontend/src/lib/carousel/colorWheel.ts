// HSV conversion for a pointer-driven colour wheel. Hue is clockwise from red.
export interface Hsv {h:number;s:number;v:number}
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
const hue=(n:number)=>(n%360+360)%360

export function hexToHsv(hex:string):Hsv{
  const raw=hex.replace(/^#/,'')
  const expanded=(raw.length===3||raw.length===4)?raw.slice(0,3).split('').map(c=>c+c).join(''):raw.slice(0,6)
  if(!/^[0-9a-f]{6}$/i.test(expanded))return {h:0,s:0,v:1}
  const [r,g,b]=[0,2,4].map(i=>parseInt(expanded.slice(i,i+2),16)/255)
  const v=Math.max(r,g,b),min=Math.min(r,g,b),delta=v-min
  const h=delta===0?0:v===r?60*((g-b)/delta):v===g?60*((b-r)/delta+2):60*((r-g)/delta+4)
  return {h:hue(h),s:v===0?0:delta/v,v}
}

export function hsvToHex({h,s,v}:Hsv):string{
  h=hue(h);s=clamp(s);v=clamp(v)
  const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c
  const channels=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x]
  return '#'+channels.map(n=>Math.round(clamp(n+m)*255).toString(16).padStart(2,'0')).join('')
}

export function wheelPosition(x:number,y:number,previous:Hsv):Hsv{
  const radius=Math.hypot(x,y)
  return {h:radius<.000001?previous.h:hue(Math.atan2(x,-y)*180/Math.PI),s:clamp(radius),v:previous.v}
}

export function wheelMarker({h,s}:Hsv):{x:number;y:number}{
  const radians=hue(h)*Math.PI/180
  return {x:50+50*clamp(s)*Math.sin(radians),y:50-50*clamp(s)*Math.cos(radians)}
}
