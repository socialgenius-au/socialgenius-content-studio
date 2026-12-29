import {describe,it,expect,vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {compactResearchContext,researchReferences,evidenceLabel,researchStagePreview,type IntelligenceContext,type Finding} from '../../services/commercialIntelligence'
const finding:Finding={title:'Synthetic audience',value:'Test segment',kind:'hypothesis',sources:['https://example.test/'],observation_date:'2026-12-01',confidence:'low'}
const ctx:IntelligenceContext={reports:[{id:'test',title:'Synthetic report',category:'audience',version:2,research_date:'2026-12-01',next_review_date:'2027-03-01',market:{country:'Australia',state:'NSW',city:'Sydney',region:'Greater Sydney',industry:'Synthetic',sub_industry:''},visibility:'private',source_urls:[],structured:{schema_version:1,findings:[],competitors:[],opportunities:[],audiences:[finding],recommendations:[]}}]}
describe('Commercial Intelligence common context contract',()=>{
 it('preserves finding classification and provenance instead of presenting it as a confirmed fact',()=>{
  const r=researchReferences(ctx,'audiences')[0]
  expect(r.finding.kind).toBe('hypothesis');expect(r.report.version).toBe(2)
  expect(evidenceLabel(r.finding)).toBe('Hypothesis')
  const compact=compactResearchContext(ctx)
  expect(compact.evidence).toHaveLength(1)
  expect(compact.evidence[0]).toMatchObject({kind:'hypothesis',confidence:'low',provenance:{report_id:'test',version:2,visibility:'private'}})
  expect(compactResearchContext(ctx,1)).toMatchObject({evidence:[],omitted:1})
 })
 it('labels stages from actual approved context and never treats unimported research as completed',()=>{
  expect(researchStagePreview({reports:[]},[],'competitor')).toMatchObject({source:'projected',reportCount:0,evidenceCount:0})
  expect(researchStagePreview(ctx,[],'audience')).toMatchObject({source:'live',reportCount:1,evidenceCount:1})
  expect(researchStagePreview(ctx,[],'industry')).toMatchObject({source:'projected',reportCount:0,evidenceCount:0})
  const cross={reports:[{...ctx.reports[0],category:'business' as const}]}
  expect(researchStagePreview(cross,[],'audience')).toMatchObject({source:'live',evidenceCount:1})
 })
 it('has an optional research reference and does not automatically fetch or apply',async()=>{
  vi.stubEnv('VITE_COMMERCIAL_INTELLIGENCE_ENABLED','true')
  vi.resetModules()
  const {default:ResearchReference}=await import('./ResearchReference')
  const apply=vi.fn()
  const html=renderToStaticMarkup(<ResearchReference onAudience={apply}/>)
  expect(html).toContain('Load approved research')
  expect(html).toContain('continue manually')
  expect(apply).not.toHaveBeenCalled()
  vi.unstubAllEnvs()
 })
})
