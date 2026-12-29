import {createContext,useContext,useEffect,useRef,useState,type MouseEvent,type ReactNode} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {BookOpen,Home,UserCircle,ChevronDown,LogOut,Settings,FolderOpen} from 'lucide-react'
import {useAuth} from '../../contexts/AuthContext'
import {activeWorkspace,selectWorkspace} from '../../api/saasContext'
import {COMMERCIAL_INTELLIGENCE_ENABLED} from '../../services/commercialIntelligence'
import VisualJourney, {type VisualJourneyProps} from '../common-design/VisualJourney'
import {studioJourney,studioStage} from '../common-design/visualJourneyModel'
import {rememberCreatorRoute,useSafeNavigation} from './navigationSafety'
import './UniversalHeader.css'
import StudioBrand from './StudioBrand'
import {JourneyScope,useContextualJourney} from '../common-design/JourneyScope'

const HeaderSlot = createContext<HTMLElement|null>(null)
const JourneyRegistration = createContext<((journey:VisualJourneyProps|undefined)=>void)|null>(null)
export const useWorkspaceHeaderSlot=()=>useContext(HeaderSlot)
// A route can supply its real workflow roadmap to the one universal control.
export function useUniversalJourney(journey:VisualJourneyProps|undefined){
 const register=useContext(JourneyRegistration)
 useEffect(()=>{register?.(journey);return()=>register?.(undefined)},[register,journey])
}

export function UniversalHeader({workspaceSlotRef,journey}:{workspaceSlotRef?:(element:HTMLDivElement|null)=>void;journey?:VisualJourneyProps}={}){
 const {user,logout}=useAuth(),location=useLocation(),{go,leave}=useSafeNavigation()
 const contextual=useContextualJourney()
 const [account,setAccount]=useState(false),[busy,setBusy]=useState(false)
 const accountRef=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null)
 useEffect(()=>{setAccount(false);if(user)rememberCreatorRoute(user.id,location.pathname,location.search)},[user?.id,location.pathname,location.search])
 useEffect(()=>{if(!account)return
  const close=(event:PointerEvent)=>{if(!accountRef.current?.contains(event.target as Node))setAccount(false)}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setAccount(false);trigger.current?.focus()}}
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key)
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}
 },[account])
 if(!user)return null
 const ciAllowed=COMMERCIAL_INTELLIGENCE_ENABLED
 const action=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);try{await fn()}finally{setBusy(false)}}
 const link=(path:string)=> (e:MouseEvent<HTMLAnchorElement>)=>{
  if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
  e.preventDefault();void action(async()=>{await go(path)})
 }
 // Read URL directly on exit: Post Creator preserves its draft id through history.replaceState.
 const navigateTo=(path:string)=>{if(user)rememberCreatorRoute(user.id,window.location.pathname,window.location.search);return go(path)}
 const homeClick=(path:string)=>(e:MouseEvent<HTMLAnchorElement>)=>{if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();void action(()=>navigateTo(path))}
 return <header className="sg-universal-header">
  <StudioBrand variant="toolbar"/>
  <nav aria-label="Universal navigation" className="sg-universal-nav">
   <Link to="/home" aria-current={location.pathname==='/home'?'page':undefined} onClick={homeClick('/home')}><Home size={17}/><span>Home</span></Link>
   {ciAllowed&&<Link to="/commercial-intelligence" aria-current={location.pathname==='/commercial-intelligence'?'page':undefined} onClick={homeClick('/commercial-intelligence')}><BookOpen size={17}/><span>Commercial Intelligence</span></Link>}
   <VisualJourney universal {...(journey??contextual??{title:"Content Studio",steps:studioJourney,active:studioStage(location.pathname)})}/>
  </nav>
  {workspaceSlotRef&&<div className="sg-workspace-header-slot" ref={workspaceSlotRef}/>}
  <div className="sg-universal-account" ref={accountRef}>
   <button ref={trigger} type="button" aria-expanded={account} onClick={()=>setAccount(!account)} disabled={busy}><UserCircle size={18}/><span>Account</span><ChevronDown size={14}/></button>
   {account&&<section className="sg-universal-account-menu" aria-label="Account controls"><strong>{user.username}</strong><small>{user.role.replace(/_/g,' ')}{activeWorkspace()?' · Workspace selected':''}</small>
    {activeWorkspace()?.startsWith('account:')&&<button type="button" disabled={busy} onClick={()=>void action(async()=>{if(await leave()){selectWorkspace(null);window.location.assign('/home')}})}>Return to my workspace</button>}
    <Link to="/subscriptions" onClick={link('/subscriptions')}><FolderOpen size={16}/> Account & workspaces</Link>
    {user.role==='admin'&&<Link to="/settings" onClick={link('/settings')}><Settings size={16}/> Settings</Link>}
    <button type="button" disabled={busy} onClick={()=>void action(async()=>{if(await leave())logout()})}><LogOut size={16}/> Sign out</button>
   </section>}
  </div>
 </header>
}

export function AuthenticatedFrame({children}:{children:ReactNode}){
 const {user}=useAuth()
 const [slot,setSlot]=useState<HTMLElement|null>(null)
 const [journey,setJourney]=useState<VisualJourneyProps|undefined>()
 return user?<HeaderSlot.Provider value={slot}><JourneyRegistration.Provider value={setJourney}><JourneyScope><div className="sg-app-frame"><UniversalHeader workspaceSlotRef={setSlot} journey={journey}/><div className="sg-app-viewport">{children}</div></div></JourneyScope></JourneyRegistration.Provider></HeaderSlot.Provider>:<>{children}</>
}
