import { useMemo } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { brandKitsApi, carouselsApi, libraryItemsApi } from '../../api/client'
import { createHttpBrandKitStore, type BrandKitStore } from '../../lib/carousel/assetsStore'
import { createHttpLibraryStore, type LibraryStore } from '../../lib/carousel/libraryStore'
import { createHttpCarouselServer, type CarouselServer } from '../../lib/carousel/serverStore'
import { browserStorage, type KeyValueStorage } from '../../lib/carousel/storage'
import NewPostCreatorScreen from './NewPostCreatorScreen'
import { PostFormatProvider } from './format/PostFormatContext'

export interface PostCreatorV2Props {
  server?: CarouselServer
  storage?: KeyValueStorage | null
  brandStore?: BrandKitStore
  libraryStore?: LibraryStore
}

export default function PostCreatorV2({ server: serverProp, storage: storageProp, brandStore: brandProp, libraryStore: libraryProp }: PostCreatorV2Props = {}) {
  const server = useMemo(() => serverProp ?? createHttpCarouselServer(carouselsApi), [serverProp])
  const {user}=useAuth()
  const storage = useMemo(() => {if(storageProp!==undefined)return storageProp;const s=browserStorage();if(!s||user?.role!=='post_creator_client')return s;const prefix='sg.client.'+user.id+'.';return {getItem:(k:string)=>s.getItem(prefix+k),setItem:(k:string,v:string)=>s.setItem(prefix+k,v),removeItem:(k:string)=>s.removeItem(prefix+k)}}, [storageProp,user?.id,user?.role])
  const brandStore = useMemo(() => brandProp ?? createHttpBrandKitStore(brandKitsApi), [brandProp])
  const libraryStore = useMemo(() => libraryProp ?? createHttpLibraryStore(libraryItemsApi), [libraryProp])
  return <PostFormatProvider>
    <NewPostCreatorScreen server={server} storage={storage} brandStore={brandStore} libraryStore={libraryStore}/>
  </PostFormatProvider>
}
