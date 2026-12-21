// One focused real-browser acceptance check. All API writes are isolated from real projects.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5198',date='2026-12-20T00:00:00Z'
const headline=(i)=>({id:'title-'+i,type:'text',role:'primary_headline',name:'Preview headline '+i,x:.08,y:.32,width:.84,height:.18,rotation:0,opacity:1,visible:true,locked:false,content:'Slide '+i+' artwork',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.075,fontWeight:700,lineHeight:1.1,align:'center',color:'#FFFFFF'},composition:{mode:'independent',readability:{color:'#000000',opacity:.55,spread:1,kind:'soft',feather:.65}}})
const logo={id:'logo-1',type:'image',role:'brand_logo',name:'Fixture logo',x:.62,y:.78,width:.25,height:.14,rotation:0,opacity:1,visible:true,locked:false,fit:'contain',lockAspect:true,source:{kind:'asset',assetId:17,url:'/uploads/1/logo.png'}}
const photo={kind:'image',source:{kind:'asset',url:'/studio-showcase/product.jpg'},fit:'cover'}
const doc={kind:'post',schemaVersion:1,id:'fix06-qa',title:'Isolated Live Preview',revision:0,format:{platformKey:'instagram',formatKey:'carousel',width:1080,height:1350,ratio:'4:5'},pages:[
{id:'slide-1',name:'Cover',background:photo,elements:[headline(1),logo]},
{id:'slide-2',name:'Detail',background:{kind:'gradient',angle:135,stops:[{offset:0,color:'#8A5522'},{offset:1,color:'#111111'}]},elements:[headline(2)]},
{id:'slide-3',name:'Finish',background:{kind:'solid',color:'#214F36'},elements:[headline(3)]}
],context:{brand:{clientName:'Isolated Brand',brandKitId:'7'},message:{socialCaption:'The prepared caption for this carousel.',hashtags:['#ActualCaption']},workflow:{}},provenance:{origin:'manual'},createdAt:date,updatedAt:date}
const wire=(d,version=1)=>({doc_id:d.id,title:d.title,slide_count:d.pages.length,platform_key:d.format.platformKey,format_key:d.format.formatKey,version,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:d.pages[0].id,document:d})
let record=wire(doc),writes=0,ai=0
const kit={id:7,name:'Isolated Brand Kit',kit:{brand_names:[{id:'name',label:'Primary',text:'Isolated Brand'}],colors:{primary:'#193b68',secondary:'#2b987c',accent:'#b6822f'},logos:[{id:'logo',label:'Profile logo',asset_id:17,url:'/uploads/1/logo.png'}],fonts:[],font_roles:{},assets:[]}}
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:1440,height:1000}})
 p.setDefaultTimeout(10000)
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message))
 const png=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=80;const x=c.getContext('2d');x.fillStyle='#f3e6d4';x.fillRect(0,0,80,80);x.fillStyle='#BD921A';x.beginPath();x.arc(40,40,24,0,Math.PI*2);x.fill();return c.toDataURL('image/png').split(',')[1]}),'base64')
 await p.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname.replace(/\/$/,'')
  const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(u.origin!==base)return r.abort()
  if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
  if(path==='/media/token')return send({token:'fixture',expires_in:3600})
  if(path==='/assets')return send([])
  if(path==='/assets/17/download'||path==='/uploads/1/logo.png')return r.fulfill({contentType:'image/png',body:png})
  if(path==='/brand-kits')return send([{id:7,name:kit.name,primary:'#BD921A',logo_count:1,font_count:0,updated_at:date}])
  if(path==='/brand-kits/7')return send(kit)
  if(['/library-items','/carousel-templates','/virtual-assets/collections'].includes(path))return send([])
  if(path.startsWith('/generate/')){ai++;return send({detail:'AI disabled in QA'},403)}
  if(path==='/carousels')return send([record])
  if(path==='/carousels/fix06-qa'){
   if(req.method()==='PUT'){const b=req.postDataJSON();assert.equal(b.expected_version,record.version);record=wire(b.document,record.version+1);writes++;return send({version:record.version,updated_at:date})}
   return send(record)
  }
  if(path.startsWith('/carousels/'))return send({detail:'Fixture only'},404)
  return r.continue()
 })

 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto(base+'/carousel-creator?doc=fix06-qa')
 await p.getByTestId('stage-canvas').waitFor({timeout:20000})

 await p.getByRole('button',{name:'Palette intelligence',exact:true}).click()
 const palette=p.getByRole('region',{name:'Colour Palette Explorer'})
 await palette.waitFor()
 await palette.getByRole('combobox').first().selectOption('freedom')
 await palette.getByLabel('Preserve explicitly set colours (except selected element)').uncheck()
 const stage=p.getByTestId('stage-canvas')
 const heading=stage.locator('[data-element-id="title-1"]')
 const before=await heading.evaluate(e=>getComputedStyle(e).color)
 const snapshot=JSON.stringify(record.document)
 await palette.getByRole('button',{name:'Bright / energetic',exact:true}).hover()
 assert.notEqual(await heading.evaluate(e=>getComputedStyle(e).color),before)
 await palette.getByRole('button',{name:'Close',exact:true}).hover()
 assert.equal(await heading.evaluate(e=>getComputedStyle(e).color),before)
 assert.equal(JSON.stringify(record.document),snapshot)
 await palette.getByRole('button',{name:'Close',exact:true}).click()
 await p.getByRole('button',{name:'Live Preview',exact:true}).click()
 const modal=p.getByRole('dialog',{name:'Live Preview'})
 await modal.waitFor()
 await modal.getByRole('button',{name:'TikTok',exact:true}).click()
 assert.equal(await modal.getByRole('button',{name:'Fit',exact:true}).getAttribute('aria-pressed'),'true')
 const art=modal.getByTestId('live-preview-artwork'), slide=modal.getByTestId('live-preview-slide')
 const fits=async()=>{const a=await art.boundingBox(),b=await slide.boundingBox();return b.width<=a.width+1&&b.height<=a.height+1}
 assert.ok(await fits())
 await modal.getByRole('button',{name:'Fill',exact:true}).click()
 assert.ok(!(await fits()))
 assert.match(await modal.getByRole('status').innerText(),/crops/i)
 await modal.getByRole('button',{name:'Intelligent Adaptation',exact:true}).click()
 assert.ok(await fits())
 await modal.getByRole('button',{name:'Fit',exact:true}).click()
 await modal.getByRole('button',{name:'Next slide'}).click()
 assert.equal(await modal.getByTestId('live-preview-slide-counter').innerText(),'2 / 3')
 await modal.getByRole('button',{name:'Close Live Preview'}).click()
 assert.equal(JSON.stringify(record.document),snapshot)
 await stage.locator('[data-element-id="logo-1"]').click()
 await p.getByRole('button',{name:'Remove Logo Background',exact:true}).first().click()
 const logoTools=p.getByRole('region',{name:'Coordinated transparent logos'}).first()
 await logoTools.getByRole('button',{name:'Generate / regenerate logo previews'}).click()
 await logoTools.getByAltText('Brand colours transparent logo preview').waitFor()
 assert.equal(await logoTools.locator('img').count(),4)
 const alpha=await logoTools.getByAltText('Brand colours transparent logo preview').evaluate(async img=>{await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);return x.getImageData(0,0,c.width,c.height).data[3]})
 assert.equal(alpha,0)
 assert.equal(ai,0)
 console.log('PASS: palette hover/restore, TikTok Fit/Fill/adaptation/navigation, no writes or AI')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
