// One pre-generation brief per signed-in account/workspace. This is not a
// creative master or a quota-consuming operation. Only text and stable IDs
// are saved; logos, media URLs, credentials and external-sharing consent are not.
import type { KeyValueStorage } from '../../lib/carousel/storage'
import { GUIDED_STYLES, WIZARD_FORMATS, WIZARD_GOALS, type GuidedInput } from './guidedPost'

export const initialGuidedInput: GuidedInput={topic:'',audience:'',goal:'',painPoint:'',headline:'',supporting:'',cta:'',tone:'Professional',caption:'',logoId:''}
export const GUIDED_TONES=['Professional','Friendly','Confident','Educational','Inspirational','Bold']
export type GuidedDraftState={step:number; input:GuidedInput; platform:string; formatKey:string; kitId:number|null; styleId:string; audienceFromResearch?:boolean}
export type GuidedDraft=GuidedDraftState & {version:1; savedAt:string}
export const initialGuidedDraft=():GuidedDraftState=>({step:0,input:{...initialGuidedInput},platform:'instagram',formatKey:'feed_portrait',kitId:null,styleId:'minimal'})
export const guidedDraftKey=(owner:number,workspace:string|null)=>'sg.post.wizard.v1.'+owner+'.'+(workspace?'workspace.'+encodeURIComponent(workspace):'personal')

export function readGuidedDraft(storage:KeyValueStorage|null,key:string):GuidedDraft|null {
  try {
    const raw=storage?.getItem(key)
    if(!raw)return null
    const d=JSON.parse(raw)
    if(!d||d.version!==1||!d.input||typeof d.input!=='object'||typeof d.savedAt!=='string')return null
    const input={...initialGuidedInput}
    const limits:Record<keyof GuidedInput,number>={topic:80,headline:80,audience:500,goal:80,painPoint:500,supporting:145,cta:32,tone:40,caption:2200,logoId:200}
    for(const k of Object.keys(input) as (keyof GuidedInput)[])if(typeof d.input[k]==='string')input[k]=d.input[k].slice(0,limits[k])
    if(!WIZARD_GOALS.some(g=>g===input.goal))input.goal=''
    if(!GUIDED_TONES.includes(input.tone))input.tone='Professional'
    const format=WIZARD_FORMATS.find(f=>f.platformKey===d.platform&&f.formatKey===d.formatKey)??WIZARD_FORMATS.find(f=>f.platformKey==='instagram'&&f.formatKey==='feed_portrait')??WIZARD_FORMATS[0]
    const firstIncomplete=!input.goal?1:!input.audience.trim()?2:!input.topic.trim()||!input.headline.trim()?3:5
    const step=Number.isInteger(d.step)?Math.max(0,Math.min(firstIncomplete,d.step)):0
    const kitId=Number.isSafeInteger(d.kitId)&&d.kitId>0?d.kitId:null
    if(kitId===null)input.logoId=''
    return {version:1,savedAt:d.savedAt,step,input,platform:format.platformKey,formatKey:format.formatKey,kitId,audienceFromResearch:d.audienceFromResearch===true,styleId:GUIDED_STYLES.some(s=>s.id===d.styleId)?d.styleId:'minimal'}
  } catch {return null}
}

export function writeGuidedDraft(storage:KeyValueStorage|null,key:string,state:GuidedDraftState):GuidedDraft|null {
  if(!storage)return null
  try {
    const draft:GuidedDraft={...state,audienceFromResearch:state.audienceFromResearch===true,version:1,savedAt:new Date().toISOString()}
    // Serialize only the expected brief fields, not arbitrary objects.
    storage.setItem(key,JSON.stringify({version:1,savedAt:draft.savedAt,step:draft.step,input:Object.fromEntries(Object.keys(initialGuidedInput).map(k=>[k,draft.input[k as keyof GuidedInput]])),platform:draft.platform,formatKey:draft.formatKey,kitId:draft.kitId,styleId:draft.styleId,audienceFromResearch:draft.audienceFromResearch===true}))
    return draft
  } catch {return null}
}

export function clearGuidedDraft(storage:KeyValueStorage|null,key:string):boolean {
  try {if(!storage)return false;storage.removeItem(key);return true}catch{return false}
}

// Snapshot the source brief before changing account context. Never transfer a
// selected kit, logo or a research-sourced audience across client boundaries.
export function transferableGuidedDraft(state:GuidedDraftState):GuidedDraftState{
 const input={...state.input,logoId:'',...(state.audienceFromResearch?{audience:''}:{})}
 return {...state,input,kitId:null,step:Math.min(state.step,state.audienceFromResearch?2:4),audienceFromResearch:false}
}
