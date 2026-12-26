// A selected workspace is a per-tab selector, not a credential. Server checks every grant.
const KEY='sg.saas.workspace.v1'
export function selectedWorkspace():string|null {
  try { return sessionStorage.getItem(KEY) } catch { return null }
}
export function selectWorkspace(id:string|null):void {
  try {
    const old=sessionStorage.getItem(KEY)
    if(old!==id)for(const key of Object.keys(sessionStorage))if(key.startsWith('sg.ws.'))sessionStorage.removeItem(key)
    if(id)sessionStorage.setItem(KEY,id);else sessionStorage.removeItem(KEY)
  } catch { /* no persistence */ }
}
export const scopedSessionKey=(key:string)=> {
  const id=selectedWorkspace()
  return id ? 'sg.ws.'+id+'.'+key : key
}
