import {createContext,useContext,useState,useSyncExternalStore,type ReactNode} from 'react'
import type {VisualJourneyProps} from './VisualJourney'
type Entry={id:string;journey:VisualJourneyProps}
export function createJourneyRegistry(){
 const entries=new Map<string,VisualJourneyProps>(),listeners=new Set<()=>void>()
 let current:Entry|undefined
 function notify(){const all=Array.from(entries.entries()),last=all[all.length-1];current=last?{id:last[0],journey:last[1]}:undefined;listeners.forEach(fn=>fn())}
 return {register:(id:string,journey:VisualJourneyProps)=>{entries.set(id,journey);notify()},remove:(id:string)=>{if(entries.delete(id))notify()},subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}},getSnapshot:()=>current}
}
type Registry=ReturnType<typeof createJourneyRegistry>
const Context=createContext<Registry|null>(null)
const emptySubscribe=()=>()=>{}
const emptySnapshot=()=>undefined
export const useJourneyRegistry=()=>useContext(Context)
export function useContextualJourney(){
 const store=useJourneyRegistry()
 return useSyncExternalStore(store?.subscribe??emptySubscribe,store?.getSnapshot??emptySnapshot,emptySnapshot)?.journey
}
export function JourneyScope({children}:{children:ReactNode}){
 const [registry]=useState(createJourneyRegistry)
 return <Context.Provider value={registry}>{children}</Context.Provider>
}
