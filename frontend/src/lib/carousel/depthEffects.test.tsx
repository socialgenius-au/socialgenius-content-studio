import {describe,it,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {createCarouselDocument} from './document'
import {makeImage,makeShape,makeText} from './ops'
import {parsePostDocument,serializePostDocument,validatePostDocument,type PostDocument} from '../postDocument'
import {DEPTH_STYLES,changeDepth,depthPreset,depthFilterMarkup,surpriseColor,recommendedColors} from './depthEffects'
import {editorReducer,initialState} from '../../pages/carousel-creator/editorState'
import PostRenderer from '../../pages/post-creator-v2/canvas/PostRenderer'
import {templateDocumentFrom} from './templates'
import {createFakeBackend} from './serverStore.fake'
import {slideToSvg} from './svgExport'
import {colorFields,recolorPage} from './creativeColors'

const fixture=():PostDocument=>{
 const doc=createCarouselDocument({layouts:['cover']})
 const page={...doc.pages[0],background:{kind:'solid' as const,color:'#cf9c33'},elements:[
  makeShape({id:'shape',shape:'ellipse',fill:'#284d6f'}),
  makeText(doc.format,{id:'text',content:'Depth'}),
  makeImage({id:'image',mask:'circle',source:{kind:'asset',url:'/photo.png'}})
 ]}
 return {...doc,pages:[page]}
}

describe('Intelligent shadow/depth effects',()=>{
 for(const {id,label} of DEPTH_STYLES)it(label+' persists and uses same resolved SVG filter on canvas and SVG export',async()=>{
   const doc=fixture(),page=doc.pages[0],effect=depthPreset(page,id)
   doc.pages[0]=changeDepth(page,'shape',effect)
   const result=parsePostDocument(serializePostDocument(doc))
   expect(result.ok).toBe(true)
   expect(doc.pages[0].elements[0].depthEffect).toEqual(effect)
   const html=renderToStaticMarkup(<PostRenderer document={doc}/>)
   expect(html).toContain('filter:url(#sg-depth-')
   expect(html).toContain('feFlood')
   const {svg}=await slideToSvg(doc,0,{measure:(_f,t)=>t.length*20,loadImage:async()=>null})
   expect(svg).toContain('<g filter="url(#depth')
   expect(svg).toContain('feFlood')
   if(id==='inner')expect(svg).toContain('operator="out"')
   if(id==='layered')expect(svg.match(/<feFlood/g)?.length).toBe(2)
 })
 it('links direction and respects unlinked overrides, with rejoin and reset',()=>{
   let p=fixture().pages[0]
   p=changeDepth(p,'shape',depthPreset(p,'soft'))
   p=changeDepth(p,'text',depthPreset(p,'hard'))
   p=changeDepth(p,'image',{...depthPreset(p,'inner'),linked:false,direction:180})
   p=changeDepth(p,'shape',{...p.elements[0].depthEffect!,direction:360})
   expect(p.elements.map(e=>e.depthEffect?.direction)).toEqual([360,360,180])
   p=changeDepth(p,'image',{...p.elements[2].depthEffect!,linked:true})
   expect(p.elements.map(e=>e.depthEffect?.direction)).toEqual([360,360,360])
   p=changeDepth(p,'image',undefined)
   expect(p.elements[2].depthEffect).toBeUndefined()
   expect(p.elements[2]).toMatchObject({mask:'circle'})
 })
 it('stores arbitrary independent and experimental colours unchanged, coordinated recommendations, and every control',()=>{
   const doc=fixture(),p=doc.pages[0],effect=depthPreset(p,'glow')
   expect(recommendedColors(p,'glow')).toContain(effect.color)
   const a=changeDepth(p,'shape',{...effect,mode:'independent',color:'#ff00ff',distance:.01,blur:.02,spread:.03,opacity:.4,direction:270,linked:false})
   const b=changeDepth(a,'text',{...effect,mode:'experimental',color:'#00ff00'})
   expect(b.elements[0]).toEqual(a.elements[0])
   expect(b.background).toEqual(p.background)
   expect(b.elements[1].depthEffect?.color).toBe('#00ff00')
   expect(surpriseColor(()=>.5)).toBe('#800000')
   const markup=depthFilterMarkup('test',a.elements[0].depthEffect!,1000,1000,1000)
   expect(markup).toContain('radius="30"')
   expect(markup).toContain('stdDeviation="10"')
   expect(markup).toContain('dy="-10"')
   expect(markup).toContain('flood-opacity="0.4"')
   expect(markup).toContain('flood-color="#ff00ff"')
   expect(validatePostDocument({...doc,pages:[b]}).ok).toBe(true)
   expect(validatePostDocument({...doc,pages:[changeDepth(p,'shape',{...effect,blur:.2})]}).ok).toBe(false)
 })
 it('follows design palette only for coordinated shadow colours',()=>{
   let p=fixture().pages[0]
   p=changeDepth(p,'shape',depthPreset(p,'soft'))
   p=changeDepth(p,'text',{...depthPreset(p,'hard'),mode:'experimental',color:'#ff00ff'})
   p=changeDepth(p,'image',{...depthPreset(p,'glow'),mode:'independent',color:'#00ff00'})
   const next=recolorPage(p,colorFields(p)[0].key,'#a01a5c','theme')
   expect(next.elements[0].depthEffect?.color).not.toBe(p.elements[0].depthEffect?.color)
   expect(next.elements[1].depthEffect).toEqual(p.elements[1].depthEffect)
   expect(next.elements[2].depthEffect).toEqual(p.elements[2].depthEffect)
 })
 it('uses existing undo/redo, saved document and template copy with fresh IDs',async()=>{
   const doc=fixture(),p=doc.pages[0],effect=depthPreset(p,'floating')
   let state=initialState(doc,'ink')
   const next={...doc,pages:[changeDepth(p,'image',effect)]}
   state=editorReducer(state,{type:'commitDoc',doc:next,activeSlideId:p.id})
   state=editorReducer(state,{type:'undo'})
   expect(state.doc.pages[0].elements[2].depthEffect).toBeUndefined()
   state=editorReducer(state,{type:'redo'})
   expect(state.doc.pages[0].elements[2].depthEffect).toEqual(effect)
   const server=createFakeBackend().serverFor(1)
   await server.create(state.doc,{themeId:'ink'})
   const opened=await server.get(state.doc.id)
   expect(opened.document.pages[0].elements[2].depthEffect).toEqual(effect)
   const tpl=templateDocumentFrom(opened.document)
   expect(tpl.pages[0].elements[2].id).not.toBe(p.elements[2].id)
   expect(tpl.pages[0].elements[2].depthEffect).toEqual(effect)
 })
})
