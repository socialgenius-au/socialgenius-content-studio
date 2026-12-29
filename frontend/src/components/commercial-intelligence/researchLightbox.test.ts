import {describe,expect,it} from 'vitest'
import {clampZoom,fittedWidth} from './ResearchLightbox'
describe('full-page research sizing',()=>{
 it('fits the entire portrait page in the actual reading viewport',()=>{
  expect(fittedWidth({width:2400,height:3200},{width:1200,height:800},'screen')).toBe(582)
  expect(fittedWidth({width:2400,height:3200},{width:1200,height:800},'width')).toBe(1176)
 })
 it('fits landscape and mobile viewport without distorting the page',()=>{
  expect(fittedWidth({width:3200,height:1800},{width:390,height:650},'screen')).toBe(366)
  expect(fittedWidth({width:0,height:0},{width:390,height:650},'screen')).toBe(0)
 })
 it('bounds manual zoom',()=>{
  expect(clampZoom(.001)).toBe(.5)
  expect(clampZoom(99)).toBe(8)
  expect(clampZoom(1.25)).toBe(1.25)
 })
})
