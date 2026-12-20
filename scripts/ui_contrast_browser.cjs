// Shared computed-style accessibility probe. Solid colours and alpha compositing are
// measured; gradients/images are reported as unmeasured, never marked passing.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
async function scanContrast(page, selector = 'body') {
  return page.locator(selector).evaluate(root => {
    const rgba = c => {
      const m = c.match(/^rgba?\(([^)]+)\)$/)
      if (!m) return null
      const a = m[1].split(',').map(Number)
      return [a[0], a[1], a[2], a.length > 3 ? a[3] : 1]
    }
    const over = (top, bottom) => {
      const a = top[3] + bottom[3] * (1-top[3])
      return a ? [...top.slice(0,3).map((v,i)=>(v*top[3]+bottom[i]*bottom[3]*(1-top[3]))/a),a] : [0,0,0,0]
    }
    const lum = rgb => rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
    const ratio = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
    const failures=[], unmeasured=[]
    let checked=0, minRatio=Infinity
    const exclude = '[data-testid="pcv2-post-page"],[data-element-id],[data-ui-artwork],.sgtm-design,.canvas,canvas,[aria-hidden="true"],[hidden],.sr-only'
    for(const el of [root,...root.querySelectorAll('*')]) {
      if(el.closest(exclude)||el.closest(':disabled,[aria-disabled="true"]'))continue
      const cs=getComputedStyle(el), rect=el.getBoundingClientRect()
      if(!rect.width||!rect.height||cs.visibility==='hidden'||cs.display==='none')continue
      const direct=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim()
      const isInput=el.matches('input:not([type=hidden]):not([type=color]):not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select')
      const isIcon=el.matches('svg')&&el.closest('button,a,[role=button]')&&!el.closest('button,a,[role=button]').innerText?.trim()
      if(!direct&&!isInput&&!isIcon)continue
      if(el.matches('script,style,option,title,svg:not([class])'))continue
      const text=direct||el.value||el.placeholder||el.getAttribute('aria-label')||el.parentElement?.getAttribute('aria-label')||el.tagName
      let fg=rgba(cs.color), bg=[0,0,0,0], complex=false, opacity=1
      if(isInput&&!el.value&&el.placeholder)fg=rgba(getComputedStyle(el,'::placeholder').color)
      if(isIcon)fg=rgba(cs.stroke)||fg
      for(let p=el;p;p=p.parentElement){
        const s=getComputedStyle(p);opacity*=Number(s.opacity)
        if(bg[3]<.999){
          if(s.backgroundImage!=='none'){complex=true;break}
          const c=rgba(s.backgroundColor);if(c)bg=over(bg,c)
        }
      }
      if(!fg||complex||bg[3]<.99){unmeasured.push(String(text).slice(0,80));continue}
      if(opacity<.99)fg=[...fg.slice(0,3),fg[3]*opacity]
      const actual=over(fg,bg),r=ratio(actual,bg)
      const large=parseFloat(cs.fontSize)>=24||parseFloat(cs.fontSize)>=18.667&&Number(cs.fontWeight)>=700
      const threshold=isIcon||large?3:4.5
      checked++;minRatio=Math.min(minRatio,r)
      if(r+1e-5<threshold)failures.push({text:String(text).slice(0,90),tag:el.tagName,classes:(el.getAttribute('class')||'').slice(0,170),fg:cs.color,bg:bg.map(x=>Math.round(x*100)/100),ratio:Number(r.toFixed(2)),threshold})
    }
    return {checked,minRatio:Number.isFinite(minRatio)?Number(minRatio.toFixed(2)):null,failures,unmeasured}
  })
}
async function toolbarAudit(page, name, strict=false) {
  const bar=page.locator('[aria-label="Canvas tools"]').first()
  await bar.waitFor()
  const output=process.env.UI01_EVIDENCE_DIR
  if(output){fs.mkdirSync(output,{recursive:true});await bar.screenshot({path:path.join(output,`${name}-toolbar.png`)})}
  const results=[]
  const normal=await scanContrast(page,'[aria-label="Canvas tools"]')
  results.push({state:'normal',...normal})
  for(const label of ['Colours','Gradients','Textures','Patterns','Frames','Shadows']){
    const b=bar.getByRole('button',{name:label,exact:true})
    await b.hover();await page.waitForTimeout(100);results.push({state:label+' hover',...await scanContrast(page,'[aria-label="Canvas tools"]')})
    await b.click();await page.waitForTimeout(100);results.push({state:label+' selected',...await scanContrast(page,'[aria-label="Canvas tools"]')})
    await b.click()
  }
  for(const b of await bar.locator('button:not([data-common-capability])').all()){
    await b.hover();await page.waitForTimeout(100)
    results.push({state:(await b.innerText()).trim()+' hover',...await scanContrast(page,'[aria-label="Canvas tools"]')})
  }
  const first=bar.getByRole('button',{name:'Colours',exact:true})
  await first.hover();await page.mouse.down();results.push({state:'pressed',...await scanContrast(page,'[aria-label="Canvas tools"]')});await page.mouse.up();await first.click()

  await page.keyboard.press('Tab');await first.focus()
  const outline=await first.evaluate(b=>({style:getComputedStyle(b).outlineStyle,width:getComputedStyle(b).outlineWidth,color:getComputedStyle(b).outlineColor}))
  if(strict){
    const original=page.viewportSize()
    for(const [width,height] of [[768,1024],[390,844]]){
      await page.setViewportSize({width,height});await page.waitForTimeout(200)
      const responsive=await scanContrast(page,'[aria-label="Canvas tools"]')
      results.push({state:width+'px',...responsive})
      if(output)await bar.screenshot({path:path.join(output,`${name}-${width}-toolbar.png`)})
    }
    await page.setViewportSize(original)
    await bar.evaluate(el=>{const b=document.createElement('button');b.id='ui01-disabled';b.disabled=true;b.textContent='Disabled fixture';el.append(b)})
    assert.ok(await page.locator('#ui01-disabled').evaluate(e=>getComputedStyle(e).cursor==='not-allowed'&&Number(getComputedStyle(e).opacity)<1))
    await page.locator('#ui01-disabled').evaluate(e=>e.remove())
  }
  // Explicitly detect deliberately failing rendered fixture; do not add it to runtime.
  await bar.evaluate(el=>{ const b=document.createElement('button');b.id='ui01-invalid';b.textContent='Invalid contrast fixture';b.style.cssText='color:#eeeeee!important;background:#ffffff!important';el.append(b) })
  const invalid=await scanContrast(page,'#ui01-invalid')
  await page.locator('#ui01-invalid').evaluate(el=>el.remove())
  assert.ok(invalid.failures.length,'contrast detector must reject low-contrast fixture')
  console.log('UI01 toolbar',name,JSON.stringify({results,outline,invalid:invalid.failures}))
  if(strict){for(const r of results){assert.ok(r.checked>0,r.state+' nothing checked');assert.deepEqual(r.failures,[],r.state+' contrast');assert.deepEqual(r.unmeasured,[],r.state+' unresolved colour')} assert.notEqual(outline.style,'none')}
}
module.exports={scanContrast,toolbarAudit}
