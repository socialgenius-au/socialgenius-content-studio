// Actual editor UI, isolated mock account and projects; all remote requests blocked.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5193',output=process.env.CDE_EVIDENCE||'/tmp/cde-evidence'
const date='2026-12-20T00:00:00Z'
const image={id:'photo',type:'image',role:'hero_image',name:'Isolated smartwatch',x:.08,y:.12,width:.63,height:.4,rotation:0,opacity:1,visible:true,locked:false,fit:'cover',lockAspect:false,source:{kind:'asset',url:'/studio-showcase/product.jpg'}}
const text={id:'title',type:'text',role:'primary_headline',name:'Photographic fixture title',x:.09,y:.6,width:.8,height:.22,rotation:0,opacity:1,visible:true,locked:false,content:'DESIGN',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.1,fontWeight:700,lineHeight:1.1,align:'left',color:'#FFFFFF'}}
const doc=(id)=>({kind:'post',schemaVersion:1,id,title:'CDE isolated fixture '+id,revision:0,format:{platformKey:'instagram',formatKey:'square',width:1080,height:1080,ratio:'1:1'},pages:[{id:id+'_page',name:'Cover',background:{kind:'solid',color:'#232323'},elements:[image,text]}],context:{workflow:{}},provenance:{origin:'manual'},createdAt:date,updatedAt:date})
const wire=(d,version=1)=>({doc_id:d.id,title:d.title,slide_count:d.pages.length,platform_key:d.format.platformKey,format_key:d.format.formatKey,version,origin:'server',theme_id:'forest',created_at:date,updated_at:date,active_slide_id:d.pages[0].id,document:d})
const records=new Map(['cde_car','cde_post'].map(id=>[id,wire(doc(id))]))
let writes=0,ai=0
;(async()=>{
 fs.mkdirSync(output,{recursive:true})
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']})
 try{
 const p=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true})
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
 const run=async (id,route)=>{
 await p.goto(base+route)
 const stage=p.getByTestId('stage-canvas')
 await stage.waitFor({timeout:20000})
 const photo=stage.locator('[data-element-id="photo"]'),headline=stage.locator('[data-element-id="title"]')
 await p.waitForFunction(()=>document.querySelector('[data-testid="stage-canvas"] [data-element-id="photo"] img')?.naturalWidth>0)
 await p.screenshot({path:output+'/'+id+'-before.png'})
 await photo.click({position:{x:25,y:25}})
 const tool=p.locator('[data-common-capability="composition"]').first()
 await tool.click()
 const panel=p.getByTestId('common-composition')
 await panel.getByLabel('Convert image mode').selectOption('shape')
 await panel.getByLabel('Image container shape').selectOption('circle')
 assert.equal(await panel.getByLabel('Shape opacity %').inputValue(),'0')
 assert.equal(await panel.getByLabel('Image opacity %').inputValue(),'100')
 const range=async (name,value)=>{await panel.getByLabel(name,{exact:true}).evaluate((el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))},String(value))}
 await range('Image opacity %',65)
 await range('Focal point X %',70)
 await range('Image zoom',1.25)
 await range('Photo rotation inside frame',27)
 assert.equal(await panel.getByLabel('Shape opacity %').inputValue(),'0')
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
 await panel.getByRole('button',{name:'Close composition'}).click()
 await p.waitForTimeout(1050)
 const saved=()=>records.get(id).document.pages[0].elements.find(e=>e.id==='photo')
 assert.equal(saved().composition.mode,'shape');assert.equal(saved().composition.container.fillOpacity,0);assert.equal(saved().composition.imageOpacity,.65);assert.equal(saved().focal.x,.7);assert.equal(saved().zoom,1.25);assert.equal(saved().composition.imageRotation,27)
 const old={x:saved().x,y:saved().y}, box=await photo.boundingBox()
 await p.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await p.mouse.down();await p.mouse.move(box.x+box.width*.5+40,box.y+box.height*.5+30,{steps:10});await p.mouse.up()
 await p.waitForTimeout(1100)
 assert.ok(saved().x>old.x&&saved().y>old.y,'transparent container moves as one')
 await p.screenshot({path:output+'/'+id+'-shape.png'})
 const resize=stage.getByTestId('resize-handle'),rb=await resize.boundingBox(),beforeResize={w:saved().width,h:saved().height}
 await p.mouse.move(rb.x+rb.width/2,rb.y+rb.height/2);await p.mouse.down();await p.mouse.move(rb.x+rb.width/2+32,rb.y+rb.height/2+24,{steps:8});await p.mouse.up();await p.waitForTimeout(1100)
 assert.ok(saved().width>beforeResize.w&&saved().height>beforeResize.h)
 assert.ok(Math.abs(saved().width/saved().height-beforeResize.w/beforeResize.h)<.03)

 await photo.click({position:{x:Math.floor(box.width/2),y:Math.floor(box.height/2)}})
 await tool.click()
 await panel.getByLabel('Convert image mode').selectOption('background')
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
 assert.equal(await panel.getByLabel('Convert image mode').inputValue(),'background')
 await panel.getByRole('button',{name:'Close composition'}).click()
 await p.waitForTimeout(1100)
 assert.equal(saved().width,1);assert.equal(saved().height,1);assert.equal(saved().source.url,image.source.url)
 const selectTitle=p.getByRole('button',{name:'Select Photographic fixture title',exact:true})
 if(!await selectTitle.isVisible())await p.getByText('Selection Pane',{exact:true}).first().click()
 await selectTitle.click()
 await p.waitForTimeout(150)
 await tool.click()
 await panel.getByLabel('Convert text mode').selectOption('shape')
 assert.equal(await panel.getByLabel('Text shape opacity %').inputValue(),'0')
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
 await panel.getByLabel('Convert text mode').selectOption('background')
 await panel.getByRole('button',{name:'Edit foreground subject outline'}).click()
 const outline=panel.getByTestId('subject-outline')
 await outline.locator('img').waitFor()
 await p.waitForFunction(()=>document.querySelector('[data-testid="subject-outline"] img')?.naturalWidth>0)
 const ob=await outline.boundingBox()
 for(const [x,y] of [[.35,.2],[.66,.2],[.66,.7],[.35,.7]])await outline.click({position:{x:ob.width*x,y:ob.height*y}})
 await panel.getByRole('button',{name:'Preview subject outline'}).click()
 await panel.getByRole('button',{name:'Enable 30% subject reveal'}).click()
 assert.equal(await panel.getByLabel('Foreground subject opacity %').inputValue(),'30')
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
 await panel.getByRole('button',{name:'Darken behind text'}).click()
 await panel.getByLabel('Halo style').selectOption('linear')
 await range('Halo direction',180)
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
 await panel.getByRole('button',{name:'Analyse photo locally'}).click()
 await panel.getByText('Photo detail and brightness analysed on this device.',{exact:false}).waitFor()
 await p.waitForTimeout(1200)
 const prior=JSON.stringify(records.get(id).document),nw=writes
 await panel.getByRole('button',{name:/Upper left/}).hover()
 await p.waitForTimeout(100)
 await panel.getByRole('button',{name:'Cancel preview'}).click()
 await p.waitForTimeout(1200)
 assert.equal(writes,nw);assert.equal(JSON.stringify(records.get(id).document),prior)
 await p.screenshot({path:output+'/'+id+'-depth.png'})
 // Exercise actual client-side automatic local segmentation and editable foreground.
 await panel.getByRole('button',{name:'Detect foreground subjects locally'}).click()
 await panel.getByText(/foreground candidate\(s\)/).waitFor({timeout:15000})
 await stage.getByTestId('foreground-subject-layer').first().waitFor({state:'attached'})
 await panel.getByLabel('Foreground layer position').selectOption('title')
 await panel.getByLabel('Subject blend mode').selectOption('soft-light')
 await range('Subject edge feather %',15)
 await range('Cutout opacity %',90)
 const outlineCoordinates=panel.getByLabel('Subject outline points')
 const oldPoints=await outlineCoordinates.inputValue()
 const corrected=oldPoints.split('\n'),first=corrected[0].split(',').map(Number)
 first[0]=Math.max(0,Math.min(1,first[0]>.95?first[0]-.02:first[0]+.02))
 corrected[0]=first.map(v=>v.toFixed(3)).join(',')
 await outlineCoordinates.fill(corrected.join('\n'));await outlineCoordinates.blur()
 await panel.getByRole('button',{name:'Preview subject outline',exact:true}).click()
 await panel.getByRole('button',{name:'Apply composition',exact:true}).click()

 await p.waitForTimeout(1250)
 const cutouts=records.get(id).document.pages[0].subjectLayers
 assert.ok(cutouts?.length>0)
 assert.equal(cutouts[0].afterElementId,'title');assert.equal(cutouts[0].points[0].x,Number(first[0].toFixed(3)))
 assert.equal(cutouts[0].feather,.15);assert.equal(cutouts[0].opacity,.9);assert.equal(cutouts[0].blend,'soft-light')
 await p.screenshot({path:output+'/'+id+'-editable-foreground.png'})

 await p.reload();await stage.waitFor()
 assert.equal(records.get(id).document.pages[0].elements.find(e=>e.id==='title').composition.depthReveal.subjectOpacity,.3)
 // Test all six insertion choices, not only conversion. These are isolated project additions.
 await tool.click()
 for(const mode of ['independent','shape','background']){
   await panel.getByLabel('Image insertion mode').selectOption(mode)
   await panel.getByRole('button',{name:'Choose photograph'}).click()
   await panel.getByTestId('library-image').first().click()
   await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
   await p.waitForTimeout(1150)
   assert.ok(records.get(id).document.pages[0].elements.some(e=>e.type==='image'&&e.name==='Fixture photo.jpg'&&e.composition?.mode===mode),mode+' inserted image')
 }
 for(const mode of ['independent','shape','background']){
   await panel.getByLabel('Text insertion mode').selectOption(mode)
   await panel.getByRole('button',{name:'Add text in selected mode'}).click()
   await panel.getByRole('button',{name:'Apply composition',exact:true}).click()
   await p.waitForTimeout(1150)
   assert.ok(records.get(id).document.pages[0].elements.some(e=>e.type==='text'&&e.id!=='title'&&e.composition?.mode===mode),mode+' inserted text')
 }

 // Whole composition preview and apply, retaining every original content/layer ID.
 const before=records.get(id).document.pages[0]
 await panel.getByLabel('Optimise whole composition').check()
 const option=panel.getByRole('button',{name:/Editorial left/})
 await option.hover();await p.waitForTimeout(150)
 assert.equal(JSON.stringify(records.get(id).document.pages[0]),JSON.stringify(before))
 await option.click();await panel.getByRole('button',{name:'Apply composition',exact:true}).click();await p.waitForTimeout(1200)
 const after=records.get(id).document.pages[0]
 assert.deepEqual(after.elements.map(e=>[e.id,e.content,e.source]),before.elements.map(e=>[e.id,e.content,e.source]))
 await p.screenshot({path:output+'/'+id+'-whole-composition.png'})
 await panel.getByRole('button',{name:'Close composition'}).click()
 // Select fully transparent image and text containers using shared selection pane.
 if(id==='cde_post'&&!await p.locator('summary:visible').filter({hasText:'Selection Pane'}).first().isVisible())await p.getByRole('button',{name:'Properties',exact:true}).first().click()
 const pane=p.locator('summary:visible').filter({hasText:'Selection Pane'}).first()
 if(!await p.locator('[data-testid=layers]:visible').first().isVisible())await pane.click()
 const layers=p.locator('[data-testid=layers]:visible').first()
 const imageShape=after.elements.find(e=>e.type==='image'&&e.composition?.mode==='shape')
 const textShape=after.elements.find(e=>e.type==='text'&&e.composition?.mode==='shape')
 assert.equal(imageShape.composition.container.fillOpacity,0);assert.equal(textShape.composition.boxOpacity,0)
 const row=(id)=>layers.locator('[data-testid="layer-item"][data-element-id="'+id+'"]')
 await row(imageShape.id).getByRole('button',{name:/^Select /}).click()
 const firstIndex=records.get(id).document.pages[0].elements.findIndex(e=>e.id===imageShape.id)
 const forward=row(imageShape.id).getByRole('button',{name:/Bring .* forward/})
 if(await forward.isEnabled()){await forward.click();await p.waitForTimeout(1200);assert.ok(records.get(id).document.pages[0].elements.findIndex(e=>e.id===imageShape.id)>firstIndex)}

 await row(textShape.id).getByTestId('layer-check').check()
 await layers.getByTestId('group-btn').click()
 await p.waitForTimeout(1200)
 const live=()=>records.get(id).document.pages[0]
 const group=live().elements.find(e=>e.type==='group'&&e.children.some(c=>c.id===imageShape.id))
 assert.ok(group&&group.children.some(c=>c.id===textShape.id))
 await layers.getByTestId('lock-selected-btn').click();await p.waitForTimeout(1200)
 assert.equal(live().elements.find(e=>e.id===group.id).locked,true)
 await layers.getByTestId('lock-selected-btn').click();await p.waitForTimeout(1200)
 assert.equal(live().elements.find(e=>e.id===group.id).locked,false)
 // Move and resize selected grouped objects together, not just their transparent containers.
 const oldGroup=live().elements.find(e=>e.id===group.id)
 // Whole-layout fixtures can span almost the entire canvas. Shrink before
 // trying to translate the group so the design has actual room to move.
 const groupResize=await stage.getByTestId('resize-handle').boundingBox()
 await p.mouse.move(groupResize.x+groupResize.width/2,groupResize.y+groupResize.height/2);await p.mouse.down();await p.mouse.move(groupResize.x+groupResize.width/2-65,groupResize.y+groupResize.height/2-50,{steps:8});await p.mouse.up();await p.waitForTimeout(1200)
 const resizedGroup=live().elements.find(e=>e.id===group.id)
 assert.ok(Math.abs(resizedGroup.width-oldGroup.width)>.005,'group resizes')
 const grpBox=await stage.getByTestId('selection').boundingBox()
 const moveX=resizedGroup.x>.5?-25:25,moveY=resizedGroup.y>.5?-20:20
 const handle=await stage.evaluate((root,id)=>{
  const group=root.querySelector('[data-element-id="'+id+'"]');if(!group)return null
  const r=group.getBoundingClientRect()
  for(let yy=.15;yy<.9;yy+=.15)for(let xx=.15;xx<.9;xx+=.15){
   const x=r.left+r.width*xx,y=r.top+r.height*yy,n=document.elementFromPoint(x,y)
   if(n&&group.contains(n))return {x,y}
  }return null
 },group.id)
 assert.ok(handle,'group has a visible hit target')
 await p.mouse.move(handle.x,handle.y);await p.mouse.down();await p.mouse.move(handle.x+moveX,handle.y+moveY,{steps:8});await p.mouse.up();await p.waitForTimeout(1200)
 const movedGroup=live().elements.find(e=>e.id===group.id)
 assert.ok(movedGroup.x!==resizedGroup.x||movedGroup.y!==resizedGroup.y,'group moves together')
 assert.deepEqual(movedGroup.children.map(c=>c.id),oldGroup.children.map(c=>c.id))
 console.log('PASS group move and resize; edited mask coordinates',id)
 // Rotate using the real selection handle (both creator workspaces share StageCanvas).
 const rotate=stage.getByTestId('rotate-handle'),rot=await rotate.boundingBox(),sel=await stage.getByTestId('selection').boundingBox()
 assert.ok(rot&&sel);await p.mouse.move(rot.x+rot.width/2,rot.y+rot.height/2);await p.mouse.down();await p.mouse.move(sel.x+sel.width+12,sel.y+sel.height/2,{steps:8});await p.mouse.up();await p.waitForTimeout(1200)
 assert.ok(Math.abs(live().elements.find(e=>e.id===group.id).rotation)>5)
 await p.screenshot({path:output+'/'+id+'-group-rotation.png'})
 // Duplicate group through the shared canvas context menu and preserve children.
 const gb=await stage.getByTestId('selection').boundingBox();await p.mouse.click(gb.x+gb.width/2,gb.y+gb.height/2,{button:'right'})
 const duplicate=p.getByRole('menuitem',{name:'Duplicate',exact:true})
 if(await duplicate.isVisible()){
  await duplicate.click();await p.waitForTimeout(1200)
  assert.ok(live().elements.filter(e=>e.type==='group').length>=2);console.log('PASS actual group duplication',id)
  await p.getByRole('button',{name:'Undo',exact:true}).click();await p.waitForTimeout(1200)
  await row(group.id).getByRole('button',{name:/^Select /}).click()
 }

 await row(group.id).getByRole('button',{name:/^Select /}).click()
 await layers.getByTestId('ungroup-btn').click();await p.waitForTimeout(1200)
 assert.ok(live().elements.some(e=>e.id===imageShape.id)&&live().elements.some(e=>e.id===textShape.id))
 await p.getByRole('button',{name:'Undo',exact:true}).click();await p.waitForTimeout(1200)
 assert.ok(live().elements.some(e=>e.id===group.id))
 await p.getByRole('button',{name:'Redo',exact:true}).click();await p.waitForTimeout(1200)
 assert.ok(live().elements.some(e=>e.id===imageShape.id))
 await p.reload();await stage.waitFor()
 assert.ok(records.get(id).document.pages[0].elements.some(e=>e.id===imageShape.id))
 console.log('PASS new cutouts, whole layout, grouping, lock/unlock, rotation, ungroup, undo/redo and reopen',id)
 console.log('PASS all image/text insertion modes',id)
 console.log('PASS actual editor controls, transparent movement, mode conversion, text modes, 30% reveal, photo analysis, cancel without save and reload',id)
 }
 if(process.env.CDE_CREATOR!=='post')await run('cde_car','/carousel-creator?doc=cde_car')
 if(process.env.CDE_CREATOR!=='carousel')await run('cde_post','/post-creator-v2?draft=cde_post')
 assert.equal(ai,0);console.log('PASS both isolated editor routes; writes',writes,'AI calls',ai)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
