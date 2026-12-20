// Targeted real-browser verification, isolated account/projects and intercepted persistence.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5198',date='2026-12-20T00:00:00Z'
const title={id:'title',type:'text',role:'primary_headline',name:'Smart title',x:.12,y:.32,width:.58,height:.16,rotation:0,opacity:1,visible:true,locked:false,content:'READABLE',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.085,fontWeight:700,lineHeight:1.1,align:'center',color:'#FFFFFF'}}
const logo={id:'logo',type:'image',role:'brand_logo',name:'Fixture logo',x:.62,y:.72,width:.27,height:.18,rotation:0,opacity:1,visible:true,locked:false,fit:'contain',lockAspect:true,frameFill:'#F3E6CF',source:{kind:'asset',assetId:17,url:'/uploads/1/logo.png'}}
const doc=id=>({kind:'post',schemaVersion:1,id,title:'Isolated '+id,revision:0,format:{platformKey:'instagram',formatKey:'square',width:1080,height:1080,ratio:'1:1'},pages:[{id:id+'_page',name:'Cover',background:{kind:'image',source:{kind:'asset',url:'/studio-showcase/product.jpg'},fit:'cover'},elements:[title,logo]}],context:{workflow:{}},provenance:{origin:'manual'},createdAt:date,updatedAt:date})
const wire=(d,version=1)=>({doc_id:d.id,title:d.title,slide_count:d.pages.length,platform_key:d.format.platformKey,format_key:d.format.formatKey,version,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:d.pages[0].id,document:d})
const records=new Map(['fix_car','fix_post'].map(id=>[id,wire(doc(id))]))
const orig={id:'original',label:'Fixture logo',asset_id:17,url:logo.source.url}
let kit={id:7,name:'Isolated Brand Kit',kit:{brand_names:[],colors:{primary:'#BD921A'},logos:[orig],fonts:[],font_roles:{},assets:[]}},nextAsset=18,ai=0
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:1500,height:1050}})
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message));p.on('dialog',d=>d.accept())
 const original=Buffer.from(await p.evaluate(()=>{
  const c=document.createElement('canvas');c.width=160;c.height=100;const x=c.getContext('2d')
  x.fillStyle='#F3E6CF';x.fillRect(0,0,160,100)
  x.fillStyle='#111111';x.font='bold 54px Arial';x.fillText('O',15,65)
  x.fillStyle='#BD921A';x.beginPath();x.arc(110,50,22,0,Math.PI*2);x.fill()
  return c.toDataURL('image/png').split(',')[1]
 }),'base64')
 const uploads=new Map()
 await p.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname.replace(/\/$/,'')
  const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(u.origin!==base)return r.abort()
  if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
  if(path==='/media/token')return send({token:'fixture',expires_in:3600})
  if(path==='/assets')return send([{id:17,original_filename:'Fixture logo.png',file_type:'image/png',file_path:'uploads/1/logo.png'}])
  if(path==='/uploads/1/logo.png'||path==='/assets/17/download')return r.fulfill({contentType:'image/png',body:original})
  if(path==='/upload'&&req.method()==='POST'){
   const body=req.postDataBuffer(),start=body.indexOf(Buffer.from([137,80,78,71,13,10,26,10])),end=body.indexOf(Buffer.from([73,69,78,68,174,66,96,130]),start)+8
   assert.ok(start>=0&&end>start,'PNG uploaded');const id=nextAsset++;uploads.set(id,body.subarray(start,end))
   return send({id,original_filename:'transparent-logo.png',file_type:'image/png',file_path:'uploads/1/transparent-'+id+'.png'})
  }
  if(path.startsWith('/uploads/1/transparent-'))return r.fulfill({contentType:'image/png',body:uploads.get(Number(path.match(/transparent-(\d+)/)[1]))})
  if(path==='/brand-kits')return send([{id:7,name:kit.name,primary:'#BD921A',logo_count:kit.kit.logos.length,font_count:0,updated_at:date}])
  if(path==='/brand-kits/7'){if(req.method()==='PUT'){const update=req.postDataJSON();kit={...kit,...update}}return send(kit)}
  if(['/library-items','/carousel-templates','/virtual-assets/collections'].includes(path))return send([])
  if(path.startsWith('/generate/')){ai++;return send({detail:'AI disabled in QA'},403)}
  if(path==='/carousels')return send([...records.values()])
  if(path.startsWith('/carousels/')){
   const id=path.split('/')[2],rec=records.get(id);if(!rec)return send({detail:'Fixture only'},404)
   if(req.method()==='PUT'){const b=req.postDataJSON();assert.equal(b.expected_version,rec.version);const next=wire(b.document,rec.version+1);records.set(id,next);return send({version:next.version,updated_at:date})}
   return send(rec)
  }
  return r.continue()
 })
 const range=async (name,v)=>p.getByLabel(name,{exact:true}).evaluate((el,value)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))},String(v))
 for(const [id,route] of [['fix_car','/carousel-creator?doc=fix_car'],['fix_post','/post-creator-v2?draft=fix_post']]){
  if(process.env.CDE_CREATOR==="post"&&id==="fix_car")continue
  await p.goto(base+route)
  const stage=p.getByTestId('stage-canvas');await stage.waitFor({timeout:20000}).catch(async e=>{console.error((await p.locator('body').innerText()).slice(0,1100));throw e})
  const textEl=stage.locator('[data-element-id="title"]'),logoEl=stage.locator('[data-element-id="logo"]')
  await textEl.click()
  const smart=p.getByRole('region',{name:'Smart Contrast'}),toggle=p.getByLabel('Enable Smart Contrast')
  await toggle.check();await textEl.locator('[data-smart-contrast]').waitFor();await p.getByRole('button',{name:'Auto suggest contrast'}).waitFor()
  await range('Contrast strength',70);await range('Contrast feathering',55)
  const style=await textEl.locator('[data-smart-contrast]').evaluate(el=>({opacity:el.style.opacity,gradient:el.style.background,left:el.offsetLeft,width:el.offsetWidth}))
  assert.equal(style.opacity,'0.7');assert.match(style.gradient,/radial-gradient/);assert.ok(style.left<0&&style.width>0)
  const b=await textEl.boundingBox();await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();await p.mouse.move(b.x+b.width/2+35,b.y+b.height/2+25,{steps:7});await p.mouse.up()
  await p.waitForTimeout(1050)
  const saved=()=>records.get(id).document.pages[0].elements.find(e=>e.id==='title')
  assert.ok(saved().x>title.x&&saved().y>title.y);assert.equal(saved().composition.readability.feather,.55);assert.equal(saved().composition.readability.opacity,.7)
  await toggle.uncheck();assert.equal(await textEl.locator('[data-smart-contrast]').count(),0)
  await toggle.check();await textEl.locator('[data-smart-contrast]').waitFor();await p.getByRole('button',{name:'Auto suggest contrast'}).waitFor()
  await logoEl.click()
  await p.getByRole('button',{name:'Remove Logo Background',exact:true}).click()
  await p.getByRole('button',{name:'Preview transparency',exact:true}).click()
  const preview=p.getByAltText('Transparent logo preview');await preview.waitFor()
  const pixels=await preview.evaluate(async img=>{await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data,at=(x,y)=>Array.from(d.slice((y*c.width+x)*4,(y*c.width+x)*4+4));return {corner:at(0,0),gold:at(110,50),hole:at(37,45),semi:Array.from(d).filter((v,i)=>i%4===3&&v>0&&v<255).length}})
  assert.equal(pixels.corner[3],0);assert.deepEqual(pixels.gold,[189,146,26,255]);assert.equal(pixels.hole[3],0);assert.ok(pixels.semi>20)
  await p.getByRole('button',{name:'Apply transparent logo',exact:true}).click()
  await p.getByRole('button',{name:'Save transparent logo to Brand Kit',exact:true}).click()
  await p.getByLabel('Destination Brand Kit').selectOption('7')
  await p.getByRole('button',{name:'Save logo',exact:true}).click()
  await p.getByText('Transparent logo saved to Brand Kit. Original retained.',{exact:true}).waitFor()
  await p.waitForTimeout(1050)
  const savedLogo=records.get(id).document.pages[0].elements.find(e=>e.id==='logo')
  assert.equal(savedLogo.frameFill,undefined);assert.ok(savedLogo.source.assetId>17)
  assert.deepEqual(kit.kit.logos[0],orig);assert.ok(kit.kit.logos.some(l=>l.asset_id===savedLogo.source.assetId))
  assert.equal(records.get(id).document.pages[0].background.source.url,doc(id).pages[0].background.source.url)
  console.log('PASS',id,'Smart Contrast suggestion, strength, feathering, movement, toggle; PNG alpha, artwork, original, Brand Kit')
 }
 // Verify the exact same shared export renderer on a flat background and embedded PNG.
 const report=await p.evaluate(async ({document:doc})=>{
  const [{drawSlide},{browserBackend,svgBackend},{slideToSvg}]=await Promise.all([import('/src/lib/carousel/rasterize.ts'),import('/src/lib/carousel/browserBackend.ts'),import('/src/lib/carousel/svgExport.ts')])
  const logo=doc.pages[0].elements.find(e=>e.id==='logo'),title=doc.pages[0].elements.find(e=>e.id==='title')
  const canvas=()=>{const c=document.createElement('canvas');c.width=c.height=400;return c}
  const loader=browserBackend().loadImage
  async function render(page,svg=false){
   const d={...doc,format:{...doc.format,width:400,height:400},pages:[page]},c=canvas(),x=c.getContext('2d')
   if(svg){const out=await slideToSvg(d,0,svgBackend());const img=new Image();img.src=URL.createObjectURL(new Blob([out.svg],{type:'image/svg+xml'}));await img.decode();x.drawImage(img,0,0,400,400);URL.revokeObjectURL(img.src)}
   else await drawSlide(x,d,0,{width:400,height:400,loadImage:loader})
   return x.getImageData(0,0,400,400).data
  }
  const at=(p,x,y)=>Array.from(p.slice((y*400+x)*4,(y*400+x)*4+4))
  const page={...doc.pages[0],background:{kind:'solid',color:'#EEEEEE'},elements:[{...title,content:' ',x:.2,y:.25,width:.5,height:.15,composition:{mode:'independent',readability:{color:'#000000',opacity:.7,spread:1,kind:'soft',feather:.55}}},logo]}
  const png=await render(page),svg=await render(page,true)
  // Centre halo is darker than background, and fades continuously beyond the text box.
  const center=at(png,180,130),outside=at(png,180,55),fade=at(png,180,80),svgCenter=at(svg,180,130)
  const corners=[]
  for(const background of [{kind:'solid',color:'#229966'},{kind:'gradient',angle:90,stops:[{offset:0,color:'#336699'},{offset:1,color:'#99BB55'}]},doc.pages[0].background]){
   const bare={...page,background,elements:[]},withLogo={...bare,elements:[logo]}
   for(const vector of [false,true]){
    const a=await render(bare,vector),b=await render(withLogo,vector),x=Math.round((logo.x+logo.width*.05)*400),y=Math.round((logo.y+logo.height*.05)*400)
    corners.push({vector,a:at(a,x,y),b:at(b,x,y)})
   }
  }
  return {center,outside,fade,svgCenter,corners}
 },records.get('fix_post'))
 assert.ok(report.center[0]<report.fade[0]&&report.fade[0]<report.outside[0])
 assert.ok(Math.abs(report.center[0]-report.svgCenter[0])<12,JSON.stringify(report))
 for(const c of report.corners)assert.deepEqual(c.a,c.b,'Logo matte absent in export')
 assert.equal(ai,0);console.log('PASS bitmap and SVG soft fade, transparent logo over solid/gradient/photo; zero AI requests')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
