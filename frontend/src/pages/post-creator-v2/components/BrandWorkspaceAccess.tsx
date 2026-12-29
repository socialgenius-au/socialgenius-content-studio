import {useEffect,useState} from 'react'
import {brandWorkspaceApi,type BrandWorkspace} from '../../../api/brandWorkspace'
import {errorMessage} from '../../../api/saas'
export default function BrandWorkspaceAccess({workspaces,onClose}:{workspaces:BrandWorkspace[];onClose:()=>void}){
 const [data,setData]=useState<Awaited<ReturnType<typeof brandWorkspaceApi.grants>>|null>(null)
 const [staff,setStaff]=useState(''),[owner,setOwner]=useState(''),[manage,setManage]=useState(false),[edit,setEdit]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const refresh=()=>brandWorkspaceApi.grants().then(setData).catch(e=>setMessage(errorMessage(e)))
 useEffect(()=>{void refresh()},[])
 const choose=(a:string,o:string)=>{setStaff(a);setOwner(o);const g=data?.grants.find(g=>g.actor_id===Number(a)&&g.owner_id===Number(o));setManage(!!g?.manage_brand);setEdit(!!g?.edit_projects)}
 const save=async(active:boolean)=>{if(!staff||!owner||!window.confirm(active?'Apply these permissions to the selected staff account?':'Revoke this staff workspace assignment?'))return;setBusy(true);try{await brandWorkspaceApi.setGrant(Number(staff),Number(owner),{manage_brand:manage,edit_projects:edit,active});await refresh();setMessage(active?'Workspace permissions saved.':'Workspace permissions revoked.')}catch(e){setMessage(errorMessage(e))}finally{setBusy(false)}}
 return <section className="sg-wizard-access" aria-label="Manage client access"><h2>Client workspace access</h2><p>Assign existing accounts to existing client workspaces. Subscription workspaces continue to use their seat permissions in Account & workspaces.</p>
 <label>Staff or administrator<select value={staff} onChange={e=>choose(e.target.value,owner)}><option value="">Choose staff</option>{data?.staff.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
 <label>Client workspace<select value={owner} onChange={e=>choose(staff,e.target.value)}><option value="">Choose client</option>{workspaces.filter(w=>!w.managed).map(w=><option key={w.id} value={w.owner_id}>{w.name}</option>)}</select></label>
 <label><input type="checkbox" checked={manage} onChange={e=>setManage(e.target.checked)}/> Create, edit and manage Brand Kits</label>
 <label><input type="checkbox" checked={edit} onChange={e=>setEdit(e.target.checked)}/> Create and edit creative projects</label>
 <p>Viewing Brand Kits and workspace assets is included in an active assignment.</p>
 <div className="sg-wizard-access-actions"><button type="button" disabled={busy||!staff||!owner} onClick={()=>void save(true)}>Grant / update access</button><button type="button" disabled={busy||!staff||!owner} onClick={()=>void save(false)}>Revoke access</button><button type="button" onClick={onClose}>Close</button></div>
 {message&&<p role="status">{message}</p>}{data?.grants.filter(g=>g.active).map(g=><p key={g.actor_id+':'+g.owner_id}>{data.staff.find(u=>u.id===g.actor_id)?.name??'Staff account'} → {workspaces.find(w=>w.owner_id===g.owner_id)?.name??'Client workspace'} · {g.manage_brand?'Manage branding':'View branding'} · {g.edit_projects?'Edit projects':'View projects'}</p>)}</section>
}
