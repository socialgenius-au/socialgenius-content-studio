import {Link} from 'react-router-dom'
import {useAuth} from '../../contexts/AuthContext'
import {rememberCreatorRoute,useSafeNavigation} from './navigationSafety'
import './StudioBrand.css'
/** Application identity only. Do not use for customer artwork or Brand Kit assets.
 * SG-UI-03: approved owner-supplied square PNG. */
export const studioBrandLogo='/Social-Genius-Square-Logo.png'
export function StudioBrandMark({className='',alt=''}:{className?:string;alt?:string}={}) {
 return <img className={'sg-brand-image '+className} src={studioBrandLogo} alt={alt}/>
}
export default function StudioBrand({variant='sidebar',compact=false,onNavigate}:{variant?:'sidebar'|'toolbar';compact?:boolean;onNavigate?:()=>void}={}) {
 const {user}=useAuth(),{go}=useSafeNavigation()
 return <Link to="/home" aria-label="Social Genius Home" className={variant==='sidebar'?'sg-sidebar-brand'+(compact?' sg-sidebar-brand-compact':''):'sg-toolbar-brand sg-universal-logo'} onClick={e=>{if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(user)rememberCreatorRoute(user.id,window.location.pathname,window.location.search);void go('/home').then(ok=>{if(ok)onNavigate?.()})}}>
  <StudioBrandMark/>{!compact&&<span className="sg-brand-copy"><strong>Social Genius</strong><span>Content Studio</span>{variant==='sidebar'&&<small>The Positioning People</small>}</span>}
 </Link>
}
