import {describe,it,expect} from 'vitest'
import {createCarouselDocument} from './document'
import {makeText,makeImage,makeShape} from './ops'
import {applyTextChanges,parseRolePrompt,parseAITextChanges,textSlots,assignTextSlot,makeTextEditPrompt} from './textRoles'
import {parsePostDocument,serializePostDocument, type PostDocument,type PostPage} from '../postDocument'
import {CREATIVE_FONTS,FONT_COMBINATIONS,creativeFontStack} from './creativeFonts'
const seed=():PostDocument=>{
 const d=createCarouselDocument({layouts:['cover']})
 d.pages[0].elements=[
 makeText(d.format,{id:'h',textSlot:'H',name:'Header',content:'MEET'}),
 makeText(d.format,{id:'b',textSlot:'B',content:'Kelly'}),
 makeText(d.format,{id:'hero',textSlot:'HERO',content:'Confidence is timeless.'}),
 makeText(d.format,{id:'c',textSlot:'C',content:'Caption'}),
 makeText(d.format,{id:'cta',textSlot:'CTA',content:'Contact us'}),
 makeText(d.format,{id:'l',textSlot:'L',content:'Flourish'}),
 makeText(d.format,{id:'c2',textSlot:'C2',content:'Locked caption',locked:true}),
 makeText(d.format,{id:'decor',role:'decorative',content:'✧'}),
 makeImage({id:'photo',mask:'circle',frameFill:'#d7c5af'}),makeShape({id:'shape'})
 ]
 return d
}
const p=()=>seed().pages[0]
describe('semantic post editing',()=>{
 it('formats stable unique slots and excludes decoration',()=>{
 const page=p();expect(textSlots(page).map(s=>s.code)).toEqual(['H','B','HERO','C','CTA','L','C2'])
 const reversed={...page,elements:[...page.elements].reverse()}
 expect(textSlots(reversed).find(x=>x.id==='hero')?.code).toBe('HERO')
 expect(assignTextSlot(page,'hero','C')).toBe('C3')
 })
 it('parses role codes with colons, dashes, semicolons, inline separators and escaped line breaks',()=>{
 const page=p();const result=parseRolePrompt('Please change H - Ageing B - Kelly; HERO: Your best years\\nare ahead\nCTA: Book a session',page)
 expect(result).toEqual([{code:'H',text:'Ageing'},{code:'B',text:'Kelly'},{code:'HERO',text:'Your best years\nare ahead'},{code:'CTA',text:'Book a session'}])
 })
 it('changes wording only and retains all untargeted layer references',()=>{
 const page=p();const next=applyTextChanges(page,parseRolePrompt('HERO1: Age well-being with confidence',page))
 expect(next.elements[2]).toEqual({...page.elements[2],content:'Age well-being with confidence'})
 for(const [i,e] of page.elements.entries())if(i!==2)expect(next.elements[i]).toBe(e)
 })
 it('rejects unknown, missing, duplicate and locked codes atomically',()=>{
 for(const input of ['Q: Invalid','H: Good\nFOO: Invalid','HERO: First; HERO1: Second','C2: locked','O: missing','H: ']){
 expect(()=>parseRolePrompt(input,p())).toThrow()
 }
 })
 it('strictly validates AI results and rejects any geometry or style change',()=>{
 const page=p()
 expect(parseAITextChanges('```json\n{"changes":[{"code":"HERO","text":"Age beautifully"}]}\n```',page)).toEqual([{code:'HERO',text:'Age beautifully'}])
 for(const raw of ['bad','{"changes":[{"code":"HERO","text":"X","x":0}]}','{"changes":[{"code":"HERO","text":"X","fontFamily":"Arial"}]}','{"changes":[{"code":"C2","text":"X"}]}','{"changes":[]}', '{"changes":[{"code":"HERO","text":3}]}']){
 expect(()=>parseAITextChanges(raw,page)).toThrow()
 }
 expect(makeTextEditPrompt('Change the main headline',page)).toContain('"code":"HERO"')
 expect(makeTextEditPrompt('Change the main headline',page)).not.toContain('Locked caption')
 })
 it('keeps codes in persisted JSON and prevents invalid codes',()=>{
 const doc=seed();const parsed=parsePostDocument(serializePostDocument(doc))
 expect(parsed.ok).toBe(true)
 if(parsed.ok)expect(parsed.document.pages[0].elements[2]).toEqual(doc.pages[0].elements[2])
 const illegal=structuredClone(doc);(illegal.pages[0].elements[2] as any).textSlot='ABC'
 expect(parsePostDocument(serializePostDocument(illegal)).ok).toBe(false)
 })
 it('protects hidden and locked grouped content, allocates collision-safe duplicate codes',()=>{
 const page=p();const original=page.elements[2];page.elements.push({...original,id:'zz-copy'})
 const slots=textSlots(page)
 expect(slots.find(s=>s.id==='hero')?.code).toBe('HERO')
 expect(slots.find(s=>s.id==='zz-copy')?.code).toBe('HERO2')
 const nested:PostPage={...page,elements:[{id:'group',type:'group',name:'Group',role:'other',x:0,y:0,width:1,height:1,rotation:0,opacity:1,visible:true,locked:true,children:[original]}]}
 expect(()=>parseRolePrompt('HERO: test',nested)).toThrow(/locked/)
 })
})
describe('creative font library',()=>{
 it('has 42 unique families with valid combination names',()=>{
 expect(CREATIVE_FONTS).toHaveLength(42)
 expect(new Set(CREATIVE_FONTS.map(f=>f.name)).size).toBe(42)
 for(const combo of FONT_COMBINATIONS)for(const f of [combo.hero,combo.accent,combo.support])expect(CREATIVE_FONTS.some(v=>v.name===f)).toBe(true)
 expect(creativeFontStack('Bodoni Moda')).toContain('"Bodoni Moda"')
 })
})
