// AICD-04: native resource extraction and temporary sample styling. No document
// creation, content generation, library writes, layout reflow or new renderer.
import { resolveColor, resolveFont, validatePostDocument, type Background, type ColorRef, type Paint, type PostDocument, type PostPage, type PostElement, type TextStyle } from '../../lib/postDocument'
import { contrastPenalty, contrastIssues, repairContrast } from './directorContrast'
import { contrastRatio } from '../../lib/carousel/brandKit'
import { CREATIVE_FONTS } from '../../lib/carousel/creativeFonts'
import { sameDesign, type DesignRef } from './artisticStyles'
import type { DirectorContext } from './communicationPurposes'

export const CREATIVE_CATEGORIES = [
  {id:'layout',label:'Overall Design & Layout'},
  {id:'fonts',label:'Fonts'},
  {id:'background',label:'Background Colours'},
  {id:'fontColors',label:'Font Colours'},
] as const
export type CreativeCategory = typeof CREATIVE_CATEGORIES[number]['id']
export type CreativeChoice = { mode:'manual'|'ai'; ref:DesignRef|null }
export type CreativeChoices = Record<CreativeCategory,CreativeChoice|null>
export const emptyCreativeChoices = ():CreativeChoices => ({layout:null,fonts:null,background:null,fontColors:null})
const clone = <T,>(v:T):T => structuredClone(v)
export const designKey = (ref:DesignRef) => JSON.stringify([ref.libraryTemplateId,ref.collectionId,ref.collectionVersion,ref.templateId])
export const choiceSource = (resources:CreativeResource[], choice:CreativeChoice|null) =>
  choice?.ref ? resources.find(r=>sameDesign(r.ref,choice.ref!)) : undefined

type Typography = Pick<TextStyle,'fontFamily'|'fontSize'|'fontWeight'|'italic'|'lineHeight'|'letterSpacing'>
export interface TextResource { key:string; role:PostElement['role']; typography:Typography; color:ColorRef }
type Surface = Exclude<Background,{kind:'image'}> | {kind:'image-overlay';color:ColorRef}
interface BackgroundResource { surface:Surface|null; paints:Record<string,Paint>; colors:string[] }
export interface CreativeResource {
  ref:DesignRef; name:string; thumbnail?:string; document:PostDocument
  text:TextResource[]; background:BackgroundResource
}
interface TextBinding {key:string;role:PostElement['role'];style:TextStyle}
function textBindings(page:PostPage):TextBinding[] {
  const rows:TextBinding[]=[], counts=new Map<string,number>()
  const walk=(elements:PostElement[])=>elements.forEach(e=>{
    if(!e.visible)return
    if(e.type==='group'){walk(e.children);return}
    const style=e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined
    if(!style)return
    const index=counts.get(e.role)??0
    counts.set(e.role,index+1);rows.push({key:e.role+':'+index,role:e.role,style})
  })
  walk(page.elements);return rows
}
function typography(s:TextStyle):Typography {
  return {fontFamily:clone(s.fontFamily),fontSize:s.fontSize,fontWeight:s.fontWeight,italic:s.italic,lineHeight:s.lineHeight,letterSpacing:s.letterSpacing}
}
function surfaceOf(page:PostPage):Surface|null {
  const b=page.background
  return b.kind==='image' ? b.overlay?{kind:'image-overlay',color:clone(b.overlay.color)}:null : clone(b)
}
const isGradient=(p:Paint):p is Extract<Paint,{kind:'gradient'}>=>typeof p==='object'&&'kind' in p
function paintColors(p:Paint):string[] {
  return isGradient(p)?p.stops.map(s=>resolveColor(s.color)):[resolveColor(p)]
}
function surfaceColors(s:Surface|null):string[]{
  if(!s)return []
  if(s.kind==='gradient')return paintColors(s)
  if(s.kind==='pattern')return [resolveColor(s.background),resolveColor(s.color)]
  return [resolveColor(s.color)]
}
interface PaintBinding {key:string;get:()=>Paint;set:(p:Paint)=>void}
/** Match safe existing surface/decorative slots by semantic role, element type,
 * shape and occurrence. Never copy geometry, images, patterns or text styling. */
function paintBindings(page:PostPage):PaintBinding[] {
  const rows:PaintBinding[]=[],counts=new Map<string,number>()
  const add=(key:string,value:Paint|undefined,set:(p:Paint)=>void,solidOnly=false)=>{
    if(value===undefined)return
    rows.push({key,get:()=>value,set:p=>{
      if(solidOnly&&isGradient(p))return
      set(clone(p))
    }})
  }
  const color=(key:string,value:ColorRef|undefined,set:(p:ColorRef)=>void)=>add(key,value,p=>{if(!isGradient(p))set(p)},true)
  const overlays=(prefix:string,e:Pick<PostPage,'texture'|'artisticPattern'|'creativeFrame'>)=>{
    if(e.texture)color(prefix+':texture',e.texture.tint,p=>{e.texture!.tint=p})
    if(e.artisticPattern){
      color(prefix+':patternGround',e.artisticPattern.ground,p=>{e.artisticPattern!.ground=p})
      e.artisticPattern.colors.forEach((c,i)=>color(prefix+':pattern:'+i,c,p=>{e.artisticPattern!.colors[i]=p}))
    }
    if(e.creativeFrame){
      color(prefix+':framePrimary',e.creativeFrame.primary,p=>{e.creativeFrame!.primary=p})
      color(prefix+':frameAccent',e.creativeFrame.accent,p=>{e.creativeFrame!.accent=p})
    }
  }
  overlays('page',page)
  const walk=(elements:PostElement[])=>elements.forEach(e=>{
    if(!e.visible)return
    if(e.type==='group'){walk(e.children);return}
    const identity=e.type+':'+e.role+(e.type==='shape'?':'+e.shape:'')
    const idx=counts.get(identity)??0;counts.set(identity,idx+1)
    const key=identity+':'+idx
    if(e.type==='shape'){
      add(key+':fill',e.fill,p=>{e.fill=p})
      color(key+':stroke',e.stroke?.color,p=>{e.stroke!.color=p})
      overlays(key,e)
    }else if(e.type==='text'&&e.box){
      add(key+':boxFill',e.box.fill,p=>{e.box!.fill=p})
      color(key+':boxStroke',e.box.stroke?.color,p=>{e.box!.stroke!.color=p})
    }else if(e.type==='image'){
      color(key+':frameFill',e.frameFill,p=>{e.frameFill=p})
      if(e.composition?.container){
        const c=e.composition.container
        add(key+':container',c.fill,p=>{c.fill=p})
        color(key+':containerBorder',c.border?.color,p=>{c.border!.color=p})
        overlays(key+':container',c)
      }
      overlays(key,{creativeFrame:e.creativeFrame})
    }
  })
  walk(page.elements);return rows
}
export function extractCreativeResource(ref:DesignRef,name:string,document:PostDocument,thumbnail?:string):CreativeResource {
  if(document.pages.length!==1||!validatePostDocument(document).ok)throw Error('Invalid native post design')
  const page=document.pages[0],surface=surfaceOf(page)
  const paints=Object.fromEntries(paintBindings(page).map(b=>[b.key,clone(b.get())]))
  const colors=[...new Set([...surfaceColors(surface),...Object.values(paints).flatMap(paintColors)])]
  const text=textBindings(page).map(b=>({key:b.key,role:b.role,typography:typography(b.style),color:clone(b.style.color)}))
  return {ref:clone(ref),name,thumbnail,document,text,background:{surface,paints,colors}}
}
export function resourceAvailable(r:CreativeResource,category:CreativeCategory):boolean {
  return category==='layout'||(category==='background'?r.background.colors.length>0:r.text.length>0)
}
function fingerprint(r:CreativeResource,c:CreativeCategory):string {
  if(c==='layout')return designKey(r.ref)
  if(c==='background')return JSON.stringify([r.background.surface,r.background.paints])
  return JSON.stringify(r.text.map(t=>[t.key,c==='fonts'?t.typography:t.color]))
}
export function creativeOptions(resources:CreativeResource[],category:CreativeCategory,selected:CreativeChoice|null):{resource:CreativeResource;count:number}[]{
  const groups=new Map<string,CreativeResource[]>()
  for(const r of resources)if(resourceAvailable(r,category)){
    const key=fingerprint(r,category);groups.set(key,[...(groups.get(key)??[]),r])
  }
  return [...groups.values()].map(group=>({resource:choiceSource(group,selected)??group[0],count:group.length}))
}
export function pruneCreativeChoices(choices:CreativeChoices,shortlist:DesignRef[]):CreativeChoices {
  return Object.fromEntries(CREATIVE_CATEGORIES.map(({id})=>{
    const c=choices[id]
    return [id,c?.ref&&!shortlist.some(r=>sameDesign(r,c.ref!))?(c.mode==='ai'?{mode:'ai',ref:null}:null):c]
  })) as CreativeChoices
}
export function selectCreativeChoice(choices:CreativeChoices,category:CreativeCategory,resource:CreativeResource,mode:CreativeChoice['mode']='manual'):CreativeChoices {
  return resourceAvailable(resource,category)?{...choices,[category]:{mode,ref:clone(resource.ref)}}:choices
}
export function useCompleteDesign(choices:CreativeChoices,resource:CreativeResource):CreativeChoices {
  return CREATIVE_CATEGORIES.every(({id})=>resourceAvailable(resource,id)) ?
    Object.fromEntries(CREATIVE_CATEGORIES.map(({id})=>[id,{mode:'manual',ref:clone(resource.ref)}])) as CreativeChoices : choices
}
export function completeCombination(choices:CreativeChoices,resources:CreativeResource[]):boolean {
  return CREATIVE_CATEGORIES.every(({id})=>{const r=choiceSource(resources,choices[id]);return !!r&&resourceAvailable(r,id)})
}
const fontFamily=(s:Typography)=>resolveFont(s.fontFamily).split(',')[0].trim().replace(/^['"]|['"]$/g,'')
const supported=new Set([...CREATIVE_FONTS.map(f=>f.name),'Inter','Montserrat','Poppins','Georgia','Arial','Times New Roman','Courier New','sans-serif','serif','monospace','system-ui'])
export function unavailableFonts(r:CreativeResource,context:DirectorContext):string[]{
  const custom=new Set(context.kit?.kit.fonts.map(f=>f.family)??[])
  return [...new Set(r.text.map(t=>fontFamily(t.typography)).filter(f=>!supported.has(f)&&!custom.has(f)))]
}
const validHex=(s:string)=>/^#[0-9a-f]{6}$/i.test(s)
const lower=(s:string)=>s.toLowerCase()
function brandMatch(values:string[],brand:string[]):number{
  const set=new Set(brand.filter(Boolean).map(lower))
  return [...new Set(values.map(lower))].filter(v=>set.has(v)).length
}
function anchor(text:TextResource[]):number{
  return text.find(t=>t.role==='primary_headline')?.typography.fontSize??Math.max(0.001,...text.map(t=>t.typography.fontSize))
}
function textFor(source:CreativeResource,b:TextBinding):TextResource|undefined {
  return source.text.find(t=>t.key===b.key)??source.text.find(t=>t.role===b.role)
}
function transferSurface(page:PostPage,source:Surface|null):boolean {
  if(!source)return false
  const dest=page.background
  if(dest.kind==='image'){
    if(!dest.overlay)return false
    const color=source.kind==='solid'||source.kind==='image-overlay'?source.color:source.kind==='pattern'?source.background:undefined
    if(!color)return false
    dest.overlay.color=clone(color);return true
  }
  // A pattern belongs to the layout; retain its geometry and only transfer colour.
  if(dest.kind==='pattern'){
    if(source.kind==='pattern'){dest.background=clone(source.background);dest.color=clone(source.color);return true}
    if(source.kind==='solid'){dest.background=clone(source.color);return true}
    return false
  }
  if(source.kind==='image-overlay')return false
  page.background=source.kind==='pattern'?{kind:'solid',color:clone(source.background)}:clone(source)
  return true
}
export interface SamplePreview {document:PostDocument;notes:string[]}
export function sampleCombination(choices:CreativeChoices,resources:CreativeResource[]):SamplePreview|null {
  if(!completeCombination(choices,resources))return null
  const layout=choiceSource(resources,choices.layout)!,fonts=choiceSource(resources,choices.fonts)!,
    background=choiceSource(resources,choices.background)!,fontColors=choiceSource(resources,choices.fontColors)!
  const document=clone(layout.document),page=document.pages[0],notes:string[]=[]
  const bindings=textBindings(page)
  if(!sameDesign(layout.ref,fonts.ref)){
    const scale=anchor(layout.text)/anchor(fonts.text)
    let unmatched=0
    for(const b of bindings){
      const t=textFor(fonts,b)
      if(!t){unmatched++;continue}
      const f=t.typography
      Object.assign(b.style,{fontFamily:clone(f.fontFamily),fontWeight:f.fontWeight,italic:f.italic,
        fontSize:f.fontSize*scale,lineHeight:f.lineHeight,letterSpacing:f.letterSpacing===undefined?undefined:f.letterSpacing*scale})
    }
    if(unmatched)notes.push('Some layout text roles have no matching typography; their original fonts remain.')
    notes.push('Mixed fonts keep the layout headline scale and donor hierarchy. Check text fit in the sample.')
  }
  if(!sameDesign(layout.ref,background.ref)){
    const transferred=transferSurface(page,background.background.surface)
    let unmatched=0
    for(const b of paintBindings(page)){
      const p=background.background.paints[b.key]
      if(p===undefined){unmatched++;continue}
      b.set(p)
    }
    if(!transferred||unmatched)notes.push('Some background or decorative surfaces have no compatible counterpart; original surfaces remain. Photographs and masks are retained.')
  }
  if(!sameDesign(layout.ref,fontColors.ref)){
    let unmatched=0
    for(const b of bindings){const t=textFor(fontColors,b);if(t)b.style.color=clone(t.color);else unmatched++}
    if(unmatched)notes.push('Some text roles have no matching donor colour; their original colours remain.')
  }
  if(!validatePostDocument(document).ok)return null
  return {document,notes}
}
export function combinationWarnings(choices:CreativeChoices,resources:CreativeResource[],context:DirectorContext):string[]{
  const messages:string[]=[],layout=choiceSource(resources,choices.layout),fonts=choiceSource(resources,choices.fonts),
    background=choiceSource(resources,choices.background),fontColors=choiceSource(resources,choices.fontColors)
  if(fonts){const unavailable=unavailableFonts(fonts,context);if(unavailable.length)messages.push('Font availability unconfirmed: '+unavailable.join(', ')+'. Preview may use fallback fonts.')}
  const kit=context.kit?.kit
  if(kit&&background){
    const brand=[kit.colors.background,kit.colors.primary,kit.colors.secondary,kit.colors.accent].filter((v):v is string=>!!v)
    if(brand.length&&!brandMatch(background.background.colors,brand))messages.push('Background palette differs from your Brand Kit colours. Check the combination before continuing.')
  }
  if(kit&&fontColors&&kit.colors.text&&!brandMatch(fontColors.text.map(t=>resolveColor(t.color)),[kit.colors.text]))messages.push('Font colours differ from your Brand Kit text colour.')
  if(background&&fontColors){
    const bg=background.background.colors.find(validHex)
    if(bg&&fontColors.text.some(t=>{const c=resolveColor(t.color);return validHex(c)&&contrastRatio(c,bg)<4.5}))
      messages.push('Some text colours may have low contrast against the primary background. Check actual text placement, overlays and readability in the preview.')
  }
  if(layout&&fonts&&!sameDesign(layout.ref,fonts.ref))messages.push('Mixed fonts may affect wrapping in the existing layout; the sample does not automatically rearrange it.')
  return messages
}
/** Deterministic recommendation using already business-ranked AICD-03 sources,
 * Brand Kit affinity, available fonts, palette contrast and layout compatibility. */
export function recommendCreativeResource(category:CreativeCategory,resources:CreativeResource[],choices:CreativeChoices,context:DirectorContext):CreativeResource|undefined {
  const kit=context.kit?.kit,layout=choiceSource(resources,choices.layout),bg=choiceSource(resources,choices.background)??layout,
    color=choiceSource(resources,choices.fontColors)??layout
  const brandBg=[kit?.colors.background,kit?.colors.primary,kit?.colors.secondary,kit?.colors.accent].filter((v):v is string=>!!v)
  const brandFonts=[kit?.font_roles.heading,kit?.font_roles.body].filter((v):v is string=>!!v)
  const score=(r:CreativeResource,index:number)=>{
    let v=10-index/Math.max(1,resources.length)
    if(layout&&sameDesign(layout.ref,r.ref))v+=2
    if(category==='fonts'||category==='layout'){
      v+=brandMatch(r.text.map(t=>fontFamily(t.typography)),brandFonts)*4
      v-=unavailableFonts(r,context).length*4
    }
    if(category==='background'||category==='layout')v+=brandMatch(r.background.colors,brandBg)*3
    if(category==='fontColors'||category==='layout')v+=brandMatch(r.text.map(t=>resolveColor(t.color)),kit?.colors.text?[kit.colors.text]:[])*4
    if(category==='fontColors'||category==='background'){
      const candidateBg=(category==='background'?r:bg)?.background.colors.find(validHex)
      const candidateText=(category==='fontColors'?r:color)?.text.map(t=>resolveColor(t.color)).filter(validHex)??[]
      if(candidateBg&&candidateText.length)v+=candidateText.filter(t=>contrastRatio(t,candidateBg)>=4.5).length/candidateText.length*4
    }
    return v
  }
  return resources.map((r,i)=>({r,s:score(r,i)})).filter(({r})=>resourceAvailable(r,category)).sort((a,b)=>b.s-a.s)[0]?.r
}
export function recommendCombination(choices:CreativeChoices,resources:CreativeResource[],context:DirectorContext):CreativeChoices{
  let next=choices
  for(const {id} of CREATIVE_CATEGORIES){
    if(next[id]?.mode==='manual')continue
    const r=recommendCreativeResource(id,resources,next,context)
    if(r)next=selectCreativeChoice(next,id,r,'ai')
  }
  return next
}

/** Resolve optional categories without replacing any explicit customer selection. */
export function resolveCombination(choices:CreativeChoices,resources:CreativeResource[],context:DirectorContext):CreativeChoices{
  let next=recommendCombination(choices,resources,context)
  // Choose the actual combined layout/paint/text compatibility, not just the palette's first swatch.
  const hasCTA=resources.some(r=>r.text.some(t=>t.role==='primary_cta'||t.role==='secondary_cta'))
  for(const category of ['layout','background','fontColors','layout','background','fontColors'] as const){
    if(choices[category]?.mode==='manual')continue
    let best=next,bestScore=Infinity
    for(const r of resources){
      if(!resourceAvailable(r,category))continue
      const candidate=selectCreativeChoice(next,category,r,'ai'),sample=sampleCombination(candidate,resources)
      if(!sample)continue
      const selectedLayout=choiceSource(resources,candidate.layout)
      const missingCTA=hasCTA&&selectedLayout&&!selectedLayout.text.some(t=>t.role==='primary_cta'||t.role==='secondary_cta')
      const score=contrastPenalty(sample.document)+(missingCTA?2.5:0)+(sameDesign(r.ref,next[category]?.ref??r.ref)?0:.01)
      if(score<bestScore){best=candidate;bestScore=score}
    }
    next=best
  }
  return next
}
export function resolvedSample(choices:CreativeChoices,resources:CreativeResource[],context:DirectorContext,approved=false):SamplePreview|null{
  const sample=sampleCombination(choices,resources)
  if(!sample)return null
  const issues=contrastIssues(sample.document)
  if(issues.some(i=>i.ratio!==null)){
    if(choices.fontColors?.mode==='ai'||approved){
      const kit=context.kit?.kit.colors
      const source=choiceSource(resources,choices.fontColors)
      const palette=[...(source?.text.map(t=>resolveColor(t.color))??[]),kit?.text,kit?.primary,kit?.secondary,kit?.accent].filter((c):c is string=>!!c)
      const corrected=repairContrast(sample.document,palette)
      sample.document=corrected.document;sample.notes.push(...corrected.notes)
    }
    const remaining=contrastIssues(sample.document).filter(i=>i.ratio!==null)
    if(remaining.length)sample.notes.push('Check readability: '+remaining.map(i=>i.name+' ('+i.ratio!.toFixed(1)+':1; target '+i.minimum+':1)').join('; ')+'. Explicit colours are retained unless you approve a correction.')
  }
  if(issues.some(i=>i.ratio===null))sample.notes.push('Photographic or complex backgrounds require a visual contrast check in the preview.')
  return sample
}
