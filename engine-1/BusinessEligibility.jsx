import React, {useEffect,useState} from 'react';

const questions = {
  genuine:'Is your business operating under a name customers recognise?',
  leadOnly:'Is your business solely a referral or lead-generation service?',
  premises:'Where is your business based?',
  customersVisit:'Can customers visit your premises during your stated hours?',
  visitsCustomers:'Does your team serve customers in person at their locations?',
  staffed:'Is your own team there during your stated hours?',
  signage:'Is your business name permanently displayed at the premises?',
  exception:'Do you have a documented Google eligibility exception?',
  publicAddress:'Is the address visible on your Google listing?',
};
const labels = ['Qualified','Needs correction','Awaiting information','Unwanted clients'];
const clientTitles = ['Your business qualifies','Your business qualifies. We can help.','We need a little more information','This service is not suitable at present'];
const scenes = ['storefront.webp','appliance-showroom.webp','opening-hours.webp','plumber.webp'];
const models = [
  ['Storefront','Customers visit my premises','commercial',true,false,'storefront.webp'],
  ['Service area','I go to customers','commercial',false,true,'plumber.webp'],
  ['Hybrid','Customers visit me and I go to them','commercial',true,true,'appliance-showroom.webp'],
  ['Online only','I serve customers remotely','online',false,false,'opening-hours.webp'],
  ['Home-based','I operate from a home','home',undefined,undefined,'storefront.webp'],
];

function Illustration({asset}) {
  return <figure className="be-photo"><img src={'/demo-assets/'+asset} alt="Illustrative business setting"/><figcaption>Illustrative photo</figcaption></figure>;
}

export default function BusinessEligibility({staff,demo,rows,location,json,action,busy,select,refresh,LiveProfile,Attributions,photo,mapsKey}) {
  const [record,setRecord]=useState(null);
  const [query,setQuery]=useState('');
  const [listFilter,setListFilter]=useState(null);
  const [step,setStep]=useState('find');
  const [fetching,setFetching]=useState(false);
  const [search,setSearch]=useState(null);
  const [matches,setMatches]=useState(null);
  const [live,setLive]=useState(null);
  const [draft,setDraft]=useState({});
  const [note,setNote]=useState('');
  const [review,setReview]=useState(false);
  const [reassessment,setReassessment]=useState(false);
  const [confirmDecline,setConfirmDecline]=useState(false);
  const [fetchError,setFetchError]=useState('');
  const target='/locations/'+location?.id;
  const category=record?.category || clientTitles.indexOf(record?.title)+1 || 3;
  const needs=reassessment?Object.keys(questions):record?.needed || [];
  const next=needs.find(key=>questions[key] && !(key in draft));
  const existing=record?.evidence || record?.clientEvidence || {};
  const eligible=category===1||category===2;
  useEffect(()=>{
    let current=true;
    setRecord(null);setMatches(null);setLive(null);setDraft({});setNote('');setFetchError('');setReview(false);setReassessment(false);setConfirmDecline(false);
    if(!location?.id)return;
    json(target+'/qualification').then(data=>{
      if(!current)return;
      setRecord(data);
      const resultCategory=data.category || clientTitles.indexOf(data.title)+1;
      setStep([1,2,4].includes(resultCategory)||demo||data.updatedAt?'result':location.placeId?'overview':'find');
    }).catch(error=>{if(current)setFetchError(error.message);});
    return ()=>{current=false;};
  },[location?.id]);
  const body = data=>({method:'POST',body:JSON.stringify(data)});
  function look(event) {
    event.preventDefault();
    const input=Object.fromEntries(new FormData(event.currentTarget));
    const hint=input.area.trim();
    const postal=hint.match(/\b\d{4}\b/)?.[0]||'';
    const address=/^\d+\s+/.test(hint)?hint:'';
    const state=location.country==='AU'?hint.match(/\b(NSW|VIC|QLD|WA|SA|TAS|NT|ACT)\b/i)?.[0]?.toUpperCase()||'':'';
    const city=!address?hint.replace(/\b\d{4}\b/,'').replace(/\b(NSW|VIC|QLD|WA|SA|TAS|NT|ACT)\b(?=\s*(?:,|$))/i,'').replace(/[ ,]+$/,'').trim():'';
    const criteria={name:input.name,country:location.country,city,state,postcode:postal,address,locator:input.mapsUrl||input.placeId||''};
    setSearch(criteria);setLive(null);setMatches(null);setFetching(true);setFetchError('');
    action(async()=>{
      try {
        const result=await json(target+'/guided-discovery',body(criteria));
        setMatches(result.places);
        if(result.direct)setLive(result.direct);
      } finally {setFetching(false);}
    });
  }
  function saveAnswers(extra={}) {
    action(async()=>{
      const result=await json(target+'/qualification',{method:'PUT',body:JSON.stringify({
        answers:draft,reference:note.trim()||'Guided eligibility answers confirmed by '+(staff?'staff':'the client'),
        confirmDecline:staff&&confirmDecline,...extra,
      })});
      setRecord(result);setDraft({});setNote('');setReassessment(false);setConfirmDecline(false);setStep('result');await refresh();
    });
  }
  const sectionLabels=[['find','Find'],['overview','Confirm'],['clarify','Clarify'],['result','Result']];
  const localPhoto = location?.demo && location.photo ? location.photo+'.webp' : scenes[category-1];
  const cases = record?.case;
  return <div className="be-shell">
    {staff && <section className="be-section">
      <div className="section-head"><h2>Business assessments</h2>{!demo && <a className="button" href="#add-client">New Business Assessment</a>}</div>
      <div className="be-metrics">{labels.map((label,index)=><button key={label} aria-pressed={listFilter===index+1} onClick={()=>setListFilter(listFilter===index+1?null:index+1)}>
        <strong>{rows.filter(row=>(row.qualification?.category||3)===index+1).length}</strong>{label}</button>)}</div>
      <label>Find an existing client<input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search by business name"/></label>
      <div className="actions">{rows.filter(row=>row.name.toLowerCase().includes(query.toLowerCase())&&(!listFilter||(row.qualification?.category||3)===listFilter)).map(row=>
        <button key={row.id} aria-pressed={row.id===location?.id} onClick={()=>select(row.id)}>{row.name}</button>)}</div>
      <a href="#qualification">Open the Qualification Centre</a>
    </section>}
    {fetchError && <p role="alert">{fetchError}</p>}
    {!location && <section><p>Select a business to continue.</p></section>}
    {location && record && <>
      <nav className="be-steps" aria-label="Assessment progress">{sectionLabels.map(([key,label])=><span key={key}
        aria-current={key===step?'step':undefined}>{label}</span>)}</nav>
      {step==='find' && <section className="be-section">
        <div className="be-hero"><div><h2>Let’s find your business.</h2><p>Find the listing customers see on Google Maps.</p></div><Illustration asset={localPhoto}/></div>
        <form onSubmit={look} className="be-form">
          <label>Business name<input name="name" defaultValue={location.name} required readOnly/></label>
          <label>Suburb, postcode or address<input name="area" placeholder="Auburn NSW 2144 or 3 Verona Street"/></label>
          <details><summary>Find by Google Maps link</summary>
            <p><a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(location.name+' '+location.city)} target="_blank" rel="noreferrer">Search Google Maps</a> and paste the listing’s share link.</p>
            <label>Google Maps link<input name="mapsUrl" type="url"/></label>
            <details><summary>Advanced options</summary><label>Google Place ID<input name="placeId"/></label></details>
          </details>
          <div className="actions"><button disabled={busy||demo} className="be-primary">Find My Business</button><button type="button" onClick={()=>setStep('overview')}>Continue with saved information</button></div>
        </form>
        {fetching && <p role="status">Searching Google Maps…</p>}
        {matches && <div><p>{matches.length?'Google Maps matches':'No reliable match. Try a Google Maps link or continue with your saved details.'}</p>
          {matches.map(place=><article className="be-candidate" key={place.id}><div><strong>{place.displayName?.text}</strong><p>{place.formattedAddress||'Address unavailable'}</p>{place.nationalPhoneNumber&&<p>{place.nationalPhoneNumber}</p>}{place.googleMapsUri&&<a href={place.googleMapsUri} target="_blank" rel="noreferrer">View on Google Maps</a>}<Attributions place={place}/></div>
            <button disabled={busy} onClick={()=>action(async()=>{
              if(live?.profile.id===place.id)return;
              setLive(await json(target+'/guided-discovery/'+encodeURIComponent(place.id),body(search)));
            })}>Review listing</button></article>)}</div>}
        {live && <div className="be-result"><LiveProfile result={live}/>
          {live.proof && live.match==='exact' ? <button className="be-primary" disabled={busy} onClick={()=>action(async()=>{
            await json(target+'/guided-discovery',{method:'PUT',body:JSON.stringify({placeId:live.profile.id,proof:live.proof})});
            setStep('overview');await refresh();
          })}>Yes, this is my business</button>:<p>Confirm the missing or conflicting details before linking.</p>}
          <button onClick={()=>{setLive(null);setMatches(null);}}>Find another business</button></div>}
      </section>}
      {step==='overview' && <section className="be-section">
        <div className="be-hero"><div><h2>We’re getting to know your business.</h2><h3>{location.name}</h3><p>{location.industry} · {location.city}</p></div>
          {photo ? <figure className="be-photo"><img src={photo} alt={'Business photo supplied for '+location.name}/><figcaption>Business-supplied photo</figcaption></figure>:<Illustration asset={localPhoto}/>}</div>
        {live && <LiveProfile result={live}/>}
        {live?.profile.location && live.profile.formattedAddress && !live.profile.pureServiceAreaBusiness && mapsKey &&
          <iframe className="be-map" title="Google Maps listing" loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
            src={'https://www.google.com/maps/embed/v1/place?'+new URLSearchParams({key:mapsKey,q:'place_id:'+live.profile.id})}/>}
        <ul className="be-status"><li>Business identity <strong>Record available</strong></li><li>Google listing <strong>{location.placeId||live?'Listing available':'Awaiting confirmation'}</strong></li>
          <li>Business location <strong>{live?.profile.formattedAddress||location.confirmed?.address||location.city}</strong></li>
          <li>Operating model <strong>{record.model?.replaceAll('_',' ')||'Awaiting confirmation'}</strong></li>
          <li>Eligibility requirements <strong>{eligible?'Assessed':category===4?'Reviewed':'Awaiting evidence or review'}</strong></li></ul>
        <button className="be-primary" onClick={()=>setStep(needs.length&&!demo?'clarify':'result')}>Continue</button>
        {!demo&&<button onClick={()=>setStep('find')}>Review Google listing</button>}
      </section>}
      {step==='clarify' && <section className="be-section">
        <h2>Just a few things to clarify.</h2><p>{record.reason}</p>
        {next && <fieldset><legend>{questions[next]}</legend>
          {next==='premises' ? <><div className="be-models">{models.map(([title,caption,premises,visit,mobile,image])=><button key={title} onClick={()=>setDraft({...draft,premises,...(visit===undefined?{}:{customersVisit:visit,visitsCustomers:mobile})})}>
            <img src={'/demo-assets/'+image} alt=""/><strong>{title}</strong><small>{caption}</small></button>)}</div>
            <div className="actions">{[['coworking','Shared office'],['virtual','Virtual office'],['none','No fixed premises']].map(([value,label])=><button key={value} onClick={()=>setDraft({...draft,premises:value})}>{label}</button>)}</div></>
          : <div className="actions"><button onClick={()=>setDraft({...draft,[next]:true})}>Yes</button><button onClick={()=>setDraft({...draft,[next]:false})}>No</button></div>}
        </fieldset>}
        <p>{Object.keys(draft).length} answers ready to save</p>
        {staff&&<details><summary>Staff decision</summary><label><input type="checkbox" checked={confirmDecline} onChange={event=>setConfirmDecline(event.target.checked)}/> Confirm the evidence supports declining GBP management</label></details>}
        <details><summary>Add supporting information</summary><label>Notes or evidence link<textarea value={note} onChange={event=>setNote(event.target.value)} maxLength={800}/></label></details>
        <div className="actions"><button className="be-primary" disabled={busy||demo||!Object.keys(draft).length} onClick={()=>saveAnswers()}>{next?'Save and continue later':'Save answers'}</button>
        <button onClick={()=>{setDraft({});setStep('result');}}>Back to result</button></div>
      </section>}
      {step==='result' && <section className="be-section">
        <div className="be-hero"><div><p className="eyebrow">{location.name}</p><h2>{clientTitles[category-1]}</h2><p>{record.reason}</p><p>{category===1?'Your business qualifies for our Google Business Profile management service.':record.fix}</p></div><Illustration asset={scenes[category-1]}/></div>
        <div className="actions">
          {category===1 && <a className="button be-primary" href={staff?'#audit':'#reports'}>{staff?'Start My Business Health Check':'View My Business Health Check'}</a>}
          {category===2 && <button className="be-primary" onClick={()=>setReview(!review)}>{review?'Hide improvement plan':'View My Improvement Plan'}</button>}
          {category===3 && <button className="be-primary" onClick={()=>setStep(needs.length?'clarify':'overview')}>{needs.length?'Provide Information':'Review Saved Information'}</button>}
          {category===4 && <button className="be-primary" onClick={()=>setReview(!review)}>Request reassessment</button>}
          {category!==4 && <button onClick={()=>setStep('overview')}>View business details</button>}
        </div>
        {needs.length>0 && category===3&&<p>What we need: {needs.map(key=>questions[key]).filter(Boolean).join(' ')}</p>}
        {review&&category===2&&<div><h3>Improvement plan</h3><p>{cases?.proposal||record.fix}</p><p>{cases?.state?.replaceAll('_',' ')||'Awaiting staff review'}</p><a href="#qualification">Review approvals and verification</a></div>}
        {review&&category===4&&<form onSubmit={event=>{event.preventDefault();action(async()=>{
          if(staff){setReassessment(true);setStep('clarify');return;}
          setRecord(await json(target+'/qualification',{method:'PUT',body:JSON.stringify({reference:note})}));setReview(false);setNote('');
        });}}><label>What has changed?<textarea required={!staff} minLength={5} maxLength={800} value={note} onChange={event=>setNote(event.target.value)}/></label><button disabled={busy||demo}>{staff?'Review evidence':'Send reassessment request'}</button></form>}
      </section>}
      {!!record.requests?.length && <section><h3>Messages and updates</h3>{record.requests.map((item,index)=><p key={index}>{item.message} · {item.state.replaceAll('_',' ')}</p>)}</section>}
      <details className="be-section"><summary>Assessment history</summary>{record.history?.length?<ul>{record.history.map((item,index)=><li key={index}>{item.at?.slice(0,10)} · {item.title||labels[item.category-1]}</li>)}</ul>:<p>No previous decisions.</p>}</details>
      {staff&&<details className="be-section"><summary>Assessment Evidence</summary>
        <ul>{Object.entries(existing).map(([key,item])=><li key={key}>{questions[key]||key} · {String(item.value)} · {item.source} · {item.reference}</li>)}</ul>
        <button disabled={demo} onClick={()=>{setReassessment(true);setStep('clarify');}}>Reassess business facts</button> <a href="#qualification">Review exceptions, client requests and approvals</a>
      </details>}
    </>}
  </div>;
}
