// Actual editor UI, isolated mock account and projects; all remote requests blocked.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5198'
const date='2026-12-20T00:00:00Z'
const image={id:'photo',type:'image',role:'hero_image',name:'Isolated smartwatch',x:.02,y:.02,width:.94,height:.85,rotation:0,opacity:1,visible:true,locked:false,fit:'cover',lockAspect:false,source:{kind:'asset',url:'/studio-showcase/product.jpg'}}
const text={id:'title',type:'text',role:'primary_headline',name:'Photographic fixture title',x:.04,y:.12,width:.9,height:.22,rotation:0,opacity:1,visible:true,locked:false,content:'How a paper bag is made',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.1,fontWeight:700,lineHeight:1.1,align:'left',color:'#FFFFFF'}}
const doc=(id)=>({kind:'post',schemaVersion:1,id,title:'CDE isolated fixture '+id,revision:0,format:{platformKey:'instagram',formatKey:'square',width:1080,height:1080,ratio:'1:1'},pages:[{id:id+'_page',name:'Cover',background:{kind:'solid',color:'#232323'},elements:[image,text,{...text,id:'body',name:'Paragraph',role:'supporting_text',x:.05,y:.48,width:.28,height:.09,content:'Paper fibres are processed into sheets, folded and finished with handles.',style:{...text.style,fontSize:.035,fontWeight:400}}]}],context:{workflow:{}},provenance:{origin:'manual'},createdAt:date,updatedAt:date})
const wire=(d,version=1)=>({doc_id:d.id,title:d.title,slide_count:d.pages.length,platform_key:d.format.platformKey,format_key:d.format.formatKey,version,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:d.pages[0].id,document:d})
const records=new Map(['cde_car','cde_post'].map(id=>[id,wire(doc(id))]))
let writes=0,ai=0
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']})
 try{
 const p=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true})
 p.setDefaultTimeout(12000)
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message));p.on('dialog',d=>d.accept())
 await p.addInitScript(()=>localStorage.setItem('token','fixture-only'))
 await p.route('**/*',async r=>{
 const req=r.request(),u=new URL(req.url()),path=u.pathname.replace(/\/$/,'')
 const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
 if(u.origin!==base)return r.abort()
 if(path==='/auth/me')return send({id:1,username:'fixture',role:'admin',email:'fixture@example.test'})
 if(path==='/media/token')return send({token:'fixture',expires_in:3600})
 if(path==='/assets')return send([{id:17,original_filename:'Fixture photo.jpg',file_type:'image/jpeg',file_path:'uploads/1/fixture.jpg'}])
 if(path==='/uploads/1/fixture.jpg')return r.fulfill({path:require('node:path').resolve(__dirname,'../frontend/public/studio-showcase/product.jpg')})
 if(['/brand-kits','/library-items','/carousel-templates','/virtual-assets/collections'].includes(path))return send([])
 if(path.startsWith('/generate/')){ai++;return send({detail:'AI disabled in QA'},403)}
 if(path==='/carousels')return send([...records.values()])
 if(path.startsWith('/carousels/')){
 const id=path.split('/')[2],rec=records.get(id)
 if(!rec)return send({detail:'Fixture only'},404)
 if(req.method()==='PUT'){const b=req.postDataJSON();assert.equal(b.expected_version,rec.version);const next=wire(b.document,rec.version+1);records.set(id,next);writes++;return send({version:next.version,updated_at:date})}
 return send(rec)
 }
 return r.continue()
 })
 const run=async(id,route)=>{
  await p.goto(base+route)
  const stage=p.getByTestId('stage-canvas')
  await stage.waitFor({timeout:20000})
  await p.waitForFunction(()=>document.querySelector('[data-testid="stage-canvas"] [data-element-id="photo"] img')?.naturalWidth>0)
  const tool=p.locator('[data-common-capability="composition"]').first()
  await tool.click()
  const panel=p.getByTestId('common-composition')
  if(!await panel.getByLabel('Optimise whole composition').isChecked())await panel.getByLabel('Optimise whole composition').check()
  await panel.getByRole('button',{name:'Analyse photo locally'}).click()
  await panel.getByText('Photo detail and brightness analysed on this device.',{exact:false}).waitFor()
  const first=panel.getByRole('button',{name:/Image (right|left|above|below) ·/}).first()
  await first.waitFor()
  const saved=()=>records.get(id).document.pages[0]
  const before=JSON.stringify(saved())
  await first.hover();await p.waitForTimeout(120)
  const actual=await stage.locator('[data-element-id="photo"]').boundingBox()
  const stageBox=await stage.boundingBox()
  assert.ok(actual.width<stageBox.width*.95)
  await panel.getByText('Composition quality review',{exact:true}).hover()
  assert.equal(JSON.stringify(saved()),before)
  await first.click()
  await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
  await p.waitForTimeout(1100)
  assert.equal(saved().elements.find(e=>e.id==='photo').fit,'contain')
  assert.equal(saved().elements.find(e=>e.id==='body').content,doc(id).pages[0].elements[2].content)
  await panel.getByRole('button',{name:'Close composition'}).click()
  // Select the whole artwork via existing slide selection control, use shared colour fields.
  const slide=p.getByRole('button',{name:'Select slide',exact:true}).first()
  if(await slide.isVisible())await slide.click()
  else await stage.click({position:{x:3,y:3}})
  await p.locator('[data-common-capability="colour"]').first().click()
  const select=p.getByLabel('Colour to change')
  await select.waitFor()
  const options=await select.locator('option').allTextContents()
  assert.ok(options.some(x=>x.includes('Paragraph')),JSON.stringify(options))
  await select.selectOption({label:options.find(x=>x.includes('Paragraph'))})
  await p.getByRole('button',{name:'Only this colour',exact:true}).click()
  await p.getByRole('button',{name:'Vibrant',exact:true}).click()
  const red=p.getByRole('button',{name:'Apply #e63946',exact:true})
  await red.hover();await p.waitForTimeout(100);assert.equal(JSON.stringify(saved()),JSON.stringify(records.get(id).document.pages[0]))
  await red.click();await p.waitForTimeout(1100)
  assert.equal(saved().elements.find(e=>e.id==='body').style.color,'#e63946')
  // The full-bleed background may now be explicitly cleared; foreground retained.
  const remove=p.getByRole('button',{name:'Remove background / transparent',exact:true})
  if(!await remove.isVisible()){await p.locator('[data-common-capability="colour"]').first().click();await stage.click({position:{x:3,y:3}})}
  await remove.click();await p.waitForTimeout(1100)
  assert.equal(saved().background.color,'#00000000');assert.equal(saved().elements.length,3)
  console.log(id+': proportioned photo and text, canvas hover, scoped palette apply, transparent background verified')
 }
 await run('cde_car','/carousel-creator?doc=cde_car')
 await run('cde_post','/post-creator-v2?draft=cde_post')
 assert.equal(ai,0)
 console.log('PASS; isolated writes '+writes+', AI requests '+ai)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
