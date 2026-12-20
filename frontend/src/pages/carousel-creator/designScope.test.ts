import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from '../../lib/carousel/document'
import {makeText,makeShape,makeImage} from '../../lib/carousel/ops'
import {applyScopedDesign,type ScopeRequest} from './designScope'
import {initialState,editorReducer} from './editorState'
import {assertValidPostDocument,type TextElement} from '../../lib/postDocument'

function fixture(){
  const doc=createCarouselDocument({title:'Fixture',layouts:['title_body','title_body','title_body']})
  doc.pages=doc.pages.map((p,i)=>({...p,elements:[
    makeText(doc.format,{id:'h'+i,name:'Headline',role:'primary_headline',content:'Heading '+i,style:{...makeText(doc.format).style,fontFamily:i===0?'Georgia':i===1?{token:'brand.font.heading',fallback:'Arial'}:'Custom Font'}}),
    makeText(doc.format,{id:'b'+i,name:'Body',role:'body_text',content:'Body '+i,style:{...makeText(doc.format).style,fontFamily:'Arial'}}),
    makeShape({id:'s'+i,role:'decorative',fill:'#123456'}),
    makeImage({id:'logo'+i,role:'brand_logo',lockAspect:true,source:{kind:'asset',url:'/uploads/1/logo'+i+'.png',assetId:i+1}}),
  ]}))
  return doc
}
const request=(d:ReturnType<typeof fixture>,over:Partial<ScopeRequest>={}):ScopeRequest=>({pageId:d.pages[0].id,elementId:'h0',scope:'all',property:'font',pageIds:[],textTarget:'headings',replaceOverrides:false,...over})
const font=(d:ReturnType<typeof fixture>,i:number,j:number)=>(d.pages[i].elements[j] as TextElement).style.fontFamily
describe('carousel scoped design operations',()=>{
  it('preserves custom fonts, body text and unrelated properties, updates brand-linked headings only',()=>{
    const d=fixture(),r=applyScopedDesign(d,request(d))
    expect(font(r.doc,1,0)).toBe('Georgia')
    expect(font(r.doc,2,0)).toBe('Custom Font')
    expect(font(r.doc,1,1)).toBe('Arial')
    expect(r.skipped).toBe(1)
    expect(r.doc.pages.map(p=>p.elements.map(e=>e.id))).toEqual(d.pages.map(p=>p.elements.map(e=>e.id)))
    expect(r.doc.pages[1].elements[1]).toBe(d.pages[1].elements[1])
    assertValidPostDocument(r.doc)
  })
  it('explicit selected slides, body scope, current slide and selected-element-only preserve other slides',()=>{
    const d=fixture()
    const target=applyScopedDesign(d,request(d,{scope:'selected',pageIds:[d.pages[2].id],textTarget:'body',replaceOverrides:true})).doc
    expect(font(target,2,1)).toBe('Georgia');expect(font(target,1,1)).toBe('Arial');expect(font(target,2,0)).toBe('Custom Font')
    const single=applyScopedDesign(d,request(d,{scope:'slide',textTarget:'body',replaceOverrides:true})).doc
    expect(font(single,0,1)).toBe('Georgia');expect(single.pages[1]).toBe(d.pages[1])
    expect(applyScopedDesign(d,request(d,{scope:'element'})).doc).toBe(d)
  })
  it('scoped changes are a single undo/redo transaction and do not modify project identity',()=>{
    const d=fixture(),next=applyScopedDesign(d,request(d,{replaceOverrides:true})).doc
    const s=editorReducer(initialState(d,'forest'),{type:'commitDoc',doc:next})
    expect(s.past).toHaveLength(1)
    expect(editorReducer(s,{type:'undo'}).doc).toEqual(d)
    expect(editorReducer(editorReducer(s,{type:'undo'}),{type:'redo'}).doc).toEqual(next)
    expect(next.id).toBe(d.id)
  })
  it('logo scope changes only the logo reference, retaining independent geometry, text, slide identity',()=>{
    const d=fixture(),r=applyScopedDesign(d,request(d,{elementId:'logo0',property:'logo',replaceOverrides:true})).doc
    expect(r.pages[1].elements[3]).toEqual({...d.pages[1].elements[3],source:{kind:'asset',url:'/uploads/1/logo0.png',assetId:1}})
    expect(r.pages[1].elements[0]).toBe(d.pages[1].elements[0])
  })
})
