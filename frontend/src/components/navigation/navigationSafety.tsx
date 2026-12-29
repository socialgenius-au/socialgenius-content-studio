import {createContext,useCallback,useContext,useEffect,useRef,type ReactNode} from 'react'
import {useLocation,useNavigate} from 'react-router-dom'
import {scopedSessionKey} from '../../api/saasContext'

type Guard=()=>boolean|Promise<boolean>
type Registry={register:(guard:Guard)=>()=>void;leave:()=>Promise<boolean>}
const Context=createContext<Registry|null>(null)
export function NavigationSafetyProvider({children}:{children:ReactNode}){
 const guards=useRef(new Set<Guard>())
 const pending=useRef<Promise<boolean>|null>(null)
 const register=useCallback((guard:Guard)=>{guards.current.add(guard);return()=>{guards.current.delete(guard)}},[])
 const leave=useCallback(()=>{
  if(pending.current)return pending.current
  const request=(async()=>{try{for(const guard of [...guards.current])if(!await guard())return false;return true}catch{return false}})()
  pending.current=request;void request.finally(()=>{if(pending.current===request)pending.current=null});return request
 },[])
 return <Context.Provider value={{register,leave}}>{children}</Context.Provider>
}
export function useNavigationGuard(guard:Guard){
 const ref=useRef(guard);ref.current=guard
 const register=useContext(Context)?.register
 useEffect(()=>register?.(()=>ref.current()),[register])
}
export function useDepartureGuard(){const safety=useContext(Context);return ()=>safety?.leave()??Promise.resolve(true)}
export function useSafeNavigation(){
 const safety=useContext(Context),navigate=useNavigate(),location=useLocation()
 const go=async(path:string)=>{
  if(path===location.pathname+location.search)return true
  if(safety&&!await safety.leave())return false
  navigate(path);return true
 }
 return {go,leave:()=>safety?.leave()??Promise.resolve(true)}
}
const CREATOR_ROUTES=['/post-creator-v2','/carousel-creator','/video-studio-v3','/video-studio-v2','/reel-creator']
export function rememberCreatorRoute(userId:number,path:string,search:string){
 if(!CREATOR_ROUTES.includes(path))return
 // Keep only reopenable project identifiers, never launch/template/create commands.
 const input=new URLSearchParams(search),query=new URLSearchParams()
 for(const key of path==='/post-creator-v2'?['draft']:path==='/carousel-creator'?['doc','wizardDoc']:path==='/video-studio-v3'?['draft']:path==='/reel-creator'?['draft']:[]){
  const value=input.get(key);if(value&&/^[\w-]{1,160}$/.test(value))query.set(key,value)
 }
 try{sessionStorage.setItem(scopedSessionKey('sg.ui02.resume.'+userId+path),path+(query.size?'?'+query:''))}catch{}
}
export function resumeCreatorRoute(userId:number,path:string){
 if(!CREATOR_ROUTES.includes(path))return path
 try{const saved=sessionStorage.getItem(scopedSessionKey('sg.ui02.resume.'+userId+path))
  if(saved&&(saved===path||saved.startsWith(path+'?')))return saved
 }catch{}
 return path
}
