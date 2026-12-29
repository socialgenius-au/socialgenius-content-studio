// The selector is not a credential. Every API request validates the live grant.
// A legacy account selector points to existing storage, never to a new account.
const KEY='sg.saas.workspace.v1'
export function activeWorkspace():string|null {
  try { return sessionStorage.getItem(KEY) } catch { return null }
}
export function selectedWorkspace():string|null {
  const id=activeWorkspace()
  return id?.startsWith('account:')?null:id
}
export function selectWorkspace(id:string|null):void {
  try {
    if(id)sessionStorage.setItem(KEY,id);else sessionStorage.removeItem(KEY)
  } catch { /* no persistence */ }
}
export function clearWorkspaceSession():void {
  selectWorkspace(null)
  try { for(const key of Object.keys(sessionStorage))if(key.startsWith('sg.ws.'))sessionStorage.removeItem(key) } catch {}
}
export const scopedSessionKey=(key:string)=> {
  const id=activeWorkspace()
  return id ? 'sg.ws.'+id+'.'+key : key
}
