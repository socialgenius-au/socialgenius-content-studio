import {Link} from 'react-router-dom'
import {useAuth} from '../contexts/AuthContext'
import {selectedWorkspace} from '../api/saasContext'
import CommercialIntelligence from '../components/commercial-intelligence/CommercialIntelligence'

/** Independent entry for clients who do not yet have a post project. */
export default function CommercialIntelligencePage(){
 const {logout,user}=useAuth()
 return <div style={{height:'100dvh',display:'flex',flexDirection:'column',minHeight:0}}>
  <header style={{display:'flex',alignItems:'center',gap:16,padding:'10px 20px',borderBottom:'1px solid #ded8e8',background:'#fff',color:'#382752'}}>
   <Link to="/post-creator-v2" style={{fontWeight:650}}>← Content Studio</Link>
   {selectedWorkspace()&&<Link to="/subscriptions">Change workspace</Link>}
   <span style={{flex:1}}/>
   <span>{user?.username}</span><button type="button" onClick={logout}>Sign out</button>
  </header>
  <div style={{flex:1,minHeight:0}}><CommercialIntelligence/></div>
 </div>
}
