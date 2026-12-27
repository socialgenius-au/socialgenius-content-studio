import {describe,it,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import HoverToolRail,{toolCardPosition,TOOL_CARD_SIZE} from './HoverToolRail'
describe('Post Creator labelled tool hover cards',()=>{
 it('places the card on the canvas-facing side without changing rail geometry',()=>{
  expect(TOOL_CARD_SIZE).toBe(80)
  const viewport={width:1200,height:800}
  expect(toolCardPosition({left:60,right:102,top:100,bottom:142},viewport,'right')).toEqual({left:107,top:81})
  expect(toolCardPosition({left:1000,right:1042,top:100,bottom:142},viewport,'left')).toEqual({left:915,top:81})
 })
 it('flips and clamps the card at the screen boundaries',()=>{
  const viewport={width:400,height:500}
  expect(toolCardPosition({left:350,right:392,top:470,bottom:512},viewport,'right')).toEqual({left:265,top:400})
  expect(toolCardPosition({left:5,right:47,top:0,bottom:42},viewport,'left')).toEqual({left:52,top:4})
 })
 it('preserves the original accessible tool buttons and hides the card before hover',()=>{
  const html=renderToStaticMarkup(<HoverToolRail className="sg-post-rail" label="Design tools" side="right"><button aria-label="Brand Kit">Icon</button></HoverToolRail>)
  expect(html).toContain('<nav class="sg-post-rail" aria-label="Design tools"')
  expect(html).toContain('data-tool-hover-rail')
  expect(html).toContain('<button aria-label="Brand Kit">Icon</button>')
  expect(html).not.toContain('tool-hover-card')
 })
})
