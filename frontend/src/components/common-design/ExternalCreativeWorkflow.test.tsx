import {describe,it,expect,vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import ExternalCreativeWorkflow from './ExternalCreativeWorkflow'
import {readFileSync} from 'node:fs'
import {contrastRatio} from '../../lib/carousel/brandKit'
vi.mock('../../contexts/AuthContext',()=>({useAuth:()=>({user:{id:99,username:'isolated-fixture',role:'admin'},loading:false})}))
describe('shared external creative entry',()=>{
 it('renders prompt, pack, manual external transfer, and import controls for each creator before any external provider call',()=>{
  for(const target of ['post','carousel','reel'] as const){
   const html=renderToStaticMarkup(<ExternalCreativeWorkflow target={target}/>)
   for(const label of ['Import External AI Creative','Brand Kit','Brand Respect','Content Calendar','Generate Creative Prompt','Four creative alternatives','Copy Full Prompt','Download Prompt','Download Complete Creative Generation Pack','Help refine with Gemini','External creatives','Generate and review native reconstruction'])expect(html).toContain(label)
   expect(html).toContain('isolated-fixture')
   expect(html).toContain('sg-external-creative sg-ui-light')
   expect(html).toMatch(/<button[^>]*class="[^"]*sg-external-primary[^"]*"[^>]*>Generate Creative Prompt<\/button>/)
   expect(html).toMatch(/<button[^>]*class="[^"]*sg-external-action[^"]*"[^>]*disabled=""[^>]*>Copy Full Prompt<\/button>/)
   if(target==='post'){expect(html).toContain('Import editable design package');expect(html).toContain('Upload creative ZIP');expect(html).toContain('Advanced: import JSON and images separately')}else{expect(html).not.toContain('Import editable design package');expect(html).not.toContain('Upload creative ZIP')}
   expect(html).not.toContain('Create new Railway')
  }
 })
 it('uses light semantic colour pairs with readable contrast, including disabled controls',()=>{
  const light=readFileSync(new URL('../../styles/ui-theme.css',import.meta.url),'utf8').split('/* theme: dark */')[0]
  const token=(name:string)=>{
   const match=light.match(new RegExp('--'+name+':\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%'))
   expect(match,name).not.toBeNull()
   const [h,s0,l0]=match!.slice(1).map(Number),s=s0/100,l=l0/100
   const a=s*Math.min(l,1-l)
   const channel=(n:number)=>{
    const k=(n+h/30)%12
    return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')
   }
   return '#'+[0,8,4].map(channel).join('')
  }
  for(const [fg,bg] of [
   ['foreground','card'],['foreground','background'],['foreground','secondary'],
   ['muted-foreground','muted'],['muted-foreground','card'],
   ['selected-foreground','selected'],['selected-foreground','accent-foreground'],
   ['accent-foreground','accent'],['hover-foreground','hover']
  ])expect(contrastRatio(token(fg),token(bg)), fg+' on '+bg).toBeGreaterThanOrEqual(4.5)
 })
})
