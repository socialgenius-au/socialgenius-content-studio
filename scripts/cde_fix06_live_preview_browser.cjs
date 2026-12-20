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
const kit={id:7,name:'Isolated Brand Kit',kit:{brand_names:[{id:'name',label:'Primary',text:'Isolated Brand'}],colors:{primary:'#BD921A'},logos:[{id:'logo',label:'Profile logo',asset_id:17,url:'/uploads/1/logo.png'}],fonts:[],font_roles:{},assets:[]}}
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:1440,height:1000}})
 p.setDefaultTimeout(10000)
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message))
 const png=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=80;const x=c.getContext('2d');x.fillStyle='#BD921A';x.beginPath();x.arc(40,40,24,0,Math.PI*2);x.fill();return c.toDataURL('image/png').split(',')[1]}),'base64')
 await p.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname.replace(/\/$/,'')
  const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(u.origin!==base)return r.abort()
  if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
  if(path==='/media/token')return send({token:'fixture',expires_in:3600})
  if(path==='/assets')return send([])
  if(path==='/uploads/1/logo.png')return r.fulfill({contentType:'image/png',body:png})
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
 await p.goto(base+'/carousel-creator?doc=fix06-qa')
 const stage=p.getByTestId('stage-canvas');await stage.waitFor({timeout:20000})
 const selectTitle=p.getByRole('button',{name:'Select Preview headline 1',exact:true})
 if(!await selectTitle.isVisible())await p.getByText('Selection Pane',{exact:true}).first().click()
 await selectTitle.click()
 await p.getByTestId('inspector').getByLabel('Text content').fill('Updated before preview')
 // Preview the live React document, not an exported/saved image. Wait for only the existing editor autosave.
 await p.waitForTimeout(1300)
 assert.equal(record.document.pages[0].elements[0].content,'Updated before preview')
 const before=JSON.stringify(record.document),beforeWrites=writes
 await p.getByRole('button',{name:'Live Preview',exact:true}).click()
 const modal=p.getByRole('dialog',{name:'Live Preview'}),counter=modal.getByTestId('live-preview-slide-counter'),art=modal.getByTestId('live-preview-artwork')
 await modal.waitFor()
 const waitSlide=async(n)=>{await p.waitForFunction(({n})=>document.querySelector('[data-testid="live-preview-slide-counter"]')?.textContent===n+' / 3',{n},{timeout:4500})}
 await waitSlide(1)
 assert.equal(await modal.getByRole('button',{name:'Instagram',exact:true}).getAttribute('aria-pressed'),'true')
 assert.equal(await art.locator('[data-element-id="title-1"]').innerText(),'Updated before preview')
 assert.equal(await art.locator('[data-smart-contrast]').count(),1)
 assert.equal(await art.locator('[data-testid="resize-handle"]').count(),0)
 await modal.getByAltText('Isolated Brand profile picture').waitFor()
 assert.ok(await modal.getByAltText('Isolated Brand profile picture').evaluate(async img=>{await img.decode();return img.naturalWidth>0}))
 assert.match(await modal.getByTestId('live-preview-caption').innerText(),/The prepared caption for this carousel\.\s+#ActualCaption/)
 await p.waitForFunction(()=>document.querySelector('[data-testid="live-preview-artwork"] [data-element-id="logo-1"] img')?.naturalWidth>0)
 assert.equal(await art.evaluate(el=>parseFloat(el.style.aspectRatio)),.8)
 const mobileWidth=(await modal.locator('.sg-live-device').boundingBox()).width
 await modal.getByRole('button',{name:'Desktop',exact:true}).click()
 assert.ok((await modal.locator('.sg-live-device').boundingBox()).width>mobileWidth)
 await modal.getByRole('button',{name:'Facebook',exact:true}).click()
 assert.equal(await art.evaluate(el=>parseFloat(el.style.aspectRatio)),1)
 assert.equal(await modal.getByRole('article',{name:'Facebook feed preview'}).count(),1)
 assert.match(await modal.getByTestId('live-preview-caption').innerText(),/ActualCaption/)
 await modal.getByLabel('Show whole slide').check();assert.equal(await art.evaluate(el=>parseFloat(el.style.aspectRatio)),.8)
 await modal.getByRole('button',{name:'LinkedIn',exact:true}).click()
 assert.equal(await art.evaluate(el=>parseFloat(el.style.aspectRatio)),1)
 assert.match(await modal.getByRole('article',{name:'LinkedIn feed preview'}).innerText(),/Repost/)
 await modal.getByRole('button',{name:'Full screen',exact:true}).click()
 await modal.getByRole('button',{name:'Exit full screen',exact:true}).waitFor()
 assert.ok(await modal.evaluate(el=>el.getBoundingClientRect().width>=window.innerWidth-2))
 await modal.getByRole('button',{name:'Exit full screen',exact:true}).click()
 await modal.getByRole('button',{name:'Next slide',exact:true}).click();await waitSlide(2)
 assert.equal(await art.locator('[data-element-id="title-2"]').innerText(),'Slide 2 artwork')
 assert.match(await art.getByTestId('pcv2-post-page').evaluate(el=>el.style.background),/linear-gradient/)
 await modal.getByRole('button',{name:'Go to slide 3',exact:true}).click();await waitSlide(3)
 await p.keyboard.press('ArrowLeft');await waitSlide(2)
 await modal.getByRole('button',{name:'Restart',exact:true}).click();await waitSlide(1)
 await art.evaluate(el=>{const start=new Touch({identifier:1,target:el,clientX:250,clientY:100}),end=new Touch({identifier:1,target:el,clientX:100,clientY:105});el.dispatchEvent(new TouchEvent('touchstart',{touches:[start],bubbles:true}));el.dispatchEvent(new TouchEvent('touchend',{changedTouches:[end],bubbles:true}))})
 await waitSlide(2)
 await modal.getByRole('button',{name:'Restart',exact:true}).click();await waitSlide(1)
 await modal.getByRole('button',{name:'Auto',exact:true}).click()
 assert.equal(await modal.getByRole('spinbutton',{name:'Seconds per slide'}).inputValue(),'3')
 await waitSlide(2)
 await modal.getByRole('button',{name:'Pause',exact:true}).click()
 await modal.getByRole('spinbutton',{name:'Seconds per slide'}).fill('1')
 await modal.getByRole('spinbutton',{name:'Seconds per slide'}).press('Tab')
 assert.equal(await modal.getByRole('slider',{name:'Slide duration slider'}).inputValue(),'1')
 await modal.getByRole('slider',{name:'Slide duration slider'}).press('ArrowRight')
 assert.equal(await modal.getByRole('spinbutton',{name:'Seconds per slide'}).inputValue(),'1.5')
 await modal.getByRole('button',{name:'Restart',exact:true}).click();await waitSlide(1)
 await modal.getByRole('button',{name:'Play',exact:true}).click()
 await waitSlide(2)
 await modal.getByRole('button',{name:'Previous slide',exact:true}).click();await waitSlide(1)
 await modal.getByRole('button',{name:'Go to slide 3',exact:true}).click();await waitSlide(3)
 await p.waitForTimeout(1700)
 await modal.getByRole('button',{name:'Play',exact:true}).waitFor()
 await modal.getByLabel('Loop').check()
 await modal.getByRole('button',{name:'Play',exact:true}).click();await waitSlide(1)
 await modal.getByRole('button',{name:'Manual',exact:true}).click()
 await modal.getByRole('button',{name:'Close Live Preview'}).click()
 await modal.waitFor({state:'detached'})
 await stage.waitFor()
 assert.equal(writes,beforeWrites,'no preview writes')
 assert.equal(JSON.stringify(record.document),before,'project unchanged')
 assert.equal(ai,0)
 console.log('PASS platform switching/crop, mobile/desktop/full screen, actual latest artwork and prepared caption; arrows/keyboard/swipe/indicators/restart; auto 3s, adjusted duration, pause, live navigation, end/loop; no preview writes or AI')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
