import {describe,expect,it} from 'vitest'
import {createCarouselDocument} from '../../lib/carousel/document'
import {makeImage} from '../../lib/carousel/ops'
import {emptyKit,type BrandKit} from '../../lib/carousel/brandKit'
import {approvedLogoPatch} from '../../lib/carousel/logoVariants'
import {previewPosition,previewProfileUrl} from './previewDocument'

describe('Universal Live Preview current document',()=>{
 it('opens by selected slide ID and preserves slide identity when its index changes',()=>{
  const doc=createCarouselDocument({layouts:['cover','cover','cover']})
  const selected=doc.pages[1].id
  expect(previewPosition(doc,0,selected)).toEqual({pageId:selected,index:1})
  const reordered={...doc,pages:[doc.pages[2],doc.pages[0],doc.pages[1]]}
  expect(previewPosition(reordered,1,selected)).toEqual({pageId:selected,index:2})
  const deleted={...doc,pages:[doc.pages[0],doc.pages[2]]}
  expect(previewPosition(deleted,1,selected)).toEqual({pageId:doc.pages[2].id,index:1})
  expect(previewPosition(deleted,2,selected)).toEqual({pageId:doc.pages[2].id,index:1})
 })
 it('uses the current approved logo instead of a stale boxed master when no dedicated avatar exists',()=>{
  const doc=createCarouselDocument({layouts:['cover','cover']})
  const old={id:'master',asset_id:1,label:'Master',url:'/old.png'},white={id:'white',asset_id:2,label:'White',url:'/white.png'}
  const kit:BrandKit={id:1,name:'Fixture',kit:{...emptyKit(),logos:[old,white]}}
  const original=makeImage({role:'brand_logo',source:{kind:'asset',assetId:1,url:old.url},frameFill:'#EEEEDD'})
  doc.pages[0].elements=[original]
  doc.pages[1].elements=[{...original,...approvedLogoPatch(original,white)}]
  expect(previewProfileUrl(doc,doc.pages[1],kit)).toBe('/white.png')
  expect(previewProfileUrl(doc,doc.pages[0],kit)).toBe('/old.png')
  expect(previewProfileUrl(doc,doc.pages[1],{...kit,kit:{...kit.kit,assets:[{id:'avatar',asset_id:3,label:'Profile picture',url:'/avatar.png'}]}})).toBe('/avatar.png')
  expect(doc.pages[0].elements[0]).toEqual(original)
 })
})
