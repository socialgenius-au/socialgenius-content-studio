import { describe, expect, it } from 'vitest'
import { PLATFORMS, defaultPlacement, incompatibility, safeZones } from './previewPlatforms'
const added=PLATFORMS.slice(3)
describe('universal placement definitions',()=>{
 it('maintains 12 unique platform identities',()=>expect(new Set(PLATFORMS.map(p=>p.key)).size).toBe(12))
 it.each(added)('$name has valid placement IDs, media types, dimensions and safe zones',p=>{
  expect(p.docs).toMatch(/^https:/)
  expect(new Set(p.placements.map(f=>f.id)).size).toBe(p.placements.length)
  for(const f of p.placements){
   expect(f.width/f.height).toBeGreaterThan(0)
   expect(incompatibility(f,f.kind,1,1080,1920,3)).toBe('')
   expect(incompatibility(f,f.kind==='video'?'carousel':'video',2,1080,1920,3)).not.toBe('')
   const z=safeZones(f)
   expect(z.top+z.bottom).toBeLessThan(100);expect(z.left+z.right).toBeLessThan(100)
  }
 })
 it('requires actual Shorts video, duration and compatible orientation',()=>{
  const short=PLATFORMS.find(p=>p.key==='youtube')!.placements[0]
  expect(incompatibility(short,'carousel',3,1080,1920)).toMatch(/video/)
  expect(incompatibility(short,'video',1,1920,1080,3)).toMatch(/square or vertical/)
  expect(incompatibility(short,'video',1,1080,1920,181)).toMatch(/180 seconds/)
 })
 it('does not imply native X carousels exceeding four images or organic multi-image Pins',()=>{
  const x=defaultPlacement(PLATFORMS.find(p=>p.key==='x')!,'carousel')
  expect(incompatibility(x,'carousel',5,1080,1080)).toMatch(/4 images/)
  const pin=defaultPlacement(PLATFORMS.find(p=>p.key==='pinterest')!,'carousel')
  expect(incompatibility(pin,'carousel',3,1080,1080)).not.toBe('')
 })
})
