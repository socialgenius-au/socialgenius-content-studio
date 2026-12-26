import { describe, expect, it } from 'vitest'
import { assertValidPostDocument } from '../../lib/postDocument'
import { emptyKit, kitIdOf } from '../../lib/carousel/brandKit'
import { GUIDED_POST_NOTE, GUIDED_STYLES, WIZARD_FORMATS, guidedDocument } from './guidedPost'
import { workflowOf } from './workflow'
const sample={topic:'Brand power',audience:'Restaurant owners',goal:'Build Brand Power',painPoint:'Recognition',headline:'Turn packaging into brand power',supporting:'Your packaging carries your promise.',cta:'Contact us',tone:'Professional',caption:'Build your brand.',logoId:'logo'}
describe('guided post creation',()=>{
  it('creates four distinct valid editable alternatives using supported formats and the exact approved copy',()=>{
    for(const format of WIZARD_FORMATS){
      const docs=GUIDED_STYLES.map(s=>guidedDocument(sample,format,s,null))
      expect(new Set(docs.map(d=>d.id)).size).toBe(4)
      for(const d of docs){
        assertValidPostDocument(d)
        expect(d.format).toMatchObject({width:format.width,height:format.height,platformKey:format.platformKey,formatKey:format.formatKey})
        expect(d.provenance.note).toBe(GUIDED_POST_NOTE)
        expect(d.pages).toHaveLength(1)
        expect(d.pages[0].elements.flatMap(e=>e.type==='text'?[e.content]:[])).toEqual([sample.headline,sample.supporting,sample.cta])
        expect(d.pages[0].elements.every(e=>!e.locked)).toBe(true)
        expect(workflowOf(d).insights.painPoints).toBe(sample.painPoint)
        expect(d.context.message?.socialCaption).toBe(sample.caption)
      }
      expect(new Set(docs.map(d=>JSON.stringify(d.pages[0].background))).size).toBe(4)
    }
  })
  it('applies the chosen account brand and its original logo as a separate layer',()=>{
    const kit={id:19,name:'Smplee',kit:{...emptyKit(),colors:{primary:'#501E32',background:'#F9EFE8',text:'#501E32'},logos:[{id:'logo',label:'Original logo',asset_id:25,url:'/uploads/logo.png'}]}}
    const d=guidedDocument(sample,WIZARD_FORMATS[0],GUIDED_STYLES[0],kit)
    assertValidPostDocument(d)
    expect(kitIdOf(d)).toBe(19)
    expect(d.pages[0].elements.find(e=>e.role==='brand_logo')).toMatchObject({type:'image',source:{kind:'asset',assetId:25},locked:false})
    expect(d.pages[0].background).toMatchObject({kind:'solid',color:{token:'brand.background'}})
  })
  it('omits optional copy instead of inserting sample wording or fake logos',()=>{
    const d=guidedDocument({...sample,cta:'',supporting:'',logoId:''},WIZARD_FORMATS[0],GUIDED_STYLES[0],null)
    expect(d.pages[0].elements.flatMap(e=>e.type==='text'?[e.content]:[])).toEqual([sample.headline])
    expect(d.pages[0].elements.some(e=>e.type==='image')).toBe(false)
  })
})
