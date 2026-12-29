import {useEffect,useState} from 'react'
import {commercialIntelligence as api,ciError,type OriginalFile} from '../../services/commercialIntelligence'

export type ResearchPage={file:OriginalFile;index:number;page:number}

export function useResearchPage(reportId:string,page:ResearchPage,width:number,owner?:number|null){
 const [result,setResult]=useState<{key:string;url:string;error:string}>({key:'',url:'',error:''})
 const key=JSON.stringify([reportId,page.index,page.page,width,owner])
 useEffect(()=>{
  let active=true,url=''
  const controller=new AbortController()
  api.page(reportId,page.index,page.page,width,owner,controller.signal).then(blob=>{
   if(active){url=URL.createObjectURL(blob);setResult({key,url,error:''})}
  }).catch(e=>{if(active)setResult({key,url:'',error:ciError(e)})})
  return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url)}
 },[key,reportId,page.index,page.page,width,owner])
 return result.key===key?result:{url:'',error:''}
}

export default function ResearchPageImage({reportId,page,width,owner,thumb=false,zoom=100}:{reportId:string;page:ResearchPage;width:number;owner?:number|null;thumb?:boolean;zoom?:number}){
 const image=useResearchPage(reportId,page,width,owner)
 if(image.error)return <span role="alert" className="ci-muted">{thumb?'Preview unavailable':image.error}</span>
 return image.url?<img alt={thumb?'Research page thumbnail':page.file.name+' · page '+(page.page+1)} src={image.url} style={thumb?undefined:{width:zoom+'%',maxWidth:'none'}} draggable={false}/>:<span role="status">Loading page…</span>
}
