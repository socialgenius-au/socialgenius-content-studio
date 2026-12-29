import {describe,expect,it} from 'vitest'
import {journeyProgress,postJourney,carouselJourney,videoJourney,brandJourney,spritePosition,studioStage} from './visualJourneyModel'
describe('visual journey',()=>{
 it('uses current stage without treating earlier steps as completed',()=>{
  const p=journeyProgress(postJourney,'design')
  expect(p.position).toBe(2);expect(p.total).toBe(6)
  expect(p.status('brief')).toBe('pending');expect(p.status('design')).toBe('current')
  expect(p.completed).toBe(0)
 })
 it('only displays confirmed completion and ignores unknown or repeated step IDs',()=>{
  const p=journeyProgress(carouselJourney,'preview',['brief','brief','story','missing'])
  expect(p.completed).toBe(2);expect(p.status('brief')).toBe('complete');expect(p.status('export')).toBe('pending')
 })
 it('keeps active stage distinct when that stage is also approved',()=>{
  const p=journeyProgress(videoJourney,'review',['review'])
  expect(p.status('review')).toBe('current')
 })
 it('maps all illustrations to the intended sprite grid',()=>{
  expect(spritePosition(0)).toBe('0% 0%');expect(spritePosition(15)).toBe('100% 100%')
  expect(new Set(Array.from({length:16},(_,i)=>spritePosition(i))).size).toBe(16)
  expect(brandJourney.every(s=>s.image>=0&&s.image<=15)).toBe(true)
 })
 it('identifies the actual client module, never guesses a stage on unrelated routes',()=>{
  expect(studioStage('/clients/42/brand-kit')).toBe('brand');expect(studioStage('/clients/42/calendar')).toBe('calendar')
  expect(studioStage('/settings')).toBe('');expect(journeyProgress(postJourney,'').position).toBe(-1)
 })
})
import {summaryVisual,stageSource,artVisual,documentJourneyPreview} from './visualJourneyPreview'
import type {PostDocument} from '../../lib/postDocument'
describe('live and indicative journey visuals',()=>{
 it('does not invent a preview when there is no project data',()=>{expect(summaryVisual('projected',' ',[''])).toBeUndefined()})
 it('keeps future visuals distinct from work in progress',()=>{expect(stageSource(3,2)).toBe('projected');expect(stageSource(2,2)).toBe('live');expect(stageSource(0,2)).toBe('live')})
 it('renders the actual native document without mutating or copying it',()=>{const doc={title:'Kelly',format:{width:1080,height:1350},pages:[{id:'a',name:'Cover'}]} as PostDocument;const original=JSON.stringify(doc);expect(artVisual('live',doc,'Actual')?.document).toBe(doc);const preview=documentJourneyPreview({doc,active:'design'});expect(preview(postJourney[2],2)?.source).toBe('live');expect(preview(postJourney[5],5)?.source).toBe('projected');expect(JSON.stringify(doc)).toBe(original)})
 it('reflects changed text and preserves the forecast label',()=>{expect(summaryVisual('projected','Fresh heading',['New caption'])?.heading).toBe('Fresh heading');expect(summaryVisual('projected','Fresh heading')?.source).toBe('projected')})
})
it('maps commercial intelligence and campaign detail without treating a campaign id as a stage',()=>{
 expect(studioStage('/commercial-intelligence')).toBe('intelligence')
 expect(studioStage('/clients/42/campaigns/campaign-1')).toBe('plan')
 expect(studioStage('/clients/42/positioning')).toBe('strategy')
})
