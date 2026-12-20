// Isolated browser acceptance: all account, Gemini and project API requests are intercepted.
// Run the built frontend locally and set PLAYWRIGHT_MODULE if playwright-core is not installed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core')
const assert=require('node:assert/strict')
const base=process.env.SR14_TEST_URL||'http://127.0.0.1:4179'
const date='2026-12-20T00:00:00Z'
const text={id:'legacy_text',name:'Legacy cover headline',type:'text',role:'primary_headline',x:.1,y:.25,width:.8,height:'auto',rotation:0,opacity:1,visible:true,locked:false,content:'Previous paper bag cover',autoSize:'auto-height',style:{fontFamily:'Montserrat',fontSize:.08,fontWeight:700,lineHeight:1.1,align:'left',color:'#111111'}}
const doc=(id,title,workflow={})=>({kind:'post',schemaVersion:1,id,title,revision:0,format:{platformKey:'instagram',formatKey:'carousel',width:1080,height:1350,ratio:'4:5'},pages:[{id:id+'_page',name:'Cover',background:{kind:'solid',color:'#FFFFFF'},elements:[text]}],context:{workflow},provenance:{origin:'manual'},createdAt:date,updatedAt:date})
const decisions=Object.fromEntries(['objective','audience','positioning','differentiation','message','pillars','voice','visual','creative_dna','indicators'].map(k=>[k,k]))
const entry={id:'paper-bag-fixture',version:1,month:1,title:'How a Paper Bag Is Made',objective:'Education',audience:'Retailers',message:'Discover bag construction',visual:'Paper bag details',cta:'Discover packaging',platform:'Instagram',format:'Carousel',approved:true,createDate:'2026-12-20',publishDate:'2026-12-22',status:'created',projectId:'sg_plan_paper-bag-fixture'}
const version={version:1,brand:'Smplee fixture',brandKitId:7,approvedAt:date,decisions,months:[{month:1,theme:'Education',objective:'Knowledge'}],direction:'Educational',duration:1,references:[],start:'2026-12-20',frequency:4}
const strategy={mode:'quick',brand:'Smplee fixture',brandKitId:7,idea:'Knowledge',situation:'Clear objective',duration:1,frequency:4,start:'2026-12-20',references:[],feedback:'',discussion:[],proposal:null,direction:null,decisions,owners:{},accepted:Object.keys(decisions),months:version.months,versions:[version],entries:[entry],calendarVersions:[1],snoozed:{}}
const kit={id:7,name:'Smplee fixture',kit:{brand_names:[{id:'name',label:'Name',text:'Smplee fixture'}],colors:{primary:'#242424',secondary:'#CEA64A',background:'#FAF6EF',text:'#1D1B17',accent:'#CEA64A'},font_roles:{heading:'Montserrat',body:'Manrope'},logos:[],fonts:[],assets:[],identity:{tagline:'Packaging That Builds Brands'}}}
const board={narrative:'From paper to packaging',knowledgeReward:'Learn which questions to ask',creativeDirection:'Use saved brand kit',slides:['It starts with paper','Look beneath the handle','It carries your brand'].map((headline,i)=>({purpose:['Hook','Discovery','Closing'][i],headline,supporting:'Verify product details before publishing.',visual:'Paper bag',source:'Text Only',keywords:'paper bag',layout:i===0?'cover':i===2?'cta':'title_body',verification:'Research pending',cta:i===2?'Discover packaging':''}))}
const wire=(d,version=1)=>({doc_id:d.id,title:d.title,slide_count:d.pages.length,platform_key:d.format.platformKey,format_key:d.format.formatKey,version,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:d.pages[0].id,document:d})
const previous=doc(entry.projectId,'Previous cover')
const records=new Map([[entry.projectId,wire(previous)],['sg_strategy_room_v1',wire(doc('sg_strategy_room_v1','Strategy Room',{strategyRoom:strategy}))]])
let freeCalls=0,paidCalls=0,creates=0
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']})
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
 page.on('pageerror',e=>console.error('PAGE ERROR:',e.message))
 page.on('dialog',d=>d.accept())
 await page.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname.replace(/\/$/,''),method=request.method()
   const send=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
   if(url.origin!==base)return route.abort()
   if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
   if(path==='/media/token')return send({token:'fixture-only',expires_in:3600})
   if(path==='/brand-kits/7')return send(kit)
   if(path==='/brand-kits')return send([{id:7,name:kit.name,primary:'#242424',logo_count:0,font_count:0,updated_at:date}])
   if(['/library-items','/carousel-templates','/assets','/virtual-assets/collections'].includes(path))return send([])
   if(path==='/generate/post-creator/carousel-production/status')return send({gemini_configured:true,image_enabled:true,gemini_quota:{gemini_day:{used:0,limit:10},gemini_month:{used:0,limit:20}},image_quota:{image_day:{used:0,limit:2},image_month:{used:0,limit:10}}})
   if(path==='/generate/post-creator/carousel-storyboard'){freeCalls++;const b=request.postDataJSON();assert.ok(b.context.includes('How a Paper Bag Is Made'));return send({storyboard:b.selected_slide?{...board.slides[0],headline:'Revised hook'}:board})}
   if(path==='/generate/post-creator/carousel-artwork'){paidCalls++;return send({detail:'Paid calls blocked in acceptance test'},500)}
   if(path==='/carousels'){
     if(method==='GET')return send([...records.values()].filter(x=>x.doc_id!=='sg_strategy_room_v1'))
     if(method==='POST'){const d=request.postDataJSON().document;if(records.has(d.id))return send({detail:{code:'exists'}},409);creates++;const row=wire(d);records.set(d.id,row);return send(row,201)}
   }
   if(path.startsWith('/carousels/')){
     const id=path.split('/')[2],r=records.get(id)
     if(!r)return send({detail:'Missing'},404)
     if(method==='PUT'){const b=request.postDataJSON();assert.equal(b.expected_version,r.version);const next=wire(b.document,r.version+1);records.set(id,next);return send({version:next.version,updated_at:date})}
     return send(r)
   }
   return route.continue()
 })
 try{
   // Test actual Post Creator -> calendar -> existing Carousel Creator route.
   await page.goto(base+'/post-creator-v2?draft='+entry.projectId+'&strategyTab=calendar')
   await page.getByRole('button',{name:'Create My Carousel',exact:true}).click({timeout:20000})
   await page.waitForURL('**/carousel-creator?topic=*')
   await page.getByRole('button',{name:'Generate Storyboard',exact:true}).click()
   await page.getByText('Review & Edit Storyboard · 3 slides').waitFor()
   assert.equal(paidCalls,0)
   assert.equal(await page.getByRole('button',{name:'Create Editable Carousel'}).isDisabled(),true)
   await page.getByLabel('Headline / hook').first().fill('Edited opening hook')
   await page.getByRole('button',{name:'Save storyboard'}).click()
   await page.waitForTimeout(1200)
   await page.reload()
   await page.getByLabel('Headline / hook').first().waitFor()
   assert.equal(await page.getByLabel('Headline / hook').first().inputValue(),'Edited opening hook')
   await page.getByRole('button',{name:'Approve Storyboard',exact:true}).click()
   await page.getByRole('button',{name:'Create Editable Carousel'}).click()
   await page.getByTestId('slide-count').waitFor()
   assert.equal(await page.getByTestId('slide-count').innerText(),'3')
   assert.equal(creates,1);assert.equal(paidCalls,0);assert.equal(freeCalls,1)
   const id='sg_carousel_'+entry.id
   assert.equal(records.get(id).document.pages.length,3)
   assert.equal(records.get('sg_strategy_room_v1').document.context.workflow.strategyRoom.entries[0].legacyCoverProjectId,entry.projectId)
   assert.deepEqual(records.get(entry.projectId).document,previous)
   await page.getByTestId('slide-duplicate').click()
   assert.equal(await page.getByTestId('slide-count').innerText(),'4')
   await page.getByTestId('slide-delete').click()
   assert.equal(await page.getByTestId('slide-count').innerText(),'3')
   await page.getByRole('button',{name:'Save project',exact:true}).click()
   await page.waitForTimeout(1100)
   await page.getByRole('button',{name:'Export',exact:true}).first().click()
   await page.getByTestId('export-scale').selectOption('0.5')
   const single=page.waitForEvent('download',{timeout:30000})
   await page.getByTestId('export-slide').click()
   assert.match((await single).suggestedFilename(),/\.png$/)
   const zip=page.waitForEvent('download',{timeout:30000})
   await page.getByTestId('export-all').click()
   assert.match((await zip).suggestedFilename(),/\.zip$/)
   await page.goto(base+'/carousel-creator?topic='+entry.id)
   await page.getByTestId('slide-count').waitFor()
   assert.equal(creates,1)
   console.log('PASS: calendar routing, mocked Gemini storyboard, edit and refresh, approval guard, legacy preservation, idempotent save/reopen, native slide edits, PNG and ZIP export; zero paid requests.')
 }catch(e){await page.screenshot({path:'/tmp/sg-sr14-browser-failure.png',fullPage:true});console.error('URL',page.url(),'BODY',(await page.locator('body').innerText()).slice(0,3500));throw e}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
