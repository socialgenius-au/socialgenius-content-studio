import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {rememberCreatorRoute,resumeCreatorRoute} from './navigationSafety'
import {selectWorkspace} from '../../api/saasContext'
describe('workspace-scoped creator return links',()=>{
 beforeEach(()=>{const storage=new Map<string,string>();vi.stubGlobal('sessionStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)})})
 afterEach(()=>vi.unstubAllGlobals())
 it('returns to a saved draft and drops launch/create operations',()=>{
  rememberCreatorRoute(5,'/post-creator-v2','?draft=42&launch=1&template=new')
  expect(resumeCreatorRoute(5,'/post-creator-v2')).toBe('/post-creator-v2?draft=42')
 })
 it('does not share projects between accounts or workspaces',()=>{
  selectWorkspace('a');rememberCreatorRoute(5,'/carousel-creator','?doc=10')
  expect(resumeCreatorRoute(6,'/carousel-creator')).toBe('/carousel-creator')
  selectWorkspace('b');expect(resumeCreatorRoute(5,'/carousel-creator')).toBe('/carousel-creator')
 })
 it('does not store arbitrary route or redirect values',()=>{
  rememberCreatorRoute(5,'/post-creator-v2','?draft=https://external.test&request=new')
  expect(resumeCreatorRoute(5,'/post-creator-v2')).toBe('/post-creator-v2')
  expect(resumeCreatorRoute(5,'/commercial-intelligence')).toBe('/commercial-intelligence')
 })
})
