import { useState, useRef } from 'react'
import './VirtualAssetLibrary.css'
import { uploadApi } from '../api/client'

type Span = [number, number]
type Tile = { name: string; url: string; blob: Blob; width: number; height: number }
function spans(data: Uint8ClampedArray, w: number, h: number, vertical: boolean): Span[] {
  const n = vertical ? w : h, m = vertical ? h : w
  const lines: boolean[] = []
  for (let i=0;i<n;i++) {
    let min=255,max=0,neutral=0
    for(let j=0;j<m;j++){
      const k=4*(vertical ? j*w+i : i*w+j)
      const r=data[k],g=data[k+1],b=data[k+2]
      min=Math.min(min,r,g,b);max=Math.max(max,r,g,b)
      if ((r>245&&g>245&&b>245)||(r<10&&g<10&&b<10)||data[k+3]===0) neutral++
    }
    lines.push(neutral/m>.995 || max-min<5)
  }
  const out: Span[]=[];let start=0
  for(let i=0;i<=n;i++) if(i===n||lines[i]){
    if(i-start>=16)out.push([start,i])
    start=i+1
  }
  return out
}
function grid(n:number,count:number,gap:number):Span[]{
  return Array.from({length:count},(_,i)=>[Math.round(i*n/count)+(i?Math.ceil(gap/2):0),Math.round((i+1)*n/count)-(i<count-1?Math.floor(gap/2):0)])
}
export default function CollageSplitter(){
  const source=useRef<HTMLCanvasElement>(null)
  const [ready,setReady]=useState(false),[rows,setRows]=useState(2),[cols,setCols]=useState(3),[gap,setGap]=useState(0)
  const [tiles,setTiles]=useState<Tile[]>([]),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[status,setStatus]=useState('')
  const [base,setBase]=useState('collage')
  const [saved,setSaved]=useState<number[]>([])
  function clear(){setTiles(old=>{old.forEach(t=>URL.revokeObjectURL(t.url));return []});setSelected([]);setSaved([])}
  async function load(file:File){
    setBusy(true);setReady(false);clear();setStatus('')
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>30*1024*1024)throw Error('Choose PNG, JPEG or WebP up to 30 MB.')
      const img=await createImageBitmap(file)
      try{
        if(img.width*img.height>24000000)throw Error('Image exceeds 24 megapixels.')
        const c=source.current!;c.width=img.width;c.height=img.height;c.getContext('2d')!.drawImage(img,0,0)
        setBase(file.name.replace(/\.[^.]+$/,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'collage');setReady(true)
      }finally{img.close()}
    }catch(e){setStatus(String(e))}finally{setBusy(false)}
  }
  async function split(auto:boolean){
    setBusy(true);clear();setStatus('')
    const made:Tile[]=[]
    try{
      const c=source.current!,ctx=c.getContext('2d')!,w=c.width,h=c.height
      const pixels=auto?ctx.getImageData(0,0,w,h).data:null
      const xs=pixels?spans(pixels,w,h,true):grid(w,cols,gap),ys=pixels?spans(pixels,w,h,false):grid(h,rows,gap)
      if(xs.length*ys.length<2||xs.length*ys.length>100)throw Error('No reliable grid detected. Use manual rows, columns and separator width.')
      for(const [y,b] of ys)for(const [x,r] of xs){
        if(r<=x||b<=y)throw Error('Separator is too wide.')
        const tile=document.createElement('canvas');tile.width=r-x;tile.height=b-y
        tile.getContext('2d')!.putImageData(ctx.getImageData(x,y,r-x,b-y),0,0)
        const blob=await new Promise<Blob>((resolve,reject)=>tile.toBlob(v=>v?resolve(v):reject(Error('PNG encoding failed')),'image/png'))
        made.push({name:base+'_'+String(made.length+1).padStart(2,'0')+'.png',url:URL.createObjectURL(blob),blob,width:r-x,height:b-y})
      }
      setTiles(made);setSelected(made.map((_,i)=>i));setStatus(made.length+' images extracted at native pixel dimensions.')
    }catch(e){made.forEach(t=>URL.revokeObjectURL(t.url));setStatus(String(e))}finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);let count=0
    try{for(const i of selected.filter(i=>!saved.includes(i))){const t=tiles[i];await uploadApi.upload(new File([t.blob],t.name,{type:'image/png'}));setSaved(old=>[...old,i]);count++}setStatus(count+' images uploaded to your media assets.')}
    catch(e){setStatus(count+' images uploaded before failure: '+String(e))}finally{setBusy(false)}
  }
  return <section className="sg-stock" style={{padding:24,minHeight:'100vh'}}>
    <header><a href="/virtual-asset-library">← Universal Asset Library</a><a href="/post-creator-v2">Open Post Creator →</a></header>
    <h1>Intelligent Collage Splitter</h1><p>Extract original pixels locally. No AI charges, resizing or lossy export.</p>
    <input aria-label="Upload collage" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f)}}/>
    <canvas ref={source} style={{display:ready?'block':'none',maxWidth:'100%',maxHeight:320,objectFit:'contain',margin:'16px 0'}}/>
    <div className="sg-stock-controls">
      <button disabled={!ready||busy} onClick={()=>void split(true)}>Auto detect separators</button>
      <label>Rows<input type="number" min={1} max={10} value={rows} onChange={e=>setRows(Math.max(1,Math.min(10,Math.floor(Number(e.target.value)||1))))}/></label>
      <label>Columns<input type="number" min={1} max={10} value={cols} onChange={e=>setCols(Math.max(1,Math.min(10,Math.floor(Number(e.target.value)||1))))}/></label>
      <label>Separator pixels<input type="number" min={0} max={100} value={gap} onChange={e=>setGap(Math.max(0,Math.min(100,Math.floor(Number(e.target.value)||0))))}/></label>
      <button disabled={!ready||busy} onClick={()=>void split(false)}>Split manual grid</button>
    </div>
    <p role="status">{busy?'Working…':status}</p>
    <div className="sg-stock-actions" style={{marginBottom:16}}><button disabled={busy||!selected.some(i=>!saved.includes(i))} onClick={()=>void save()}>Save selected to media assets ({selected.filter(i=>!saved.includes(i)).length})</button><button disabled={busy||!tiles.length} onClick={()=>setSelected(tiles.map((_,i)=>i))}>Select all</button><button disabled={busy||!tiles.length} onClick={()=>setSelected([])}>Deselect all</button></div>
    <div className="sg-stock-grid">{tiles.map((t,i)=><article className="sg-stock-card" key={t.url}><div className="sg-stock-preview" style={{aspectRatio:'1 / 1'}}><img src={t.url} alt={t.name}/></div><div className="sg-stock-details"><label><input type="checkbox" disabled={busy} checked={selected.includes(i)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(j=>j!==i))}/> {t.name}</label><p>{t.width} × {t.height} {saved.includes(i)?' · Saved to library':' · Not saved'}</p><a href={t.url} download={t.name}>Download PNG</a></div></article>)}</div>
  </section>
}
