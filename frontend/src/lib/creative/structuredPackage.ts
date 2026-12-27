// Pilot: import a provider-neutral pixel-space design manifest and separately
// supplied local assets into the existing native PostDocument model.
// No provider calls, external URLs, or untrusted SVG markup are executed.
import { makeImage, makeShape, makeText, newSlide } from '../carousel/ops'
import type { DocumentFormat, ImageSource, Paint, PostElement, PostPage } from '../postDocument'

type Row = Record<string, unknown>
type SvgShape = {tag:string;attrs:Record<string,string>}
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v)
const hex=(v:unknown):v is string=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
const safeId=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(v)
const safeFilename=(v:unknown):v is string=>typeof v==='string'&&/^[\w .()-]{1,160}\.(?:png|jpe?g|webp)$/i.test(v)&&!v.includes('..')
const unfence=(s:string)=>s.trim().replace(/^\x60\x60\x60(?:json|svg|xml)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'')
function number(v:unknown,min:number,max:number,field:string) {
 if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid '+field+'.')
 return v
}
function colour(v:unknown,name:string):string{
 if(!hex(v))throw Error('Invalid hex colour for '+name+'.')
 return v
}
// Extract attributes only from simple element tags. Never return SVG source,
// script, styles, href, transforms, or arbitrary markup to the renderer.
function svgShapes(raw:string):Map<string,SvgShape>{
 const result=new Map<string,SvgShape>()
 if(!raw.trim())return result
 const svg=unfence(raw)
 if(svg.length>160000||!/^<svg\b/i.test(svg)||!/<\/svg>\s*$/i.test(svg)||/<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b|\son\w+\s*=/i.test(svg))throw Error('Use a plain, bounded SVG without scripts or external document definitions.')
 for(const match of svg.matchAll(/<(path|rect|ellipse|text)\b([^<>]*)>/g)){
  const attrs:Record<string,string>=Object.create(null)
  for(const [,key,,value] of match[2].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g))attrs[key]=value
  if(!safeId(attrs.id))continue
  if(result.has(attrs.id))throw Error('Duplicate SVG layer '+attrs.id+'.')
  if(attrs.transform)throw Error('Unsupported SVG transform on '+attrs.id+'.')
  result.set(attrs.id,{tag:match[1],attrs})
 }
 return result
}
type AssetLookup=ReadonlyMap<string,ImageSource>
export type PathLayer={id:string;svg:string;width:number;height:number}
export async function buildStructuredPage(args:{
 json:string;svg?:string;format:DocumentFormat;assets:AssetLookup;includePhotoBackground?:boolean;
 rasterPath:(path:PathLayer)=>Promise<ImageSource>
}):Promise<{page:PostPage;warnings:string[]}>{
 const {format}=args,W=format.width,H=format.height,S=Math.min(W,H)
 if(args.json.length>200000)throw Error('Design JSON is too large.')
 let data:unknown
 try{data=JSON.parse(unfence(args.json))}catch{throw Error('Paste valid design JSON only (not the surrounding chat response).')}
 if(!object(data)||!object(data.canvas)||data.canvas.width!==W||data.canvas.height!==H||data.canvas.unit!=='px')throw Error('Select the original design size ('+W+' × '+H+') and supply a canvas with matching pixel dimensions and unit "px".')
 if(!Array.isArray(data.layers)||!data.layers.length||data.layers.length>60)throw Error('Supply between 1 and 60 design layers.')
 const shapes=svgShapes(args.svg??''),rows:Row[]=[],ids=new Set<string>(),orders=new Set<number>(),missing=new Set<string>(),warnings:string[]=[]
 for(const v of data.layers){
  if(!object(v)||!safeId(v.id)||ids.has(v.id))throw Error('Each layer needs a unique simple ID.')
  ids.add(v.id)
  const order=number(v.zIndex,0,10000,v.id+' zIndex')
  if(orders.has(order))throw Error('Layer stacking order must be unique.')
  orders.add(order)
  if(!['shape','text','image','rectangle','ellipse'].includes(String(v.type)))throw Error('Unsupported layer type: '+v.id+'.')
  if(v.type==='image'){
   if(!safeFilename(v.src))throw Error('Use local image filenames only: '+v.id+'.')
   if(v.id!=='background-image'||args.includePhotoBackground){if(!args.assets.has(v.src))missing.add(v.src)}
  }
  rows.push(v)
 }
 if(missing.size)throw Error('Missing associated images: '+[...missing].join(', ')+'. Upload the files with these exact filenames.')
 const sorted=rows.sort((a,b)=>Number(a.zIndex)-Number(b.zIndex))
 const elements:PostElement[]=[]
 let background='#FFFFFF'
 let hasBackground=false
 for(const v of sorted){
  const id=String(v.id),name=id.replace(/[-_]/g,' ')
  const x=number(v.x,0,W,id+' x'),y=number(v.y,0,H,id+' y')
  const width=number(v.width,1,W,id+' width'),height=number(v.height,1,H,id+' height')
  if(x+width>W+.01||y+height>H+.01)throw Error('Layer exceeds canvas: '+id+'.')
  const rotation=number(v.rotation??0,-360,360,id+' rotation'),opacity=number(v.opacity??1,0,1,id+' opacity')
  const geom={x:x/W,y:y/H,width:width/W,height:height/H,rotation,opacity,name,origin:'imported' as const,locked:false,visible:true}
  if(id==='background'&&v.type==='shape'&&x===0&&y===0&&width===W&&height===H&&opacity===1&&rotation===0&&v.zIndex===sorted[0].zIndex){
   background=colour(v.fill??v.color,id);hasBackground=true;continue
  }
  if(v.type==='image'){
   if(id==='background-image'&&!args.includePhotoBackground){warnings.push('Background photograph omitted to keep the canvas colour visible. Enable it if you prefer the photographic backdrop.');continue}
   if(id==='background-image')warnings.push('The supplied photograph can cover the editable canvas colour; hide it to reveal the paint.')
   const fit=v.fit==='cover'?'cover':'contain'
   elements.push(makeImage({...geom,source:args.assets.get(String(v.src))!,fit,role:id==='logo'?'brand_logo':id==='background-image'?'background_graphic':id.startsWith('product-')?'product_image':'hero_image',lockAspect:true,maintainAspectRatio:true,composition:{mode:'independent'}}))
  }else if(v.type==='text'){
   if(typeof v.text!=='string'||!v.text.trim()||v.text.length>2000)throw Error('Invalid text for '+id+'.')
   const fontSize=number(v.fontSize,1,S,id+' font size'),family=v.fontFamily??'Arial, sans-serif'
   if(typeof family!=='string'||family.length>120||!/^[-\w ,'"\u0080-\uFFFF]+$/.test(family))throw Error('Invalid font family for '+id+'.')
   const lineHeight=v.lineSpacing!==undefined?number(v.lineSpacing,1,fontSize*5,id+' line spacing')/fontSize:number(v.lineHeight??1.2,.5,5,id+' line height')
   const role=id.includes('headline')?'primary_headline':id.includes('cta')?'primary_cta':'supporting_text'
   elements.push(makeText(format,{...geom,role,content:v.text,autoSize:'fixed',style:{fontFamily:family,fontSize:fontSize/S,fontWeight:number(v.fontWeight??400,100,900,id+' font weight'),lineHeight,letterSpacing:number(v.letterSpacing??0,-fontSize,fontSize,id+' letter spacing')/S,italic:v.italic===true||v.fontStyle==='italic'||shapes.get(id)?.attrs['font-style']==='italic',align:v.align==='center'||v.align==='right'?v.align:'left',color:colour(v.color??v.fill,id)}}))
  }else{
   const spec=shapes.get(id),shape=v.shape??(v.type==='rectangle'?'rect':v.type==='ellipse'?'ellipse':spec?.tag)
   let fill:Paint|undefined
   const paint=v.fill??v.color
   if(paint!==undefined&&paint!=='none')fill=colour(paint,id)
   if(v.gradient!==undefined){
    if(!object(v.gradient))throw Error('Invalid gradient: '+id)
    fill={kind:'gradient',angle:number(v.gradient.angle??135,0,360,id+' gradient angle'),stops:[{offset:0,color:colour(v.gradient.from,id)},{offset:1,color:colour(v.gradient.to,id)}]}
   }
   const stroke=v.stroke===undefined||v.stroke==='none'?undefined:{color:colour(v.stroke,id),width:number(v.strokeWidth??1,0,S,id+' stroke width')/S}
   const radius=object(v.border)?v.border.radius:undefined
   if(shape==='rect'||shape==='ellipse'){
    elements.push(makeShape({...geom,shape,fill,stroke,cornerRadius:number(radius??0,0,S,id+' radius')/S}))
   }else if(shape==='path'||typeof v.path==='string'){
    const d=v.path??spec?.attrs.d
    if(typeof d!=='string'||d.length>12000||!/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE,.+\-\s]+$/.test(d))throw Error('Missing or invalid vector path for '+id+'.')
    // Existing native engine supports standard shapes but not arbitrary SVG paths.
    // Rasterize ONLY this isolated path, not the finished post. Construct clean
    // SVG from validated numbers/colors/path characters; no source markup copied.
    const gradient=typeof fill==='object'&&'kind' in fill?fill:undefined
    const defs=gradient?'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'+gradient.stops.map(s=>'<stop offset="'+s.offset+'" stop-color="'+s.color+'"/>').join('')+'</linearGradient></defs>':''
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+[x,y,width,height].join(' ')+'">'+defs+'<path d="'+d+'" fill="'+(gradient?'url(#g)':typeof fill==='string'?fill:'none')+'"'+(stroke?' stroke="'+stroke.color+'" stroke-width="'+stroke.width*S+'"':'')+'/></svg>'
    const source=await args.rasterPath({id,svg,width,height})
    elements.push(makeImage({...geom,name:name+' (isolated graphic)',source,role:'decorative',fit:'contain',lockAspect:true,composition:{mode:'independent'}}))
    warnings.push(name+': arbitrary vector path imported as an isolated picture; movable/replaceable but its fill is not natively editable.')
   }else throw Error('Specify rect, ellipse, or path geometry for '+id+' (paste the matching SVG if JSON lacks it).')
  }
 }
 if(!hasBackground)warnings.push('No native solid canvas background supplied; white used.')
 if(!elements.length)throw Error('The package contains no visible elements.')
 return {page:newSlide({kind:'solid',color:background},elements,'Imported editable package'),warnings}
}
