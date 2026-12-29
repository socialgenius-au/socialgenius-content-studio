export type JourneyStep = { id: string; label: string; description: string; image: number; delivery?: boolean }
export const journeyStep = (id:string,label:string,description:string,image:number,delivery=false):JourneyStep=>({id,label,description,image,delivery})
export const studioJourney=[
 journeyStep('intelligence','Intelligence','Understand your market and competitors.',0),
 journeyStep('brand','Brand Kit','Set logos, colours and typography.',1),
 journeyStep('strategy','Strategy','Agree positioning and audience.',2),
 journeyStep('plan','Content Plan','Choose ideas and prepare briefs.',4),
 journeyStep('calendar','Calendar','Plan creation and publishing dates.',3),
 journeyStep('create','Create','Build an editable creative.',6),
 journeyStep('publish','Publish / export','Deliver in the right format.',9,true),
]
export const postJourney=[
 journeyStep('start','Choose a route','Start from a brief, template or scratch.',5),
 journeyStep('brief','Content brief','Define audience, purpose and copy.',4),
 journeyStep('design','Design & edit','Change independent text, image and design layers.',6),
 journeyStep('review','Review','Check the artwork and message.',7),
 journeyStep('adapt','Platform preview','Check size, crop and readability.',8),
 journeyStep('export','Export','Download or prepare your post for delivery.',9,true),
]
export const carouselJourney=[
 journeyStep('start','Choose a route','Start a wizard, blueprint or saved design.',5),
 journeyStep('brief','Brief & strategy','Set purpose, audience and brand.',4),
 journeyStep('story','Slide narrative','Plan a connected sequence of slides.',10),
 journeyStep('design','Design & edit','Edit each slide and its independent layers.',6),
 journeyStep('preview','Preview','Review slide sequence and readability.',7),
 journeyStep('export','Export','Download the completed carousel.',9,true),
]
export const videoJourney=[
 journeyStep('brief','Brief','Define audience, purpose and story.',4),
 journeyStep('plan','Storyboard','Plan scenes, script and visual direction.',11),
 journeyStep('media','Media','Import licensed footage and assets.',12),
 journeyStep('edit','Edit video','Arrange scenes, tracks, text and motion.',13),
 journeyStep('review','Review','Preview the video before delivery.',7),
 journeyStep('export','Export','Render the video in the chosen format.',9,true),
]
export const brandJourney = [
 journeyStep('Overview','Overview','Define the business and brand identity.',1),
 journeyStep('Logo & Assets','Logo & Assets','Select and maintain brand marks.',12),
 journeyStep('Colours','Colours','Create a coordinated brand palette.',1),
 journeyStep('Typography','Typography','Select distinctive and readable fonts.',15),
 journeyStep('Messaging','Messaging','Set promise, tagline and key messages.',4),
 journeyStep('Personality & Tone','Personality & Tone','Define how the brand communicates.',14),
 journeyStep('Imagery','Imagery','Choose your brand imagery direction.',12),
 journeyStep('Visual Guidelines','Visual Guidelines','Define visual consistency.',5),
 journeyStep('Brand Applications','Brand Applications','Preview the identity in use.',8),
]
export function journeyProgress(steps:readonly JourneyStep[],active:string,completed:readonly string[]=[]){
 const position=steps.findIndex(s=>s.id===active)
 const done=new Set(completed.filter(id=>steps.some(s=>s.id===id)))
 return {position,total:steps.length,completed:done.size,status:(id:string)=>id===active?'current':done.has(id)?'complete':'pending'}
}
export function spritePosition(image:number){
 const n=Math.max(0,Math.min(15,Math.floor(image)))
 return (n%4*100/3)+'% '+(Math.floor(n/4)*100/3)+'%'
}

export function studioStage(path:string){
 const parts=path.split('/').filter(Boolean)
 const leaf=parts[0]==='clients'&&parts.length>=3?parts[2]:parts[parts.length-1]??''
 return ({'commercial-intelligence':'intelligence', 'post-creator-v2':'create','carousel-creator':'create','video-studio-v2':'create','video-studio-v3':'create','reel-creator':'create',intelligence:'intelligence',positioning:'strategy','brand-kit':'brand',brands:'brand',strategy:'strategy',campaigns:'plan','dashboard-classic':'plan',calendar:'calendar',create:'create',repurpose:'create',publish:'publish',analytics:'publish'} as Record<string,string>)[leaf]??''
}
