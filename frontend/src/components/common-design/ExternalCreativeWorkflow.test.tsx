import {describe,it,expect,vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import ExternalCreativeWorkflow from './ExternalCreativeWorkflow'
vi.mock('../../contexts/AuthContext',()=>({useAuth:()=>({user:{id:99,username:'isolated-fixture',role:'admin'},loading:false})}))
describe('shared external creative entry',()=>{
 it('renders prompt, pack, manual external transfer, and import controls for each creator before any external provider call',()=>{
  for(const target of ['post','carousel','reel'] as const){
   const html=renderToStaticMarkup(<ExternalCreativeWorkflow target={target}/>)
   for(const label of ['Import External AI Creative','Brand Kit','Brand Respect','Content Calendar','Generate Creative Prompt','Four creative alternatives','Copy Full Prompt','Download Prompt','Download Complete Creative Generation Pack','Help refine with Gemini','External creatives','Generate and review native reconstruction'])expect(html).toContain(label)
   expect(html).toContain('isolated-fixture')
   expect(html).not.toContain('Create new Railway')
  }
 })
})
