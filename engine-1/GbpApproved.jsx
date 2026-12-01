import React,{useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import css from './GbpApproved.css?inline';

const assets='/gbp-approved/';
const staffItems=[
  ['⌂','Command Centre','staff-overview'],['✓','Business Eligibility','business-eligibility'],['▤','Client Qualification','qualification'],
  ['▦','Client Portfolio','portfolio'],['♡','Profile Health','audit'],['▣','Duplicate Listings','staff-duplicates'],
  ['⚠','Restrictions & Suspensions','staff-restrictions'],['⌕','Visibility & Search','local'],['▧','Photos & Media','staff-media'],
  ['☆','Reviews','staff-reviews'],['◎','Corrections & Approvals','corrections'],['⚡','Automation Centre','staff-automation'],['▥','Reports & Progress','reports']
];
const clientItems=[
  ['⌂','GBP Overview','client-overview'],['♡','Profile Health','client-health'],['⌕','Visibility & Search','client-visibility'],
  ['▣','Business Details','information'],['▧','Photos & Media','client-media'],['☆','Reviews','client-reviews'],
  ['▤','Citations & Cleanup','client-cleanup'],['◎','Recommendations','client-actions'],['▥','Progress & Reports','reports']
];
export const dashboardRoutes=new Set([...staffItems,...clientItems].map(([,name,path])=>path).filter(path=>/^(client|staff)-/.test(path)));

const assessment=row=>row?.fullAssessment||row?.audits?.[0];
const findings=row=>assessment(row)?.results||[];
const available=(value)=>typeof value==='number' && Number.isFinite(value);
const percent=value=>available(value)?Math.round(value)+'%':'—';
const date=value=>value?.slice(0,10)||'Not scheduled';
const completed=task=>['VERIFIED','RESOLVED_BY_RECHECK'].includes(task.state);
const correctionTasks=row=>Object.values(row?.corrections||{}).filter(task=>task.state!=='REJECTED');
const outcome=(row,id)=>findings(row).find(rule=>rule.id===id);
const restrictions=row=>row?.evidence?.account?.restricted?.value===true||outcome(row,'I03')?.status==='FAIL';
const profileStatus=row=>restrictions(row)?'Restricted':assessment(row)?.readiness==='Healthy'?'Healthy':assessment(row)?'Needs attention':'Awaiting assessment';
const relevant=rule=>['FAIL','REVIEW_REQUIRED','UNABLE_TO_VERIFY'].includes(rule.status);
const focus=(row,ids)=>findings(row).filter(rule=>ids.includes(rule.id));
const mapsUrl=row=>row?.placeId?'https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:row.name,query_place_id:row.placeId}):null;

function go(path){window.location.hash=path;}
function Ring({value,label}){
  return <div className="ring" style={{'--p':percent(available(value)?Math.max(0,Math.min(100,value)):0)}} aria-label={label+' '+(available(value)?percent(value):'unavailable')}>
    <div><strong>{percent(value)}</strong><small>{label}</small></div>
  </div>;
}
function ListRow({icon,title,description,to,label}){
  return <div className="item"><span className="symbol" aria-hidden="true">{icon}</span><div><strong>{title}</strong>{description&&<small>{description}</small>}</div>
    {to&&<button className="gold" onClick={()=>go(to)}>{label||'Review'}</button>}</div>;
}
function Nav({items,route}){
  return <nav aria-label="Dashboard navigation">{items.map(([icon,name,path])=>
    <button key={path} type="button" className={route===path?'active':''} aria-current={route===path?'page':undefined} onClick={()=>go(path)}><span aria-hidden="true">{icon}</span>{name}</button>)}</nav>;
}
function RuleRows({rows}){
  if(!rows.length)return <p className="missing-warning">No findings recorded for this section.</p>;
  return rows.map(rule=><article className="issue-detail" key={rule.id}>
    <strong>{rule.name||rule.id}</strong><p>{rule.status.replaceAll('_',' ').toLowerCase()} · {rule.evidence}</p>
    {rule.action&&<p>{rule.action}</p>}{rule.missing?.length>0&&<p>Evidence needed: {rule.missing.join(', ')}</p>}
  </article>);
}
function StaffOverview({rows,location,select,demo}){
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState('All statuses');
  const counts=Object.fromEntries(['Healthy','Needs attention','Restricted','Awaiting assessment'].map(label=>[label,rows.filter(row=>profileStatus(row)===label).length]));
  const scores=rows.map(row=>assessment(row)?.health).filter(available);
  const average=scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null;
  const tasks=rows.flatMap(correctionTasks);
  const verified=tasks.filter(completed).length;
  const waiting=tasks.filter(task=>task.state==='AWAITING_APPROVAL').length;
  const pending=tasks.length-verified;
  const sections=[['Total clients',new Set(rows.map(row=>row.client)).size,'Across '+rows.length+' locations'],['Healthy profiles',counts.Healthy,'Recorded health assessments'],['Needs attention',counts['Needs attention'],'Review findings'],['Restricted profiles',counts.Restricted,'Recorded restriction evidence'],['Pending actions',pending,'Across client portfolio']];
  const visible=rows.filter(row=>(row.name+' '+row.city+' '+row.industry).toLowerCase().includes(search.toLowerCase())&&(filter==='All statuses'||profileStatus(row)===filter));
  const alertRows=[
    ['⚠','Restrictions & suspensions',['I03','A04'],'staff-restrictions','Review'],
    ['▣','Possible duplicate listings',['A05'],'staff-duplicates','Inspect'],
    ['!','Incomplete business details',['B01','C01','D01','D03'],'audit','Resolve'],
  ];
  return <>
    <div className="hero"><div><div className="eyebrow">SOCIAL GENIUS / ENGINE 1</div><h1>GBP <em>Command Centre</em></h1><p>Manage every business. Identify issues. Drive local visibility.</p></div>
      <div className="hero-right"><span className="green">● &nbsp; Automation centre</span><small>{demo?'Illustrative workspace · Demo data':'Engine 1 · Acceptance'}</small></div></div>
    <div className="heading"><div><h2>Your Client Portfolio</h2><p>Complete overview of profile health, compliance and actions.</p></div><button className="gold" disabled={demo} title={demo?'Sign in as staff to add a business':undefined} onClick={()=>go('add-client')}>＋ Add Client</button></div>
    <div className="metrics">{sections.map(([label,value,caption])=><div className="metric" key={label}>{label}<strong className="number">{value}</strong><small>{caption}</small></div>)}</div>
    <div className="middle">
      <section className="portfolio"><div className="sectionhead"><h2><b>▦</b> Client Portfolio</h2><button onClick={()=>go('portfolio')}>View all clients ↗</button></div>
        <div className="filters"><input aria-label="Search businesses" placeholder="Search businesses…" value={search} onChange={event=>setSearch(event.target.value)}/><select aria-label="Filter status" value={filter} onChange={event=>setFilter(event.target.value)}>{['All statuses',...Object.keys(counts)].map(value=><option key={value}>{value}</option>)}</select></div>
        <div className="table-scroll"><table><thead><tr><th>Business</th><th>Health</th><th>Visibility</th><th>Status</th><th></th></tr></thead>
          <tbody>{visible.map(row=><tr key={row.id}><td>{row.name}<small>{row.industry} · {row.city}</small></td><td>{percent(assessment(row)?.health)}</td><td>—</td>
            <td><span className={'status '+(profileStatus(row)==='Healthy'?'green':restrictions(row)?'red':'amber')}>● {profileStatus(row)}</span></td>
            <td><button aria-label={'Open '+row.name} onClick={()=>{select(row.id);go('audit');}}>Open ↗</button></td></tr>)}
            {!visible.length&&<tr><td colSpan={5}>No matching businesses</td></tr>}</tbody></table></div></section>
      <section><h2><b>◉</b> Portfolio Health</h2><p>Overall profile readiness</p><div className="ringrow"><Ring value={average} label="Average health"/>
        <div className="legend">{[['green','Healthy'],['amber','Needs attention'],['red','Restricted']].map(([color,label])=><span key={label}><i className={'dot '+color+'bg'}/> {label} <b>{counts[label]}</b></span>)}</div></div>
        <div className="note">{counts['Awaiting assessment']} awaiting assessment</div></section>
    </div>
    <div className="bottom">
      <section><h2><b>⚠</b> Priority Issues</h2><p>Resolve the highest-impact problems first.</p><div className="lightlist">{alertRows.map(([icon,title,ids,to,label])=><ListRow key={title} {...{icon,title,to,label}}
        description={focus(location,ids).filter(relevant).length?'Findings for '+location.name:'Open recorded evidence and checks'}/>)}</div></section>
      <section><h2><b>◎</b> Corrections & Approvals</h2><p>Track outstanding work across clients.</p><div className="ringrow compact"><Ring value={tasks.length?100*verified/tasks.length:null} label="Complete"/>
        <div className="legend"><span>✓ Verified corrections <b>{verified}</b></span><span>◷ Awaiting approval <b>{waiting}</b></span><span>○ Other open actions <b>{pending-waiting}</b></span></div></div>
        <button className="gold wide" onClick={()=>go('corrections')}>Manage corrections</button></section>
      <section><h2><b>⚡</b> Automation Centre</h2><p>Scheduled checks and upcoming work.</p><div className="lightlist">
        <ListRow icon="✓" title="Weekly website checks" description={rows.filter(row=>row.websiteMonitoring?.enabled).length+' locations configured'}/>
        <ListRow icon="▧" title="Photos & media review" description="Open the selected business’s media"/>
        <ListRow icon="↻" title="Quarterly accuracy audit" description={'Selected business · '+date(location?.next)}/>
      </div><button className="gold wide" onClick={()=>go('staff-automation')}>View automation schedule</button></section>
    </div>
  </>;
}

function ClientOverview({row,photo}){
  const demo=row.demo;
  const smplee=row.name.toLowerCase()==='smplee packaging';
  const tasks=correctionTasks(row);
  const verified=tasks.filter(completed).length;
  const map=mapsUrl(row);
  const data=assessment(row);
  const account=outcome(row,'A04')?.status;
  const operating=outcome(row,'A06')?.current;
  const readiness=data?.readiness||'Awaiting assessment';
  const businessPhoto=photo||(smplee?assets+'packaging-facade.webp':null);
  const sample=Boolean(!photo&&businessPhoto);
  const name=row.name.split(' ');
  const trailing=name.pop();
  const groups=[['Business information',['A02','B01']],['Photos & videos',['B08']],['Operating hours',['C01','C03']],['Contact details',['D01','D03']],['Category & services',['E01','F05']],['Reviews & engagement',['H04','H05']]];
  return <>
    <div className="client-banner" style={smplee?{'--banner-image':'url('+assets+'packaging-hero.webp)'}:{}}>
      {smplee?<img className="client-mark" src={assets+'packaging-logo.webp'} alt="Approved Smplee Packaging artwork"/>:<div className="client-mark initials" aria-hidden="true">{row.name.slice(0,2).toUpperCase()}</div>}
      <div><h1>{name.join(' ')} <em>{trailing}</em></h1><div className="subheading">{row.industry}</div><div className="banner-contact">
        <span>📍 {row.confirmed?.address||row.city}</span>{row.confirmed?.phone&&<span>☎ {row.confirmed.phone}</span>}
        {row.confirmed?.website&&<a href="#information">Website</a>}
      </div></div>
    </div>
    <div className="client-overview-heading"><div className="client-title"><img src={assets+'google.png'} alt="Google"/><div><h2>Your Google Business Profile</h2><p>A complete view of your local search presence, profile health and next steps.</p></div></div>
      <div className="profile-flags"><div><strong>{!demo&&account==='PASS'?'Verified Business':'Verification status'}</strong><small>{!demo&&account==='PASS'?'Confirmed in assessment':'Awaiting account evidence'}</small></div>
      <div><strong>{!demo&&operating==='OPEN'?'Active Profile':'Operating status'}</strong><small>{!demo&&operating?operating.replaceAll('_',' '):'Awaiting evidence'}</small></div></div></div>
    <div className="client-top">
      <section className="location-card"><div className="image-wrap">{businessPhoto?<img src={businessPhoto} alt={sample?'Illustrative packaging premises':'Business photograph'}/>:<div className="photo-empty">No business photograph supplied</div>}
        {sample&&<small className="photo-caption">Illustrative photograph</small>}</div><div className="location-text"><h2>{map?'✓ Linked Google Maps listing':'Business location'}</h2><strong>{row.name}</strong><p>{row.confirmed?.address||row.city}</p>{map?<a href={map} target="_blank" rel="noreferrer">View on Google Maps ↗</a>:<a href="#business-eligibility">Confirm listing ↗</a>}</div></section>
      <section><h2><img className="approved-icon" src={assets+'health-icon.png'} alt=""/>Profile Health</h2><p>{readiness} · {percent(data?.coverage)} audit coverage</p><div className="ringrow"><Ring value={data?.health} label="Profile Health"/><div className="legend">{groups.map(([label,ids])=>{
        const checks=focus(row,ids);return <span key={label}><b className={checks.length&&checks.every(check=>check.status==='PASS')?'green':'amber'}>{checks.length&&checks.every(check=>check.status==='PASS')?'✓':'○'}</b> {label}</span>;
      })}</div></div></section>
      <section><h2><img className="approved-icon" src={assets+'visibility-icon.png'} alt=""/>Discoverability Score</h2><p>How easily customers can find you on Google</p><div className="ringrow"><Ring value={null} label="Visibility"/><div className="legend"><span>{map?'✓ Google Maps listing linked':'○ Listing confirmation pending'}</span><span>○ Search performance unavailable</span><button onClick={()=>go('client-visibility')}>View search evidence</button></div></div></section>
    </div>
    <div className="client-bottom">
      <section><h2><img className="approved-icon" src={assets+'cleanup-icon.png'} alt=""/>Cleanup Progress</h2><p>Removing old and conflicting business information</p><div className="ringrow"><Ring value={tasks.length?100*verified/tasks.length:null} label="Complete"/><div className="legend">
        <span>✓ Verified corrections: {verified}</span><span>○ Outstanding corrections: {tasks.length-verified}</span><button onClick={()=>go('client-cleanup')}>View cleanup progress</button>
      </div></div></section>
      <section><h2><img className="approved-icon" src={assets+'action-icon.png'} alt=""/>Recommended Actions</h2><p>High-impact steps to improve your profile</p><div className="lightlist">
        <ListRow icon="▧" title={photo?'Review business photos':'Add real business photos'} to="client-media" label="Photos"/>
        <ListRow icon="★" title="Review customer feedback" to="client-reviews" label="Reviews"/>
        <ListRow icon="▦" title={tasks.length?'Review recommended corrections':'Check business information'} to={tasks.length?'client-actions':'information'} label="Review"/>
      </div></section>
      <section className="next"><h2><img className="approved-icon" src={assets+'next-icon.png'} alt=""/>Next Steps</h2><p>Keep your business information up to date.</p><div className="lightlist">
        <ListRow icon={map?'✓':'○'} title={map?'Business listing linked':'Confirm your Google listing'}/>
        <ListRow icon="○" title={'Next scheduled audit · '+date(row.next)}/>
        <ListRow icon="○" title={photo?'Business photo supplied':'Add a business photo'}/>
        <ListRow icon="○" title={tasks.length-verified+' outstanding corrections'}/>
        <ListRow icon="○" title="Review progress and reports" to="reports" label="Reports"/>
      </div></section>
    </div>
  </>;
}

function Detail({route,row,staff,photo,mapsKey,upload,busy}){
  const title=[...staffItems,...clientItems].find(item=>item[2]===route)?.[1];
  const map=mapsUrl(row);
  const selects={
    'staff-duplicates':['A05'],'staff-restrictions':['A04','I03'],'staff-reviews':['H04','H05'],
    'client-reviews':['H04','H05'],'client-visibility':['D03','D04','D05','E01','H01','H02','H03'],
    'client-cleanup':['A05','H01','H02','H03']
  };
  return <div className="detail-workspace"><h1>{title}</h1>{row?<section><h2>{row.name}</h2>
    {route==='staff-duplicates'&&<p>Use verified listing evidence before initiating a merge or removal.</p>}
    {route==='staff-restrictions'&&<p>Use the owner’s Google account notice to establish a restriction or appeal reason.</p>}
    {route==='staff-automation'?<><p>Next profile audit · {date(row.next)}</p><p>Website monitoring · {row.websiteMonitoring?.enabled?date(row.websiteMonitoring.nextAt):'Disabled'}</p><button onClick={()=>go('local')}>Manage website monitoring</button></>:
    route.endsWith('-media')?<><p>Business-supplied photos used for assessment.</p>{photo&&<img style={{maxWidth:'100%',maxHeight:300}} src={photo} alt="Business-supplied photograph"/>}
      {!row.demo&&<label>Upload a business photo <input disabled={busy} type="file" accept="image/png,image/webp,image/jpeg" onChange={event=>{const file=event.target.files?.[0];if(file)upload(file);event.target.value='';}}/></label>}
      {map&&mapsKey&&row.classification!=='SERVICE_AREA'&&<iframe title="Google Maps business location" className="client-map" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" src={'https://www.google.com/maps/embed/v1/place?'+new URLSearchParams({key:mapsKey,q:'place_id:'+row.placeId})}/>}</>:
    <><RuleRows rows={route==='client-health'?findings(row):route==='client-actions'?findings(row).filter(relevant):focus(row,selects[route]||[])}/>
      {staff&&<button onClick={()=>go('audit')}>Open audit evidence</button>}
      {route==='client-actions'&&<button onClick={()=>go('approvals')}>Review approvals</button>}
      {route==='client-cleanup'&&<button onClick={()=>go('reports')}>View progress report</button>}
      {route==='client-reviews'&&map&&<a href={map} target="_blank" rel="noreferrer">Read reviews on Google Maps ↗</a>}</>}
    </section>:<p>Select a business to see its information.</p>}</div>;
}

export default function GbpApproved(props){
  const host=useRef(null);
  const [root,setRoot]=useState(null);
  useLayoutEffect(()=>{setRoot(host.current.shadowRoot||host.current.attachShadow({mode:'open'}));},[]);
  const {staff,demo,rows,location,route,select,signOut,error,notice}=props;
  const client=!staff;
  const overview=route===(staff?'staff-overview':'client-overview');
  const row=location||rows[0];
  return <div ref={host}>{root&&createPortal(<>
    <style>{css}</style>
    <header className={client?'client-header':undefined}>
      <img className="brand" src={assets+'brand.png'} alt="Social Genius — The Positioning People"/><i/>
      <img className="google" src={assets+'google.png'} alt="Google"/><strong>Google Business Profile Intelligence</strong>
      <span className="gold pill">{staff?'▦  Staff Command Centre':'▣  Business Profile Overview'}</span>
    </header>
    <div className={'shell'+(client?' client-shell':'')}><aside><Nav items={staff?staffItems:clientItems} route={route}/>
      <div className="sidefoot">{staff?'STAFF WORKSPACE':'CLIENT WORKSPACE'}<br/><small>{demo?'Demonstration · sample data':'Engine 1 · Acceptance'}</small></div>
      <button onClick={signOut}>Sign out</button></aside>
      <main>

        {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
        {staff && !overview && rows.length>0&&<label className="workspace-select">Business <select aria-label="Business" value={row?.id} onChange={event=>select(event.target.value)}>{rows.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {overview?(staff?<StaffOverview rows={rows} location={row} select={select} demo={demo}/>:row?<ClientOverview row={row} photo={props.photo}/>:<p role="status">Loading business overview…</p>):<Detail {...props} row={row}/>}
        <footer>Social Genius · The Positioning People <span>Engine 1 · Acceptance</span></footer>
      </main>
    </div>
  </>,root)}</div>;
}
