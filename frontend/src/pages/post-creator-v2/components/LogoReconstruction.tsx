import {useEffect,useMemo,useRef,useState} from 'react'
import {absoluteUploadUrl,type BrandKitData,type ReconstructedLogo} from '../../../lib/carousel/brandKit'
import {CREATIVE_FONTS} from '../../../lib/carousel/creativeFonts'
import {withMediaToken} from '../../../api/mediaAccess'
import {uploadUrlPath} from '../../../api/uploadPaths'
import {uploadApi} from '../../../api/client'
import {traceLogo,layers,type Trace} from '../logoTrace'

type Palette=ReconstructedLogo['colors']
type Dimension='colors'|'primary'|'secondary'
type Patch=Partial<ReconstructedLogo>
const palettes:{name:string;colors:Palette}[]=[
 {name:'Premium black & gold',colors:['#111111','#B18B42','#E2C477','#FAF6EB']},
 {name:'Forest & kraft',colors:['#193D2C','#798C53','#C4A16E','#F5EEE0']},
 {name:'Charcoal & copper',colors:['#292C2F','#B76A40','#E2B28D','#FAF3EB']},
 {name:'Fresh teal & navy',colors:['#0B304D','#009C9B','#83DBD2','#F2FCFA']},
 {name:'Monochrome',colors:['#171717','#777777','#BBBBBB','#FFFFFF']},
 {name:'Midnight luxury',colors:['#0C2038','#927140','#DEC18A','#F7F0E5']},
 {name:'Ocean blue',colors:['#133A57','#347AA2','#8CC4E0','#F2F8FC']},
 {name:'Sage & sandstone',colors:['#374C40','#8DA38B','#CBAB7E','#F7F4ED']},
 {name:'Earth & terracotta',colors:['#542F25','#B36045','#D7A479','#FCF0E3']},
 {name:'Slate & lime',colors:['#233644','#6B932C','#BCD85A','#F6F8EF']},
 {name:'Graphite & silver',colors:['#22282E','#687984','#BDC6CD','#F5F6F7']},
 {name:'Heritage burgundy',colors:['#501E32','#99536B','#D5A978','#F9EFE8']},
 {name:'Aubergine & lavender',colors:['#39294B','#78649A','#C6B6D9','#F8F3FA']},
 {name:'Cobalt & amber',colors:['#183C8C','#4376C5','#EAB64B','#F6F8FF']},
 {name:'Olive & linen',colors:['#364329','#879153','#C6B68A','#F8F5EB']},
 {name:'Ink & coral',colors:['#213344','#C35F57','#EEA78C','#FFF5F0']},
 {name:'Espresso & cream',colors:['#372820','#927057','#D5B99A','#FCF6ED']},
 {name:'Deep teal & brass',colors:['#174742','#5B877C','#C6A56A','#F4F3E7']},
 {name:'Citrus & evergreen',colors:['#244939','#6E9A41','#E7C345','#F9F9EA']},
 {name:'Royal blue & platinum',colors:['#192F65','#576FA1','#B8C1CD','#F7F8FC']},
 {name:'Warm industrial',colors:['#333B41','#B27C4A','#D8B17D','#F7F0E8']},
 {name:'Classic navy & teal',colors:['#192F47','#458582','#D4B574','#F5F2E8']}
]
const fonts=['Original lettering','Arial','Georgia','Verdana','Trebuchet MS','Helvetica','Times New Roman','Montserrat',...CREATIVE_FONTS.map(f=>f.name)]
const fontOptions=[...new Set(fonts)]
const samePalette=(a:Palette,b:Palette)=>a.every((v,i)=>v===b[i])
const svgNS='http://www.w3.org/2000/svg'
const download=(blob:Blob,name:string)=>{const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
const makeImage=async(url:string)=>{const r=await fetch(withMediaToken(absoluteUploadUrl(url)));if(!r.ok)throw Error('Could not read your uploaded logo. Try signing in again.');const u=URL.createObjectURL(await r.blob());try{const image=new Image();image.src=u;await image.decode();return image}finally{URL.revokeObjectURL(u)}}
const initial=(t:Trace,sourceId:number,name:string):ReconstructedLogo=>{const words=name.trim().split(/\s+/);return {sourceId,colors:t.colors,split1:t.split1,split2:t.split2,primaryFont:'Original lettering',secondaryFont:'Original lettering',primaryText:words[0]??'',secondaryText:words.slice(1).join(' '),primaryWeight:600,secondaryWeight:500,primarySpacing:0,secondarySpacing:3,primaryScale:100,secondaryScale:100,transparent:false}}
function textProps(c:ReconstructedLogo,g:ReturnType<typeof layers>[number],index:number){
 const first=index===1, text=first?c.primaryText:c.secondaryText,font=first?c.primaryFont:c.secondaryFont,weight=first?c.primaryWeight:c.secondaryWeight,spacing=first?c.primarySpacing:c.secondarySpacing,scale=first?c.primaryScale:c.secondaryScale
 const b=g.bounds
 const size=Math.max(1,Math.min(b.h*1.3,(b.w*.98)/Math.max(text.length*.58,1))*scale/100)
 return {text,font,weight,spacing:spacing*size/100,size,x:b.x+b.w/2,y:b.y+b.h*.82}
}
function VectorPreview({trace,parts,config}:{trace:Trace;parts:ReturnType<typeof layers>;config:ReconstructedLogo}){
 const pad=Math.round(Math.max(trace.w,trace.h)*.06)
 return <svg xmlns={svgNS} viewBox={[-pad,-pad,trace.w+pad*2,trace.h+pad*2].join(' ')} width={trace.w+pad*2} height={trace.h+pad*2} aria-label="Reconstructed logo preview" role="img">
 {!config.transparent&&<rect x={-pad} y={-pad} width={trace.w+pad*2} height={trace.h+pad*2} fill={config.colors[3]}/>}
 {parts.map((g,i)=>{const p=textProps(config,g,i);return <g key={i} data-layer={['symbol','primary-wordmark','secondary-wordmark'][i]}>{i===0||p.font==='Original lettering'?g.paths.map((path,k)=><path key={k} fill={config.colors[k]} d={path}/>):g.bounds.h>0&&<text x={p.x} y={p.y} fontFamily={p.font} fontWeight={p.weight} fontSize={p.size} letterSpacing={p.spacing} textAnchor="middle" fill={config.colors[g.ink]}>{p.text}</text>}</g>})}
 </svg>
}
async function png(trace:Trace,parts:ReturnType<typeof layers>,c:ReconstructedLogo){
 const pad=Math.round(Math.max(trace.w,trace.h)*.06),w=trace.w+pad*2,h=trace.h+pad*2,scale=1800/Math.max(w,h),canvas=document.createElement('canvas');canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable')
 ctx.scale(scale,scale);ctx.translate(pad,pad)
 if(!c.transparent){ctx.fillStyle=c.colors[3];ctx.fillRect(-pad,-pad,w,h)}
 for(let i=0;i<parts.length;i++){
  const g=parts[i],p=textProps(c,g,i)
  if(i===0||p.font==='Original lettering'){g.paths.forEach((path,k)=>{ctx.fillStyle=c.colors[k];if(path)ctx.fill(new Path2D(path))});continue}
  if(!g.bounds.h)continue
  const font=p.weight+' '+p.size+'px "'+p.font.replace(/"/g,'')+'"'
  await document.fonts.load(font,p.text).catch(()=>[])
  ctx.font=font;ctx.textBaseline='alphabetic';ctx.textAlign='left';ctx.fillStyle=c.colors[g.ink]
  const chars=Array.from(p.text),widths=chars.map(x=>ctx.measureText(x).width);let x=p.x-(widths.reduce((sum,n)=>sum+n,0)+Math.max(0,chars.length-1)*p.spacing)/2
  chars.forEach((ch,j)=>{ctx.fillText(ch,x,p.y);x+=widths[j]+p.spacing})
 }
 return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG export failed')),'image/png'))
}

export default function LogoReconstruction({kit,name,onChange,initialSourceId,directEdit=false}:{kit:BrandKitData;name:string;onChange:(k:BrandKitData)=>void;initialSourceId?:number;directEdit?:boolean}){
 const saved=kit.logo_reconstruction
 const [sourceId,setSourceId]=useState<number|null>(initialSourceId??saved?.sourceId??null)
 const source=kit.logos.find(l=>l.asset_id===sourceId)??kit.logos.find(l=>l.asset_id===saved?.sourceId)??kit.logos[0]
 const [mode,setMode]=useState<'retain'|'edit'|null>(directEdit||saved?'edit':null)
 const [trace,setTrace]=useState<Trace|null>(null),[config,setConfig]=useState<ReconstructedLogo|null>(null)
 const [hover,setHover]=useState<Patch>({}),[pending,setPending]=useState<Patch>({}),[locks,setLocks]=useState<Dimension[]>([])
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[tab,setTab]=useState<Dimension>('colors')
 const preview=useRef<HTMLDivElement>(null),operation=useRef(false)
 const sid=source?.asset_id
 useEffect(()=>{
  setTrace(null);setConfig(null);setHover({});setPending({});setLocks([]);setConfirmed(false);setMessage('')
  if(mode!=='edit'||!source)return
  let live=true;setBusy(true)
  makeImage(source.url).then(image=>{
   if(!live)return
   const ratio=Math.min(1,1000/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio))
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas unavailable')
   ctx.drawImage(image,0,0,canvas.width,canvas.height)
   const t=traceLogo(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)
   setTrace(t);setConfig(saved?.sourceId===source.asset_id?saved:initial(t,source.asset_id,name))
   setConfirmed(saved?.sourceId===source.asset_id)
  }).catch(e=>{if(live)setMessage(String(e))}).finally(()=>{if(live)setBusy(false)})
  return()=>{live=false}
 },[sid,mode])
 const parts=useMemo(()=>trace&&config?layers(trace,config.split1,config.split2):null,[trace,config?.split1,config?.split2])
 if(!source)return <section className="sg-reconstruction"><h3>Existing logo</h3><p>Upload or select your logo above to begin.</p></section>
 const keep=()=>{const {logo_reconstruction:_r,logo_design:_d,...rest}=kit;onChange({...rest,logos:[source,...kit.logos.filter(l=>l.asset_id!==source.asset_id)]});setMessage('Original logo retained exactly. Save Changes to persist your choice.')}
 const shown=config?{...config,...pending,...hover}:null
 const locked=(d:Dimension)=>locks.includes(d)
 const select=(d:Dimension,p:Patch)=>{if(locked(d))return;setPending(p);setHover({})}
 const apply=(d:Dimension)=>{if(locked(d)||!Object.keys(pending).length)return;setConfig(c=>c?{...c,...pending}:c);setPending({});setHover({});setMessage('Applied. Other approved dimensions are unchanged.')}
 const change=(p:Patch)=>{setConfig(c=>c?{...c,...p}:c);setHover({});setPending({})}
 const switchTab=(d:Dimension)=>{setTab(d);setHover({});setPending({})}
 const canExport=!!(trace&&parts&&config&&confirmed&&!busy&&!Object.keys(pending).length)
 const exportLogo=async(kind:'svg'|'png'|'approve')=>{
  if(!trace||!parts||!config||!canExport||operation.current)return
  operation.current=true;setBusy(true);setMessage('')
  try{
   if(kind==='svg'){
    const node=preview.current?.querySelector('svg');if(!node)throw Error('No preview')
    const copy=node.cloneNode(true) as SVGElement;copy.setAttribute('xmlns',svgNS);download(new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'}),'reconstructed-logo.svg');return
   }
   const blob=await png(trace,parts,config)
   if(kind==='png'){download(blob,'reconstructed-logo.png');return}
   const a=(await uploadApi.upload(new File([blob],'reconstructed-logo.png',{type:'image/png'}))).data
   const path=uploadUrlPath(a.file_path);if(!a.id||!path)throw Error('Invalid asset response')
   const logo={id:crypto.randomUUID(),label:'Approved reconstructed logo',asset_id:a.id,url:'/uploads/'+path}
   const {logo_design:_d,...rest}=kit
   onChange({...rest,logos:[logo,...kit.logos.filter(l=>l.asset_id!==saved?.outputId||l.asset_id===source.asset_id)],logo_reconstruction:{...config,outputId:a.id},font_roles:{...kit.font_roles,...(config.primaryFont&&config.primaryFont!=='Original lettering'?{heading:config.primaryFont}:{}),...(config.secondaryFont&&config.secondaryFont!=='Original lettering'?{body:config.secondaryFont}:{})},colors:{...kit.colors,primary:config.colors[0],text:config.colors[0],secondary:config.colors[1],accent:config.colors[2],background:config.colors[3]}})
   setConfig({...config,outputId:a.id});setMessage('Approved reconstruction added as primary. Your original is preserved. Click Save Changes to save the Brand Kit.')
  }catch(e){setMessage(e instanceof Error?e.message:String(e))}finally{setBusy(false);operation.current=false}
 }
 return <section className="sg-reconstruction">
 <h3>{directEdit?'Edit uploaded logo':'2 — Existing logo: retain or improve'}</h3>
 <label>Original source<select disabled={busy} value={source.asset_id} onChange={e=>setSourceId(Number(e.target.value))}>{kit.logos.map(l=><option key={l.id} value={l.asset_id}>{l.label}</option>)}</select></label>
 <div className="sg-brand-grid"><article><h4>Retain exactly as uploaded</h4><p>Keep the original artwork, lettering and colours. Build the rest of your Brand Kit around it.</p><button type="button" disabled={busy} aria-pressed={mode==='retain'} onClick={()=>{setMode('retain');keep()}}>Retain original logo</button></article><article><h4>Improve selected elements</h4><p>Approximate vector reconstruction for a stacked symbol and up to two text rows. Preview before approval.</p><button type="button" aria-pressed={mode==='edit'} disabled={busy} onClick={()=>setMode('edit')}>Convert to editable logo</button></article></div>
 {mode==='retain'&&<div className="sg-recon-original"><img src={withMediaToken(absoluteUploadUrl(source.url))} alt="Unmodified original logo"/><p>Original retained, no reconstruction or AI generation.</p></div>}
 {mode==='edit'&&<><div className="sg-recon-sticky"><div className="sg-brand-grid"><article><small>Original uploaded image</small><div className="sg-recon-preview"><img src={withMediaToken(absoluteUploadUrl(source.url))} alt="Original logo"/></div></article><article><small>{confirmed?'Live editable preview':'Approximate reconstruction — compare first'}</small><div className="sg-recon-preview" ref={preview}>{trace&&parts&&shown?<VectorPreview trace={trace} parts={parts} config={shown}/>:<p>{busy?'Separating logo components…':'No reconstruction available yet.'}</p>}</div></article></div></div>
 {trace&&parts&&config&&<>
 {!confirmed?<article><h4>Confirm the separated components</h4><p>{trace.confident?'Three vertically separated sections detected. Check the symbol and both text rows.':'Automatic detection is uncertain. Adjust the boundaries for a stacked logo. Horizontal or complex logos may need a manual redraw.'} Original lettering is traced, not identified as a font; gradients and fine curves are approximated with coloured vector regions.</p><div className="sg-recon-segments">{parts.map((g,i)=><div key={i}><small>{['Symbol','Primary lettering','Secondary lettering'][i]}</small><svg viewBox={'0 '+Math.max(0,g.bounds.y-2)+' '+trace.w+' '+Math.max(1,g.bounds.h+4)}>{g.paths.map((d,k)=><path key={k} d={d} fill={config.colors[k]}/>)}</svg></div>)}</div><label>Symbol / wordmark boundary<input type="range" min="1" max={config.split2-1} value={config.split1} onChange={e=>change({split1:Number(e.target.value)})}/></label><label>Primary / secondary boundary<input type="range" min={config.split1+1} max="99" value={config.split2} onChange={e=>change({split2:Number(e.target.value)})}/></label><button type="button" onClick={()=>{setConfirmed(true);setMessage('Reconstruction accepted for exploration. Original file remains unchanged.')}}>Approve reconstruction for exploration</button></article>:<>
 <h4>3 — Hover → preview → select → apply</h4><div className="sg-recon-tabs">{(['colors','primary','secondary'] as const).map(d=><button type="button" key={d} aria-pressed={tab===d} onClick={()=>switchTab(d)}>{d==='colors'?'Colour palettes':d==='primary'?'Primary font':'Secondary font'}{locked(d)?' · Locked':''}</button>)}</div>
 {tab==='colors'?<div className="sg-recon-options">{[{name:'Original extracted palette (approx.)',colors:trace.colors},...palettes].map(p=><button type="button" disabled={locked('colors')} key={p.name} aria-pressed={samePalette((pending.colors??config.colors),p.colors)} onMouseEnter={()=>!locked('colors')&&setHover({colors:p.colors})} onMouseLeave={()=>setHover({})} onFocus={()=>!locked('colors')&&setHover({colors:p.colors})} onBlur={()=>setHover({})} onClick={()=>select('colors',{colors:p.colors})}><span>{p.name}</span><span className="sg-recon-swatches">{p.colors.map((c,i)=><i key={i} style={{background:c}} title={c}/>)}</span></button>)}</div>:<><p>Retain the traced original lettering or replace only this line. The symbol, colours and other line stay unchanged.</p><div className="sg-recon-options">{fontOptions.map(font=>{const key=tab==='primary'?'primaryFont':'secondaryFont',text=tab==='primary'?config.primaryText:config.secondaryText;return <button type="button" key={font} disabled={locked(tab)} aria-pressed={(pending[key]??config[key])===font} onMouseEnter={()=>!locked(tab)&&setHover({[key]:font})} onMouseLeave={()=>setHover({})} onFocus={()=>!locked(tab)&&setHover({[key]:font})} onBlur={()=>setHover({})} onClick={()=>select(tab,{[key]:font})}><span style={{fontFamily:font==='Original lettering'?'inherit':font,fontSize:19}}>{text||name||'Brand name'}</span><small>{font}</small></button>})}</div></>}
 <div className="sg-recon-actions"><button type="button" disabled={locked(tab)||!Object.keys(pending).length} onClick={()=>apply(tab)}>Apply {tab==='colors'?'palette':'font'}</button><button type="button" onClick={()=>{setPending({});setHover({})}}>Cancel preview</button><button type="button" disabled={!!Object.keys(pending).length} onClick={()=>setLocks(old=>old.includes(tab)?old.filter(d=>d!==tab):[...old,tab])}>{locked(tab)?'Unlock':'Lock'} this dimension</button></div>
 {tab==='colors'?<div className="sg-brand-swatches">{config.colors.map((c,i)=><label key={i}>{['Dark / primary','Secondary','Accent','Background'][i]}<input type="color" disabled={locked('colors')} value={c} onChange={e=>{const colors=[...config.colors] as Palette;colors[i]=e.target.value;change({colors})}}/></label>)}</div>:<div className="sg-brand-grid"><label>Wordmark text<input maxLength={120} disabled={locked(tab)} value={tab==='primary'?config.primaryText:config.secondaryText} onChange={e=>change(tab==='primary'?{primaryText:e.target.value}:{secondaryText:e.target.value})}/></label>{(['Weight','Spacing','Scale'] as const).map((n,i)=>{const key=(tab+n) as 'primaryWeight'|'secondaryWeight'|'primarySpacing'|'secondarySpacing'|'primaryScale'|'secondaryScale';return <label key={n}>{n} · {config[key]}<input type="range" min={[100,0,50][i]} max={[900,20,150][i]} step={i===0?100:1} disabled={locked(tab)} value={config[key]} onChange={e=>change({[key]:Number(e.target.value)})}/></label>})}</div>}
 <label><input type="checkbox" checked={config.transparent} onChange={e=>change({transparent:e.target.checked})}/> Transparent background</label><button type="button" onClick={()=>{setConfirmed(false);setPending({});setHover({})}}>Adjust layer boundaries</button>
 <h4>4 — Final approval</h4><p>Save the reconstructed artwork as the primary logo only when you are satisfied. Your uploaded original remains available.</p><div className="sg-recon-actions"><button type="button" disabled={!canExport} onClick={()=>void exportLogo('approve')}>Approve & add to Brand Kit</button><button type="button" disabled={!canExport} onClick={()=>void exportLogo('svg')}>Download editable SVG</button><button type="button" disabled={!canExport} onClick={()=>void exportLogo('png')}>Download PNG</button></div><small>SVG uses approximated vector regions and editable replacement text. Original text is preserved as traced outlines; exact original font identification is not guaranteed. Other computers may substitute fonts.</small>
 </>}</>}
 </>}
 <p role="status">{busy?'Processing…':message}</p></section>
}
