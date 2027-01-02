import {describe,it,expect} from 'vitest'
import {approvePositioning,emptyPositioning,positioningText,latestPositioning,type PositioningState} from './masterPositioning'
const fields={...emptyPositioning(),positioning:'Branding through packaging',mission:'Teach',domains:'Consumer psychology',audience:'All professions',narrative:'Investment',rhetoric:'Educational',methods:'Case studies'}
describe('master positioning',()=>{
 it('isolates Brand Kits and retains approved history',()=>{
  const first=approvePositioning<PositioningState>({},1,fields,'2027-01-01')
  const second=approvePositioning(first,2,{...fields,positioning:'Wellbeing literacy'},'2027-01-01')
  const third=approvePositioning(second,1,{...fields,positioning:'Perception and value'},'2027-01-02')
  expect(latestPositioning(third,1)?.version).toBe(2)
  expect(positioningText(third,1)).toContain('Perception and value')
  expect(positioningText(third,1)).not.toContain('Wellbeing literacy')
  expect(positioningText(third,2)).toContain('Wellbeing literacy')
  expect(positioningText(third,3)).toBe('')
  expect(first.positioningProfiles?.['1']).toHaveLength(1)
 })
 it('uses only approved matching legacy strategy, never an unapproved draft',()=>{
  const d={versions:[{brandKitId:1,version:1,approvedAt:'2027-01-01',decisions:{positioning:'Education'}},{brandKitId:1,version:2,decisions:{positioning:'Draft'}}]}
  expect(positioningText(d,1)).toContain('Education')
  expect(positioningText(d,1)).not.toContain('Draft')
  expect(positioningText(d,2)).toBe('')
 })
})
