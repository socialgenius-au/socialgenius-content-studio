import {describe,it,expect,vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {emptyKit} from '../../lib/carousel/brandKit'
import {proposeReelPlan} from './reelProduction'
import {reelSize} from './reelScenes'
import type {ReelMetadata} from './reelMaster'
import ReelDirectorPanel from './ReelDirectorPanel'
import ReelStoryboardAssistant from './ReelStoryboardAssistant'
import {AuthProvider} from '../../contexts/AuthContext'
import {generateApi,assetsApi} from '../../api/client'
const meta:ReelMetadata={version:1,master_key:'local-ui-fixture',pathway:'independent',brief:{topic:'Packaging product',purpose:'Product demonstration',message:'Show the product',cta:'Ask us',duration:'10'},brandMode:'respect',brand:{id:1,name:'Test brand',version:'1',updatedAt:'2026-12-25',kit:{...emptyKit(),logos:[{id:'primary',label:'Primary logo',asset_id:3,url:'/uploads/1/logo.png'}]}},status:'draft',revision:1}
describe('Reel production UI wiring (server-rendered markup)',()=>{
 it('renders the provider, scope, references and transfer review controls without any automatic API requests',()=>{
  const ai=vi.spyOn(generateApi,'fieldSuggestions'),download=vi.spyOn(assetsApi,'download')
  const html=renderToStaticMarkup(<AuthProvider><ReelDirectorPanel plan={proposeReelPlan(meta)} meta={meta} format={reelSize('9:16')} onSettings={()=>{}}/></AuthProvider>)
  expect(html).toContain('Meta video generator');expect(html).toContain('Google Gemini video generator')
  expect(html).toContain('Full Reel (10s)');expect(html).toContain('Download both providers + references')
  expect(html).toContain('I reviewed the storyboard');expect(html).toContain('Upload Media')
  expect(ai).not.toHaveBeenCalled();expect(download).not.toHaveBeenCalled();ai.mockRestore();download.mockRestore()
 })
 it('shows explicit optional AI storyboard action without making a request',()=>{
  const ai=vi.spyOn(generateApi,'fieldSuggestions')
  const html=renderToStaticMarkup(<ReelStoryboardAssistant plan={proposeReelPlan(meta)} meta={meta} format={reelSize('9:16')} onApply={()=>{}}/>)
  expect(html).toContain('Suggest complete short storyboard with Gemini');expect(html).toContain('protected scenes never change')
  expect(ai).not.toHaveBeenCalled();ai.mockRestore()
 })
})
