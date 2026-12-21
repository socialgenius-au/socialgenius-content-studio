// One focused real-browser acceptance check. All API writes are isolated from real projects.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core')
const assert=require('node:assert/strict')
const base=process.env.CDE_TEST_URL||'http://127.0.0.1:5198',date='2026-12-20T00:00:00Z'
const headline=(i)=>({id:'title-'+i,type:'text',role:'primary_headline',name:'Preview headline '+i,x:.08,y:.32,width:.84,height:.18,rotation:0,opacity:1,visible:true,locked:false,content:'Slide '+i+' artwork',autoSize:'fixed',style:{fontFamily:'Arial',fontSize:.075,fontWeight:700,lineHeight:1.1,align:'center',color:'#FFFFFF'},composition:{mode:'independent',readability:{color:'#000000',opacity:.55,spread:1,kind:'soft',feather:.65}}})
const logo={id:'logo-1',type:'image',role:'brand_logo',name:'Fixture logo',x:.62,y:.78,width:.25,height:.14,rotation:0,opacity:1,visible:true,locked:false,fit:'contain',lockAspect:true,source:{kind:'asset',assetId:17,url:'/uploads/1/logo.png'}}
const photo={kind:'image',source:{kind:'asset',url:'/studio-showcase/product.jpg'},fit:'cover'}
const doc={kind:'post',schemaVersion:1,id:'fix07-qa',title:'Isolated Slide Management',revision:0,format:{platformKey:'instagram',formatKey:'carousel',width:1080,height:1350,ratio:'4:5'},pages:[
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
 const errors=[];p.on('pageerror',e=>errors.push(e.message))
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
  if(path==='/carousels/fix07-qa'){
   if(req.method()==='PUT'){const b=req.postDataJSON();assert.equal(b.expected_version,record.version);record=wire(b.document,record.version+1);writes++;return send({version:record.version,updated_at:date})}
   return send(record)
  }
  if(path.startsWith('/carousels/'))return send({detail:'Fixture only'},404)
  return r.continue()
 })

 let confirmNext=true, confirmations=0
 p.on('dialog',async d=>{assert.equal(d.type(),'confirm');confirmations++;const accept=confirmNext;confirmNext=true;if(accept)await d.accept();else await d.dismiss()})
 const url=base+'/carousel-creator?doc=fix07-qa'
 await p.goto(url)
 const stage=p.getByTestId('stage-canvas');await stage.waitFor({timeout:20000})
 const strip=p.getByTestId('filmstrip'),item=strip.getByTestId('slide-item'),thumb=i=>item.nth(i).locator('[data-slide-thumb]')
 const focused=()=>strip.locator('[data-active=true] [data-slide-thumb]')
 const count=async n=>{await p.waitForFunction(n=>document.querySelector('[data-testid=slide-count]')?.textContent===String(n),n);assert.equal(await item.count(),n);assert.deepEqual(await strip.getByTestId('slide-number').allTextContents(),Array.from({length:n},(_,i)=>String(i+1)))}
 const activeId=()=>strip.locator('[data-active=true]').getAttribute('data-slide-id')
 const order=()=>item.evaluateAll(els=>els.map(e=>e.dataset.slideId))
 const checkFocus=async()=>assert.equal(await focused().evaluate(el=>el===document.activeElement),true)
 await thumb(0).click();await p.keyboard.press('Enter');await count(4);await checkFocus()
 assert.equal(await activeId(),(await order())[1])
 await p.keyboard.press('Control+d');await count(5);await checkFocus()
 assert.equal(await activeId(),(await order())[2])
 await p.keyboard.press('Control+z');await count(4)
 await p.keyboard.press('Control+Shift+z');await count(5)
 console.log('PASS Enter, Ctrl+D, active inserted thumbnail, numbering, undo/redo')
 await thumb(0).click();await p.keyboard.press('Meta+c')
 await p.keyboard.press('ArrowDown');assert.equal(await activeId(),(await order())[1])
 await p.keyboard.press('ArrowUp');assert.equal(await activeId(),'slide-1')
 await thumb(4).click();await p.keyboard.press('Control+v');await count(6);await checkFocus()
 await p.keyboard.press('Control+v');await count(7);await checkFocus()
 const editedId=await activeId()
 const headline=stage.getByText('Slide 1 artwork',{exact:true}).first()
 await headline.waitFor();const box=await headline.boundingBox()
 await p.mouse.dblclick(box.x+box.width/2,box.y+box.height/2)
 const editor=stage.getByRole('textbox',{name:'Edit text on canvas'})
 await editor.waitFor()
 await editor.press('End');await editor.press('Enter');await p.keyboard.insertText('Independent copy')
 assert.match(await editor.inputValue(),/\nIndependent copy/)
 await count(7);await editor.press('Control+Enter')
 await thumb(0).click()
 assert.equal(await stage.getByText('Slide 1 artwork',{exact:true}).count(),1)
 assert.equal(await stage.getByText('Independent copy',{exact:true}).count(),0)
 const originalBox=await stage.getByText('Slide 1 artwork',{exact:true}).first().boundingBox()
 await p.mouse.click(originalBox.x+originalBox.width/2,originalBox.y+originalBox.height/2)
 await p.keyboard.press('Control+c');await p.keyboard.press('Control+v');await count(7)
 await p.keyboard.press('Control+z');await count(7)
 await thumb(6).click()
 await p.keyboard.press('Control+x');await count(6);assert.ok(!(await order()).includes(editedId))
 await p.keyboard.press('Control+v');await count(7);await checkFocus()
 assert.match(await stage.innerText(),/Independent copy/)
 console.log('PASS copy, repeated paste, cut/paste, canvas-element/text context, independent text edit, arrow navigation')
 await thumb(0).click({button:'right'})
 const menu=p.getByRole('menu',{name:'Slide actions'});await menu.waitFor()
 for(const label of ['Duplicate Slide','Copy Slide','Cut Slide','Paste Slide','Delete Slide','Move Up','Move Down'])assert.equal(await menu.getByRole('menuitem',{name:new RegExp(label)}).count(),1)
 await menu.getByRole('menuitem',{name:'Move Down'}).click()
 assert.equal((await order())[1],'slide-1')
 await p.setViewportSize({width:1440,height:1700})
 const beforeDrag=await order()
 await thumb(1).dragTo(thumb(2),{sourcePosition:{x:12,y:12},targetPosition:{x:12,y:12}})
 await p.waitForFunction(id=>document.querySelectorAll('[data-testid=slide-item]')[2]?.dataset.slideId===id,beforeDrag[1])
 await thumb(2).click({button:'right'});await menu.getByRole('menuitem',{name:/Copy Slide/}).click()
 await thumb(2).click({button:'right'});await menu.getByRole('menuitem',{name:/Paste Slide/}).click()
 await count(8)
 console.log('PASS right-click menu and drag/drop reordering')
 let deletionId=await activeId()
 confirmNext=false;await strip.locator('[data-active=true]').getByTestId('thumbnail-delete').click();await count(8)
 confirmNext=true;await strip.locator('[data-active=true]').getByTestId('thumbnail-delete').click();await count(7)
 assert.ok(!(await order()).includes(deletionId))
 await p.keyboard.press('Control+z');await count(8);assert.ok((await order()).includes(deletionId))
 await p.keyboard.press('Control+Shift+z');await count(7)
 assert.ok(!(await order()).includes(deletionId))
 await thumb(6).click();const last=await activeId();await p.keyboard.press('Delete');await count(6)
 assert.ok(!(await order()).includes(last));assert.equal(await activeId(),(await order())[5])
 await p.keyboard.press('Backspace');await count(5)
 await thumb(4).click({button:'right'});await menu.getByRole('menuitem',{name:/Delete Slide/}).click();await count(4)
 // Save and reopen through the isolated fixture's real UI and HTTP save contract.
 const remaining=await order();await p.getByRole('button',{name:'Save project',exact:true}).click()
 await p.waitForTimeout(1000)
 assert.deepEqual(record.document.pages.map(p=>p.id),remaining);assert.ok(!remaining.includes(deletionId))
 await p.reload();await stage.waitFor();await count(4);assert.deepEqual(await order(),remaining)
 await p.getByRole('button',{name:'Live Preview',exact:true}).click()
 const preview=p.getByRole('dialog',{name:'Live Preview'})
 assert.match(await preview.getByTestId('live-preview-slide-counter').innerText(),/1 \/ 4/)
 for(let i=1;i<4;i++)await preview.getByRole('button',{name:'Next slide'}).click()
 assert.equal(await preview.getByTestId('live-preview-slide-counter').innerText(),'4 / 4')
 await preview.getByRole('button',{name:'Close Live Preview'}).click()
 await p.getByTestId('tab-export').click()
 assert.match(await p.getByTestId('export-all').innerText(),/All 4 slides/)
 const downloadPromise=p.waitForEvent('download',{timeout:25000});await p.getByTestId('export-all').click()
 const download=await downloadPromise
 const path=await download.path();const names=require('node:child_process').execFileSync('unzip',['-Z1',path],{encoding:'utf8'}).trim().split('\n')
 assert.equal(names.length,4)
 // Last-slide protection uses the same UI guard and reducer, without touching the live project.
 await thumb(0).click();for(let n=3;n>=1;n--){await p.keyboard.press('Delete');await count(n)}
 const before=confirmations;await p.keyboard.press('Backspace')
 await count(1);assert.equal(confirmations,before);assert.equal(await item.nth(0).getByTestId('thumbnail-delete').isDisabled(),true)
 await thumb(0).click({button:'right'});assert.equal(await menu.getByRole('menuitem',{name:/Delete Slide/}).isDisabled(),true);assert.equal(await menu.getByRole('menuitem',{name:/Cut Slide/}).isDisabled(),true)
 assert.equal(ai,0);assert.deepEqual(errors,[])
 console.log('PASS confirmed deletion, cancel, undo/redo, nearest slide, save/reload, Live Preview, actual 4-file ZIP, last-slide protection (no AI)')
 } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1})
