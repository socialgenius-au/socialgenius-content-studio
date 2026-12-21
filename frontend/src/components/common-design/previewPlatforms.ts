export type MediaKind = 'image' | 'carousel' | 'video'
export type Placement = { id:string; label:string; kind:MediaKind; width:number; height:number; vertical?:boolean; maxSlides?:number; maxSeconds?:number; note?:string }
export type PreviewPlatform = { name:string; key:string; icon:string; color:string; grid:boolean; docs:string; placements:Placement[] }
const p = (id:string,label:string,kind:MediaKind,width:number,height:number,extra:Partial<Placement>={}):Placement => ({id,label,kind,width,height,...extra})
const v = (id:string,label:string,maxSeconds?:number)=>p(id,label,'video',1080,1920,{vertical:true,maxSeconds})
const story = (label:string)=>[p('story-image',label,'image',1080,1920,{vertical:true}),v('story-video',label)]
export const PLATFORMS:PreviewPlatform[] = [
 {name:'Instagram',key:'instagram',icon:'Instagram',color:'#a02964',grid:true,docs:'https://about.fb.com/news/2023/08/music-and-collabs-on-instagram/',placements:[p('carousel','Carousel post','carousel',1080,1080,{maxSlides:20}),p('post','Photo post','image',1080,1080),v('reel','Reel'),...story('Story')]},
 {name:'Facebook',key:'facebook',icon:'Facebook',color:'#1455a7',grid:false,docs:'https://about.fb.com/news/2025/06/making-it-easier-create-videos-facebook/',placements:[p('multi','Multi-image post','carousel',1200,630),p('post','Photo post','image',1200,630),v('reel','Reel'),...story('Story'),p('video','Feed video','video',1920,1080)]},
 {name:'LinkedIn',key:'linkedin',icon:'Linkedin',color:'#17608a',grid:false,docs:'https://www.linkedin.com/help/linkedin/answer/a518996/posting-and-sharing-content-overview?lang=en',placements:[p('document','Document carousel','carousel',1200,1200,{note:'LinkedIn document posts require a supported document file (such as PDF). Preview does not convert artwork.'}),p('post','Image post','image',1200,1200),p('video','Video post','video',1920,1080)]},
 {name:'TikTok',key:'tiktok',icon:'Music2',color:'#151515',grid:true,docs:'https://support.tiktok.com/en/using-tiktok/creating-videos/making-a-post',placements:[p('photos','Photo carousel','carousel',1080,1920,{vertical:true,maxSlides:35}),p('photo','Photo post','image',1080,1920,{vertical:true}),v('video','Short-form video')]},
 {name:'YouTube',key:'youtube',icon:'Youtube',color:'#b52124',grid:true,docs:'https://support.google.com/youtube/answer/12779649',placements:[v('short','Short',180),p('video','Standard video','video',1920,1080),p('thumbnail','Video thumbnail','image',1280,720),p('community','Community image post','image',1080,1080),p('community-gallery','Community image gallery','carousel',1080,1080,{maxSlides:5})]},
 {name:'Pinterest',key:'pinterest',icon:'P',color:'#a91b30',grid:true,docs:'https://help.pinterest.com/en/article/create-a-pin-from-an-image-or-video',placements:[p('pin','Image Pin','image',1000,1500),p('video-pin','Video Pin','video',1000,1500)]},
 {name:'WhatsApp',key:'whatsapp',icon:'MessageCircle',color:'#16794b',grid:false,docs:'https://faq.whatsapp.com/643144237275579/',placements:[...story('Status'),p('channel','Channel image','image',1080,1080),p('channel-video','Channel video','video',1080,1920),p('message','Business message image','image',1080,1080),p('message-video','Business message video','video',1080,1920)]},
 {name:'Snapchat',key:'snapchat',icon:'Ghost',color:'#827000',grid:false,docs:'https://help.snapchat.com/hc/en-us/articles/7012288096532-How-do-I-post-Snaps-to-Spotlight',placements:[...story('Story'),v('spotlight','Spotlight')]},
 {name:'X',key:'x',icon:'X',color:'#171717',grid:false,docs:'https://help.x.com/en/using-x/how-to-post',placements:[p('multi','Multi-image post','carousel',1200,675,{maxSlides:4}),p('image','Image post','image',1200,675),p('video','Video post','video',1920,1080)]},
 {name:'Threads',key:'threads',icon:'AtSign',color:'#171717',grid:false,docs:'https://developers.facebook.com/docs/threads/posts',placements:[p('multi','Multi-image post','carousel',1080,1080),p('image','Image post','image',1080,1080),p('video','Video post','video',1080,1920)]},
 {name:'Reddit',key:'reddit',icon:'MessageSquare',color:'#c33d14',grid:false,docs:'https://support.reddithelp.com/hc/en-us/articles/360060422572-How-do-I-post-and-comment-on-Reddit',placements:[p('gallery','Image gallery','carousel',1080,1080,{note:'The destination community must allow image galleries.'}),p('image','Image post','image',1080,1080),p('video','Video post','video',1920,1080)]},
 {name:'Google Business Profile',key:'google-business',icon:'MapPin',color:'#176044',grid:false,docs:'https://support.google.com/business/answer/7342169',placements:[p('update','Update / promotional image','image',1200,900),p('offer','Offer','image',1200,900,{note:'Offer title, dates and terms must be supplied when publishing.'}),p('event','Event','image',1200,900,{note:'Event name and dates must be supplied when publishing.'}),p('update-video','Video update','video',1200,900)]},
]
export function defaultPlacement(platform:PreviewPlatform,kind:MediaKind,portrait=false) {
 return (kind==='video'&&portrait?platform.placements.find(f=>f.kind===kind&&f.vertical):undefined) ?? platform.placements.find(f=>f.kind===kind) ?? platform.placements[0]
}
export function incompatibility(placement:Placement,kind:MediaKind,count:number,width:number,height:number,duration=0) {
 if(placement.kind!==kind) return `This placement requires ${placement.kind==='carousel'?'multiple images':placement.kind==='image'?'a single still image':'video content'}. The original project is unchanged.`
 if(placement.maxSlides&&count>placement.maxSlides) return `This placement supports up to ${placement.maxSlides} images. Your project has ${count}; no slides have been removed.`
 if(placement.id==='short'&&width>height) return 'YouTube Shorts require square or vertical video. Choose Standard video or reformat separately.'
 if(placement.maxSeconds&&duration>placement.maxSeconds) return `This placement supports up to ${placement.maxSeconds} seconds. Your original video is unchanged.`
 return ''
}
/** Approximate editorial guides, not publishing guarantees. Ratios are percentages. */
export function safeZones(placement:Placement,grid=false) {
 if(grid) return {top:8,right:8,bottom:8,left:8}
 return placement.vertical ? {top:12,right:18,bottom:24,left:7} : {top:7,right:7,bottom:9,left:7}
}
