import {describe,it,expect} from 'vitest'
import {traceLogo,layers} from './logoTrace'
describe('stacked logo reconstruction',()=>{
 it('separates three stacked regions and preserves independent colour paths',()=>{
  const w=100,h=100,data=new Uint8ClampedArray(w*h*4).fill(255)
  const rect=(x:number,y:number,ww:number,hh:number,c:number[])=>{for(let yy=y;yy<y+hh;yy++)for(let xx=x;xx<x+ww;xx++){let i=(yy*w+xx)*4;data.set([...c,255],i)}}
  rect(35,10,30,30,[20,40,65]);rect(48,16,10,18,[50,120,110]);rect(20,50,60,12,[20,40,65]);rect(25,75,50,8,[190,145,60])
  const t=traceLogo(data,w,h);expect(t.confident).toBe(true);expect(t.split1).toBeLessThan(t.split2);expect(t.colors[3]).toBe('#FFFFFF')
  const p=layers(t,t.split1,t.split2);expect(p).toHaveLength(3);expect(p.every(g=>g.bounds.w>0&&g.paths.some(Boolean))).toBe(true)
 })
 it('rejects an image with no detectable artwork',()=>{expect(()=>traceLogo(new Uint8ClampedArray(400).fill(255),10,10)).toThrow()})
})
