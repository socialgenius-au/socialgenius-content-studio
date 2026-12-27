import {describe,it,expect} from 'vitest'
import {cleanWhiteEdgePixels} from './whiteEdgeCleanup'

describe('transparent cutout white edge cleaning',()=>{
 it('removes only exterior-connected white pixels and keeps coloured product and enclosed logo whites',()=>{
  const W=9,H=9,a=new Uint8ClampedArray(W*H*4)
  const at=(x:number,y:number)=>4*(y*W+x)
  const set=(x:number,y:number,r:number,g:number,b:number,alpha=255)=>a.set([r,g,b,alpha],at(x,y))
  // Original transparent margin, white matte halo, saturated product frame,
  // completely enclosed white logo detail.
  for(let y=1;y<8;y++)for(let x=1;x<8;x++)set(x,y,250,247,246)
  for(let y=2;y<7;y++)for(let x=2;x<7;x++)set(x,y,160,89,29)
  set(4,4,255,255,255)
  const {pixels,changed}=cleanWhiteEdgePixels(a,W,H,55)
  expect(changed).toBe(24)
  expect(pixels[at(1,1)+3]).toBe(0)
  expect(Array.from(pixels.slice(at(4,4),at(4,4)+4))).toEqual([255,255,255,255])
  expect(Array.from(pixels.slice(at(3,3),at(3,3)+4))).toEqual([160,89,29,255])
  expect(a[at(1,1)+3]).toBe(255)
 })
 it('retains darker and saturated edges; requires transparent exterior',()=>{
  const a=new Uint8ClampedArray(4*4*4)
  a.set([180,180,180,255],20);a.set([255,220,100,255],24)
  const result=cleanWhiteEdgePixels(a,4,4,55)
  expect(result.changed).toBe(0)
  expect(result.pixels).toEqual(a)
  expect(()=>cleanWhiteEdgePixels(new Uint8ClampedArray(4*4*4).fill(255),4,4,55)).toThrow('transparent cutout')
 })
})
