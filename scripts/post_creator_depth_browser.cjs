// Local acceptance only. Runs against the actual Vite editor on localhost. Optional test-only Playwright; no production credentials, data or resources.
const rq=require('node:module').createRequire(process.env.SG_QA_PACKAGE || __filename)
const {chromium}=rq('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path'), os=require('node:os')
const output=fs.mkdtempSync(path.join(os.tmpdir(),'sg-depth-qa-'))
console.log('QA output:',output)
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
 try{
 const p=await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1,acceptDownloads:true})
 p.on('pageerror',e=>console.error('PAGE ERROR',e.message))
 const docs=new Map();let template=null
 const now=()=>new Date().toISOString()
 const wire=(doc,version,active)=>({doc_id:doc.id,title:doc.title,slide_count:doc.pages.length,platform_key:doc.format.platformKey,format_key:doc.format.formatKey,theme_id:'ink',origin:'server',version,created_at:now(),updated_at:now(),active_slide_id:active||doc.pages[0].id,document:doc})
 await p.addInitScript(()=>localStorage.setItem('token','local-acceptance-only'))
 await p.route('**/*',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname,method=r.method()
  if(!['xhr','fetch'].includes(r.resourceType()))return route.continue()
  let data
  if(path==='/auth/me')data={id:1,username:'Shadow QA',email:'qa@example.test',role:'admin'}
  else if(path==='/media/token')data={token:'local-acceptance-only',expires_in:3600}
  else if(path==='/carousels/'&&method==='POST'){const b=r.postDataJSON();data=wire(b.document,1,b.active_slide_id);docs.set(data.doc_id,data)}
  else if(path==='/carousels/'&&method==='GET')data=[...docs.values()]
  else if(path.startsWith('/carousels/')){
   const id=path.split('/')[2]
   if(method==='PUT'){const b=r.postDataJSON(),old=docs.get(id);const row=wire(b.document,old.version+1,b.active_slide_id);docs.set(id,row);data={version:row.version,updated_at:row.updated_at}}
   else data=docs.get(id)
  }else if(path==='/carousel-templates/'&&method==='POST'){template=r.postDataJSON();data={id:1,...template}}
  else if(path.startsWith('/carousel-templates')||path.startsWith('/brand-kits')||path.startsWith('/library-items')||path.startsWith('/assets'))data=[]
  else return route.continue()
  await route.fulfill({json:data,status:200})
 })
 await p.goto('http://127.0.0.1:5193/post-creator-v2',{timeout:60000})
 await p.getByRole('button',{name:'Shadows',exact:true}).waitFor({timeout:60000})
 const stage=p.getByTestId('stage-canvas')
 await stage.waitFor()
 const draft=()=>[...docs.values()][0].document
 const save=async()=>{await p.waitForTimeout(1300);await p.getByText('Autosaved',{exact:true}).waitFor({timeout:10000})}
 const shadow=p.getByRole('button',{name:'Shadows',exact:true})
 await shadow.click()
 const panel=p.getByRole('region',{name:'Intelligent shadows'})
 console.log('starter',draft().pages[0].elements.map(e=>[e.id,e.type,e.name]))
 const select=async(id)=>{
  // Real pointer events on the actual canvas element; choose a point at its centre.
  await stage.locator('[data-element-id="'+id+'"]').dispatchEvent('pointerdown',{pointerId:1,button:0,bubbles:true})
  await stage.locator('[data-element-id="'+id+'"]').dispatchEvent('pointerup',{pointerId:1,button:0,bubbles:true})
  await p.waitForTimeout(150)
 }
 const image=draft().pages[0].elements.find(e=>e.type==='image'),text=draft().pages[0].elements.find(e=>e.type==='text'),shape=draft().pages[0].elements.find(e=>e.type==='shape')
 assert.ok(image&&text&&shape)
 await select(image.id);await save()
 const getEffect=id=>draft().pages[0].elements.find(e=>e.id===id).depthEffect
 const filtered=id=>stage.locator('[data-element-id="'+id+'"]').evaluate(e=>getComputedStyle(e).filter)
 for(const style of ['Soft Shadow','Floating Effect','Hard Shadow','Glow Effect','Layered Depth','Inner Shadow']){
  const button=panel.getByRole('button',{name:style,exact:true})
  const before=JSON.stringify(draft().pages);await button.hover();await p.waitForTimeout(100)
  assert.notEqual(await filtered(image.id),'none');assert.equal(JSON.stringify(draft().pages),before)
  await button.click();await save();assert.ok(getEffect(image.id));console.log('PASS',style,'hover + persisted')
 }
 await panel.getByRole('button',{name:'Independent',exact:true}).click()
 await panel.getByLabel('Shadow HEX',{exact:true}).fill('#ff00aa')
 await panel.getByRole('button',{name:'Apply changes'}).click();await save()
 assert.equal(getEffect(image.id).color,'#ff00aa');assert.equal(getEffect(image.id).mode,'independent')
 await panel.getByRole('button',{name:'Experimental',exact:true}).click();await panel.getByRole('button',{name:'Surprise me'}).click()
 await panel.getByRole('button',{name:'Apply changes'}).click();await save()
 assert.equal(getEffect(image.id).mode,'experimental');assert.notEqual(getEffect(image.id).color,'#ff00aa')
 await panel.getByRole('button',{name:'Coordinated',exact:true}).click()
 await panel.getByRole('button',{name:'Apply changes'}).click();await save();assert.equal(getEffect(image.id).mode,'coordinated')
 await select(shape.id);await panel.getByRole('button',{name:'Hard Shadow'}).click();await save()
 await select(text.id);await panel.getByRole('button',{name:'Soft Shadow'}).click();await save()
 const range=async(label,value)=>{await panel.getByLabel(label,{exact:true}).fill(String(value))}
 await range('Shadow direction',120);await range('Shadow distance',4);await range('Shadow blur',2);await range('Shadow spread',1);await range('Shadow opacity',70)
 await panel.getByRole('button',{name:'Apply changes'}).click();await save()
 assert.equal(getEffect(text.id).direction,120);assert.equal(getEffect(shape.id).direction,120);assert.equal(getEffect(image.id).direction,120)
 assert.equal(getEffect(text.id).distance,.04);assert.equal(getEffect(text.id).blur,.02);assert.equal(getEffect(text.id).spread,.01);assert.equal(getEffect(text.id).opacity,.7)
 await panel.getByLabel('Link lighting direction').uncheck();await range('Shadow direction',250)
 await panel.getByRole('button',{name:'Apply changes'}).click();await save();assert.equal(getEffect(text.id).direction,250);assert.equal(getEffect(shape.id).direction,120)
 await panel.getByLabel('Link lighting direction').check();await panel.getByRole('button',{name:'Apply changes'}).click();await save();assert.equal(getEffect(text.id).direction,120)
 await p.getByRole('button',{name:'Undo',exact:true}).click();await save();assert.equal(getEffect(text.id).direction,250)
 await p.getByRole('button',{name:'Redo',exact:true}).click();await save();assert.equal(getEffect(text.id).direction,120)
 await panel.getByRole('button',{name:'Independent',exact:true}).click()
 await panel.getByLabel('Shadow R',{exact:true}).fill('12');await panel.getByLabel('Shadow G',{exact:true}).fill('34');await panel.getByLabel('Shadow B',{exact:true}).fill('56')
 await panel.getByRole('button',{name:'Apply changes'}).click();await save();assert.equal(getEffect(text.id).color,'#0c2238')
 await panel.getByRole('button',{name:'Colour wheel'}).click();await panel.getByTestId('custom-color-wheel').click({position:{x:75,y:40}})
 await range('Colour hue',225);await range('Colour saturation',60)
 await range('Shadow lightness',40);await panel.getByRole('button',{name:'Apply changes'}).click();await save()
 const previous=getEffect(text.id)
 await panel.getByRole('button',{name:'Reset effects'}).click();await save();assert.equal(getEffect(text.id),undefined)
 await p.getByRole('button',{name:'Undo',exact:true}).click();await save();assert.deepEqual(getEffect(text.id),previous)
 await p.screenshot({path:path.join(output,'depth-actual.png')})
 console.log('PASS modes, all controls, HEX/RGB, hue/saturation/lightness, wheel, linked/unlinked/rejoin, reset, undo/redo')
 const old=JSON.stringify(draft())
 await p.reload();await shadow.waitFor();await stage.waitFor()
 assert.equal(JSON.stringify(draft()),old);assert.notEqual(await filtered(text.id),'none')
 await p.getByRole('button',{name:'Save as Template'}).click()
 await p.getByRole('button',{name:'Save template',exact:true}).click()
 await p.waitForTimeout(500);assert.ok(template.document.pages[0].elements.some(e=>e.depthEffect))
 await p.getByRole('button',{name:'Export',exact:true}).click()
 for(const kind of ['png','jpeg','svg']){
  await p.getByTestId('export-kind').selectOption(kind)
  const downloaded=p.waitForEvent('download',{timeout:60000})
  await p.getByRole('button',{name:new RegExp('This slide .* as '+kind.toUpperCase())}).click()
  const d=await downloaded;await d.saveAs(path.join(output,'depth-export.'+kind))
  assert.ok(fs.statSync(path.join(output,'depth-export.'+kind)).size>1000)
 }
 console.log('PASS reload, template save, PNG/JPEG/SVG downloaded')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
