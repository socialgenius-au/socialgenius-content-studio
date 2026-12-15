import {describe,it,expect} from 'vitest'
import {hexToHsv,hsvToHex,wheelMarker,wheelPosition} from './colorWheel'

describe('custom HSV colour wheel',()=>{
 it('round trips exact colours, including non-palette colours and grayscale',()=>{
  for(const color of ['#ff0000','#00ff00','#0000ff','#fbd712','#0194ce','#a418d5','#29372f','#ffffff','#000000','#878787','#123456'])
   expect(hsvToHex(hexToHsv(color))).toBe(color)
  expect(hsvToHex(hexToHsv('#abc'))).toBe('#aabbcc')
 })
 it('maps angular positions to hue and radial distance to saturation',()=>{
  const initial={h:34,s:.5,v:.7}
  expect(wheelPosition(0,-1,initial)).toEqual({h:0,s:1,v:.7})
  expect(wheelPosition(1,0,initial)).toEqual({h:90,s:1,v:.7})
  expect(wheelPosition(0,1,initial)).toEqual({h:180,s:1,v:.7})
  expect(wheelPosition(-2,0,initial)).toEqual({h:270,s:1,v:.7})
  expect(wheelPosition(0,0,initial)).toEqual({h:34,s:0,v:.7})
 })
 it('places the marker at the correct click position',()=>{
  const state=wheelPosition(.3,-.4,{h:0,s:0,v:.5})
  expect(wheelMarker(state).x).toBeCloseTo(65)
  expect(wheelMarker(state).y).toBeCloseTo(30)
 })
 it('supports full brightness, black, desaturation and vivid arbitrary custom colours',()=>{
  expect(hsvToHex({h:210,s:1,v:1})).toBe('#0080ff')
  expect(hsvToHex({h:210,s:1,v:0})).toBe('#000000')
  expect(hsvToHex({h:210,s:0,v:1})).toBe('#ffffff')
  expect(hsvToHex({h:210,s:0,v:.5})).toBe('#808080')
 })
})
