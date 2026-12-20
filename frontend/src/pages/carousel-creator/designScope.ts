// CAROUSEL-SPECIFIC: copy only deliberately chosen design properties, never
// content, geometry, project links, slide IDs or image pixels (except logo source).
import type { BrandTokens, PostDocument, PostElement, PostPage, TextElement } from '../../lib/postDocument'
import { findElementDeep, touch } from '../../lib/carousel/ops'
import { inferredTextRole } from '../../lib/carousel/textRoles'
import { colorFields, recolorPage } from '../../lib/carousel/creativeColors'
export type DesignScope='element'|'slide'|'selected'|'all'
export type ScopeProperty='font'|'textColour'|'typography'|'depth'|'opacity'|'fill'|'pattern'|'texture'|'frame'|'background'|'palette'|'logo'|'imageOpacity'|'shapeOpacity'|'textOpacity'|'textShapeOpacity'|'readability'
export type TextTarget='corresponding'|'headings'|'body'
export interface ScopeRequest {
  pageId:string; elementId:string|null; scope:DesignScope; pageIds:string[]; property:ScopeProperty
  textTarget:TextTarget; replaceOverrides:boolean; tokens?:BrandTokens
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const isToken=(v:unknown):boolean=>!!v&&typeof v==='object'&&'token' in v
const hasOverride=(v:unknown)=>v!==undefined&&v!==null&&!isToken(v)
const copy=<T,>(v:T):T=>v===undefined?v:structuredClone(v)
const heading=(e:TextElement)=>['H','HERO'].includes(inferredTextRole(e)??'')
const body=(e:TextElement)=>['body_text','supporting_text'].includes(e.role)||inferredTextRole(e)==='C'
export function availableScopeProperties(el:PostElement|undefined): {value:ScopeProperty;label:string}[] {
  if(!el)return [{value:'background',label:'Background colour / gradient'},{value:'pattern',label:'Background pattern'},{value:'texture',label:'Background texture'},{value:'frame',label:'Canvas border'},{value:'palette',label:'Coordinated palette'}]
  const base:{value:ScopeProperty;label:string}[]=[{value:'opacity',label:'Opacity'},{value:'depth',label:'Shadow / depth'}]
  if(el.type==='text')return [{value:'font',label:'Font family'},{value:'textColour',label:'Text colour'},{value:'typography',label:'Typography (font, size, weight, spacing)'},{value:'textOpacity',label:'Text opacity'},{value:'textShapeOpacity',label:'Text shape opacity'},{value:'readability',label:'Readability halo'},...base]
  if(el.type==='shape')return [{value:'fill',label:'Fill / gradient'},{value:'pattern',label:'Pattern'},{value:'texture',label:'Texture'},{value:'frame',label:'Border'},...base]
  if(el.type==='image')return [...(el.role==='brand_logo'?[{value:'logo' as const,label:'Logo artwork'}]:[]),{value:'frame',label:'Border'},{value:'imageOpacity',label:'Image opacity'},{value:'shapeOpacity',label:'Image shape fill opacity'},...base]
  return base
}
/** Non-overwrite mode conservatively skips every populated literal or effect.
 * Older documents lack override provenance; never guess that a differing
 * literal is a default. User may explicitly opt in to replacing such values. */
export function applyScopedDesign(doc:PostDocument,r:ScopeRequest):{doc:PostDocument;changed:number;skipped:number} {
  const sourcePage=doc.pages.find(p=>p.id===r.pageId)
  const source=sourcePage&&findElementDeep(sourcePage.elements,r.elementId)
  if(!sourcePage||r.elementId&&!source||!availableScopeProperties(source).some(p=>p.value===r.property))return {doc,changed:0,skipped:0}
  let changed=0,skipped=0
  if(r.scope==='element')return {doc,changed,skipped}
  const targets=new Set(r.scope==='all'?doc.pages.map(p=>p.id):r.scope==='selected'?r.pageIds:[r.pageId])
  const replace=(value:unknown,old:unknown)=>{
    if(same(value,old))return old
    if(!r.replaceOverrides&&hasOverride(old)){skipped++;return old}
    changed++;return copy(value)
  }
  const pageStyle=(p:PostPage):PostPage=>{
    if(p===sourcePage)return p
    if(r.property==='background'){
      if(sourcePage.background.kind==='image'||p.background.kind==='image'){skipped++;return p}
      const old=p.background, linked=old.kind==='solid'&&isToken(old.color)
      if(same(old,sourcePage.background))return p
      if(!r.replaceOverrides&&!linked){skipped++;return p}
      changed++;return {...p,background:copy(sourcePage.background)}
    }
    if(r.property==='palette'){
      if(!r.replaceOverrides){skipped++;return p} // existing local palette operations change literal colours; explicit consent required.
      const seed=colorFields(sourcePage,r.tokens).find(f=>f.owner===null)
      const anchor=colorFields(p,r.tokens).find(f=>f.owner===null)
      if(!seed||!anchor)return p
      const next=recolorPage(p,anchor.key,seed.color,'theme',r.tokens)
      if(!same(next,p))changed++
      return next
    }
    const key=r.property==='pattern'?'artisticPattern':r.property==='texture'?'texture':'creativeFrame'
    const v=replace(sourcePage[key],p[key])
    return v===p[key]?p:{...p,[key]:v}
  }
  const matching=(e:PostElement)=>{
    if(!source||e.type!==source.type||e.id===source.id)return false
    if(e.type==='text'&&source.type==='text'){
      if(r.textTarget==='headings')return heading(e)
      if(r.textTarget==='body')return body(e)
    }
    return e.role===source.role
  }
  const elements=(els:PostElement[]):PostElement[]=>els.map(e=>{
    if(e.locked||!e.visible)return e
    let next=e
    if(source&&matching(e)){
      const property=r.property
      if(e.type==='text'&&source.type==='text'&&['font','textColour','typography'].includes(property)){
        const keys=(property==='font'?['fontFamily']:property==='textColour'?['color']:['fontFamily','fontSize','fontWeight','italic','lineHeight','letterSpacing','align']) as (keyof TextElement['style'])[]
        const style={...e.style}
        for(const k of keys)Object.assign(style,{[k]:replace(source.style[k],e.style[k])})
        if(!same(style,e.style))next={...e,style}
      }else if(e.type==='image'&&source.type==='image'&&property==='imageOpacity'&&source.composition?.imageOpacity!==undefined){
        const value=replace(source.composition.imageOpacity,e.composition?.imageOpacity)
        if(value!==e.composition?.imageOpacity)next={...e,composition:{...(e.composition??{mode:'independent'}),imageOpacity:value as number}}
      }else if(e.type==='image'&&source.type==='image'&&property==='shapeOpacity'&&e.composition?.mode==='shape'&&e.composition.container&&source.composition?.mode==='shape'&&source.composition.container){
        const value=replace(source.composition.container.fillOpacity,e.composition.container.fillOpacity)
        if(value!==e.composition.container.fillOpacity)next={...e,composition:{...e.composition,container:{...e.composition.container,fillOpacity:value as number}}}
      }else if(e.type==='text'&&source.type==='text'&&['textOpacity','textShapeOpacity','readability'].includes(property)){
        const key=property==='textShapeOpacity'?'boxOpacity':property==='textOpacity'?'textOpacity':'readability'
        const old=e.composition?.[key],v=source.composition?.[key]
        if(v!==undefined&&(key!=='boxOpacity'||e.composition?.mode==='shape')){
          const value=replace(v,old)
          if(value!==old)next={...e,composition:{...(e.composition??{mode:'independent'}),[key]:value}}
        }
      }else{
        const key=property==='pattern'?'artisticPattern':property==='frame'?'creativeFrame':property==='depth'?'depthEffect':property==='logo'?'source':property
        const old=(e as unknown as Record<string,unknown>)[key],v=(source as unknown as Record<string,unknown>)[key]
        // No QR source substitution, and no property values to remove by accident.
        if(v!==undefined&&!(property==='logo'&&(e.role!=='brand_logo'||source.type!=='image'||source.source.kind!=='asset'))){
          const value=replace(v,old)
          if(value!==old)next={...e,[key]:value} as PostElement
        }
      }
    }
    if(next.type==='group'){const previous=next.children,children=elements(previous);if(children.some((v,i)=>v!==previous[i]))next={...next,children}}
    return next
  })
  const pages=doc.pages.map(p=>{
    if(!targets.has(p.id))return p
    if(!source)return pageStyle(p)
    const next=elements(p.elements)
    return next.some((e,i)=>e!==p.elements[i])?{...p,elements:next}:p
  })
  return {doc:pages.some((p,i)=>p!==doc.pages[i])?touch({...doc,pages}):doc,changed,skipped}
}
