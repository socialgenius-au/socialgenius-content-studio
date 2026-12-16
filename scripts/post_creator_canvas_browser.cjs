// Acceptance against the actual local Post Creator, with an isolated in-memory HTTP API fixture.
const rq=require('node:module').createRequire(process.env.SG_QA_PACKAGE || __filename)
const {chromium}=rq('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path'),os=require('node:os')
const output=fs.mkdtempSync(path.join(os.tmpdir(),'sg-canvas-qa-'))
console.log('QA output:',output)
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]})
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
  if(path==='/auth/me')data={id:1,username:'Canvas QA',email:'qa@example.test',role:'admin'}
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
 await p.goto(process.env.SG_QA_URL||'http://127.0.0.1:5193/post-creator-v2',{timeout:60000})
 await p.getByRole('button',{name:'Shadows',exact:true}).waitFor({timeout:60000})
 const stage=p.getByTestId('stage-canvas')
 await stage.waitFor()
 const draft=()=>[...docs.values()][0].document
 const save=async()=>{await p.waitForTimeout(1300);await p.getByText('Autosaved',{exact:true}).waitFor({timeout:10000})}


 await p.getByRole('button',{name:'Position',exact:true}).click()
 await p.getByTestId('apply-layout-select').selectOption('cover')
 p.once('dialog',dialog=>dialog.accept());await p.getByTestId('apply-layout').click();await save()
 const cta=draft().pages[0].elements.find(e=>e.content==='Swipe →');assert.ok(cta)
 const node=id=>stage.locator('[data-element-id="'+id+'"]')
 const current=id=>draft().pages[0].elements.find(e=>e.id===id)
 const drag=async(id,dx,dy)=>{const b=await node(id).boundingBox();await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();await p.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy,{steps:8});await p.mouse.up();await save()}
 const snap=p.getByText('Snapping',{exact:true});await snap.click();await p.getByRole('button',{name:'Disable all snapping'}).click();await snap.click()
 await node(cta.id).click();await p.waitForTimeout(250)
 const c=await stage.boundingBox(),b=await node(cta.id).boundingBox()
 await drag(cta.id,c.x+c.width-b.width/2-10-(b.x+b.width/2),0)
 assert.ok(current(cta.id).x>1-cta.width,'CTA can pass old width boundary')
 await p.screenshot({path:path.join(output,'canvas-after.png')})
 let x=current(cta.id).x,y=current(cta.id).y
 await drag(cta.id,-55,-30);assert.ok(current(cta.id).x<x&&current(cta.id).y<y)
 x=current(cta.id).x;y=current(cta.id).y;await drag(cta.id,10,15);assert.ok(current(cta.id).x>x&&current(cta.id).y>y)
 x=current(cta.id).x;y=current(cta.id).y;await p.keyboard.press('ArrowLeft');await save();assert.ok(Math.abs(current(cta.id).x-x+1/draft().format.width)<.0001)
 await p.keyboard.press('Shift+ArrowUp');await save();assert.ok(Math.abs(current(cta.id).y-y+10/draft().format.height)<.0001)
 console.log('PASS A right beyond old bound, diagonal, left/up, right/down, 1px + 10px nudge',current(cta.id).x)
 const outline=await stage.getByTestId('selection').boundingBox(),rect=await node(cta.id).boundingBox(),handle=await stage.getByTestId('resize-handle').boundingBox()
 assert.ok(Math.abs(outline.width-rect.width)<2&&Math.abs(outline.height-rect.height)<2);assert.equal(handle.width,8)
 await p.screenshot({path:path.join(output,'canvas-compact.png')})
 const shadows=p.getByRole('button',{name:'Shadows',exact:true});await shadows.click()
 const panel=p.getByRole('region',{name:'Intelligent shadows'})
 for(const style of ['Soft Shadow','Glow Effect']){await panel.getByRole('button',{name:style,exact:true}).click();await save();assert.ok(current(cta.id).depthEffect);const outer=await node(cta.id).boundingBox(),inner=await node(cta.id).locator(':scope > div').first().boundingBox();assert.ok(Math.abs(outer.width-inner.width)<2,'depth effect must not shrink inner CTA');assert.ok(Math.abs(outer.height-rect.height)<3,'depth effect must not wrap CTA');await drag(cta.id,-20,-10)}
 await shadows.click()
 await p.getByLabel('Canvas zoom').fill('45');await p.waitForTimeout(350);x=current(cta.id).x;await drag(cta.id,22,0);assert.ok(current(cta.id).x>x)
 await p.getByLabel('Canvas zoom').fill('62');await p.waitForTimeout(350)
 console.log('PASS A/E glow + shadow dragging and two zoom levels')
 // Background from empty canvas. Click at point with no elements at slide bottom-left.
 const box=await stage.boundingBox()
 await p.mouse.click(box.x+5,box.y+box.height-5)
 await p.getByTestId('slide-selection').waitFor();await p.getByRole('heading',{name:'Slide Properties',exact:true}).waitFor()
 const before=JSON.stringify(draft().pages[0].elements)
 await p.getByRole('button',{name:'Background colour wheel & modes'}).click()
 const colourPanel=p.locator('.sg-context-picker')
 await colourPanel.getByTestId('custom-color-wheel').click({position:{x:80,y:42}})
 await colourPanel.getByRole('button',{name:'Apply',exact:true}).click();await save()
 assert.equal(JSON.stringify(draft().pages[0].elements),before)
 assert.notEqual(draft().pages[0].background.color,'#111827')
 await colourPanel.getByRole('button',{name:'Experimental'}).click()
 await colourPanel.getByLabel('Custom hex colour').fill('#ff00ff');await colourPanel.getByRole('button',{name:'Apply',exact:true}).click();await save()
 assert.equal(draft().pages[0].background.color,'#ff00ff');assert.equal(JSON.stringify(draft().pages[0].elements),before)
 console.log('PASS B background wheel and experimental exact value')
 await p.screenshot({path:path.join(output,'canvas-slide.png')})
 await p.getByRole('button',{name:'Colours',exact:true}).click()
 await p.getByTestId('bg-color').fill('#123456');await save();assert.equal(draft().pages[0].background.color,'#123456');assert.equal(JSON.stringify(draft().pages[0].elements),before)
 await p.getByRole('button',{name:'Gradient intelligence',exact:true}).click()
 const grad=p.locator('.sg-gradient-editor');await grad.getByRole('button',{name:'Only gradient',exact:true}).click()
 await grad.getByRole('button',{name:'Gradient style Radial',exact:true}).click();await grad.getByRole('button',{name:'Apply gradient',exact:true}).click();await save()
 assert.equal(draft().pages[0].background.kind,'gradient');assert.equal(JSON.stringify(draft().pages[0].elements),before);await grad.getByRole('button',{name:'Close gradients'}).click()
 await p.getByText('Selection Pane',{exact:true}).first().click()
 await p.getByTestId('background-layer').click();assert.equal(await p.getByTestId('background-layer').getAttribute('aria-pressed'),'true')
 console.log('PASS B slide selection + independent background colour and gradient, Selection Pane')
 await p.getByRole('button',{name:'Select Swipe prompt',exact:true}).click()
 await p.getByRole('button',{name:'Rename Swipe prompt'}).click();await p.getByLabel('New layer name').fill('Swipe action');await p.getByTestId('layers').getByRole('button',{name:'Save',exact:true}).click();await save();assert.equal(current(cta.id).name,'Swipe action')
 await p.getByRole('button',{name:'Hide Swipe action'}).click();await save();assert.equal(current(cta.id).visible,false)
 await p.getByRole('button',{name:'Show Swipe action'}).click();await save();assert.equal(current(cta.id).visible,true)
 await p.getByRole('button',{name:'Lock Swipe action'}).click();await save();assert.equal(current(cta.id).locked,true)
 await p.getByRole('button',{name:'Unlock Swipe action'}).click();await save();assert.equal(current(cta.id).locked,false)
 await p.screenshot({path:path.join(output,'canvas-pane.png')})
 console.log('PASS D rename, visibility and locking')
 // Duplicate the compact CTA, set its position directly and select neighbouring chips.
 await p.getByTestId('el-duplicate').click();await save()
 const copy=draft().pages[0].elements.find(e=>e.name==='Swipe action (copy)');assert.ok(copy)
 await p.getByLabel('X position percent').fill('43');await p.getByLabel('Y position percent').fill('75');await save()
 await p.getByRole('button',{name:'Select Swipe action',exact:true}).click()
 // Select the second CTA on the canvas by its actual visual centre.
 await node(copy.id).click();assert.equal(await stage.getByTestId('selection').count(),1)
 assert.equal(await p.getByTestId('layers').locator('[data-element-id="'+copy.id+'"]').getAttribute('data-selected'),'true')
 console.log('PASS C nearby CTA direct selection')
 await p.getByRole('button',{name:'Select Swipe action',exact:true}).click()
 await p.getByTestId('layers').getByRole('checkbox',{name:'Include Swipe action (copy) in the selection'}).check()
 await p.getByTestId('align-to').selectOption('canvas');await p.getByTestId('align-middle').click();await save()
 assert.ok(Math.abs(current(cta.id).y-current(copy.id).y)<.02)
 console.log('PASS F align selection')
 const prevY=current(cta.id).y,prevCopyY=current(copy.id).y
 await drag(cta.id,0,18)
 assert.ok(Math.abs((current(cta.id).y-prevY)-(current(copy.id).y-prevCopyY))<.001)
 assert.ok(current(cta.id).y>prevY)
 console.log('PASS F multiple objects move together')
 await p.getByTestId('select-all-btn').click();await p.getByTestId('selection-union').waitFor()
 await p.getByTestId('group-btn').click();await save();let group=draft().pages[0].elements.find(e=>e.type==='group');assert.ok(group)
 await p.getByRole('button',{name:'Expand Group',exact:true}).click()
 await p.getByRole('button',{name:'Select Swipe action (copy)',exact:true}).click();await stage.getByTestId('selection').waitFor()
 await p.getByRole('button',{name:'Select Group',exact:true}).click()
 await p.getByTestId('ungroup-btn').click();await save();assert.ok(!draft().pages[0].elements.some(e=>e.type==='group'))
 await p.getByRole('button',{name:'Undo',exact:true}).click();await save();assert.ok(draft().pages[0].elements.some(e=>e.type==='group'))
 await p.getByRole('button',{name:'Redo',exact:true}).click();await save();assert.ok(!draft().pages[0].elements.some(e=>e.type==='group'))
 console.log('PASS F multiselect, group/ungroup, undo/redo')
 const old=JSON.stringify(draft());await p.reload();await stage.waitFor();await node(cta.id).waitFor();assert.equal(JSON.stringify(draft()),old);assert.ok(await node(cta.id).count());await stage.screenshot({path:path.join(output,'canvas-preview-export.png')})
 await p.getByRole('button',{name:'Save as Template'}).click();await p.getByRole('button',{name:'Save template',exact:true}).click();await p.waitForTimeout(500);assert.ok(template.document.pages[0].elements.some(e=>e.depthEffect))
 console.log('PASS G mock persistence refresh and template save')
 await p.getByRole('button',{name:'Export',exact:true}).click()
 for(const kind of ['png','jpeg','svg']){await p.getByTestId('export-kind').selectOption(kind);const downloaded=p.waitForEvent('download',{timeout:60000});await p.getByRole('button',{name:new RegExp('This slide .* as '+kind.toUpperCase())}).click();const d=await downloaded;await d.saveAs(path.join(output,'canvas-export.')+kind);assert.ok(fs.statSync(path.join(output,'canvas-export.')+kind).size>500)}
 const svg=fs.readFileSync(path.join(output,'canvas-export.svg'),'utf8');assert.ok(svg.includes('linearGradient')||svg.includes('radialGradient'));assert.ok(svg.includes('feGaussianBlur'));assert.ok(!svg.includes('selection-union')&&!svg.includes('resize-handle')&&!svg.includes('guide-v'));console.log('PASS H PNG/JPEG/SVG downloads; SVG contains background, depth filter and no editing overlays')
 }finally{await browser.close()}
 })().catch(e=>{console.error(e);process.exit(1)})
