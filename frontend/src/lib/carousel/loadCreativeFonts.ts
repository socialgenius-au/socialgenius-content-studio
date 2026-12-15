import { resolveFont, type BrandTokens, type PostElement, type PostPage, type TextStyle } from '../postDocument'
import { CREATIVE_FONTS } from './creativeFonts'

const bundled = new Set<string>([...CREATIVE_FONTS.map(f=>f.name),'Montserrat'])
/** Wait for the real local faces before painting any raster output. A failed registered font
 * is an export error, never a silent substitution. Other user/custom fonts follow normal browser loading. */
export async function ensureCreativeFonts(pages:PostPage[],tokens?:BrandTokens):Promise<void>{
  if(typeof document==='undefined'||!document.fonts?.load)return
  const jobs=new Map<string,Set<string>>()
  function add(style:TextStyle,content:string){
    const family=resolveFont(style.fontFamily,tokens).split(',')[0].trim().replace(/^['"]|['"]$/g,'')
    if(!bundled.has(family))return
    const descriptor=(style.italic?'italic ':'normal ')+style.fontWeight+' 24px "'+family+'"'
    if(!jobs.has(descriptor))jobs.set(descriptor,new Set(['Aa']))
    jobs.get(descriptor)!.add(content)
  }
  function walk(elements:PostElement[]){for(const el of elements){
    if(!el.visible)continue
    if(el.type==='text')add(el.style,el.content)
    else if(el.type==='shape'&&el.text)add(el.text.style,el.text.content)
    else if(el.type==='group')walk(el.children)
  }}
  pages.forEach(p=>walk(p.elements))
  await Promise.all([...jobs].map(async ([descriptor,samples])=>{
    const faces=await document.fonts.load(descriptor,[...samples].join(' '))
    if(!faces.length)throw Error('Could not load '+descriptor+'. Retry export after the fonts finish loading.')
  }))
  await document.fonts.ready
}
