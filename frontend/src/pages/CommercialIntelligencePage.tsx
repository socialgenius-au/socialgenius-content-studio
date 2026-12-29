import {Link} from 'react-router-dom'
import {useAuth} from '../contexts/AuthContext'
import {selectedWorkspace} from '../api/saasContext'
import CommercialIntelligence from '../components/commercial-intelligence/CommercialIntelligence'

/** Independent entry for clients who do not yet have a post project. */
export default function CommercialIntelligencePage(){
 const {logout,user}=useAuth()
 return <div className="ci-page-shell">
  <header className="ci-page-header">
   <Link to="/post-creator-v2">← Content Studio</Link>
   {selectedWorkspace()&&<Link to="/subscriptions">Change workspace</Link>}
   <span style={{flex:1}}/>
   <span>{user?.username}</span><button type="button" onClick={logout}>Sign out</button>
  </header>
  <div className="ci-page-body"><CommercialIntelligence/></div>
 </div>
}
