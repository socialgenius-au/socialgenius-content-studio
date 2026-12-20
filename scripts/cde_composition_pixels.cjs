// Real browser rendering of repository photos only. No account/AI traffic.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const fs=require('node:fs'),assert=require('node:assert/strict')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5193', output=process.env.CDE_EVIDENCE||'/tmp/cde-evidence'
;(async()=>{
 fs.mkdirSync(output,{recursive:true})
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:900,height:800},deviceScaleFactor:1})
 await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();if(u.pathname==='/__qa_industrial.png'&&process.env.CDE_INDUSTRIAL_ASSET)return r.fulfill({path:process.env.CDE_INDUSTRIAL_ASSET,contentType:'image/png'});return r.continue()})
 await p.goto(base+'/')
 const reports=await p.evaluate(async(industrial)=>{
 const [{createCarouselDocument},{makeImage,makeText,makeShape},{convertImageMode,convertTextMode,projectedSubject,analysePixels,compositionAlternatives},{drawSlide},{browserBackend,svgBackend},{slideToSvg}]=await Promise.all([
 import('/src/lib/carousel/document.ts'),import('/src/lib/carousel/ops.ts'),import('/src/lib/carousel/composition.ts'),import('/src/lib/carousel/rasterize.ts'),import('/src/lib/carousel/browserBackend.ts'),import('/src/lib/carousel/svgExport.ts')])
 const D=480, d=createCarouselDocument({layouts:['cover']})
 d.format={platformKey:'website',formatKey:'custom',width:D,height:D,ratio:'1:1'}
 const surface=()=>{const c=document.createElement('canvas');c.width=c.height=D;return c}
 const pixels=c=>c.getContext('2d').getImageData(0,0,D,D).data
 const load=async url=>{const im=new Image();im.src=url;await im.decode();return im}
 const draw=async page=>{const c=surface();await drawSlide(c.getContext('2d'),{...d,pages:[page]},0,{width:D,height:D,loadImage:browserBackend().loadImage});return c}
 const svgDraw=async page=>{const s=(await slideToSvg({...d,pages:[page]},0,svgBackend(),{scale:1})).svg
 const url=URL.createObjectURL(new Blob([s],{type:'image/svg+xml'}));const im=await load(url);const c=surface();c.getContext('2d').drawImage(im,0,0);URL.revokeObjectURL(url);return c}
 const diff=(a,b)=>{let count=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>25)count++;return count}
 const assets=[
 ['product','/studio-showcase/product.jpg'],['food','/studio-showcase/wellness.jpg'],['buildings','/studio-showcase/property.jpg'],
 ['people','/post-creator-v2/art/portrait.webp'],['fashion','/post-creator-v2/art/flourish-06.webp'],['workspace','/studio-showcase/workspace.jpg'],['editorial','/studio-showcase/editorial.jpg']]
 if(industrial)assets.push(['industrial-existing-reference','/__qa_industrial.png'])
 const {segmentSubjects}=await import('/src/lib/carousel/subjectSegmentation.ts')
 const photos={}
 const rows=[]
 const foregroundRows=[]
 for(const [category,url] of assets) {
 const img=await load(url)
 let page={...d.pages[0],background:{kind:'solid',color:'#222222'},elements:[makeImage({id:'photo',source:{kind:'asset',url},x:.15,y:.2,width:.7,height:.6,fit:'cover'})]}
 page=convertImageMode(page,'photo','background')
 const glyph=makeText(d.format,{id:'text',composition:{mode:'independent'},content:'DESIGN',x:.04,y:.4,width:.92,height:.24,autoSize:'fixed',style:{fontFamily:'Arial',fontWeight:800,fontSize:.19,lineHeight:1.05,color:'#FFFFFF',align:'center'}})
 const photoOnly={...page}
 const normal={...page,elements:[...page.elements,glyph]}
 const outlined={...page,subjectMask:{sourceUrl:url,sourceWidth:img.naturalWidth,sourceHeight:img.naturalHeight,points:[{x:.5,y:0},{x:1,y:0},{x:1,y:1},{x:.5,y:1}]},elements:[...page.elements,{...glyph,composition:{mode:'background',depthReveal:{subjectOpacity:.3}}}]}
 const [b,f,r,n]=await Promise.all([draw(photoOnly),draw(normal),draw(outlined),draw({...outlined,elements:[...page.elements,{...glyph,composition:{mode:'background',depthReveal:{subjectOpacity:1}}}]})])
 const [bp,fp,rp,np]=[b,f,r,n].map(pixels)
 let inside=0,outside=0,blendBad=0,outsideBad=0,naturalBad=0
 for(let y=0;y<D;y++)for(let x=0;x<D;x++){
 if(Math.abs(x-D/2)<2)continue
 const i=(y*D+x)*4, delta=Math.abs(fp[i]-bp[i])+Math.abs(fp[i+1]-bp[i+1])+Math.abs(fp[i+2]-bp[i+2])
 if(delta<40)continue
 if(x>D/2){inside++;if([0,1,2].some(k=>Math.abs(rp[i+k]-(bp[i+k]+.7*(fp[i+k]-bp[i+k])))>4))blendBad++;if([0,1,2].some(k=>Math.abs(np[i+k]-bp[i+k])>2))naturalBad++}
 else {outside++;if([0,1,2].some(k=>Math.abs(rp[i+k]-fp[i+k])>2))outsideBad++}
 }
 if(inside<100||outside<100||blendBad>inside*.01||outsideBad>outside*.01||naturalBad>inside*.01)throw Error(category+' overlap: '+JSON.stringify({inside,outside,blendBad,outsideBad,naturalBad}))
 const svg=await svgDraw(outlined),svgMismatch=diff(rp,pixels(svg))
 // Record measured SVG differences, with failure gate after screenshots.
 const moved={...outlined,elements:[...page.elements,{...outlined.elements[1],x:.12,y:.63}]}
 if(diff(rp,pixels(await draw(moved)))<500)throw Error(category+' moved glyph unchanged')
 const baseShape=convertImageMode(photoOnly,'photo','shape')
 const shape={...baseShape,elements:baseShape.elements.map(e=>({...e,mask:'circle',composition:{...e.composition,imageOpacity:.55,container:{...e.composition.container,fill:'#BB5522',fillOpacity:.25,placement:'overlay'}}}))}
 const shapePng=await draw(shape),shapeSvg=await svgDraw(shape)
 const shapeMismatch=diff(pixels(shapePng),pixels(shapeSvg))
 // Record measured shape differences for inspection.
 const local=analysePixels(bp,D,D),alternatives=compositionAlternatives(outlined,d.format,'text',local)
 if(alternatives.length!==4)throw Error('alternatives missing')
 photos[category]={normal,outlined,shape,png:r.toDataURL(),shapePng:shapePng.toDataURL(),base:b.toDataURL()}
 rows.push({category,inside,outside,blendBad,outsideBad,naturalBad,svgMismatch,shapeMismatch})
 const sample=document.createElement('canvas');sample.width=112;sample.height=Math.max(4,Math.round(112*img.naturalHeight/img.naturalWidth))
 if(sample.height>112){sample.width=Math.max(4,Math.round(112*img.naturalWidth/img.naturalHeight));sample.height=112}
 const sc=sample.getContext('2d');sc.drawImage(img,0,0,sample.width,sample.height)
 const started=performance.now(),proposals=segmentSubjects(sc.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height),duration=Math.round(performance.now()-started)
 const mask=outlined.subjectMask
 const layer={...mask,id:'cutout',name:'Foreground cutout',afterElementId:'text',opacity:1,feather:0,blend:'normal',visible:true}
 const actual={...outlined,subjectMask:undefined,subjectLayers:[layer]}
 const actualPng=await draw(actual),actualSvg=await svgDraw(actual)
 const ap=pixels(actualPng),alpha=pixels(await draw({...photoOnly,background:{kind:"solid",color:"#00000000"}}));let fullGlyphs=0,bad=0
 for(let y=0;y<D;y++)for(let x=D/2+3;x<D;x++){const i=(y*D+x)*4
  if(alpha[i+3]<254||fp[i]<253||fp[i+1]<253||fp[i+2]<253||Math.abs(fp[i]-bp[i])+Math.abs(fp[i+1]-bp[i+1])+Math.abs(fp[i+2]-bp[i+2])<65)continue
  fullGlyphs++;if([0,1,2].some(k=>Math.abs(ap[i+k]-(bp[i+k]+.7*(fp[i+k]-bp[i+k])))>4))bad++
 }
 if(fullGlyphs<20||bad>fullGlyphs*.01)throw Error(category+' true matte 30% overlap '+JSON.stringify({fullGlyphs,bad}))
 const mismatch=diff(ap,pixels(actualSvg))
 if(mismatch>6500)throw Error(category+' true matte SVG mismatch '+mismatch)
 const detected={...actual,subjectLayers:proposals.map((r,i)=>({...layer,id:'detected-'+i,name:'Detected '+i,points:r.points,feather:.08}))}
 const png=await draw(detected),detectedSvg=await svgDraw(detected),detectionMismatch=diff(pixels(png),pixels(detectedSvg))
 if(detectionMismatch>6500)throw Error(category+' detected mask export mismatch '+detectionMismatch)
 // A photograph can produce no reliable candidate; never fabricate contours.
 const evidence=sample.getContext('2d');for(const r of proposals){evidence.beginPath();r.points.forEach((p,i)=>i?evidence.lineTo(p.x*sample.width,p.y*sample.height):evidence.moveTo(p.x*sample.width,p.y*sample.height));evidence.closePath();evidence.fillStyle='rgba(0,255,80,.25)';evidence.fill();evidence.strokeStyle='#15ff54';evidence.stroke()}
 photos[category+'-foreground']={outlined:actual,png:actualPng.toDataURL()}
 photos[category+'-detected']={outlined:detected,png:png.toDataURL()}
 foregroundRows.push({category,fullGlyphs,bad,mismatch,proposals:proposals.length,coverage:proposals.map(r=>Math.round(r.coverage*1000)/10),duration,detectionMismatch,contourEvidence:sample.toDataURL()})

 }
 // Additional actual manually traced subject on smartwatch (not the rectangular math fixture).
 const watch=photos.product.outlined
 const outlinePoints=[[63,309],[207,151],[218,147],[226,112],[249,97],[273,94],[352,10],[378,0],[414,24],[367,83],[301,139],[300,159],[286,176],[261,182],[123,320],[80,320]].map(([x,y])=>({x:x/520,y:y/320}))
 const traced={...watch,subjectMask:{...watch.subjectMask,points:outlinePoints}}
 const glyph=traced.elements[1]
 const extraModes={
  'actual-mask':traced,
  'gradient':{...traced,elements:[traced.elements[0],{...glyph,composition:{mode:'background',depthReveal:{subjectOpacity:.3,variant:'gradient',direction:90,feather:1,intensity:1}}}]},
  'outline':{...traced,elements:[traced.elements[0],{...glyph,composition:{mode:'background',depthReveal:{subjectOpacity:.3,variant:'outline'}}}]},
  'halo':{...traced,elements:[traced.elements[0],{...glyph,composition:{mode:'independent',readability:{color:'#000000',opacity:.65,spread:1,kind:'linear',direction:90,feather:.7}}}]},
  'auto-fit':{...traced,elements:[traced.elements[0],{...glyph,content:'Long commercial headline with editable text',height:.18,width:.5,autoSize:'shrink-to-fit',composition:{mode:'independent',fit:'auto-fit'}}]}
 }
 // Actual independent cutouts, intervening artwork, gradients/outline and blending.
 const right={...watch.subjectMask,id:'right',name:'Right foreground',afterElementId:'intervening',opacity:1,feather:0,blend:'normal',visible:true}
 const left={...right,id:'left',name:'Left foreground',afterElementId:'photo',points:[{x:0,y:0},{x:.5,y:0},{x:.5,y:1},{x:0,y:1}]}
 const intervening=makeShape({id:'intervening',x:0,y:.44,width:1,height:.12,fill:'#FF0000'})
 const stack={...watch,subjectMask:undefined,subjectLayers:[left,right],elements:[...watch.elements,intervening]}
 const stackPng=await draw(stack),stackSvg=await svgDraw(stack)
 const withoutText=await draw({...stack,elements:stack.elements.filter(e=>e.id!=='text')})
 const stackData=pixels(stackPng),without=pixels(withoutText),baseData=pixels(await draw({...stack,subjectLayers:[],elements:[stack.elements[0]]})),fullText=pixels(await draw({...stack,subjectLayers:[],elements:stack.elements.slice(0,2)}))
 const glyphAlpha=pixels(await draw({...stack,subjectLayers:[],background:{kind:'solid',color:'#00000000'},elements:[stack.elements[1]]}));let between=0,wrong=0
 for(let y=Math.ceil(D*.45);y<Math.floor(D*.55);y++)for(let x=D/2+4;x<D;x++){
   const i=(y*D+x)*4;if(glyphAlpha[i+3]!==255||fullText[i]<253||fullText[i+1]<253||fullText[i+2]<253||Math.abs(fullText[i]-baseData[i])+Math.abs(fullText[i+1]-baseData[i+1])+Math.abs(fullText[i+2]-baseData[i+2])<100)continue
   between++;if([0,1,2].some(k=>Math.abs(stackData[i+k]-(baseData[i+k]*.3+(k===0?255:0)*.7))>4||Math.abs(without[i+k]-baseData[i+k])>2))wrong++
 }
 if(between<100||wrong>between*.01)throw Error('Intervening art mask '+JSON.stringify({between,wrong}))
 const stackMismatch=diff(stackData,pixels(stackSvg));if(stackMismatch>6500)throw Error('Multiple layer SVG '+stackMismatch)
 console.log('True foreground stack',JSON.stringify({between,wrong,stackMismatch}))
 extraModes['foreground-stack']=stack
 for(const [name,variant,blend] of [['foreground-gradient','gradient','normal'],['foreground-outline','outline','normal'],['foreground-blend','solid','soft-light']]){
   extraModes[name]={...stack,subjectLayers:[left,{...right,feather:.25,blend}],elements:stack.elements.map(e=>e.id==='text'?{...e,composition:{...e.composition,depthReveal:{subjectOpacity:.3,variant,direction:90,feather:.8,intensity:1}}}:e)}
 }
 // Export a real rotated group containing a completely transparent image
 // container and separately transparent text container. Neither is flattened.
 const shaped=convertImageMode({...watch,subjectMask:undefined,elements:[makeImage({id:'gphoto',x:.03,y:.06,width:.48,height:.82,source:{kind:'asset',url:'/studio-showcase/product.jpg'},fit:'cover',focal:{x:.7,y:.3},zoom:1.3})]},'gphoto','shape').elements[0]
 const textShape=convertTextMode(makeText(d.format,{id:'gtext',content:'GROUP',x:.47,y:.28,width:.53,height:.42,autoSize:'fixed',style:{fontFamily:'Arial',fontWeight:800,fontSize:.11,color:'#FFFFFF',lineHeight:1.1,align:'center'}}),'shape')
 const grouped={id:'group',type:'group',name:'Editable test group',role:'decorative',x:.1,y:.25,width:.82,height:.46,rotation:17,opacity:1,visible:true,locked:false,children:[{...shaped,composition:{...shaped.composition,imageOpacity:.65,imageRotation:23,container:{...shaped.composition.container,fillOpacity:0}}},{...textShape,composition:{...textShape.composition,textOpacity:.7,boxOpacity:0}}]}
 extraModes['transparent-group-export']={...watch,subjectMask:undefined,elements:[watch.elements[0],grouped]}
 const extras=[]
 for(const [mode,page] of Object.entries(extraModes)){
   const png=await draw(page),svg=await svgDraw(page),mismatch=diff(pixels(png),pixels(svg))
   if(mismatch>6500)throw Error(mode+' export mismatch '+mismatch)
   photos[mode]={outlined:page,png:png.toDataURL()};extras.push({category:mode,mode:'outlined',mismatch})
 }
 const React=await import('/node_modules/.vite/deps/react.js')
 const ReactDOM=await import('/node_modules/.vite/deps/react-dom_client.js')
 const {default:PostRenderer}=await import('/src/pages/post-creator-v2/canvas/PostRenderer.tsx')
 const host=document.createElement('div');host.id='pixel-preview';host.style.cssText='position:fixed;top:0;left:0;width:480px;height:480px;container-type:size;z-index:99999';document.body.append(host)
 const root=(ReactDOM.createRoot??ReactDOM.default.createRoot)(host)
 window.__compositionPreview=async (category,mode)=>{const a=photos[category];root.render((React.default??React).createElement(PostRenderer,{document:{...d,pages:[a[mode]]}}));return mode==='shape'?a.shapePng:a.png}
 window.__compositionCompare=async(a,b)=>{const pix=async u=>{const im=await load(u),c=surface();c.getContext('2d').drawImage(im,0,0);return pixels(c)};return diff(await pix(a),await pix(b))}
 return {rows,extras,foregroundRows,stack:{between,wrong,stackMismatch}}
 },Boolean(process.env.CDE_INDUSTRIAL_ASSET))
 for(const row of reports.foregroundRows){fs.writeFileSync(output+'/'+row.category+'-detected-outlines.png',Buffer.from(row.contourEvidence.split(',')[1],'base64'));delete row.contourEvidence}
 console.log('PASS actual independent foreground cutouts, SVG and local segmentation',JSON.stringify(reports.foregroundRows),'multiple subject stack',JSON.stringify(reports.stack))
 console.log('PASS exact overlap; SVG and shape comparison measurements',JSON.stringify(reports.rows),JSON.stringify(reports.extras))
 const previews=[]
 for(const {category} of [...reports.rows,...reports.extras,...reports.foregroundRows.flatMap(r=>[{category:r.category+'-foreground'},{category:r.category+'-detected'}])])for(const mode of reports.extras.some(e=>e.category===category)||category.endsWith('-foreground')||category.endsWith('-detected')?['outlined']:['outlined','shape']){
 const png=await p.evaluate(([category,mode])=>window.__compositionPreview(category,mode),[category,mode])
 await p.waitForTimeout(300)
 const shot=await p.locator('#pixel-preview').screenshot({path:output+'/'+category+'-'+mode+'-preview.png'})
 fs.writeFileSync(output+'/'+category+'-'+mode+'-export.png',Buffer.from(png.split(',')[1],'base64'))
 const mismatch=await p.evaluate(([a,b])=>window.__compositionCompare(a,b),[png,'data:image/png;base64,'+shot.toString('base64')])
 previews.push({category,mode,mismatch})
 console.log('Live renderer comparison',category,mode,mismatch)
 }
 fs.writeFileSync(output+'/pixels.json',JSON.stringify({reports,previews},null,2))
 assert.ok(previews.every(r=>r.mismatch<7000)&&reports.rows.every(r=>r.svgMismatch<6500&&r.shapeMismatch<3500),'Renderer differences exceed thresholds; inspect screenshots')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
