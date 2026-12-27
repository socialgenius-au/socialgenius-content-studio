// Local-only, bounded ZIP import. Read only the manifest and its referenced
// media; never execute archive contents or extract filesystem paths.
import {crc32} from '../carousel/zip'

const MB=1024*1024, MAX_ARCHIVE=60*MB, MAX_FILE=20*MB
const FORMATS=new Set(['1080x1080','1080x1350','1080x1920','1920x1080'])
const MIME:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}
type Entry={name:string;method:number;flags:number;crc:number;packed:number;size:number;offset:number}
export type ArchiveAsset={name:string;mime:string;data:Uint8Array<ArrayBuffer>}
export type StructuredArchive={json:string;svg:string;assets:ArchiveAsset[];format:string;photo:boolean}
const bad=()=>Error('Invalid or unsupported ZIP package. Download a fresh creative package.')
const utf8=new TextDecoder('utf-8',{fatal:true})
const imageName=(name:string)=>/^[\w .()-]{1,160}\.(?:png|jpe?g|webp)$/i.test(name)&&!name.includes('..')

export async function readStructuredArchive(bytes:Uint8Array):Promise<StructuredArchive>{
 if(bytes.length<22||bytes.length>MAX_ARCHIVE)throw Error('Choose a ZIP creative package under 60 MB.')
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const u16=(i:number)=>v.getUint16(i,true),u32=(i:number)=>v.getUint32(i,true)
 let end=-1
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
  if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break}
 }
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw bad()
 const count=u16(end+10),start=u32(end+16),length=u32(end+12)
 if(!count||count>100||start+length!==end)throw bad()
 const entries=new Map<string,Entry>()
 let p=start,total=0
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)throw bad()
  const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),size=u32(p+24)
  const nameLen=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42)
  const next=p+46+nameLen+extra+comment
  if(next>end||!nameLen||u16(p+34)||flags&0x2041||(method!==0&&method!==8)||packed>MAX_ARCHIVE||size>MAX_FILE)throw bad()
  const path=utf8.decode(bytes.subarray(p+46,p+46+nameLen))
  if(path.length>300||path.includes('\\')||path.startsWith('/')||path.includes(':')||/[\x00-\x1F]/.test(path)||path.split('/').some(s=>s==='..'||s==='.')||offset+30>start)throw bad()
  if((total+=size)>MAX_ARCHIVE)throw Error('The extracted creative package exceeds 60 MB.')
  p=next
  if(path.endsWith('/')||path.startsWith('__MACOSX/')||path.split('/').some(s=>s.startsWith('.')))continue
  const name=path.split('/').pop()!
  if(entries.has(name))throw Error('Duplicate filename in creative package: '+name)
  entries.set(name,{name,method,flags,crc,packed,size,offset})
 }
 if(p!==end)throw bad()
 const extract=async(e:Entry,limit:number):Promise<Uint8Array<ArrayBuffer>>=>{
  if(e.size>limit)throw Error(e.name+' exceeds its permitted size.')
  const o=e.offset
  if(u32(o)!==0x04034b50||u16(o+6)!==e.flags||u16(o+8)!==e.method)throw bad()
  const startData=o+30+u16(o+26)+u16(o+28)
  if(startData+e.packed>start)throw bad()
  const packed=new Uint8Array(bytes.subarray(startData,startData+e.packed))
  let data:Uint8Array<ArrayBuffer>
  if(e.method===0){if(e.packed!==e.size)throw bad();data=packed}
  else {
   if(typeof DecompressionStream==='undefined')throw Error('This browser cannot unpack compressed ZIP files. Update your browser.')
   let stream:ReadableStream<Uint8Array>
   try{stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))}catch{throw Error('This browser cannot unpack compressed ZIP files. Update your browser.')}
   const reader=stream.getReader()
   data=new Uint8Array(e.size)
   let pos=0
   try{while(true){const r=await reader.read();if(r.done)break;if(pos+r.value.length>data.length)throw bad();data.set(r.value,pos);pos+=r.value.length}
    if(pos!==data.length)throw bad()
   }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  }
  if(crc32(data)!==e.crc)throw Error('Damaged file in creative package: '+e.name)
  return data
 }
 const manifest=entries.get('design.json')
 if(!manifest)throw Error('This ZIP is missing design.json. Choose an editable creative package, not an image-export ZIP.')
 const json=utf8.decode(await extract(manifest,200000))
 let design:any
 try{design=JSON.parse(json)}catch{throw Error('The package contains invalid design JSON.')}
 const canvas=design?.canvas
 const format=canvas?.width+'x'+canvas?.height
 if(!FORMATS.has(format)||canvas?.unit!=='px'||!Array.isArray(design?.layers)||!design.layers.length||design.layers.length>60)throw Error('This package needs a supported Post Creator canvas and 1–60 layers.')
 const sources=new Set<string>();let photo=false
 for(const layer of design.layers){
  if(layer?.type!=='image')continue
  if(typeof layer.src!=='string'||!imageName(layer.src))throw Error('Use local PNG, JPEG or WebP filenames in the package.')
  sources.add(layer.src)
  if(layer.id==='background-image')photo=true
 }
 if(sources.size>20)throw Error('Choose a package with at most 20 image assets.')
 const assets:ArchiveAsset[]=[]
 for(const name of sources){
  const item=entries.get(name)
  if(!item)throw Error('The package is missing '+name+'.')
  assets.push({name,mime:MIME[name.split('.').pop()!.toLowerCase()],data:await extract(item,MAX_FILE)})
 }
 const svgEntry=entries.get('design.svg')
 const svg=svgEntry?utf8.decode(await extract(svgEntry,160000)):''
 return {json,svg,assets,format,photo}
}
