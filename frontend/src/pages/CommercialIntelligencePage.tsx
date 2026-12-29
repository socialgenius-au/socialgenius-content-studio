import {Link} from 'react-router-dom'
import {selectedWorkspace} from '../api/saasContext'
import CommercialIntelligence from '../components/commercial-intelligence/CommercialIntelligence'

/** Independent entry for clients who do not yet have a post project. */
export default function CommercialIntelligencePage(){
 return <div className="ci-page-shell">
  <div className="ci-page-header" aria-label="Intelligence workspace links">
   <Link to="/post-creator-v2">← Post Creator</Link>
   {selectedWorkspace()&&<Link to="/subscriptions">Change workspace</Link>}
  </div>
  <div className="ci-page-body"><CommercialIntelligence/></div>
 </div>
}
