// One real-browser check with a deliberately unsaved, isolated three-slide carousel.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5198',date='2026-12-21T00:00:00Z'
const headline=i=>({id:'title-'+i,type:'text',role:'primary_headline',name:'Headline '+i,x:.08,y:.32,width:.84,height:.18,rotation:0,opacity:1,visible:true,locked:false,content:'Slide '+i+' original wording',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.075,fontWeight:700,lineHeight:1.1,align:'center',color:'#FFFFFF'}})
const logo=i=>({id:'logo-'+i,type:'image',role:'brand_logo',name:'Fixture logo',x:.62,y:.78,width:.25,height:.14,rotation:0,opacity:1,visible:true,locked:false,fit:'contain',lockAspect:true,frameFill:'#F3E6D4',source:{kind:'asset',assetId:17,url:'/uploads/1/boxed.png'}})
const doc={kind:'post',schemaVersion:1,id:'ulp-fix02-qa',title:'Isolated Sync Test',revision:0,format:{platformKey:'instagram',formatKey:'carousel',width:1080,height:1350,ratio:'4:5'},pages:[
{id:'slide-1',name:'Cover',background:{kind:'solid',color:'#214F36'},elements:[headline(1),logo(1)]},
{id:'slide-2',name:'Detail',background:{kind:'solid',color:'#214F36'},elements:[headline(2),logo(2)]},
{id:'slide-3',name:'Finish',background:{kind:'solid',color:'#214F36'},elements:[headline(3)]}
],context:{brand:{clientName:'Isolated Brand',brandKitId:'7'},message:{socialCaption:'Prepared caption'},workflow:{}},provenance:{origin:'manual'},createdAt:date,updatedAt:date}
const record={doc_id:doc.id,title:doc.title,slide_count:doc.pages.length,platform_key:doc.format.platformKey,format_key:doc.format.formatKey,version:1,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:doc.pages[0].id,document:doc}
const kit={id:7,name:'Isolated Brand Kit',kit:{brand_names:[{id:'name',label:'Primary',text:'Isolated Brand'}],colors:{primary:'#193B68',secondary:'#2B987C',accent:'#B6822F'},logos:[{id:'master',label:'Master logo',asset_id:17,url:'/uploads/1/boxed.png'},{id:'white',label:'White · CIQE 193b68/2b987c/b6822f',asset_id:18,url:'/uploads/1/white.png'}],fonts:[],font_roles:{},assets:[]}}
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
 p.setDefaultTimeout(15000)
 let attemptedSaves=0,ai=0
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message))
 const png=async white=>Buffer.from(await p.evaluate(white=>{const c=document.createElement('canvas');c.width=c.height=80;const x=c.getContext('2d');if(!white){x.fillStyle='#f3e6d4';x.fillRect(0,0,80,80)}x.fillStyle=white?'#FFFFFF':'#BD921A';x.beginPath();x.arc(40,40,24,0,Math.PI*2);x.fill();return c.toDataURL('image/png').split(',')[1]},white),'base64')
 const old=await png(false),transparent=await png(true)
 await p.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname.replace(/\/$/,'')
  const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(u.origin!==base)return r.abort()
  if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
  if(path==='/media/token')return send({token:'fixture',expires_in:3600})
  if(path==='/assets')return send([])
  if(path==='/uploads/1/boxed.png')return r.fulfill({contentType:'image/png',body:old})
  if(path==='/uploads/1/white.png')return r.fulfill({contentType:'image/png',body:transparent})
  if(path==='/brand-kits')return send([{id:7,name:kit.name,primary:'#193B68',logo_count:2,font_count:0,updated_at:date}])
  if(path==='/brand-kits/7')return send(kit)
  if(['/library-items','/carousel-templates','/virtual-assets/collections'].includes(path))return send([])
  if(path.startsWith('/generate/')){ai++;return send({detail:'AI disabled in QA'},403)}
  if(path==='/carousels')return send([record])
  if(path==='/carousels/ulp-fix02-qa'){
   // Reject persistence intentionally: preview/export must use the current local document.
   if(req.method()==='PUT'){attemptedSaves++;return send({detail:'Persistence deliberately unavailable'},503)}
   return send(record)
  }
  if(path.startsWith('/carousels/'))return send({detail:'Fixture only'},404)
  return r.continue()
 })
 await p.goto(base+'/carousel-creator?doc=ulp-fix02-qa')
 const stage=p.getByTestId('stage-canvas')
 await stage.waitFor({timeout:20000})
 await p.getByRole('button',{name:'Open slide 2: Detail'}).click()
 await stage.locator('[data-element-id="logo-2"]').click()
 await p.getByRole('button',{name:'Remove Logo Background',exact:true}).first().click()
 const tools=p.getByRole('region',{name:'Coordinated transparent logos'}).first()
 await tools.getByRole('button',{name:'Apply White',exact:true}).click()
 const canvasLogo=stage.locator('[data-element-id="logo-2"]')
 assert.match(await canvasLogo.locator('img').getAttribute('src'),/white\.png/)
 assert.equal(await canvasLogo.evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)')
 const modal=p.getByRole('dialog',{name:'Live Preview'})
 const open=async()=>{await p.getByRole('button',{name:'Live Preview',exact:true}).click();await modal.waitFor()}
 const close=async()=>modal.getByRole('button',{name:'Close Live Preview'}).click()
 const slide=modal.getByTestId('live-preview-slide')
 await open()
 // Regression: the old implementation opened slide 1, and the fallback profile always used the boxed master.
 assert.equal(await slide.getAttribute('data-slide-id'),'slide-2')
 assert.match(await slide.locator('[data-element-id="logo-2"] img').getAttribute('src'),/white\.png/)
 assert.match(await modal.getByAltText('Isolated Brand profile picture').getAttribute('src'),/white\.png/)
 await modal.getByRole('button',{name:'Previous slide'}).click()
 assert.equal(await slide.getAttribute('data-slide-id'),'slide-1')
 assert.match(await slide.locator('[data-element-id="logo-1"] img').getAttribute('src'),/boxed\.png/)
 await close()
 // Edit the same current slide, not a thumbnail or server snapshot.
 const title=stage.locator('[data-element-id="title-2"]')
 await title.dblclick()
 await p.getByRole('textbox',{name:'Edit text on canvas'}).fill('Latest unsaved headline')
 await p.getByLabel('Text colour',{exact:true}).fill('#ffcc33')
 assert.equal(await title.innerText(),'Latest unsaved headline')
 await open()
 assert.equal(await slide.locator('[data-element-id="title-2"]').innerText(),'Latest unsaved headline')
 assert.equal(await slide.locator('[data-element-id="title-2"]').evaluate(el=>getComputedStyle(el).color),'rgb(255, 204, 51)')
 await close()
 p.once('dialog',d=>d.accept())
 await p.getByRole('button',{name:'Delete slide 1',exact:true}).click()
 assert.equal(await p.getByTestId('slide-item').count(),2)
 await open()
 assert.equal(await slide.getAttribute('data-slide-id'),'slide-2')
 assert.equal(await modal.getByTestId('live-preview-slide-counter').innerText(),'1 / 2')
 assert.equal(await modal.getByRole('button',{name:'Go to slide 3'}).count(),0)
 await close()
 // Download a real, full-size PNG from the active document and inspect actual pixels.
 await p.getByRole('tab',{name:'Export',exact:true}).click()
 const [download]=await Promise.all([p.waitForEvent('download'),p.getByTestId('export-slide').click()])
 const bytes=fs.readFileSync(await download.path()).toString('base64')
 const sampled=await p.evaluate(async bytes=>{const img=new Image();img.src='data:image/png;base64,'+bytes;await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const pixel=(x,y)=>Array.from(ctx.getImageData(Math.round(x*c.width),Math.round(y*c.height),1,1).data);return {size:[c.width,c.height],centre:pixel(.745,.85),corner:pixel(.63,.79)}},bytes)
 assert.deepEqual(sampled.size,[1080,1350])
 assert.deepEqual(sampled.centre,[255,255,255,255])
 assert.deepEqual(sampled.corner,[33,79,54,255])
 assert.equal(record.document.pages.length,3)
 assert.equal(record.document.pages[1].elements[1].source.url,'/uploads/1/boxed.png')
 assert.equal(ai,0)
 console.log('PASS: current non-first slide, approved transparent logo in canvas/preview/profile/export, untouched other slide, unsaved text/colour, deletion and count, real PNG pixels; persistence unavailable; no AI. Save attempts:',attemptedSaves)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
