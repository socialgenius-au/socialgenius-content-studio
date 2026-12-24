import { describe,it,expect } from 'vitest'
import { creationRequestId, positiveId, readManagedReel } from './reelMaster'
describe('managed Reel master identity',()=>{
 it('reuses a request key on retry / refresh, refuses invalid keys',()=>{
  expect(creationRequestId(new URLSearchParams('request=12345678-stable'),()=> 'new-request')).toBe('12345678-stable')
  expect(creationRequestId(new URLSearchParams('request=%20oops'),()=> 'new-request')).toBe('new-request')
 })
 it('rejects invalid IDs',()=>{for(const v of [null,'','-1','1.2','foo',Infinity])expect(positiveId(v)).toBeNull();expect(positiveId('21')).toBe(21)})
 it('guards the native editor version and managed metadata',()=>{
  expect(()=>readManagedReel({editor_version:2,reel:{version:1,master_key:'abc',revision:1}})).toThrow()
  expect(()=>readManagedReel({editor_version:3,draft:{version:1}})).toThrow()
  expect(readManagedReel({editor_version:3,reel:{version:1,master_key:'abc',revision:2}}).revision).toBe(2)
 })
})
