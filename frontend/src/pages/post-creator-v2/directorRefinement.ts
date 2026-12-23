// AICD-06: bounded natural-language interpretation of existing native editor operations.
// No executable model output, generated documents, or external AI requests.
import { resolveColor, validatePostDocument, type PostDocument, type PostElement, type TextStyle, type BrandTokens, type ColorRef } from '../../lib/postDocument'
import { addElement, deleteElement, elementAncestors, findElementDeep, getSlide, hasDimensionLock, makeShape, moveElementLayer, setSlideBackground, setSlideElements, updateElement, type ElementPatch } from '../../lib/carousel/ops'
import { compositionQuality, compositionTextHeight, wholeCompositionAlternatives } from '../../lib/carousel/composition'
import { rgba, rgbHex } from '../../lib/carousel/gradientPaint'
import { CREATIVE_FONTS } from '../../lib/carousel/creativeFonts'
import { repairContrast, visualContrast } from './directorContrast'
import type { PickedImage } from '../carousel-creator/components/ImagePicker'

const named:Record<string,string>={'dark green':'#174D38','forest green':'#22543D','light green':'#B9D7B3','green':'#38764A','dark blue':'#183B63','navy':'#142D4C','light blue':'#BBD8EA','blue':'#3369A3','gold':'#C49B4B','cream':'#F7F0DD','ivory':'#FFFFF0','beige':'#E3D5BD','burgundy':'#722F37','red':'#A82F36','pink':'#D9A3AF','purple':'#674B87','charcoal':'#30343B','gray':'#707780','grey':'#707780','black':'#111111','white':'#FFFFFF','orange':'#D57937','teal':'#237A78'}
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
const all=(els:PostElement[]):PostElement[]=>els.flatMap(e=>e.type==='group'?[e,...all(e.children)]:[e])
const styleOf=(e:PostElement):TextStyle|undefined=>e.type==='text'?e.style:e.type==='shape'?e.text?.style:undefined
const protectedTree=(e:PostElement):boolean=>e.locked||e.type==='group'&&e.children.some(protectedTree)
const colorIn=(s:string)=>s.match(/#[0-9a-f]{6}\b/i)?.[0]??Object.entries(named).find(([k])=>new RegExp('\\b'+k+'\\b','i').test(s))?.[1]
const blend=(c:ColorRef,t:number,tokens?:BrandTokens)=>{
 const [r,g,b]=rgba(resolveColor(c,tokens));return rgbHex([t<0?r*(1+t):r+(255-r)*t,t<0?g*(1+t):g+(255-g)*t,t<0?b*(1+t):b+(255-b)*t,1])
}
export class RefinementPrompt extends Error{constructor(message:string,readonly needsPhoto=false){super(message)}}
interface Options{tokens?:BrandTokens;palette?:string[];fonts?:string[];photo?:PickedImage}
export interface RefinementProposal{document:PostDocument;affected:string[];notes:string[];lastTarget:string|null}

export async function proposeRefinement(base:PostDocument,pageId:string,selectedIds:string[],instruction:string,lastTarget:string|null=null,options:Options={}):Promise<RefinementProposal>{
 let document=structuredClone(base),targetId=lastTarget
 const affected=new Set<string>(),notes:string[]=[]
 const {tokens,palette=[],fonts=[],photo}=options
 const raw=instruction.trim()
 if(!raw||raw.length>1000)throw new RefinementPrompt('Describe one or a few changes in under 1,000 characters.')
 const initialQuality=new Set(compositionQuality(getSlide(base,pageId),base.format,tokens))
 const commands=raw.split(/\s*;\s*|\s+and\s+(?=(?:make|change|use|move|place|add|remove|reduce|increase|centre|center|replace|set|bring|send)\b)/i)
 const page=()=>getSlide(document,pageId)
 const editable=(e:PostElement)=>e.visible&&!protectedTree(e)&&!elementAncestors(page().elements,e.id)?.some(a=>a.locked)
 const getTarget=(command:string):PostElement=>{
  const elements=all(page().elements).filter(e=>e.visible)
  const s=command.toLowerCase()
  let candidates:PostElement[]|undefined
  if(/\b(?:secondary headline|subheading|subtitle)\b/.test(s))candidates=elements.filter(e=>e.role==='secondary_headline')
  else if(/\b(?:headline|heading)\b/.test(s))candidates=elements.filter(e=>e.role==='primary_headline')
  else if(/\b(?:cta|call to action|call-to-action)\b/.test(s))candidates=elements.filter(e=>e.role==='primary_cta'||e.role==='secondary_cta')
  else if(/\b(?:logo|wordmark)\b/.test(s))candidates=elements.filter(e=>e.role==='brand_logo')
  else if(/\b(?:photo(?:graph)?|picture|image)\b/.test(s))candidates=elements.filter(e=>e.type==='image'&&e.role!=='brand_logo')
  else if(/\b(?:body|supporting text|paragraph)\b/.test(s))candidates=elements.filter(e=>e.role==='body_text'||e.role==='supporting_text')
  else if(/\bshape\b/.test(s))candidates=elements.filter(e=>e.type==='shape')
  else {
   const exact=elements.filter(e=>e.name.length>3&&s.includes(e.name.toLowerCase()))
   if(exact.length)candidates=exact
  }
  if(!candidates){
   const ids=/\b(?:this|selected)\b/.test(s)&&selectedIds.length?selectedIds:targetId?[targetId]:selectedIds
   candidates=elements.filter(e=>ids.includes(e.id))
  }
  if(candidates.length>1){const picked=candidates.filter(e=>selectedIds.includes(e.id));if(picked.length===1)candidates=picked}
  if(candidates.length!==1)throw new RefinementPrompt(candidates.length?'Which element? Select one of '+candidates.map(e=>e.name).slice(0,6).join(', ')+'.':'Select the element you want to change, or name its headline, CTA, logo or photograph.')
  const e=candidates[0]
  if(!editable(e))throw new RefinementPrompt(e.name+' is locked. Unlock it in the editor before changing it.')
  targetId=e.id;return e
 }
 const change=(e:PostElement,patch:ElementPatch,message:string)=>{
  document=updateElement(document,pageId,e.id,patch);affected.add(e.id);notes.push(message)
 }
 const typeStyle=(e:PostElement,patch:Partial<TextStyle>,message:string)=>{
  const style=styleOf(e)
  if(!style)throw new RefinementPrompt(e.name+' has no editable text.')
  if(e.type==='shape'&&e.text){
   change(e,{text:{...e.text,style:{...style,...patch}}} as ElementPatch,message);return
  }
  if(e.type!=='text')throw new RefinementPrompt('Select an editable text element.')
  const proposal={...e,style:{...style,...patch}}
  let height: number|undefined
  if((patch.fontSize||patch.fontFamily||patch.fontWeight)&&typeof e.height==='number'){
   const required=compositionTextHeight(proposal,e.width,document.format,tokens)
   const before=compositionTextHeight(e,e.width,document.format,tokens)
   if(required>e.height+.005&&required>before+.005&&e.composition?.fit!=='auto-fit'){
    const siblings=elementAncestors(page().elements,e.id)?.length?[]:page().elements
    const bottom=e.y+e.height
    const edge=siblings.filter(a=>a.id!==e.id&&a.visible&&a.y>=bottom-.005&&a.x<e.x+e.width&&a.x+a.width>e.x).reduce((y,a)=>Math.min(y,a.y),1)
    if(hasDimensionLock(e)||!siblings.length||required>edge-e.y-.006)throw new RefinementPrompt('That typography change would cause '+e.name+' to overflow. Shorten the text or make more space in the editor first.')
    height=required;message+=' Its text frame expands slightly to avoid clipping.'
   }
  }
  change(e,{style:patch,...(height?{height}:{})},message)
 }
 const globalReadability=async()=>{
  const before=document
  const local=repairContrast({...document,pages:[page()]},palette,tokens)
  const checked=await visualContrast(local.document,true,tokens)
  const updated=checked.document.pages[0]
  for(const el of updated.elements){
   const old=page().elements.find(e=>e.id===el.id)!
   if(editable(old)&&JSON.stringify(old)!==JSON.stringify(el))affected.add(el.id)
  }
  document=setSlideElements(document,pageId,updated.elements)
  notes.push(...local.notes,...checked.notes)
  if(JSON.stringify(before.pages)===JSON.stringify(document.pages))notes.push('No safe automatic readability correction was identified. Review the artwork at preview size.')
 }
 for(const command of commands){
  const s=command.toLowerCase().trim(),c=colorIn(s)
  if(/\b(?:improve|enhance|better)\b/.test(s)&&/\b(?:readability|contrast)\b/.test(s)){await globalReadability();continue}
  if(/\b(?:improve|professional|visual balance|spacing between|spacing of)\b/.test(s)&&/\b(?:design|balance|spacing|professional)\b/.test(s)&&!(/\b(?:headline|heading|cta|photo|logo)\b/.test(s))){
   const p=page(),before=compositionQuality(p,document.format,tokens)
   const candidate=wholeCompositionAlternatives(p,document.format,[],tokens).find(a=>compositionQuality(a.page,document.format,tokens).length<before.length&&p.elements.filter(e=>protectedTree(e)||hasDimensionLock(e)).every(e=>JSON.stringify(e)===JSON.stringify(a.page.elements.find(n=>n.id===e.id))))
   if(candidate){candidate.page.elements.forEach(e=>{if(JSON.stringify(e)!==JSON.stringify(p.elements.find(o=>o.id===e.id)))affected.add(e.id)});document=setSlideElements(document,pageId,candidate.page.elements);notes.push('Proposed '+candidate.label+' using the existing composition assistant to address layout findings.')}
   if(!/spacing|balance/.test(s))await globalReadability()
   else if(!candidate)notes.push('No clearly better automatic spacing or balance arrangement was found.')
   continue
  }
  if(/\b(?:luxurious|luxury|corporate|cleaner|more clean|minimalistic)\b/.test(s)&&/\b(?:design|overall|this)\b/.test(s)){
   const family=/luxur/.test(s)?'Cormorant Garamond':/corporate/.test(s)?(fonts[0]||'Manrope'):'Inter'
   const headings=all(page().elements).filter(e=>e.role==='primary_headline'&&editable(e)&&!!styleOf(e))
   if(!headings.length)throw new RefinementPrompt('No unlocked headline is available for this artistic treatment.')
   for(const e of headings)typeStyle(e,{fontFamily:family},'Proposed '+family+' for '+e.name+'; the rest of the creative direction is retained.')
   continue
  }
  if(/\bsofter\b/.test(s)&&/\b(?:colour|color|palette)\b/.test(s)){
   const b=page().background
   if(b.kind==='image')throw new RefinementPrompt('Choose a specific photo overlay colour or use the manual background controls.')
   const soften=(color:ColorRef)=>blend(color,.22,tokens)
   const background=b.kind==='solid'?{...b,color:soften(b.color)}:b.kind==='pattern'?{...b,background:soften(b.background),color:soften(b.color)}:{...b,stops:b.stops.map(t=>({...t,color:soften(t.color)}))}
   document=setSlideBackground(document,pageId,background);notes.push('Softened the existing background colours without changing its pattern or gradient.');await globalReadability();continue
  }
  if(/\bbackground\b/.test(s)&&!(/\b(?:photo|picture|image)\b/.test(s)&&/\breplace\b/.test(s))){
   const bg=page().background
   if(/opacity|transparent/.test(s)){
    if(bg.kind==='image'&&bg.overlay){document=setSlideBackground(document,pageId,{...bg,overlay:{...bg.overlay,opacity:clamp(bg.overlay.opacity-.15,0,1)}});notes.push('Reduced the background photograph overlay opacity.')}
    else if(bg.kind==='gradient'){document=setSlideBackground(document,pageId,{...bg,opacity:clamp((bg.opacity??1)-.15,0,1)});notes.push('Reduced gradient opacity.')}
    else throw new RefinementPrompt('This background has no adjustable overlay opacity. Select a background shape or image layer to change its opacity.')
   }else if(c){
    if(bg.kind==='image'){document=setSlideBackground(document,pageId,{...bg,overlay:{color:c,opacity:bg.overlay?.opacity??.35}});notes.push('Changed the photo background overlay to '+c+'; retained the photograph.')}
    else if(bg.kind==='pattern'){document=setSlideBackground(document,pageId,{...bg,background:c});notes.push('Changed the pattern ground colour to '+c+'.')}
    else {document=setSlideBackground(document,pageId,{kind:'solid',color:c});notes.push('Changed the background to '+c+'.')}
   }else throw new RefinementPrompt('Which background colour would you like? Give a colour name or hex code.')
   continue
  }
  if(/\b(?:add|create)\b/.test(s)&&/\bborder\b/.test(s)&&!(/\b(?:photo|shape|logo|headline|cta|this)\b/.test(s))&&!selectedIds.length){
   const shape=makeShape({name:'Canvas border',role:'decorative',x:.025,y:.025,width:.95,height:.95,fill:undefined,stroke:{color:c||palette[0]||'#9C8356',width:.003}})
   document=addElement(document,pageId,shape);affected.add(shape.id);targetId=shape.id;notes.push('Added an editable canvas border.');continue
  }
  if(/\breplace\b/.test(s)&&/\b(?:photo|photograph|image|picture)\b/.test(s)&&page().background.kind==='image'&&(/\bbackground\b/.test(s)||!all(page().elements).some(e=>e.visible&&e.type==='image'&&e.role!=='brand_logo'))){
   if(!photo)throw new RefinementPrompt('Choose the replacement photograph from your Asset Library or upload it.',true)
   const b=page().background
   if(b.kind==='image'){
    document=setSlideBackground(document,pageId,{...b,source:{kind:'asset',assetId:photo.assetId,url:photo.url},focal:{x:.5,y:.5},adjust:undefined})
    const current=page();document={...document,pages:document.pages.map(p=>p.id===pageId?{...current,subjectMask:undefined,subjectLayers:undefined}:p)}
    notes.push('Replaced the background photograph while retaining its aspect-preserving fit and overlay.');continue
   }
  }
  if(/\b(?:all text|the text)\b/.test(s)&&/darker|lighter/.test(s)&&!selectedIds.length&&!targetId){
   const texts=all(page().elements).filter(e=>editable(e)&&!!styleOf(e)&&e.role!=='brand_logo')
   for(const e of texts)typeStyle(e,{color:blend(styleOf(e)!.color,s.includes('darker')?-.22:.22,tokens)},'Adjusted '+e.name+' text tone.')
   continue
  }
  const e=getTarget(command),style=styleOf(e)
  const textChange=command.match(/(?:change|replace|set)\s+(?:the\s+)?(?:headline|heading|text|caption|cta|body|this)\s+(?:to|with)\s+["“]([\s\S]+?)["”]/i)
  if(textChange){
   if(e.type==='text')change(e,{content:textChange[1]} as ElementPatch,'Updated '+e.name+' copy.')
   else if(e.type==='shape'&&e.text)change(e,{text:{...e.text,content:textChange[1]}} as ElementPatch,'Updated '+e.name+' copy.')
   else throw new RefinementPrompt('Select an editable text element.')
  }else if(/\b(?:replace|swap)\b/.test(s)&&e.type==='image'){
   if(!photo)throw new RefinementPrompt('Choose the replacement photograph from your Asset Library or upload it.',true)
   change(e,{source:{kind:'asset',assetId:photo.assetId,url:photo.url},focal:{x:.5,y:.5},crop:undefined,trim:undefined,zoom:undefined,adjust:undefined,alt:photo.name} as ElementPatch,'Replaced '+e.name+'; retained its frame, mask and image fit.')
  }else if(/\b(?:remove|delete)\b/.test(s)){
   document=deleteElement(document,pageId,e.id);affected.add(e.id);notes.push('Removed '+e.name+'.');targetId=null
  }else if(/\bfont\b/.test(s)&&!(/\b(?:size|colour|color|bigger|smaller|larger)\b/.test(s))){
   const allowed=[...fonts,...CREATIVE_FONTS.map(f=>f.name),'Inter','Georgia','Arial','Times New Roman','Montserrat'].sort((a,b)=>b.length-a.length)
   const family=allowed.find(f=>s.includes(f.toLowerCase()))
   if(!family)throw new RefinementPrompt('Which font? Try '+allowed.slice(0,5).join(', ')+', or name a Brand Kit font.')
   typeStyle(e,{fontFamily:family},'Changed only '+e.name+' typography to '+family+'.')
  }else if(/\b(?:shadow|depth)\b/.test(s)){
   change(e,{depthEffect:{style:'soft',direction:135,distance:.008,blur:.014,spread:0,opacity:.24,color:'#151515',mode:'independent',linked:false}},'Added a subtle editable shadow to '+e.name+'.')
  }else if(/\bborder\b/.test(s)){
   const stroke={color:c||palette[0]||'#9C8356',width:.003}
   if(e.type==='shape')change(e,{stroke} as ElementPatch,'Added a border to '+e.name+'.')
   else if(e.type==='text')change(e,{box:{...e.box,stroke}} as ElementPatch,'Added a text-box border to '+e.name+'.')
   else if(e.type==='image'&&e.composition?.container)change(e,{composition:{...e.composition,container:{...e.composition.container,border:stroke,borderOpacity:1}}} as ElementPatch,'Added a border to the image container.')
   else throw new RefinementPrompt('Use the existing image frame controls to add this border.')
  }else if(/\b(?:opacity|transparent)\b/.test(s)){
   const percent=s.match(/(\d{1,3})\s*%/)
   change(e,{opacity:percent?clamp(Number(percent[1])/100,0,1):clamp(e.opacity+(/increase|more opaque/.test(s)?.15:-.15),0,1)},'Adjusted '+e.name+' opacity.')
  }else if(/\b(?:mask|crop)\b/.test(s)&&e.type==='image'){
   const mask=/circle|round circle/.test(s)?'circle':/rounded/.test(s)?'rounded':/rectangle|remove mask|no mask/.test(s)?'none':null
   if(!mask)throw new RefinementPrompt('Specify a circle, rounded rectangle or no mask; use the manual crop editor for precise focal cropping.')
   change(e,{mask} as ElementPatch,'Changed '+e.name+' mask; retained image proportions.')
  }else if(/\b(?:bring|send|layer)\b/.test(s)&&/\b(?:front|back|forward|backward)\b/.test(s)){
   const move=/backward/.test(s)?'backward':/forward/.test(s)?'forward':/front/.test(s)?'front':'back'
   document=moveElementLayer(document,pageId,e.id,move);affected.add(e.id);notes.push('Moved '+e.name+' '+move+' in the layer order.')
  }else if(c||/\b(?:darker|lighter)\b/.test(s)){
   const colour=c||(style?blend(style.color,s.includes('darker')?-.22:.22,tokens):undefined)
   if(!colour)throw new RefinementPrompt('Specify a colour for this element.')
   if(style)typeStyle(e,{color:colour},'Changed only '+e.name+' text colour to '+colour+'.')
   else if(e.type==='shape')change(e,{fill:colour} as ElementPatch,'Changed '+e.name+' fill to '+colour+'.')
   else throw new RefinementPrompt('This is not a text or solid shape colour. Use the existing image adjustment tools.')
  }else if(/\b(?:bigger|larger|smaller|size|prominent|more visible|enlarge|bold)\b/.test(s)){
   const factor=/smaller|reduce|decrease/.test(s)?(/slightly|little/.test(s)?.94:.84):(/slightly|little/.test(s)?1.06:1.15)
   if(style){typeStyle(e,{fontSize:clamp(style.fontSize*factor,.01,.5),...(/prominent|more visible|bold/.test(s)?{fontWeight:Math.max(style.fontWeight,700)}:{})},'Adjusted '+e.name+' size'+(/prominent|more visible/.test(s)?' and weight':'')+'.')}
   else if(e.height!=='auto'){
    if(hasDimensionLock(e))throw new RefinementPrompt('Unlock dimensions before resizing '+e.name+'.')
    const f=Math.min(factor,(1-e.x)/e.width,(1-e.y)/e.height),width=e.width*f,height=e.height*f
    if(width<.01||height<.01)throw new RefinementPrompt('The requested size is outside the canvas.')
    change(e,{width,height},'Resized '+e.name+' proportionately without stretching.')
   }
  }else if(/\b(?:move|place|position|centre|center|align)\b/.test(s)){
   const h=e.height==='auto'&&e.type==='text'?compositionTextHeight(e,e.width,document.format,tokens):Number(e.height)||.1
   const step=/slightly|little|bit/.test(s)?.025:.06
   const patch:ElementPatch={}
   if(/centre|center/.test(s)){patch.x=(1-e.width)/2;if(style&&e.type==='text')patch.style={align:'center'}}
   else if(/\bleft\b/.test(s))patch.x=/\bto the left\b/.test(s)&&!(/slightly|little/.test(s))?.045:clamp(e.x-step,0,1-e.width)
   else if(/\bright\b/.test(s))patch.x=/\bto the right\b/.test(s)&&!(/slightly|little/.test(s))?Math.max(0,1-e.width-.045):clamp(e.x+step,0,1-e.width)
   else if(/\b(?:up|upwards|upward|higher)\b/.test(s))patch.y=clamp(e.y-step,0,Math.max(0,1-h))
   else if(/\b(?:down|downwards|downward|lower)\b/.test(s))patch.y=clamp(e.y+step,0,Math.max(0,1-h))
   else if(/\btop\b/.test(s))patch.y=Math.min(.035,Math.max(0,1-h))
   else if(/\bbottom\b/.test(s))patch.y=Math.max(0,1-h-.035)
   else throw new RefinementPrompt('Which direction should '+e.name+' move?')
   change(e,patch,'Moved '+e.name+'; retained its proportions and other styling.')
  }else throw new RefinementPrompt('I could not safely interpret that change. Try a specific text size, colour, font, position, image, border, shadow, mask or layer instruction.')
 }
 if(!validatePostDocument(document).ok)throw new RefinementPrompt('The proposed native changes are not valid. Nothing was applied.')
 const added=compositionQuality(page(),document.format,tokens).filter(i=>!initialQuality.has(i))
 if(added.length)notes.push(...added.map(i=>'Review: '+i))
 if(JSON.stringify(base.pages)===JSON.stringify(document.pages))throw new RefinementPrompt(notes.join(' ')||'The artwork is already in the requested state.')
 return {document,affected:[...affected],notes,lastTarget:targetId}
}
