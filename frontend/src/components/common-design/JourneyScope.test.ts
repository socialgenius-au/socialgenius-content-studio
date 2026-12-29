import {describe,it,expect} from 'vitest'
import {createJourneyRegistry} from './JourneyScope'
import {journeyStep} from './visualJourneyModel'
const journey=(title:string)=>({title,steps:[journeyStep('a','Current','Existing stage',0)],active:'a'})
describe('contextual Journey registry',()=>{
 it('selects the latest mounted context and restores the prior context when removed',()=>{
  const store=createJourneyRegistry()
  store.register('editor',journey('Editor'));store.register('wizard',journey('Wizard'))
  expect(store.getSnapshot()?.journey.title).toBe('Wizard')
  store.remove('wizard');expect(store.getSnapshot()?.journey.title).toBe('Editor')
  store.remove('editor');expect(store.getSnapshot()).toBeUndefined()
 })
 it('refreshes contextual previews without losing the active state',()=>{
  const store=createJourneyRegistry()
  const state={...journey('Reconstruction'),active:'technical',completed:['brief']}
  store.register('edit',state);expect(store.getSnapshot()?.journey).toBe(state)
  store.register('edit',{...state,completed:['brief','technical']})
  expect(store.getSnapshot()?.journey.completed).toEqual(['brief','technical'])
 })
})
