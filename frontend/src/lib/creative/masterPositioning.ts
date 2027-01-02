// Shared positioning contract; store approved versions in the existing private Strategy Room.
export const POSITIONING_FIELDS={"positioning":"Master brand positioning","mission":"Educational mission","domains":"Knowledge domains","audience":"Knowledge audience (not only purchasers)","narrative":"Brand narrative","rhetoric":"Communication rhetoric / tone","methods":"Teaching methodologies","commercial":"Commercial value and differentiation","crossIndustry":"Cross-industry applications","horizon":"History, evolution and future horizon","evidence":"Evidence and claim boundaries"} as const
export type PositioningField=keyof typeof POSITIONING_FIELDS
export type PositioningFields=Record<PositioningField,string>
export type MasterPositioning={brandKitId:number;version:number;approvedAt:string;fields:PositioningFields}
export type PositioningState={positioningProfiles?:Record<string,MasterPositioning[]>;versions?:{brandKitId?:number;version:number;approvedAt?:string;decisions:Record<string,string>}[]}
export const POSITIONING_RULE="Treat the approved master positioning as the governing creative direction, not merely a product or industry label. Teach a useful idea in its larger knowledge territory; choose a suitable method (case study, anatomy, evolution, comparison, psychology, commercial analysis or other approved method), relevant cross-profession example and meaningful takeaway. Connect the topic to brand perception, customer experience or commercial value when relevant, not a generic product pitch. Distinguish knowledge audiences from purchase audiences. Respect approved campaign intent, exact reviewed copy, brand identity and facts; never invent research, statistics, outcomes, case studies or guaranteed returns. Label hypothetical examples and future scenarios. If positioning is unavailable, do not invent it."
export const emptyPositioning=()=>Object.fromEntries(Object.keys(POSITIONING_FIELDS).map(k=>[k,''])) as PositioningFields
export function latestPositioning(data:PositioningState|null|undefined,kitId:number|undefined){
 if(!kitId)return undefined
 return data?.positioningProfiles?.[String(kitId)]?.filter(v=>v.brandKitId===kitId&&v.approvedAt&&v.fields?.positioning?.trim()).slice(-1)[0]
}
export function positioningText(data:PositioningState|null|undefined,kitId:number|undefined):string{
 if(!kitId)return ''
 const profile=latestPositioning(data,kitId)
 if(profile)return ['Approved master positioning v'+profile.version,...Object.entries(POSITIONING_FIELDS).flatMap(([k,label])=>{const v=profile.fields[k as PositioningField];return typeof v==='string'&&v.trim()?[label+': '+v.trim().slice(0,700)]:[]}),POSITIONING_RULE].join('\n')
 const v=data?.versions?.filter(v=>v.brandKitId===kitId&&v.approvedAt&&v.decisions.positioning?.trim()).slice(-1)[0]
 if(!v?.decisions.positioning?.trim())return ''
 return ['Approved strategy v'+v.version,...['positioning','differentiation','message','pillars','voice','audience'].flatMap(k=>v.decisions[k]?[k+': '+v.decisions[k].slice(0,700)]:[]),POSITIONING_RULE].join('\n')
}
export function approvePositioning<T extends PositioningState>(data:T,kitId:number,fields:PositioningFields,approvedAt:string):T{
 if(!Number.isSafeInteger(kitId)||kitId<=0||!['positioning','mission','domains','audience','narrative','rhetoric','methods'].every(k=>fields[k as PositioningField]?.trim()))throw Error('Complete the required positioning fields for the selected Brand Kit.')
 const prior=data.positioningProfiles?.[String(kitId)]??[]
 const version=Math.max(0,...prior.map(v=>v.version))+1
 const profile={brandKitId:kitId,version,approvedAt,fields:Object.fromEntries(Object.keys(POSITIONING_FIELDS).map(k=>[k,fields[k as PositioningField].trim().slice(0,700)])) as PositioningFields}
 return {...data,positioningProfiles:{...data.positioningProfiles,[String(kitId)]:[...prior,profile]}}
}
