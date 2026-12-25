import type { BrandKitData } from '../../lib/carousel/brandKit'

export type BrandMode = 'respect' | 'inspired' | 'freedom'
export type ReelPathway = 'independent' | 'calendar' | 'reference'
export type ReelBrandSnapshot = { id: number; name: string; updatedAt: string; version: string; kit: BrandKitData }
export type ReelMetadata = {
 version: 1; master_key: string; pathway: ReelPathway; topicId?: string | null
 reference?: { referenceId: number; handoffId: number; allowOriginal: boolean } | null
 brief: Record<string, string | number | Record<string, string>>
 brand: ReelBrandSnapshot | null; brandMode: BrandMode
 status: 'draft' | 'in-progress' | 'ready-for-review' | 'approved'; revision: number; approvedRevision?: number|null; reviewRevision?: number|null
}
export const REEL_PURPOSES=['Educational','Product demonstration','Promotional','Talking head','Storytelling','Behind the scenes','Screen-recorded tutorial','Brand awareness','Problem–solution','Customer education'] as const
export const REEL_BRIEF_FIELDS = [
 ['topic','Topic'], ['purpose','Reel purpose'], ['objective','Business objective'], ['audience','Target audience'],
 ['message','Core message'], ['cta','Desired audience action / CTA'], ['visual','Visual direction'],
 ['voice','Tone of voice'], ['creativeDNA','Creative DNA'], ['emotion','Intended emotion'], ['awareness','Audience awareness'], ['duration','Target duration (seconds)'], ['style','Preferred production style'], ['platform','Intended platform'],
] as const
export function creationRequestId(params: URLSearchParams, makeId: () => string) {
 const existing=params.get('request')
 return existing && /^[A-Za-z0-9_.:-]{8,100}$/.test(existing) ? existing : makeId()
}
export function positiveId(value: unknown): number | null {
 const id=Number(value)
 return Number.isSafeInteger(id)&&id>0?id:null
}
export function readManagedReel(project: unknown): ReelMetadata {
 if (!project || typeof project!=='object') throw Error('Invalid project')
 const record=project as {editor_version?:number;reel?:ReelMetadata}
 if(record.editor_version!==3||record.reel?.version!==1||!record.reel.master_key||!Number.isSafeInteger(record.reel.revision))throw Error('This is not a managed Reel master.')
 return record.reel
}
export function reelApiError(error: unknown, fallback: string) {
 const detail=(error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
 return typeof detail==='string'?detail:error instanceof Error?error.message:fallback
}


// Playback position and scene selection are UI state, not changes to the approved content.
// The compared snapshot is associated with exactly one server-owned revision.
export function reelContentKey(value:unknown):string {
 const clean=(v:unknown,key=''):unknown=>{
  if(Array.isArray(v))return v.map(x=>clean(x,key==='scenes'?'scene-entry':'array-entry'))
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!(key===''&&(k==='position'||(['text','style'].includes(k)&&Array.isArray((v as {textLayers?:unknown}).textLayers))))&&!(key==='scene-entry'&&k==='selected')).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,clean(x,k)]))
  if(typeof v==='string'&&['url','sourceUrl'].includes(key)){
   try{const url=new URL(v,'https://local.invalid');if(/^\/uploads\/\d+\//.test(url.pathname))return url.pathname}catch{/* not a saved media reference */}
  }
  return v
 }
 return JSON.stringify(clean(value))
}
