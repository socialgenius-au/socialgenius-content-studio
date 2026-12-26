import {describe,it,expect} from 'vitest'
import {slidePrompt} from './MetaImagePanel'
describe('Meta creative prompt',()=>{
 it('requests four genuinely distinct finished designs',()=>{
  expect(slidePrompt('Brand brief','',0,1,false,4)).toContain('four genuinely distinct')
 })
 it('preserves exact slide copy and uses approved cover as a reference',()=>{
  const p=slidePrompt('Brand brief','Recognition and trust',1,5,true,1)
  expect(p).toContain('slide 2 of 5')
  expect(p).toContain('Recognition and trust')
  expect(p).toContain('@Image1')
  expect(p).toContain('Do not copy the cover text')
 })
})
