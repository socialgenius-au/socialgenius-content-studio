import api from './client'
export type BrandWorkspace={id:string;name:string;personal:boolean;owner_id:number;manage_brand:boolean;edit_projects:boolean;managed:boolean}
export type WorkspaceGrant={actor_id:number;owner_id:number;manage_brand:boolean;edit_projects:boolean;active:boolean}
export const brandWorkspaceApi={
 list:async()=>(await api.get<{platform_owner:boolean;workspaces:BrandWorkspace[]}>('/brand-kits/workspaces')).data,
 grants:async()=>(await api.get<{staff:{id:number;name:string}[];grants:WorkspaceGrant[]}>('/brand-kits/workspace-grants')).data,
 setGrant:async(actor:number,owner:number,body:Pick<WorkspaceGrant,'manage_brand'|'edit_projects'|'active'>)=>(await api.put<WorkspaceGrant>('/brand-kits/workspace-grants/'+actor+'/'+owner,body)).data,
}
