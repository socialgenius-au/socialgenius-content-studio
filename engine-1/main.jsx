import GbpApproved, {dashboardRoutes} from './GbpApproved.jsx';
import BusinessEligibility from './BusinessEligibility.jsx';
import Qualification from './Qualification.jsx';
import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './app.css';
import LocationPanel from './LocationPanel.jsx';

const staff = [['staff-overview','Command Centre'],['business-eligibility','Business Eligibility'],['qualification','Client Qualification'],['portfolio','Command centre'],['connection','Client connection'],['audit','Audit workspace'],['corrections','Corrections & approvals'],['local','Local SEO & competitors'],['reports','Reports & history']];
const client = [['client-overview','GBP Overview'],['business-eligibility','Business Eligibility'],['qualification','Qualification Centre'],['dashboard','My business'],['information','Business information'],['approvals','My approvals'],['reports','My reports']];
const modes = ['STOREFRONT','SERVICE_AREA','HYBRID','INELIGIBLE_OR_REVIEW'];
const pretty = value => value?.toLowerCase().replaceAll('_',' ') || '—';
const metric = value => value == null ? '—' : value + '%';
const label = value => typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '—');

function Photo({row, className}) {
  return row?.photo && <img className={className} loading="lazy" alt={'Synthetic demonstration photograph for ' + row.industry}
    src={'/demo-assets/' + row.photo + '.webp'} />;
}

function Attributions({place}) {
  return place.attributions?.map(item => <small key={item.provider}>
    {item.providerUri ? <a href={item.providerUri} target="_blank" rel="noreferrer">{item.provider}</a> : item.provider}
  </small>);
}

function LiveProfile({result}) {
  const p = result.profile;
  const fields = [
    ['Business name', p.displayName?.text], ['Address', p.formattedAddress],
    ['Telephone', p.nationalPhoneNumber], ['Website', p.websiteUri],
    ['Business type', p.primaryTypeDisplayName?.text], ['Operating status', p.businessStatus],
    ['Rating', p.rating], ['Review count', p.userRatingCount],
    ['Coordinates', p.location && !p.pureServiceAreaBusiness && [p.location.latitude,p.location.longitude].join(', ')],
    ['Opening hours', p.regularOpeningHours?.weekdayDescriptions?.join(' · ')],
  ];
  return <div><h3>Live business profile</h3>
    <p><strong translate="no">Google Maps</strong> · {result.retrievedAt} · {((result.totalMs ?? result.elapsedMs)/1000).toFixed(1)} seconds of retrieval</p>
    <dl>{fields.map(([name,value]) => <React.Fragment key={name}><dt>{name}</dt><dd>{value || value === 0 ? value : 'Unavailable'}</dd></React.Fragment>)}</dl>
    {p.googleMapsUri && <a href={p.googleMapsUri} target="_blank" rel="noreferrer">View on Google Maps</a>}
    <Attributions place={p}/>
  </div>;
}

function Discovery({json,action,busy,location,onLinked,onRegistrationListing}) {
  const [criteria,setCriteria] = useState(null);
  const [matches,setMatches] = useState(null);
  const [result,setResult] = useState(null);
  const [elapsed,setElapsed] = useState(0);
  const description = {exact:'Exact match',possible:'Possible match · check identity',unrelated:'Details conflict with the search'};
  return <section><h2>Find a Google Maps listing</h2>
    {location?.placeId && <button disabled={busy} onClick={() => action(async () => {
      setResult(await json('/locations/'+location.id+'/place'));
    })}>Refresh linked listing</button>}
    <form onSubmit={event => {
      event.preventDefault();
      const input=Object.fromEntries(new FormData(event.currentTarget));
      input.country=input.country.trim().toUpperCase();
      setMatches(null);setResult(null);setCriteria(input);
      action(async () => {
        const start=performance.now();
        const data=await json('/discovery/search',{method:'POST',body:JSON.stringify(input)});
        setMatches(data.places);setElapsed(performance.now()-start);
        if(data.direct)setResult({...data.direct,totalMs:performance.now()-start});
      });
    }}><div className="form-grid">
      <label>Business name<input name="name" required minLength={2} defaultValue={location?.name||''}/></label>
      <label>Suburb or city<input name="city" placeholder="Auburn"/></label>
      <label>State<input name="state" placeholder="NSW"/></label>
      <label>Postcode<input name="postcode" placeholder="2144"/></label>
      <label>Country code<input name="country" defaultValue={location?.country||'AU'} maxLength={2}/></label>
      <label>Street or full address<input name="address" placeholder="3 Verona Street"/></label>
      <label>Phone (optional)<input name="phone" type="tel"/></label>
      <label>Website (optional)<input name="website"/></label>
      <label>Google Maps listing link or Place ID (optional)<input name="locator"/></label>
      <button disabled={busy}>Find business</button>
    </div></form>
    {matches && <div><p><strong translate="no">Google Maps</strong> · {matches.length} relevant candidates</p>
      {matches.length === 0 && <p>No reliable match. Check the name and address, try a Place ID, or continue with manual registration.</p>}
      {matches.map(place => <div className="actions" key={place.id}><button disabled={busy} onClick={() => {
        if(result?.profile.id===place.id){action(async()=>{await json('/qualification/usage/avoided',{method:'POST'});});return;}
        setResult(null);action(async () => {
          const start=performance.now();
          const data=await json('/discovery/verify/'+encodeURIComponent(place.id),{method:'POST',body:JSON.stringify(criteria)});
          setResult({...data,totalMs:elapsed+performance.now()-start});
        });
      }}>{place.displayName?.text} · {place.formattedAddress || 'Address unavailable'}</button>
      <span>{description[place.match]}</span>{place.googleMapsUri && <a href={place.googleMapsUri} target="_blank" rel="noreferrer">View listing on Maps</a>}
      <Attributions place={place}/></div>)}</div>}
    {result && <><LiveProfile result={result}/>
      {result.match && <p>{description[result.match]}{!result.proof && '. Confirm the missing or conflicting identity details before linking.'}</p>}
      {onRegistrationListing && result.proof && result.match==='exact' && <button disabled={busy} onClick={() => onRegistrationListing({id:result.profile.id,proof:result.proof})}>Use listing for new client</button>}
      {location && result.proof && result.match==='exact' && result.profile.id !== location.placeId && <button disabled={busy} onClick={() => action(async () => {
        const linked = await json('/locations/'+location.id+'/place',{method:'PUT',body:JSON.stringify({placeId:result.profile.id,proof:result.proof})});
        onLinked(linked.placeId);
      })}>Link listing to {location.name}</button>}
    </>}
  </section>;
}

function LocalIntelligence({location,latest,busy,action,json,target,demo,reload}) {
  const [report,setReport] = useState(null);
  const checks = (latest?.results || []).filter(rule => /^[BDEH]/.test(rule.id));
  const website = location.websiteCheck?.requestedWebsite === location.confirmed?.website ? location.websiteCheck : null;
  return <>
    {!demo && <section><h2>Business website check</h2>
      {location.confirmed?.website ? <><p>{location.confirmed.website}</p><div className="actions">
        <button disabled={busy} onClick={() => action(async () => {
          await json(target+'/website-check',{method:'POST'});await reload();
        })}>Check website now</button>
        <button disabled={busy} onClick={() => action(async () => {
          await json(target+'/website-monitoring',{method:'PUT',body:JSON.stringify({enabled:!location.websiteMonitoring?.enabled})});await reload();
        })}>{location.websiteMonitoring?.enabled ? 'Pause weekly checks' : 'Enable weekly checks'}</button></div>
        {location.websiteMonitoring?.enabled && <p>Next website check {location.websiteMonitoring.nextAt.slice(0,10)} UTC</p>}
        {website && <div><p>{website.checkedAt} · {website.status ? 'HTTP '+website.status : website.reason}</p>
          {website.finalUrl && <p>Final destination {website.finalUrl} · {website.tlsVerified ? 'Verified HTTPS' : 'HTTP'}</p>}
          {website.signals && <dl>
            <dt>Page title</dt><dd>{website.signals.title || 'Missing'}</dd>
            <dt>Meta description</dt><dd>{website.signals.description || 'Missing'}</dd>
            <dt>Canonical tag</dt><dd>{website.signals.canonicalPresent ? 'Present' : 'Missing'}</dd>
            <dt>Indexing directive</dt><dd>{website.signals.noindex ? 'Noindex observed' : 'No noindex directive detected'}</dd>
            <dt>Structured data</dt><dd>{website.signals.jsonLdPresent ? 'JSON-LD present' : 'JSON-LD unavailable'}</dd>
          </dl>}
        </div>}
      </> : <p>Save the confirmed business website in Client connection to run this check.</p>}
    </section>}
    <section><h2>Local SEO findings</h2>
      {!checks.length && <p>Run a profile audit to see your local SEO findings.</p>}
      {checks.map(rule => <details key={rule.id}><summary>{rule.name} · {pretty(rule.status)}</summary>
        <p>{rule.evidence}</p>{rule.action && <p>{rule.action}</p>}</details>)}
    </section>
    {!demo && <section><h2>Compare local competitors</h2>
      <form className="actions" onSubmit={event => {
        event.preventDefault();setReport(null);
        const values = Object.fromEntries(new FormData(event.currentTarget));
        action(async () => setReport(await json(target+'/competitors',{method:'POST',body:JSON.stringify(values)})));
      }}>
        <label>Business category<input name="category" defaultValue={location.industry} required minLength={2} maxLength={120}/></label>
        <label>City or suburb<input name="area" defaultValue={location.city} required minLength={2} maxLength={120}/></label>
        <button disabled={busy}>Find competitors</button>
      </form>
      {report && <><p><strong translate="no">Google Maps</strong> · {report.query} · {report.retrievedAt}</p>
        <p>Search results vary by query and area.</p>
        {report.places.length ? <div className="scroll"><table><thead><tr><th>Business</th><th>Address</th><th>Rating</th><th>Reviews</th><th>Website</th></tr></thead>
          <tbody>{report.places.map(place => <tr key={place.id}><td><a href={place.googleMapsUri} target="_blank" rel="noreferrer">{place.displayName?.text}</a><Attributions place={place}/></td>
            <td>{place.formattedAddress || '—'}</td><td>{place.rating ?? '—'}</td><td>{place.userRatingCount ?? '—'}</td><td>{place.websiteUri ? 'Listed' : 'Unavailable'}</td></tr>)}</tbody>
        </table></div> : <p>No competitors returned for this search.</p>}
      </>}
    </section>}
  </>;
}

function AuditPreview({demo,grant}) {
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function check(data) {
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await fetch('/api/preview-audit', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
      });
      const report = await response.json();
      if (!response.ok) throw new Error(typeof report.detail === 'string' ? report.detail : 'Check the business details and try again.');
      if (report.outcome !== 'complete') {
        setError('No unique listing matched that business name and address. Check the spelling and postcode, then try again. This does not determine eligibility.');
      } else {
        setResult(report);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <main className="login">
    <p className="eyebrow">SOCIAL GENIUS / ENGINE 1</p>
    {!result ? <>
      <h1>Check your Google Business Profile</h1>
      <p>Find your Google Maps listing and see what we can verify. Each Australian phone number gets two free attempts.</p>
      <form onSubmit={event=>{event.preventDefault();check(Object.fromEntries(new FormData(event.currentTarget)));}}>
        <label>Business name<input name="name" required minLength="2" maxLength="200" autoComplete="organization"/></label>
        <label>Business address in Australia<input name="address" required minLength="3" maxLength="220" autoComplete="street-address" placeholder="Street address, suburb and state"/></label>
        <label>Postcode<input name="postcode" required pattern="[0-9]{4}" inputMode="numeric" autoComplete="postal-code" placeholder="e.g. 2144"/></label>
        <label>Phone number<input name="phone" type="tel" required maxLength="32" autoComplete="tel" placeholder="e.g. 04xx xxx xxx"/></label>
        <small>Your number is used to enforce the free attempt limit.</small>
        <button disabled={busy}>{busy?'Searching and checking…':'Find my business and run check'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        {demo && <button disabled={busy} onClick={()=>check({name:'Harbour Appliance Co.',address:'10 Example Street',postcode:'2000',demo:true})}>Try an example audit</button>}
        <a href="#client-overview">Client sign-in</a><a href="#staff-overview">Staff sign-in</a>
      </div>
    </> : <>
      <h1>Your free Google profile audit</h1>
      <section className="card" aria-label="Audit result">
        <h2>{result.profile.name}</h2><p>{result.profile.address}</p>
        <p>Source: {result.source} · {new Date(result.at).toLocaleString()}</p>
        {result.profile.mapsUrl && <a href={result.profile.mapsUrl} target="_blank" rel="noreferrer">View listing on Google Maps</a>}
        {(result.profile.attributions || []).map((item,index)=><p key={index}>{item.provider}</p>)}
      </section>
      <section aria-label="Public listing findings">
        <h2>What customers can see</h2>
        <div className="metrics">
          {(result.publicChecks || []).slice().sort((a,b)=>Number(b.state==='Review')-Number(a.state==='Review')).map(check=>
            <article className="card" key={check.label}>
              <span className={'badge '+(check.state==='Found'?'PASS':'')}>{check.state}</span>
              <h3>{check.label}</h3>
              <p style={{overflowWrap:'anywhere'}}>{check.detail}</p>
              {check.items && <details><summary>See Google’s published hours</summary><ul>{check.items.map(item=><li key={item}>{item}</li>)}</ul></details>}
            </article>)}
        </div>
        {result.findings.length > 0 && <ul>{result.findings.map(rule=><li key={rule.id}><strong>{rule.name}</strong><p>{rule.evidence} {rule.action}</p></li>)}</ul>}
        <details>
          <summary>What needs more evidence</summary>
          <p>Full audit coverage is {metric(result.assessment.coverage)}. Public checks above describe the information Google returned. Actual business details, photo dates and account status require supporting evidence.</p>
        </details>
      </section>
      <section aria-label="Optional services">
        <h2>Want help with the next step?</h2>
        <div className="metrics">
          <article className="card"><h3>One-time profile fix</h3><p>Review the findings, correct confirmed issues and refresh the listing and images.</p>
            <a href="mailto:socialgenius.au@gmail.com?subject=One-time%20Google%20profile%20fix">Ask about the $200 fix</a></article>
          <article className="card"><h3>Ongoing maintenance</h3><p>Keep your profile current with twice-monthly updates and ongoing content support.</p>
            <a href="mailto:socialgenius.au@gmail.com?subject=Google%20profile%20maintenance">Ask about monthly plans</a></article>
        </div>
      </section>
      <div className="actions">
        <a href="#client-overview">Client sign-in</a>
        <button onClick={()=>setResult(null)}>Check another business</button>
      </div>
    </>}
    {grant && <section className="card">
      <h2>Authorise another free attempt</h2>
      <form onSubmit={async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        setBusy(true);setError('');
        try {
          await grant(new FormData(form).get('phone'));
          form.reset();
          window.alert('One additional attempt authorised.');
        } catch (error) {setError(error.message);}
        finally {setBusy(false);}
      }}>
        <label>Phone number to authorise<input name="phone" type="tel" required maxLength="32"/></label>
        <button disabled={busy}>Grant one attempt</button>
      </form>
      {result && error && <p role="alert">{error}</p>}
    </section>}
  </main>;
}

function App() {
  const [key,setKey] = useState(sessionStorage.getItem('engine-key') || '');
  const [session,setSession] = useState(null);
  const [demo,setDemo] = useState(false);
  const [mapsKey,setMapsKey] = useState('');
  const [uploadedPhoto,setUploadedPhoto] = useState(null);
  const [photoRevision,setPhotoRevision] = useState(0);
  const [rows,setRows] = useState([]);
  const [location,setLocation] = useState(null);
  const [id,setId] = useState('');
  const [route,setRoute] = useState(locationHash());
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('');
  const [country,setCountry] = useState('');
  const [page,setPage] = useState(0);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [run,setRun] = useState(null);
  const [kind,setKind] = useState('onboarding');
  const [exception,setException] = useState('hours');
  const [closed,setClosed] = useState(false);
  const [decisions,setDecisions] = useState({});
  const [information,setInformation] = useState({});
  const [accessKey,setAccessKey] = useState('');
  const [registrationPlace,setRegistrationPlace] = useState(null);
  function locationHash() { return window.location.hash.slice(1); }
  async function api(path, options = {}, token = key) {
    const response = await fetch('/api' + path,{...options,headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'}});
    if (!response.ok) {const detail=(await response.json()).detail;throw new Error(Array.isArray(detail)?detail.map(item=>item.msg || JSON.stringify(item)).join('; '):typeof detail==='object'&&detail!==null?JSON.stringify(detail):detail || 'Request failed.');}
    return response;
  }
  const json = async (...args) => (await api(...args)).json();
  const target = '/locations/' + id;
  async function refresh(token = key) {
    const data = await json('/locations',{},token);
    setRows(data);
    setId(current => data.some(row => row.id === current) ? current : data[0]?.id || '');
  }
  async function action(callback) {
    setError(''); setNotice(''); setBusy(true);
    try { await callback(); } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  async function signIn(token) {
    await action(async () => {
      const session = await json('/session',{},token);
      await refresh(token);
      setKey(token); setSession(session); sessionStorage.setItem('engine-key',token);
    });
  }
  useEffect(() => {
    fetch('/api/health').then(response => response.json()).then(data => {setDemo(data.demo);setMapsKey(data.mapsEmbedKey || '');}).catch(() => setError('Could not reach Engine 1.'));
    if (key) signIn(key);
    const change = () => { setRoute(locationHash()); setSearch(''); setFilter(''); setCountry(''); setPage(0); };
    window.addEventListener('hashchange',change);
    return () => window.removeEventListener('hashchange',change);
  },[]);
  useEffect(() => {
    if (!id || !session) return;
    let cancelled = false;
    setRun(null); setLocation(null); setDecisions({});
    json(target).then(data => {
      if (!cancelled) {setLocation(data); setInformation(data.confirmed);}
    }).catch(error => {if (!cancelled) setError(error.message);});
    return () => {cancelled = true;};
  },[id,session]);
  useEffect(() => {
    setUploadedPhoto(null);
    if (!id || !session || session.demo) return;
    let active = true;
    let url;
    fetch('/api/locations/'+id+'/front-photo',{headers:{Authorization:'Bearer '+key}})
      .then(response => response.ok ? response.blob() : null)
      .then(photo => {
        if (active && photo) {url = URL.createObjectURL(photo);setUploadedPhoto({id,url});}
      }).catch(() => {});
    return () => {active = false;if (url) URL.revokeObjectURL(url);};
  },[id,session,key,photoRevision]);
  const requestedRole = dashboardRoutes.has(route) ? route.split('-')[0] : null;
  if (!route || route === 'check-business') return <AuditPreview demo={demo}
    grant={session?.canIssueAccess ? phone=>api('/preview-audit/grant',{method:'POST',body:JSON.stringify({phone})}) : null}/>;
  const requestedTitle = requestedRole === 'client' ? 'Client Dashboard' : 'Staff Command Centre';
  const roleMismatch = session && requestedRole && session.role !== requestedRole;
  if (!session || roleMismatch) return <main className="login"><p className="eyebrow">SOCIAL GENIUS / ENGINE 1</p>
    <h1>{requestedRole ? requestedTitle : 'Google Business Profile Health'}</h1>
    <p>{roleMismatch
      ? `You’re signed in as ${session.role}. Use a ${requestedRole} access key to open the ${requestedTitle}.`
      : requestedRole ? `Sign in with your ${requestedRole} access key.` : 'Review profile accuracy, audit coverage and corrections.'}</p>
    {error && <p role="alert">{error}</p>}
    <form onSubmit={event => {event.preventDefault();signIn(accessKey);}}>
      <label>Access key<input type="password" required value={accessKey} onChange={event => setAccessKey(event.target.value)} /></label>
      <button disabled={busy}>Sign in</button>
    </form>
    <div className="actions">
      {roleMismatch && <a className="button" href={'#'+session.role+'-overview'}>Return to {session.role === 'staff' ? 'Staff Command Centre' : 'Client Dashboard'}</a>}
      {demo && requestedRole !== 'client' && <button disabled={busy} onClick={() => signIn('demo-staff')}>Explore staff demo</button>}
      {demo && requestedRole !== 'staff' && <button disabled={busy} onClick={() => signIn('demo-client')}>Explore client demo</button>}
      {demo && !requestedRole && [[2,'correctable'],[3,'awaiting'],[4,'unsuitable']].map(([number,kind])=><button key={kind} disabled={busy} onClick={()=>{window.location.hash='business-eligibility';signIn('demo-eligibility-'+kind);}}>Client outcome {number}</button>)}
    </div></main>;
  const isStaff = session.role === 'staff';
  const nav = isStaff ? staff : client;
  const [active,title] = isStaff && !session.demo && route === 'add-client' ? ['add-client','Add client'] : nav.find(([path]) => path === route) || nav[0];
  const latest = location?.fullAssessment || location?.audits[0];
  const shownAudit = run || latest;
  const tasks = Object.values(location?.corrections || {}).sort((left,right) => {
    const closed = task => ['VERIFIED','RESOLVED_BY_RECHECK','REJECTED'].includes(task.state);
    const critical = task => latest?.critical.includes(task.id);
    return Number(closed(left)) - Number(closed(right)) || Number(!!critical(right)) - Number(!!critical(left)) || left.id.localeCompare(right.id);
  });
  const filtered = rows.filter(row => [row.name,row.city,row.industry].join(' ').toLowerCase().includes(search.toLowerCase())
    && (!filter || row.industry === filter) && (!country || row.country === country));
  function open(row) {setId(row.id);window.location.hash=row.qualification?.category>=3?'qualification':'audit';}
  const statistics = [
    ['Clients',new Set(rows.map(row => row.client)).size],['Locations', rows.length],
    ['Healthy',rows.filter(row => (row.fullAssessment || row.audits[0])?.readiness === 'Healthy').length],
    ['Corrections', rows.reduce((count,row) => count + Object.keys(row.corrections).length,0)],
    ['Critical reviews', rows.filter(row => (row.fullAssessment || row.audits[0])?.critical.length).length],
  ];
  const demoLabel = session.demo && <p className="banner">Demonstration workspace · fictional businesses and synthetic photos</p>;
  async function download(path, filename) {
    await action(async () => {
      const blob = await (await api(target+path)).blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href=url; link.download=filename; link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
    });
  }
  const dashboardRoute=dashboardRoutes.has(route) && route.startsWith(isStaff?'staff-':'client-') ? route
    : (!route || route==='dashboard'&&!isStaff) ? (isStaff?'staff-overview':'client-overview') : null;
  if(dashboardRoute) return <GbpApproved staff={isStaff} demo={session.demo} rows={rows} location={location} route={dashboardRoute} select={setId}
    photo={uploadedPhoto?.id===id?uploadedPhoto.url:null} mapsKey={mapsKey} error={error} notice={notice} busy={busy}
    signOut={()=>{sessionStorage.removeItem('engine-key');window.location.reload();}}
    upload={file=>action(async()=>{await api(target+'/front-photo',{method:'PUT',body:file});setPhotoRevision(previous=>previous+1);setNotice('Business photo saved.');})}/>;
  return <div className={closed ? 'shell collapsed' : 'shell'}>
    <aside><button className="menu" aria-label="Toggle navigation" onClick={() => setClosed(!closed)}>☰</button>
      <div className="brand">SOCIAL GENIUS<small>ENGINE 1</small></div>
      <nav>{nav.map(([path,name]) => <a key={path} href={'#'+path} aria-current={path === active ? 'page' : undefined}>{name}</a>)}</nav>
      <button className="signout" onClick={() => {sessionStorage.removeItem('engine-key');window.location.reload();}}>Sign out</button>
    </aside>
    <main><header><div><p className="eyebrow">GOOGLE BUSINESS PROFILE HEALTH</p><h1>{title}</h1></div>
      {rows.length > 0 && !['portfolio','add-client'].includes(active) && <label>Location<select value={id} onChange={event => setId(event.target.value)}>
      {rows.map(row => <option key={row.id} value={row.id}>{row.name} · {row.city}</option>)}</select></label>}</header>
      {demoLabel}{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      {active === 'business-eligibility' && <BusinessEligibility staff={isStaff} demo={session.demo} rows={rows} location={location}
        json={json} action={action} busy={busy} select={setId} LiveProfile={LiveProfile} Attributions={Attributions} mapsKey={mapsKey}
        photo={uploadedPhoto?.id===id?uploadedPhoto.url:null} refresh={async()=>{await refresh();if(id)setLocation(await json(target));}}/>}
      {active === 'qualification' && <Qualification staff={isStaff} canIssueAccess={session.canIssueAccess} demo={session.demo} rows={rows} location={location} json={json} action={action} busy={busy} select={setId} refresh={async()=>{await refresh();if(id)setLocation(await json(target));}}/>}
      {active === 'portfolio' && <>
        <div className="metrics">{statistics.map(([name,count]) => <div className="card" key={name}><span>{name}</span><strong>{count}</strong></div>)}</div>
        <section><div className="section-head"><h2>Client portfolio</h2>{!session.demo && <a className="button" href="#add-client">Add client</a>}</div>
          <div className="actions"><input aria-label="Search portfolio" placeholder="Search business, industry or location" value={search} onChange={event => {setSearch(event.target.value);setPage(0);}}/>
          <select aria-label="Industry" value={filter} onChange={event => {setFilter(event.target.value);setPage(0);}}><option value="">All industries</option>{[...new Set(rows.map(row => row.industry))].map(value => <option key={value}>{value}</option>)}</select>
          <select aria-label="Country" value={country} onChange={event => {setCountry(event.target.value);setPage(0);}}><option value="">All countries</option>{[...new Set(rows.map(row => row.country))].map(value => <option key={value}>{value}</option>)}</select></div>
          <div className="scroll"><table><thead><tr><th>Business</th><th>Industry</th><th>Location</th><th>Readiness</th><th>Coverage</th><th>Verified checks passed</th><th>Next audit</th></tr></thead>
          <tbody>{filtered.slice(page*8,page*8+8).map(row => <tr key={row.id}><td><div className="business"><Photo row={row}/><button onClick={() => open(row)}>{row.name}</button></div></td>
          <td>{row.industry}</td><td>{row.city}, {row.country}</td><td>{(row.fullAssessment || row.audits[0])?.readiness || 'Awaiting onboarding'}</td><td>{metric((row.fullAssessment || row.audits[0])?.coverage)}</td><td>{metric((row.fullAssessment || row.audits[0])?.health)}</td><td>{row.next || '—'}</td></tr>)}</tbody></table></div>
          {!filtered.length && <p>No businesses match your search.</p>}<div className="actions"><button disabled={!page} onClick={() => setPage(page-1)}>Previous</button><button disabled={(page+1)*8 >= filtered.length} onClick={() => setPage(page+1)}>Next</button></div>
        </section>
      </>}
      {location && ['qualification','connection','audit','dashboard','information'].includes(active) && <LocationPanel location={location} mapsKey={mapsKey} uploadedPhoto={uploadedPhoto?.id === id ? uploadedPhoto.url : null} busy={busy} uploadPhoto={file => action(async () => {
        await api(target+'/front-photo',{method:'PUT',body:file});setPhotoRevision(previous => previous+1);setNotice('Business photo saved.');
      })}/>}
      {isStaff && !session.demo && location?.qualification?.category!==4 && ['add-client','connection'].includes(active) && <Discovery key={active+':'+(location?.id || '')} json={json} action={action} busy={busy}
        location={active === 'connection' ? location : null}
        onLinked={placeId => {setLocation(current => ({...current,placeId}));setNotice('Google Maps listing linked.');}}
        onRegistrationListing={active === 'add-client' ? setRegistrationPlace : null}/>}
      {active === 'add-client' && <section><h2>Register a new client</h2>
        {registrationPlace && <div className="actions"><p>Google Maps listing selected</p><button onClick={() => setRegistrationPlace(null)}>Remove selection</button></div>}
        {
          <form className="form-grid" onSubmit={event => {event.preventDefault();const data = Object.fromEntries(new FormData(event.currentTarget)); if (!data.client) delete data.client;
          if (registrationPlace) {data.placeId=registrationPlace.id;data.placeProof=registrationPlace.proof;}
          action(async () => {const row = await json('/locations',{method:'POST',body:JSON.stringify(data)});setRegistrationPlace(null);await refresh();setId(row.id);window.location.hash="business-eligibility";});}}>
          {[['name','Business name'],['city','City'],['country','Country code'],['timezone','Time zone'],['industry','Industry']].map(([name,text]) => <label key={name}>{text}<input name={name} required/></label>)}
          <label>Classification<select name="classification">{modes.map(mode => <option value={mode} key={mode}>{pretty(mode)}</option>)}</select></label>
          <label>Client<select name="client"><option value="">New client</option></select></label>
          <button disabled={busy}>Register location</button></form>}
<a href="#portfolio">Cancel</a></section>}
      {active === 'connection' && <section><h2>Register a location</h2>{location?.pilot ? <><p>Smplee Packaging · read-only Google Business Profile pilot.</p>
        <form className="actions" onSubmit={event => {
          event.preventDefault();
          const classification = new FormData(event.currentTarget).get('classification');
          action(async () => {
            const updated = await json(target+'/information',{method:'PUT',body:JSON.stringify({...location.confirmed,classification})});
            setLocation(updated);setInformation(updated.confirmed);setNotice('Classification saved.');
          });
        }}><label>Confirm how customers are served<select name="classification" defaultValue={location.classification}>
          {modes.map(mode => <option key={mode} value={mode}>{pretty(mode)}</option>)}
        </select></label><button disabled={busy}>Save classification</button></form>
        <button disabled={busy} onClick={() => action(async () => {
          const auth = await json('/pilot/google/start',{method:'POST'});
          window.location.assign(auth.url);
        })}>Authorise Google read and run pilot audit</button></> : <p>Google access is available for the authorised pilot location.</p>}
        {!session.demo && <button disabled={busy} onClick={() => action(async () => {
          const sandbox = await json('/simulations',{method:'POST'});
          await refresh();open({id:sandbox.id});
          setNotice('Synthetic approver access key (expires in 24 hours): '+sandbox.clientToken);
        })}>Create isolated correction simulation</button>}</section>}
      {!['portfolio','connection','add-client'].includes(active) && !location && <section>{id ? 'Loading location…' : 'No location selected.'}</section>}
      {active === 'dashboard' && location && <><section><div><h2>{location.name}</h2><p>{location.city} · {pretty(location.classification)}</p><p>{session.demo ? 'Sample profile' : 'Google connection unavailable'}</p><a href="#approvals" className="button">View pending approvals</a></div></section><Summary latest={latest}/><section><p>Last assessed {latest?.at.slice(0,10) || '—'}</p><p>Next audit {location.next || 'Unscheduled'}</p><p>{tasks.filter(task => task.state === 'AWAITING_APPROVAL').length} pending approvals</p></section></>}
      {(active === 'information' || (active === 'connection' && isStaff && !session.demo)) && location && <section><h2>Confirm business information</h2><p>Owner-supplied information, not Google-verified. Public address and pin are available only for storefront and hybrid businesses.</p>{location.confirmationDue && <p className="banner">Please confirm your business information before {location.confirmationDue}.</p>}<form className="form-grid" onSubmit={event => {
        event.preventDefault();action(async () => {const payload={...information,latitude:information.latitude === '' ? null : information.latitude,longitude:information.longitude === '' ? null : information.longitude};if(!['STOREFRONT','HYBRID'].includes(location.classification)){delete payload.address;delete payload.latitude;delete payload.longitude;}if(typeof payload.hours === 'string' && payload.hours.trim().startsWith('{')) payload.hours = JSON.parse(payload.hours);const updated=await json(target+'/information',{method:'PUT',body:JSON.stringify(payload)});setLocation(updated);setInformation(updated.confirmed);setNotice('Business information saved.');});
      }}>{[['name','Business name'],['phone','Telephone'],['website','Website'],['hours','Opening hours']].map(([key,title]) => <label key={key}>{title}<input value={typeof information[key] === 'object' ? label(information[key]) : information[key] || ''} required={key === 'name'} readOnly={session.demo} onChange={event => setInformation({...information,[key]:event.target.value})}/></label>)}
      {!session.demo && ['STOREFRONT','HYBRID'].includes(location.classification) && <>
        <label>Public street address<input value={information.address || ''} maxLength={500} onChange={event => setInformation({...information,address:event.target.value})}/></label>
        {[['latitude','Map latitude',85],['longitude','Map longitude',180]].map(([key,title,limit]) => <label key={key}>{title}<input type="number" step="any" min={-limit} max={limit} value={information[key] ?? ''} onChange={event => setInformation({...information,[key]:event.target.value})}/></label>)}
      </>}
      {!session.demo && <button disabled={busy}>Save business information</button>}</form>{session.demo && <figure><img loading="lazy" src="/demo-assets/opening-hours.webp" alt="Synthetic opening-hours sign"/><figcaption>Sample evidence photograph</figcaption></figure>}</section>}
      {active === 'local' && location && <LocalIntelligence key={id} location={location} latest={latest} busy={busy} action={action} json={json} target={target} demo={session.demo} reload={async () => {setLocation(await json(target));await refresh();}}/>}
      {active === 'audit' && location && <>
        <section><div className="section-head"><div><h2>{location.name}</h2><p>Next audit {location.next || 'Unscheduled'}</p></div>
        <div className="actions"><select aria-label="Audit trigger" value={kind} onChange={event => setKind(event.target.value)}>{['onboarding','reassessment','quarterly','exception'].map(value => <option key={value}>{value}</option>)}</select>
        {kind === 'exception' && <select aria-label="Exception type" value={exception} onChange={event => setException(event.target.value)}>{['hours','address','holiday','website','access','verification','restriction','suggestion','customer'].map(value => <option key={value}>{value}</option>)}</select>}
        <button disabled={busy} onClick={() => action(async () => {setRun(await json(target+'/audits',{method:'POST',body:JSON.stringify({kind,exception:kind === 'exception' ? exception : null})}));if (!session.demo) {setLocation(await json(target));await refresh();}})}>Run audit</button></div></div></section>
        <Summary latest={latest}/>
        <ProfileChecks audit={latest} onRule={code => {
          setRun(null);setSearch(code);
          requestAnimationFrame(() => {
            const rule = document.getElementById('rule-'+code);
            if (rule) {rule.open = true;rule.scrollIntoView({block:'start'});rule.querySelector('summary')?.focus();}
          });
        }}/>
        {shownAudit && <Recommendations audit={shownAudit}/>}
        {shownAudit && <section><h2>Rule results</h2><input placeholder="Search rules" aria-label="Search rules" value={search} onChange={event => setSearch(event.target.value)}/>
          {Array.from(new Set(shownAudit.results.map(rule => rule.category))).map(category => <details key={category} open><summary>{category}</summary>
          {shownAudit.results.filter(rule => rule.category === category && (rule.id+' '+rule.name).toLowerCase().includes(search.toLowerCase())).map(rule => <details className="rule" key={rule.id} id={'rule-'+rule.id}><summary>{rule.id} {rule.name}<span className={'badge '+rule.status}>{pretty(rule.status)}</span></summary><p>{rule.evidence || 'Evidence unavailable'}</p>
          {!!rule.missing?.length && <><p>Needed: {rule.missing.join(', ')}</p><button onClick={() => action(async () => {const draft = await json(target+'/requests/'+rule.id);setNotice(draft.message);})}>Prepare information request</button></>}
          {rule.sources?.map((entry,index) => <p key={index}>{entry.source}{entry.reference && ' · '+entry.reference}{entry.recordedAt && ' · '+entry.recordedAt.slice(0,10)}</p>)}{rule.field && <p>Recorded {label(rule.current)} · Confirmed {label(rule.proposed)}</p>}{rule.action && <p>{rule.action}</p>}<a href={rule.policy}>Google guidance</a>
          {!session.demo && rule.profileField && rule.status !== 'NOT_APPLICABLE' && <form className="actions" onSubmit={event => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            action(async () => {
              await json(target+'/profile-evidence',{method:'PUT',body:JSON.stringify({...data,field:rule.profileField,value:JSON.parse(data.value)})});
              setNotice('Profile evidence saved. Run an audit to update the assessment.');
            });
          }}><label>Evidence type<select name="side"><option value="observed">Observed listing</option>
            {!['eligibility','addressPublic'].includes(rule.profileField) && <option value="confirmed">Business-supplied fact</option>}</select></label>
            <label>{rule.profileField}<input name="value" placeholder='JSON, e.g. "A business name"' required/></label>
            <label>Evidence reference<input name="reference" minLength={5} required/></label>
            <button disabled={busy}>Save profile evidence</button>
          </form>}
          {!session.demo && rule.evidenceField && rule.status !== 'NOT_APPLICABLE' && <form className="actions" onSubmit={event => {
            event.preventDefault();
            const input = new FormData(event.currentTarget);
            action(async () => {
              await json(target+'/evidence',{method:'PUT',body:JSON.stringify({rule:rule.id,value:JSON.parse(input.get('value')),reference:input.get('reference')})});
              setNotice('Structured evidence saved. Run an audit to update the assessment.');
            });
          }}><label>{rule.evidenceField}<input name="value" placeholder='JSON value, e.g. "VERIFIED"' required/></label><label>Evidence reference<input name="reference" minLength={5} required/></label><button disabled={busy}>Save structured evidence</button></form>}
          {!session.demo && rule.optional && <form className="actions" onSubmit={event => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            action(async () => {
              await json(target+'/applicability/'+rule.id,{method:'PUT',body:JSON.stringify({applies:data.applies === 'yes',reference:data.reference})});
              setRun(null);setLocation(await json(target));await refresh();
            });
          }}><label>Applies to this business<select name="applies" defaultValue={rule.status === 'NOT_APPLICABLE' ? 'no' : 'yes'}>
            <option value="yes">Yes</option><option value="no">No</option></select></label>
            <label>Applicability reference<input name="reference" minLength={5} maxLength={1000} required/></label>
            <button disabled={busy}>Save applicability</button>
          </form>}
          {!session.demo && rule.status !== 'NOT_APPLICABLE' && <form className="actions" onSubmit={event => {
            event.preventDefault();const review = Object.fromEntries(new FormData(event.currentTarget));
            action(async () => {await json(target+'/reviews/'+rule.id,{method:'PUT',body:JSON.stringify(review)});setNotice('Evidence saved for the next audit.');});
          }}><label>Review result<select name="status"><option value="REVIEW_REQUIRED">Review required</option><option value="PASS">Pass</option><option value="FAIL">Fail</option></select></label><label>Evidence note<input name="evidence" required minLength={5} maxLength={2000}/></label><button disabled={busy}>Save evidence</button></form>}</details>)}</details>)}</section>}
      </>}
      {(active === 'corrections' || active === 'approvals') && location && <section><h2>Correction queue</h2>{!tasks.length && <p>No corrections yet.</p>}
        {tasks.map(original => {const task=decisions[original.id] || original; return <article className="correction" key={task.id}><div className="section-head"><h3>{task.id} {task.name}</h3><span className="badge">{pretty(task.state)}</span></div>
          <div className="metrics"><div>Current<strong>{label(task.current)}</strong></div><div>Proposed<strong>{label(task.proposed)}</strong></div></div><p>{task.evidence}</p>{task.action && <p>{task.action}</p>}
          {!isStaff && task.state === 'AWAITING_APPROVAL' && <div className="actions">{[['approve','Approve'],['reject','Reject'],['changes','Request changes']].map(([decision,title]) => <button key={decision} disabled={busy || decision === 'approve' && task.proposed == null} onClick={() => action(async () => {
            const updated=await json(target+'/corrections/'+task.id,{method:'POST',body:JSON.stringify({decision,version:task.version})});setDecisions(previous => ({...previous,[task.id]:updated}));
          })}>{title}</button>)}</div>}{isStaff && location.simulation && task.state === 'APPROVED' && <button disabled={busy} onClick={() => action(async () => {
            await json(target+'/corrections/'+task.id+'/simulate',{method:'POST',body:JSON.stringify({version:task.version,decision:'simulate'})});
            setLocation(await json(target));
          })}>Simulate approved correction</button>}
          {isStaff && !session.demo && !location.simulation && !location.pilot && ['APPROVED','VERIFICATION_FAILED'].includes(task.state) && <form className="actions" onSubmit={event => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            action(async () => {
              await json(target+'/corrections/'+task.id+'/reassess',{method:'POST',body:JSON.stringify({version:task.version,reference:data.reference,value:JSON.parse(data.value)})});
              setLocation(await json(target));await refresh();
            });
          }}><label>Observed value after manual correction<input name="value" placeholder="JSON value" required/></label>
            <label>Verification evidence<input name="reference" required minLength={5} maxLength={1000}/></label>
            <button disabled={busy}>Reassess correction</button>
          </form>}{task.history.map(entry => <p key={entry.at}>{entry.at.slice(0,10)} · {pretty(entry.state)} · v{entry.version}</p>)}</article>;})}</section>}
      {active === 'reports' && location && <><Summary latest={latest}/><section><div className="section-head"><h2>Audit history</h2><button disabled={busy} onClick={() => download('/report.pdf','profile-health.pdf')}>Download PDF</button>
        {isStaff && <button disabled={busy} onClick={() => download('/intelligence','business-intelligence.json')}>Download intelligence JSON</button>}</div>
        <p>Next audit {location.next || 'Unscheduled'}</p>{!location.audits.length && <p>No completed audits yet.</p>}
        <div className="scroll"><table><thead><tr><th>Date</th><th>Trigger</th><th>Health</th><th>Coverage</th><th>Readiness</th></tr></thead><tbody>{location.audits.map(audit => <tr key={audit.id}><td>{audit.at.slice(0,10)}</td><td>{audit.kind}</td><td>{metric(audit.health)}</td><td>{metric(audit.coverage)}</td><td>{audit.readiness}</td></tr>)}</tbody></table></div></section></>}
      {location && ['reports','dashboard','audit'].includes(active) && <Monitoring location={location}/>}
    </main>
  </div>;
}
function ProfileChecks({audit,onRule}) {
  const rules = audit?.results || [];
  const full = rules.length === 50;
  const checked = rules.filter(rule => rule.status === 'PASS' || rule.status === 'NOT_APPLICABLE');
  const findings = rules.filter(rule => ['FAIL','REVIEW_REQUIRED'].includes(rule.status));
  const missing = rules.filter(rule => rule.status === 'UNABLE_TO_VERIFY');
  const duplicates = rules.find(rule => rule.id === 'A05');
  const restriction = rules.find(rule => rule.id === 'I03');
  return <section><h2>Business Profile checks</h2>
    <details open><summary>Accuracy and Google guidelines</summary>
      <p>{full && checked.length === rules.length ? 'All applicable Engine 1 checks passed on available evidence.' :
        findings.length ? findings.length+' findings need attention.' : 'A full assessment with sufficient evidence is needed.'}
        {' '}Google account standing is shown separately below.</p>
      {findings.map(rule => <button key={rule.id} onClick={() => onRule(rule.id)}>{rule.id} {rule.name}</button>)}
    </details>
    <details><summary>Duplicate listings · {duplicates ? pretty(duplicates.status) : 'awaiting evidence'}</summary>
      {duplicates && <p>{duplicates.evidence}</p>}
      <p>Compare the Maps links and addresses. Confirm both profiles represent the same business before choosing the verified listing to keep. For two public listings, use Suggest an edit on the extra listing to request a merge.</p>
      <div className="actions"><a href="#connection">Find and compare listings</a>
        <a href="https://support.google.com/business/answer/12756178" target="_blank" rel="noreferrer">Google duplicate resolution</a>
        {duplicates && <button onClick={() => onRule('A05')}>Record duplicate evidence</button>}</div>
    </details>
    <details><summary>Google restrictions and verification</summary>
      <p>{restriction ? pretty(restriction.status)+' · '+restriction.evidence : 'Awaiting owner-account evidence.'}</p>
      <p>Check the owner’s Google account for the stated reason and policy. Record the exact notice or appeal status under I03. Verification issues are recorded separately under A04.</p>
      <div className="actions"><a href="https://support.google.com/business/answer/13597551" target="_blank" rel="noreferrer">Google restriction and appeal guidance</a>
        {restriction && <button onClick={() => onRule('I03')}>Review restriction evidence</button>}
        {rules.some(rule => rule.id === 'A04') && <button onClick={() => onRule('A04')}>Review verification evidence</button>}</div>
    </details>
    <details><summary>Missing information · {full ? missing.length+' checks need evidence' : 'full assessment pending'}</summary>
      <p>Missing evidence leaves a check unverified. Confirm the information is absent from the listing before recording it as incomplete.</p>
      <ul>{missing.map(rule => <li key={rule.id}><button onClick={() => onRule(rule.id)}>{rule.id} {rule.name}</button>
        {' '}{rule.missing?.length ? rule.missing.join(', ') : rule.evidence}</li>)}</ul>
    </details>
  </section>;
}

function Recommendations({audit}) {
  const priorities = audit.results.filter(rule => rule.action && ['FAIL','REVIEW_REQUIRED','UNABLE_TO_VERIFY'].includes(rule.status))
    .sort((left,right) => Number(right.severity === 'Critical') - Number(left.severity === 'Critical')
      || Number(left.status === 'UNABLE_TO_VERIFY') - Number(right.status === 'UNABLE_TO_VERIFY')
      || left.id.localeCompare(right.id))
    .slice(0,5);
  if (!priorities.length) return null;
  return <section><h2>Priority actions</h2><ol>{priorities.map(rule => <li key={rule.id}>
    <strong>{rule.id} {rule.name}</strong> · {pretty(rule.status)}
    <p>{rule.action}</p>
  </li>)}</ol></section>;
}
function Monitoring({location}) {
  const events = location.monitoringEvents || [];
  return <section><h2>Monitoring alerts</h2>
    {location.confirmationDue && <p>Business information confirmation due {location.confirmationDue}.</p>}
    {!events.length && <p>No regressions recorded in completed audits.</p>}
    {events.map(event => <article key={event.id}>
      <h3>{event.ruleId} {event.name}</h3>
      <p>{event.at.slice(0,10)} · {event.priority} · {event.resolvedAt ? 'Resolved' : pretty(event.status)}</p>
      {!event.resolvedAt && event.action && <p>{event.action}</p>}
    </article>)}
  </section>;
}
function Summary({latest}) {
  if (!latest) return <section>No audit results yet.</section>;
  return <div className="metrics">{[['Readiness',latest.readiness],['Audit coverage',metric(latest.coverage)],['Health of verified checks',metric(latest.health)],['Critical checks',latest.critical.length]].map(([key,value]) => <div className="card" key={key}><span>{key}</span><strong>{value}</strong></div>)}</div>;
}
createRoot(document.getElementById('root')).render(<App/>);
