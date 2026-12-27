import {describe,it,expect} from 'vitest'
import {buildZip} from '../carousel/zip'
import {readStructuredArchive} from './structuredArchive'
import {buildStructuredPage} from './structuredPackage'
import {customFormat} from '../carousel/formats'
import {deflateRawSync} from 'node:zlib'
import {crc32} from '../carousel/zip'

const enc=new TextEncoder()
const manifest=enc.encode(JSON.stringify({canvas:{width:1080,height:1350,unit:'px'},layers:[
 {id:'background',type:'shape',x:0,y:0,width:1080,height:1350,zIndex:0,fill:'#F7F1E5'},
 {id:'product-bag',type:'image',x:20,y:100,width:300,height:500,zIndex:1,src:'bag.png'},
 {id:'headline',type:'text',text:'An editable headline',x:10,y:20,width:600,height:60,zIndex:2,fontSize:40,fill:'#12304F'},
]}))
const entries=[{name:'design.json',data:manifest},{name:'assets/bag.png',data:new Uint8Array([1,2,3])},{name:'preview.png',data:new Uint8Array([9])}]
function compressedZip(){
 // Build a normal deflated ZIP for portable test coverage without fixture files.
 const locals:Uint8Array[]=[],centers:Uint8Array[]=[];let offset=0
 for(const e of entries){
  const n=enc.encode(e.name),z=deflateRawSync(e.data),crc=crc32(e.data)
  const l=new Uint8Array(30+n.length+z.length),lv=new DataView(l.buffer)
  lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(8,8,true);lv.setUint32(14,crc,true);lv.setUint32(18,z.length,true);lv.setUint32(22,e.data.length,true);lv.setUint16(26,n.length,true)
  l.set(n,30);l.set(z,30+n.length)
  const c=new Uint8Array(46+n.length),cv=new DataView(c.buffer)
  cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(10,8,true);cv.setUint32(16,crc,true);cv.setUint32(20,z.length,true);cv.setUint32(24,e.data.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);c.set(n,46)
  locals.push(l);centers.push(c);offset+=l.length
 }
 const centerSize=centers.reduce((n,c)=>n+c.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer)
 ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centerSize,true);ev.setUint32(16,offset,true)
 const out=new Uint8Array(offset+centerSize+22);let pos=0
 for(const b of [...locals,...centers,end]){out.set(b,pos);pos+=b.length}
 return out
}
describe('single ZIP editable import',()=>{
 it('reads stored and deflated packages, ignores flattened previews and passes data into the existing importer',async()=>{
  for(const bytes of [buildZip(entries),compressedZip()]){
   const result=await readStructuredArchive(bytes)
   expect(result.format).toBe('1080x1350');expect(result.assets.map(a=>a.name)).toEqual(['bag.png'])
   const {page}=await buildStructuredPage({json:result.json,format:customFormat(1080,1350),assets:new Map(result.assets.map(a=>[a.name,{kind:'asset',url:'blob:'+a.name}])),rasterPath:async()=>{throw Error('unexpected path')}})
   expect(page.elements.map(e=>e.type)).toEqual(['image','text'])
  }
 })
 it('fails clearly for missing manifest or assets',async()=>{
  await expect(readStructuredArchive(buildZip(entries.slice(1)))).rejects.toThrow('missing design.json')
  await expect(readStructuredArchive(buildZip(entries.slice(0,1)))).rejects.toThrow('missing bag.png')
 })
 it('rejects path traversal, duplicate filenames and damaged entries',async()=>{
  await expect(readStructuredArchive(buildZip([...entries,{name:'../foo.png',data:new Uint8Array([1])}]))).rejects.toThrow('Invalid')
  await expect(readStructuredArchive(buildZip([...entries,{name:'another/bag.png',data:new Uint8Array([1])}]))).rejects.toThrow('Duplicate')
  const bytes=buildZip(entries);bytes[30+'design.json'.length]^=1
  await expect(readStructuredArchive(bytes)).rejects.toThrow('Damaged')
 })
 it('rejects malformed and truncated archives',async()=>{
  await expect(readStructuredArchive(new Uint8Array(50))).rejects.toThrow('Invalid')
  await expect(readStructuredArchive(buildZip(entries).subarray(0,-8))).rejects.toThrow('Invalid')
 })
})
