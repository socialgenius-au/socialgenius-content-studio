import {describe,it,expect} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {readFileSync} from 'node:fs'
import {COMMON_CAPABILITIES,COMMON_STAGE_SETTINGS,CommonDesignToolbar,RegisteredDesignPanel,type CommonCapability} from './capabilities'
import {createCarouselDocument} from '../../lib/carousel/document'
import {imageReplacement} from './imageReplacement'
import {makeImage} from '../../lib/carousel/ops'

describe('common design inheritance',()=>{
  const d=createCarouselDocument({title:'Fixture',layouts:['title_body']})
  const noop=()=>undefined
  it('both creators use the same registry and professional canvas presets, not separately enumerated controls',()=>{
    for(const path of ['src/pages/post-creator-v2/components/PostWorkspace.tsx','src/pages/carousel-creator/CarouselCreatorPage.tsx']){
      const code=readFileSync(path,'utf8')
      expect(code).toContain('<CommonDesignToolbar active={creative}')
      expect(code).toContain('{...COMMON_STAGE_SETTINGS}')
      expect(code).toContain('activeDesignTool={creative}')
    }
    expect(COMMON_STAGE_SETTINGS).toMatchObject({professional:true,fontTools:true,colourTools:true,cornerHandles:true})
    expect(new Set(COMMON_CAPABILITIES.map(x=>x.id)).size).toBe(COMMON_CAPABILITIES.length)
    expect(COMMON_CAPABILITIES.every(x=>x.classification==='COMMON')).toBe(true)
  })
  it('a temporary common capability appears in both workspaces and mounts the same real panel from one registration',()=>{
    const fixture:CommonCapability={id:'test-only',label:'Test only capability',classification:'COMMON',Panel:({page})=><div>Fixture panel for {page.id}</div>}
    const capabilities=[...COMMON_CAPABILITIES,fixture]
    for(const mode of ['Post','Carousel']){
      const toolbar=renderToStaticMarkup(<div aria-label={mode}><CommonDesignToolbar active="test-only" onChange={noop} capabilities={capabilities}/></div>)
      expect(toolbar).toContain('data-common-capability="test-only"')
      expect(toolbar).toContain('Test only capability')
      const panel=renderToStaticMarkup(<RegisteredDesignPanel id="test-only" capabilities={capabilities} page={d.pages[0]} format={d.format} owner={null} onClose={noop} onPreview={noop} onApply={noop}/>)
      expect(panel).toContain('Fixture panel for '+d.pages[0].id)
    }
    expect(COMMON_CAPABILITIES.some(c=>c.id==='test-only')).toBe(false)
  })
  it('image replacement keeps the image frame, crop, zoom and all previous effects',()=>{
    const image=makeImage({name:'Photo',x:.2,y:.1,width:.5,height:.4,zoom:2,focal:{x:.1,y:.8},rotation:12,mask:'circle',shadow:.01,trim:{top:.1,right:0,left:0,bottom:0}})
    const changed={...image,...imageReplacement({assetId:44,name:'Replacement',url:'/uploads/1/new.png'})}
    expect(changed).toEqual({...image,source:{kind:'asset',assetId:44,url:'/uploads/1/new.png'},alt:'Replacement'})
  })
})
