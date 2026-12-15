import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeText,makeShape,makeImage} from './ops'
import {colorFields,colorLightnessChange,harmonyColor,HARMONIES,normalizeColor,pageColors,recolorPage} from './creativeColors'
import {parsePostDocument,serializePostDocument,type PostDocument,type PostPage,type PostElement} from '../postDocument'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'

function seed():PostDocument{
 const doc=createCarouselDocument({layouts:['cover']})
 doc.pages[0].background={kind:'solid',color:'#fbf8f1'}
 const baseStyle=makeText(doc.format).style
 const text=makeText(doc.format,{id:'text',name:'Header',content:'Kelly',style:{...baseStyle,color:'#29372f',stroke:{color:'#a38a5388',width:.001},shadow:{color:'#22222280',blur:.01,offsetX:0,offsetY:0}},box:{fill:{kind:'gradient',angle:45,stops:[{offset:0,color:'#f5eee3'},{offset:1,color:'#e8ded0'}]},stroke:{width:.001,color:'#a38a53'}}})
 doc.pages[0].elements=[text,
 makeText(doc.format,{id:'duplicate',style:{...baseStyle,color:'#29372f'}}),
 makeShape({id:'shape',fill:'#e8ded0',stroke:{color:'#a38a53',width:.002}}),
 makeImage({id:'photo',source:{kind:'asset',url:'/photo.webp'},mask:'circle',frameFill:'#d7c5af',zoom:1.3}),
 makeShape({id:'locked',locked:true,fill:'#29372f'}),makeShape({id:'hidden',visible:false,fill:'#29372f'}),
 {...makeShape({id:'group'}),type:'group',children:[makeShape({id:'child',fill:'#abc'}),makeShape({id:'locked-child',locked:true,fill:'#abc'})]} as PostElement,
 makeText(doc.format,{id:'token',style:{...baseStyle,color:{token:'brand.primary',fallback:'#123456'}}}),
 ]
 return doc
}
const get=(page:PostPage,owner:string|null)=>colorFields(page).find(f=>f.owner===owner)!
describe('coordinated colour editing',()=>{
 it('enumerates editable paints including gradients, borders, shadows, group children and clipped frame fill',()=>{
  const p=seed().pages[0],fields=colorFields(p)
  expect(fields.some(f=>f.label.includes('gradient 2'))).toBe(true)
  expect(fields.some(f=>f.label.includes('shadow'))).toBe(true)
  expect(fields.some(f=>f.owner==='photo'&&f.label.includes('frame'))).toBe(true)
  expect(fields.filter(f=>f.owner==='group')).toHaveLength(1)
  expect(fields.filter(f=>f.owner==='locked'||f.owner==='hidden')).toHaveLength(0)
 })
 it('retains paint identities after layer order changes',()=>{
  const p=seed().pages[0],key=get(p,'text').key
  const reordered={...p,elements:[...p.elements].reverse()}
  expect(get(reordered,'text').key).toBe(key)
  const next=recolorPage(reordered,key,'#aa5588','element')
  expect(get(next,'text').color).toBe('#aa5588')
  expect(get(next,'duplicate').color).toBe('#29372f')
 })
 it('changes exactly one field in individual mode, even if another has the same colour',()=>{
  const p=seed().pages[0],start=structuredClone(p)
  const next=recolorPage(p,get(p,'text').key,'#ba6378','element')
  expect(next).toEqual({...p,elements:[{...p.elements[0],style:{...(p.elements[0] as any).style,color:'#ba6378'}},...p.elements.slice(1)]})
  expect(p).toEqual(start)
 })
 it('coordinates duplicate colours, backgrounds, frames and accents without editing photos or geometry',()=>{
  const p=seed().pages[0],target=get(p,'text')
  const next=recolorPage(p,target.key,'#624d80','theme')
  expect(get(next,'text').color).toBe('#624d80')
  expect(get(next,'duplicate').color).toBe('#624d80')
  expect(get(next,null).color).not.toEqual(get(p,null).color)
  expect(get(next,'shape').color).not.toEqual(get(p,'shape').color)
  const image=next.elements[3] as any,old=p.elements[3] as any
  expect(image.frameFill).not.toEqual(old.frameFill)
  expect({...image,frameFill:old.frameFill}).toEqual(old)
  expect(next.elements[4]).toEqual(p.elements[4])
  expect(next.elements[5]).toEqual(p.elements[5])
  expect((next.elements[6] as any).children[1]).toEqual((p.elements[6] as any).children[1])
  expect(colorFields(next).find(f=>f.label.includes('outline'))?.color.slice(7)).toBe('88')
  expect(colorFields(next).find(f=>f.label.includes('shadow'))?.color.slice(7)).toBe('80')
  for(const f of colorFields(next))expect(normalizeColor(f.color)).not.toBeNull()
 })
 it('offers 16 tonal harmonies that keep existing perceived lightness',()=>{
  expect(HARMONIES).toHaveLength(16)
  const p=seed().pages[0],target=get(p,'text')
  const colors=HARMONIES.map(h=>harmonyColor(target.color,h.seed))
  expect(new Set(colors).size).toBe(16)
  for(const c of colors){
   expect(colorLightnessChange(target.color,c)).toBeLessThan(.015)
   const p2=recolorPage(p,target.key,c,'theme')
   expect(colorLightnessChange(get(p,null).color,get(p2,null).color)).toBeLessThan(.015)
   expect(pageColors(p2)).not.toEqual(pageColors(p))
  }
 })
 it('preserves gradient stops and pattern shape and opacity',()=>{
  const p=seed().pages[0]
  p.background={kind:'pattern',pattern:'diagonal',scale:2,color:'#a38a53',background:'#f5eee3'}
  const next=recolorPage(p,get(p,null).key,'#b6d8df','theme')
  expect(next.background).toMatchObject({kind:'pattern',pattern:'diagonal',scale:2,background:'#b6d8df'})
  expect((next.elements[0] as any).box.fill).toMatchObject({kind:'gradient',angle:45,stops:[{offset:0},{offset:1}]})
 })
 it('resolves brand kit colours locally, preserves invalid/no-op calls and the global brand kit',()=>{
  const p=seed().pages[0],tokens={'brand.primary':'#aabbcc'},field=colorFields(p,tokens).find(f=>f.owner==='token')!
  expect(field.color).toBe('#aabbcc')
  const next=recolorPage(p,field.key,'#456789','element',tokens)
  expect(get(next,'token').color).toBe('#456789')
  expect(tokens['brand.primary']).toBe('#aabbcc')
  expect(recolorPage(p,'missing','#445566','theme')).toBe(p)
  expect(recolorPage(p,field.key,'bad','theme')).toBe(p)
  expect(recolorPage(p,field.key,'#aabbcc','theme',tokens)).toBe(p)
 })
 it('supports palette application as one undoable and serializable document edit',()=>{
  const doc=seed(),p=doc.pages[0],next=recolorPage(p,get(p,'text').key,'#7c446b','theme')
  const state=editorReducer(initialState(doc,'ink'),{type:'commitDoc',doc:{...doc,pages:[next]}})
  expect(state.past).toHaveLength(1)
  expect(state.doc.pages[0]).toEqual(next)
  const parsed=parsePostDocument(serializePostDocument(state.doc));expect(parsed.ok,JSON.stringify(parsed)).toBe(true)
  expect(editorReducer(state,{type:'undo'}).doc.pages[0]).toEqual(p)
 })
})
