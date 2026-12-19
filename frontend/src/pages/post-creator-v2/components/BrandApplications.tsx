import {useEffect,useState} from 'react'
import {absoluteUploadUrl,loadKitFonts,readableOn,type BrandKitData} from '../../../lib/carousel/brandKit'
import {withMediaToken} from '../../../api/mediaAccess'
import {BrandPhotoMockup} from './BrandIdentityStudio'
import './BrandApplications.css'

const materials=[
 ['card','Business card',900,500],['letterhead','Letterhead',700,990],['brochure','Brochure / catalogue',900,650],['banner','Promotional banner',600,1000],
 ['website','Website landing page',1000,650],['instagram','Instagram post',800,800],['facebook','Facebook cover',1000,380],['linkedin','LinkedIn cover',1000,310],
 ['packaging','Product packaging',850,650],['vehicle','Delivery vehicle',1000,550],['uniform','Staff uniform',800,650],['signage','Business signage',1000,500]
] as const
type Material=typeof materials[number]
const variations=['Minimal & elegant','Premium & sophisticated','Modern corporate','Bold & contemporary','Creative & expressive']
const color=(s:string|undefined,f:string)=>/^#[0-9a-f]{6}$/i.test(s??'')?s!:f
const url=(s:string)=>withMediaToken(absoluteUploadUrl(s))
const wrap=(s:string,n:number,max:number)=>{const words=s.trim().split(/\s+/),lines:string[]=[];let line='';for(const word of words){for(let i=0;i<word.length;i+=n){const part=word.slice(i,i+n);if(line&&(line+' '+part).length>n){lines.push(line);line=''}line=line?line+' '+part:part;if(lines.length>=max)return lines.map((v,i)=>i===max-1?v.slice(0,n-1)+'…':v)}}if(line)lines.push(line);return lines.slice(0,max)}
function Artwork({kit,name,material,index,images}:{kit:BrandKitData;name:string;material:Material;index:number;images?:{logo?:string;photo?:string}}){
 const [id,,w,h]=material;const p=color(kit.colors.primary,'#26382c'),s=color(kit.colors.secondary,'#66877c'),a=color(kit.colors.accent,'#b28d57'),b=color(kit.colors.background,'#f8f3e8'),t=color(kit.colors.text,'#26382c')
 const dark=index===1||index===3,base=dark?p:b,ink=dark?readableOn(p):t,heading=kit.font_roles.heading||'Georgia',body=kit.font_roles.body||'Arial'
 const approved=kit.logos.find(x=>x.asset_id===kit.logo_reconstruction?.outputId)??kit.logos[0],image=kit.assets.find(x=>!kit.logos.some(l=>l.asset_id===x.asset_id))
 const logo=images?images.logo:approved?url(approved.url):undefined,photo=images?images.photo:image?url(image.url):undefined
 const tagline=kit.identity?.tagline||name,copy=kit.identity?.messages||kit.identity?.promise||kit.identity?.purpose||'',industry=kit.identity?.industry||''
 const text=(value:string,x:number,y:number,size:number,fill=ink,font=body,limit=28,lines=2,align:'start'|'middle'='start')=><text x={x} y={y} fill={fill} fontFamily={font} fontSize={size} textAnchor={align}>{wrap(value,limit,lines).map((v,i)=><tspan key={i} x={x} dy={i?size*1.22:0}>{v}</tspan>)}</text>
 const mark=(x:number,y:number,lw:number,lh:number)=>logo?<image href={logo} x={x} y={y} width={lw} height={lh} preserveAspectRatio="xMidYMid meet"/>:text(name,x+lw/2,y+lh*.55,Math.min(lw/Math.max(name.length*.55,1),lh*.33),ink,heading,40,1,'middle')
 const hero=(x:number,y:number,ww:number,hh:number)=>photo?<image href={photo} x={x} y={y} width={ww} height={hh} preserveAspectRatio="xMidYMid slice"/>:<g><rect x={x} y={y} width={ww} height={hh} fill={s}/><circle cx={x+ww*.72} cy={y+hh*.4} r={Math.min(ww,hh)*.32} fill={a}/><path d={`M${x} ${y+hh} L${x+ww*.6} ${y} L${x+ww} ${y+hh}Z`} fill={p} opacity=".38"/></g>
 const margin=w*.065,center=index===0||index===4,split=index===2||index===3
 const compact=id==='card'||id==='facebook'||id==='linkedin'||id==='signage'
 const size=compact?Math.min(w*.054,h*.12):Math.min(w*.065,h*.075)
 const title=tagline||name
 const standard=<>
 {index===1&&<rect x={margin*.5} y={margin*.5} width={w-margin} height={h-margin} fill="none" stroke={a} strokeWidth={3}/>}
 {index===2&&<rect x={w*.61} width={w*.39} height={h} fill={s}/>}
 {index===3&&<path d={`M${w*.67} 0H${w}V${h}H${w*.38}Z`} fill={a}/>}
 {index===4&&<><circle cx={w*.92} cy={h*.07} r={w*.18} fill={a}/><circle cx={w*.06} cy={h*.92} r={w*.15} fill={s}/></>}
 {mark(center?w*.3:margin,h*.075,center?w*.4:w*.28,h*.27)}
 {text(title,center?w/2:margin,h*.48,size,ink,heading,split?20:32,2,center?'middle':'start')}
 {!compact&&text(copy,center?w/2:margin,h*.64,Math.min(w*.032,h*.038),ink,body,split?28:45,3,center?'middle':'start')}
 {text(industry,center?w/2:margin,h*.87,Math.min(w*.026,h*.055),ink,body,40,1,center?'middle':'start')}
 {split&&hero(w*.68,h*.18,w*.27,h*.55)}
 </>
 return <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={material[1]+' — '+variations[index]}>
 <rect width={w} height={h} fill={base}/>
 {id==='website'?<g>
 <rect width={w} height={h*.15} fill={b}/>{mark(margin,8,w*.18,h*.13)}
 {text(name,w*.29,h*.09,22,t,heading,40,1)}{text('About   Products   Contact',w*.65,h*.09,18,t,body,32,1)}
 <rect y={h*.15} width={w} height={h*.7} fill={base}/>
 {index===0?hero(w*.55,h*.21,w*.4,h*.54):index===1?hero(w*.05,h*.21,w*.43,h*.54):index===2?hero(w*.52,h*.15,w*.48,h*.7):index===3?hero(w*.55,h*.23,w*.4,h*.42):hero(w*.05,h*.18,w*.9,h*.23)}
 {text(title,index===1?w*.53:margin,index===4?h*.49:h*.35,46,ink,heading,22,2)}
 {text(copy,index===1?w*.53:margin,index===4?h*.67:h*.55,20,ink,body,35,3)}
 <rect x={index===1?w*.53:margin} y={h*.76} width={160} height={43} rx={4} fill={a}/>{text('Explore',index===1?w*.53+80:margin+80,h*.76+28,19,readableOn(a),body,20,1,'middle')}
 <rect y={h*.88} width={w} height={h*.12} fill={s}/>{text(industry,margin,h*.95,22,readableOn(s),body,50,1)}
 </g>:id==='letterhead'?<g>
 <rect x={w*.04} y={h*.03} width={w*.92} height={h*.94} fill="#ffffff"/>
 <rect x={w*.04} y={h*.03} width={index%2?w*.055:w*.92} height={index%2?h*.94:16} fill={p}/>
 {mark(index===0?w*.36:w*.13,h*.07,w*.28,h*.15)}{text(name,w*.13,h*.27,32,p,heading,30,2)}
 {Array.from({length:12},(_,i)=><rect key={i} x={w*.13} y={h*.36+i*h*.039} width={w*(i%4===3?.53:.71)} height={3} fill="#dedede"/>)}
 <rect x={w*.12} y={h*.91} width={w*.76} height={5} fill={a}/>{text(tagline,w*.5,h*.945,15,t,body,50,1,'middle')}
 </g>:id==='packaging'?<g><rect width={w} height={h} fill={b}/><ellipse cx={w*.5} cy={h*.88} rx={w*.37} ry={h*.06} fill="#000" opacity=".11"/>
 <path d={`M${w*.18} ${h*.28} L${w*.65} ${h*.19} L${w*.84} ${h*.34} L${w*.38} ${h*.44}Z`} fill={[s,a,p,s,a][index]}/><path d={`M${w*.18} ${h*.28} L${w*.38} ${h*.44} V${h*.78} L${w*.18} ${h*.64}Z`} fill={s}/><path d={`M${w*.38} ${h*.44} L${w*.84} ${h*.34} V${h*.68} L${w*.38} ${h*.78}Z`} fill={[b,p,s,a,p][index]}/>
 <g transform={`translate(${w*[.46,.48,.41,.50,.45][index]} ${h*[.48,.46,.50,.46,.51][index]}) skewY(-12)`}>{mark(0,0,w*.30,h*.16)}{text(tagline,w*.15,h*.21,15,index===0?t:readableOn(p),body,35,1,'middle')}</g>
 {text(name,w*.5,h*.96,24,t,heading,40,1,'middle')}</g>:id==='vehicle'?<g><rect width={w} height={h} fill={b}/><ellipse cx={w*.51} cy={h*.83} rx={w*.43} ry={28} fill="#111" opacity=".12"/>
 <path d={`M${w*.08} ${h*.22}H${w*.65}L${w*.79} ${h*.34}L${w*.91} ${h*.54}V${h*.74}H${w*.08}Z`} fill={['#ffffff',p,s,a,b][index]} stroke={s} strokeWidth={4}/>
 <path d={`M${w*.68} ${h*.30}L${w*.78} ${h*.39}L${w*.87} ${h*.53}H${w*.68}Z`} fill="#cbd5da"/><path d={`M${w*.08} ${h*.65}H${w*.66}V${h*.74}H${w*.08}Z`} fill={[s,a,p,s,t][index]}/>
 {mark(w*[.13,.16,.11,.21,.14][index],h*[.29,.24,.30,.25,.26][index],w*[.40,.38,.43,.33,.39][index],h*.27)}{text(tagline,w*.34,h*.61,21,index===0?t:readableOn(p),body,35,1,'middle')}
 {[.24,.76].map(x=><g key={x}><circle cx={w*x} cy={h*.75} r={h*.095} fill="#222"/><circle cx={w*x} cy={h*.75} r={h*.047} fill="#bbb"/></g>)}</g>:id==='uniform'?<g><rect width={w} height={h} fill={b}/>
 <path d={`M${w*.34} ${h*.13}L${w*.42} ${h*.08}Q${w*.5} ${h*.22} ${w*.58} ${h*.08}L${w*.66} ${h*.13}L${w*.85} ${h*.38}L${w*.72} ${h*.48}L${w*.66} ${h*.39}V${h*.88}H${w*.34}V${h*.39}L${w*.28} ${h*.48}L${w*.15} ${h*.38}Z`} fill={[b,p,s,t,a][index]} stroke={s} strokeWidth={3}/>
 {mark(w*[.49,.37,.49,.39,.43][index],h*[.29,.27,.33,.29,.35][index],w*[.14,.15,.17,.22,.20][index],h*.14)}
 {text(name,w*.5,h*.96,25,t,heading,40,1,'middle')}</g>:id==='signage'?<g><rect width={w} height={h} fill={b}/><rect x={w*.07} y={h*.14} width={w*.86} height={h*.72} rx={8} fill={s}/><rect x={w*.1} y={h*.18} width={w*.8} height={h*.42} fill={[b,p,s,a,b][index]}/>{mark(index%2?w*.15:w*[.32,.32,.24,.32,.36][index],h*.21,index%2?w*.24:w*.36,h*.31)}{index%2===1&&text(name,w*.42,h*.42,40,ink,heading,23,2)}<rect x={w*.13} y={h*.65} width={w*.29} height={h*.21} fill="#b7c9c7"/><rect x={w*.48} y={h*.65} width={w*.39} height={h*.21} fill="#b7c9c7"/></g>:standard}
 </svg>
}
async function embed(src:string){const r=await fetch(url(src));if(!r.ok)throw Error('Could not load brand image');const blob=await r.blob();return await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob)})}
export default function BrandApplications({kit,name,onChange}:{kit:BrandKitData;name:string;onChange:(k:BrandKitData)=>void}){
 const [active,setActive]=useState<Material>(materials[0]),[chosen,setChosen]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[images,setImages]=useState<{logo?:string;photo?:string}|undefined>()
 const logo=kit.logos.find(x=>x.asset_id===kit.logo_reconstruction?.outputId)??kit.logos[0],photo=kit.assets.find(a=>!kit.logos.some(l=>l.asset_id===a.asset_id))
 useEffect(()=>{let live=true;setImages(undefined);Promise.all([logo?embed(logo.url):Promise.resolve(undefined),photo?embed(photo.url):Promise.resolve(undefined)]).then(([logo,photo])=>{if(live)setImages({logo,photo})}).catch(()=>{});return()=>{live=false}},[logo?.url,photo?.url])
 useEffect(()=>{void loadKitFonts(kit,withMediaToken)},[kit.fonts])
 const approve=(i:number)=>{onChange({...kit,applications:{...kit.applications,[active[0]]:i}});setChosen(i)}
 const download=async()=>{if(chosen===null||!images)return;setBusy(true);setError('');try{const svg=document.querySelector('.sg-app-expanded svg');if(!svg)throw Error('No preview available');const clone=svg.cloneNode(true) as SVGElement;clone.querySelectorAll('image').forEach(el=>{if(!el.getAttribute('href')?.startsWith('data:'))throw Error('Image not embedded; try again')});const blob=new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'});const u=URL.createObjectURL(blob);try{const im=new Image();im.src=u;await im.decode();const canvas=document.createElement('canvas');canvas.width=active[2]*2;canvas.height=active[3]*2;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');ctx.drawImage(im,0,0,canvas.width,canvas.height);const png=await new Promise<Blob>((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('PNG export failed')),'image/png'));const file=URL.createObjectURL(png);const a=document.createElement('a');a.href=file;a.download=active[0]+'-'+(chosen+1)+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(file),1000)}finally{URL.revokeObjectURL(u)}}catch(e){setError(String(e))}finally{setBusy(false)}}
 return <section className="sg-applications"><h2>Brand Applications</h2><p>Compare five live layouts for each material using your approved logo, colours, typography and messaging. These are free visual concepts, not print-ready artwork.</p><div className="sg-app-materials">{materials.map(m=><button type="button" key={m[0]} aria-pressed={active[0]===m[0]} onClick={()=>{setActive(m);setChosen(null)}}>{m[1]}{kit.applications?.[m[0]]!==undefined?' ✓':''}</button>)}</div><h3>{active[1]}</h3><div className="sg-app-options">{variations.map((v,i)=><button type="button" key={v} aria-pressed={chosen===i} onClick={()=>setChosen(i)}><Artwork kit={kit} name={name} material={active} index={i} images={images}/><strong>{v}</strong>{kit.applications?.[active[0]]===i&&<span>Approved</span>}</button>)}</div>{chosen!==null&&<article><h3>{variations[chosen]}</h3><div className="sg-app-expanded"><Artwork kit={kit} name={name} material={active} index={chosen} images={images}/></div><button type="button" onClick={()=>approve(chosen)}>Approve this variation</button> <button type="button" disabled={busy||!images} onClick={()=>void download()}>{busy?'Exporting…':'Download PNG'}</button><p>Click Save Changes to persist your approved variation. Preview exports may substitute fonts and are for visual reference only.</p>{error&&<p role="alert">{error}</p>}</article>}<details><summary>Optional AI photographic mockup (uses existing image allowance)</summary><BrandPhotoMockup kit={kit} name={name}/></details></section>
}
