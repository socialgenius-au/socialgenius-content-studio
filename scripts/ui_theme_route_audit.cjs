// Route-level, read-only UI audit. All network intercepted; no real providers or data.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const {scanContrast}=require('./ui_contrast_browser.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const base='http://127.0.0.1:4179'
const dist=path.resolve(process.env.CC01_LOCAL_DIST||'frontend/dist')
const out=process.env.UI01_EVIDENCE_DIR
const tag=process.env.UI01_AUDIT||'after'
const client='/clients/abc-motors'
const allRoutes=['/dashboard','/home','/dashboard-classic','/clients','/clients/new',...['overview','intelligence','positioning','audit','strategy','campaigns','campaigns/camp-buying-confidence','create','repurpose','brand-kit','library','publish','calendar','leads','inbox','tasks','analytics','service-config'].map(p=>client+'/'+p),'/connections','/knowledge','/settings','/post-creator-v2','/post-creator-v2?strategyTab=calendar','/carousel-creator','/video-studio-v2','/video-studio-v3','/deconstructor','/deconstructor-v3','/reconstructor/assets','/create-brief','/create/brief','/collage-splitter','/virtual-asset-library','/assets','/templates','/template-design','/video-template-design','/legacy/jobs-dashboard','/planner','/brands','/brands/new']
const routes=process.env.UI01_ROUTES?process.env.UI01_ROUTES.split(','):allRoutes
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
 const results=[]
 try {
 for(const theme of ['light','dark']){
 const page=await browser.newPage({viewport:{width:1440,height:1000}})
 await page.addInitScript(theme=>{localStorage.setItem('token','theme-fixture');localStorage.setItem('studio-theme-mode',theme)},theme)
 let errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==base)return r.abort()
   const file=path.resolve(dist,'.'+u.pathname)
   if(file.startsWith(dist+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file})
   if(r.request().resourceType()==='document')return r.fulfill({path:path.join(dist,'index.html')})
   const p=u.pathname.replace(/\/$/,'')
   const data=p==='/auth/me'?{id:1,username:'fixture',email:'fixture@example.test',role:'admin'}:p==='/media/token'?{token:'fixture',expires_in:3600}:p==='/ai/usage'?{enabled:false,key_configured:false,phase_id:'fixture',price_table_version:'fixture',caps:{per_reference_usd:0,phase_usd:0},phase:{spent_usd:0,remaining_usd:0,calls:0,failed:0,refused:0,cache_hits:0,in_flight:0},by_reference:[],by_reasoner:[],recent:[]}:p.includes('/status')?{gemini_configured:false,image_enabled:false}:p.includes('/quota')?{}:[]
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
 })
 for(const route of routes){
   errors=[]
   try{
     await page.goto(base+route,{waitUntil:'domcontentloaded',timeout:10000});await page.waitForTimeout(500)
     const res=await scanContrast(route==='/video-studio-v3'?page.frameLocator('iframe[title="Video Studio V3"]'):page)
     const result={route,theme,url:new URL(page.url()).pathname,body:(await page.locator('body').innerText()).slice(0,160),errors:[...errors],...res}

     // The visual journey is a non-destructive guide: ensure it opens, illustrates, tracks and closes.
     if(['/home','/create-brief','/carousel-creator','/video-studio-v2','/video-studio-v3'].includes(route)){
       const toggle=page.getByRole('button',{name:/My Journey/}).first()
       await toggle.waitFor({state:'visible',timeout:5000})
       const before=await page.url()
       await toggle.click()
       const panel=page.locator('.sg-vj-panel')
       await panel.waitFor({state:'visible'})
       assert.equal(await toggle.getAttribute('aria-expanded'),'true')
       assert.ok(await panel.locator('.sg-vj-card').count()>=3)
       if(route!=='/home')assert.equal(await panel.locator('[aria-current="step"]').count(),1)
       if(await panel.locator('.sg-vj-art').count())assert.ok(await panel.locator('.sg-vj-art').first().evaluate(async el=>{
         const css=getComputedStyle(el).backgroundImage
         const url=css.match(/url\\(["']?([^"')]+)["']?\\)/)?.[1]
         if(!url)return false
         const image=new Image();image.src=url
         try{await image.decode();return image.naturalWidth>0}catch{return false}
       }))
       assert.ok(await panel.locator('.sg-vj-art,.sg-vj-live-art[data-preview-source]').count()>=3)
       if(route==='/create-brief'){
        await page.setViewportSize({width:390,height:844})
        await page.waitForTimeout(100)
        const box=await panel.boundingBox()
        assert.ok(box&&box.x>=0&&box.x+box.width<=391,'Journey must fit narrow viewport')
        assert.ok(await panel.locator('.sg-vj-track').evaluate(el=>el.scrollWidth>el.clientWidth),'Journey must scroll horizontally on narrow viewport')
        await page.setViewportSize({width:1440,height:1000})
       }
       await panel.getByRole('button',{name:'Close journey'}).click()
       await panel.waitFor({state:'hidden'})
       assert.equal(await toggle.getAttribute('aria-expanded'),'false')
       assert.equal(page.url(),before)
       console.log(theme,route,'illustrated journey passed')
     }
     results.push(result)
     console.log(theme,route,'checked',res.checked,'failed',res.failures.length,'unmeasured',res.unmeasured.length,'errors',errors.length)
     if(out&&['/dashboard-classic','/post-creator-v2','/carousel-creator','/video-studio-v3','/assets','/templates','/settings'].includes(route))await page.screenshot({path:path.join(out,`${tag}-${theme}-${route.slice(1)}.png`)})
   }catch(e){results.push({route,theme,error:String(e)})}
 }
 await page.close()
 }
 }finally{await browser.close()}
 if(out)fs.writeFileSync(path.join(out,`${tag}-routes.json`),JSON.stringify(results,null,2))
 const violations=results.filter(r=>r.error||r.errors?.length||r.failures?.length||!r.checked)
 if(process.env.UI01_STRICT==='1'&&violations.length){console.error('Rendered UI regressions:',JSON.stringify(violations.map(r=>({route:r.route,theme:r.theme,errors:r.errors||r.error,failures:r.failures})),null,2));process.exitCode=1}

})().catch(e=>{console.error(e);process.exitCode=1})
