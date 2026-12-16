// Local acceptance only. Runs against the actual Vite editor on localhost. Optional test-only Playwright; no production credentials, data or resources.
const rq=require('node:module').createRequire(process.env.SG_QA_PACKAGE || __filename)
const {chromium}=rq('playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:900,height:800},deviceScaleFactor:1})
 await p.goto('http://127.0.0.1:5193/')
 const result=await p.evaluate(async()=>{
  const [{createCarouselDocument},{makeShape,makeText,makeImage},{DEPTH_STYLES,depthPreset},{drawSlide},{browserBackend,svgBackend},{slideToSvg}]=await Promise.all([
   import('/src/lib/carousel/document.ts'),import('/src/lib/carousel/ops.ts'),import('/src/lib/carousel/depthEffects.ts'),import('/src/lib/carousel/rasterize.ts'),import('/src/lib/carousel/browserBackend.ts'),import('/src/lib/carousel/svgExport.ts')
  ])
  const doc=createCarouselDocument({layouts:['cover']})
  doc.format={platformKey:'website',formatKey:'custom',width:480,height:480,ratio:'1:1'}
  const page={...doc.pages[0],background:{kind:'solid',color:'#ffffff'},elements:[]}
  const els=[makeShape({id:'shape',shape:'ellipse',x:.3,y:.3,width:.4,height:.4,fill:'#446688'}),makeText(doc.format,{id:'text',x:.3,y:.3,width:.4,content:'TEXT',style:{fontFamily:'Arial',fontSize:.12,fontWeight:800,lineHeight:1.1,align:'center',color:'#446688'}}),makeImage({id:'image',x:.3,y:.3,width:.4,height:.4,mask:'circle',source:{kind:'asset',url:'/post-creator-v2/art/portrait.webp'}})]
  const surface=()=>{const c=document.createElement('canvas');c.width=480;c.height=480;return c}
  const pixels=(c)=>c.getContext('2d').getImageData(0,0,480,480).data
  const draw=async el=>{const c=surface();await drawSlide(c.getContext('2d'),{...doc,pages:[{...page,elements:[el]}]},0,{width:480,height:480,loadImage:browserBackend().loadImage});return c}
  const diff=(a,b)=>{let changed=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>20)changed++;return changed}
  const reports=[]
  for(const el of els){
   const baseline=pixels(await draw(el))
   for(const s of DEPTH_STYLES){
    const effect={...depthPreset(page,s.id),color:'#cc1177',opacity:.8,mode:'independent',distance:s.id==='glow'?0:.02,spread:.008}
    const value={...el,depthEffect:effect}
    const c=await draw(value),data=pixels(c),changed=diff(data,baseline)
    const png=c.toDataURL()
    if(changed<30)throw Error(el.id+' '+s.id+' did not affect exported pixels: '+changed)
    // Inner shadow must not paint outside the ellipse; outer shadows must.
    if(el.id==='shape'){
     let outside=0,inside=0
     for(let y=0;y<480;y++)for(let x=0;x<480;x++){const i=(y*480+x)*4;const delta=Math.abs(data[i]-baseline[i])+Math.abs(data[i+1]-baseline[i+1])+Math.abs(data[i+2]-baseline[i+2]);if(delta>20){if(Math.hypot(x-240,y-240)>99)outside++;else if(Math.hypot(x-240,y-240)<93)inside++}}
     if(s.id==='inner'&& (outside>0||inside<30))throw Error('inner silhouette mismatch '+outside+' '+inside)
     if(s.id!=='inner'&&outside<30)throw Error('outer effect missing outside '+s.id)
    }
    reports.push([el.id,s.id,changed])
    if(el.id==='shape'){
      // The SVG exporter should render the same effect region and geometry.
      const svg=(await slideToSvg({...doc,pages:[{...page,elements:[value]}]},0,svgBackend(),{scale:1})).svg
      const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));const im=new Image();im.src=url;await im.decode();const cv=surface();cv.getContext('2d').drawImage(im,0,0);URL.revokeObjectURL(url)
      const mismatch=diff(data,pixels(cv));if(mismatch>500)throw Error('SVG vs raster mismatch '+s.id+': '+mismatch)
    }
   }
  }
  // Mount the same live PostRenderer at the exported dimensions for direct visual parity.
  const React=await import('/node_modules/.vite/deps/react.js')
  const ReactDOM=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=ReactDOM.createRoot??ReactDOM.default.createRoot
  const {default:PostRenderer}=await import('/src/pages/post-creator-v2/canvas/PostRenderer.tsx')
  const host=document.createElement('div');host.id='pixel-preview';host.style.cssText='position:fixed;top:0;left:0;width:480px;height:480px;container-type:size;z-index:99999';document.body.append(host)
  const root=createRoot(host)
  window.__depthPreview=async style=>{
    const s=DEPTH_STYLES.find(s=>s.id===style)
    const effect={...depthPreset(page,s.id),color:'#cc1177',opacity:.8,mode:'independent',distance:s.id==='glow'?0:.02,spread:.008}
    const el={...els[0],depthEffect:effect}
    root.render((React.default??React).createElement(PostRenderer,{document:{...doc,pages:[{...page,elements:[el]}]}}))
    return (await draw(el)).toDataURL()
  }
  window.__depthCompare=async (a,b)=>{
    const load=async url=>{const img=new Image();img.src=url;await img.decode();const c=surface();c.getContext('2d').drawImage(img,0,0);return pixels(c)}
    return diff(await load(a),await load(b))
  }
  return reports
 })
 console.log('PASS pixel-level PNG effects and SVG parity',JSON.stringify(result))
 for(const style of ['soft','floating','hard','glow','layered','inner']){
  const png=await p.evaluate(style=>window.__depthPreview(style),style)
  await p.waitForTimeout(200)
  const preview='data:image/png;base64,'+(await p.locator('#pixel-preview').screenshot()).toString('base64')
  const diff=await p.evaluate(([a,b])=>window.__depthCompare(a,b),[png,preview])
  assert.ok(diff<1200,style+' preview vs export mismatch: '+diff)
  console.log('PASS live canvas vs PNG:',style,'pixels differing >20 RGB:',diff)
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
