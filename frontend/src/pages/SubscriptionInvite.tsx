import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { saasApi, errorMessage } from '../api/saas'
import './SaaSDashboard.css'
export default function SubscriptionInvite(){
 const {user,login}=useAuth()
 const [token]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('token')??'')
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 return <main className="saas-page" style={{maxWidth:640}}><div className="saas-title"><h1>Accept workspace invitation</h1></div><section className="saas-card">{!token?<p>Open the single-use invitation sent by your workspace manager.</p>:<form className="saas-form" onSubmit={e=>{e.preventDefault();setBusy(true);setError('');void (async()=>{if(user)await saasApi.accept(token);else{await saasApi.register(token,username,password);await login(username,password)}window.location.replace('/subscriptions')})().catch(e=>setError(errorMessage(e))).finally(()=>setBusy(false))}}>
 {user?<p>Signed in as {user.username}. Accept the assignment to your verified email.</p>:<><p>Create your individual Social Genius login. Already have an account? <Link to="/login">Sign in</Link>, then paste the invitation token in Subscriptions.</p><label>Username<input value={username} required minLength={3} onChange={e=>setUsername(e.target.value)}/></label><label>Choose password<input type="password" required minLength={12} value={password} onChange={e=>setPassword(e.target.value)}/></label></>}
 {error&&<p role="alert" className="saas-alert">{error}</p>}<button className="saas-primary" disabled={busy}>{busy?'Accepting…':'Accept invitation'}</button></form>}</section></main>
}
