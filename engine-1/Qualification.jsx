import React, {useEffect,useState} from 'react';

const labels = ['Qualified','Eligible with corrections','Awaiting evidence','Unwanted Clients'];
const questions = {
  genuine:'Is the business operating under a verifiable trading identity?',
  customersVisit:'Can customers visit you during stated hours?',
  visitsCustomers:'Do you serve customers in person at their locations?',
  staffed:'Is the address staffed by your own team during stated hours?',
  signage:'Does it have permanent signage?',
  leadOnly:'Does the business only generate leads for other businesses?',
  exception:'Is there a documented Google eligibility exception?',
  publicAddress:'Does the listing show an address customers cannot visit?',
};
const picture = {1:'storefront.webp',2:'appliance-showroom.webp',3:'opening-hours.webp',4:'plumber.webp'};

export default function Qualification({staff,canIssueAccess,demo,rows,location,json,action,busy,select,refresh}) {
  const [tab,setTab] = useState('Overview');
  const [filter,setFilter] = useState('');
  const [record,setRecord] = useState(null);
  const id = location?.id;
  const target = '/locations/'+id+'/qualification';
  useEffect(() => {
    let cancelled = false;
    setRecord(null);
    if (id) json(target).then(data => {if (!cancelled) setRecord(data);}).catch(() => {});
    return () => {cancelled = true;};
  },[id]);
  function submit(path,method,body) {
    action(async () => {setRecord(await json(target+path,{method,body:JSON.stringify(body)})); await refresh();});
  }
  const caseItem = record?.case;
  const category = record?.category;
  const imageCategory = category || ({'Your business qualifies':1,'Your business qualifies. We can help.':2,'This service is not suitable at present':4}[record?.title] || 3);
  const previous = staff ? record?.evidence : record?.clientEvidence;
  const tabs = ['Overview','New assessment','Qualified clients','Awaiting evidence','Unwanted Clients','Assessment history','Eligibility policy','API usage'];
  const [usage,setUsage] = useState(null);
  const [invite,setInvite] = useState(null);
  return <>
    {staff && <section><h2>Client Qualification Centre</h2>
      <div className="qualification-counts">{labels.map((label,index) => <div className="card" key={label}><small>{label}</small><strong>{rows.filter(row => (row.qualification?.category || 3)===index+1).length}</strong></div>)}</div>
      <div className="actions" aria-label="Qualification sections">{tabs.map(item => <button key={item} aria-pressed={item===tab} onClick={() => {
        setTab(item);if (item==='API usage' && !demo) action(async () => setUsage(await json('/qualification/usage')));
      }}>{item}</button>)}</div>
      {tab==='New assessment' && <a className="button" href="#add-client">Find and register a business</a>}
      {tab==='Eligibility policy' && <p>Confirm in-person service, a genuine operating business and suitable premises before qualification. <a href="https://support.google.com/business/answer/3038177" target="_blank" rel="noreferrer">Google Business Profile eligibility guidelines</a></p>}
      {tab==='API usage' && <div>{usage ? <>
        <p>{usage.success} successful · {usage.failed} failed · {usage.avoided} duplicate fetches avoided · {usage.requests}/{usage.limit} requests today</p>
        {usage.requests>=usage.limit && <p role="alert">Today's application limit has been reached.</p>}
        <p>Estimated cost: {usage.estimate==null ? 'Pricing not configured' : 'US$'+usage.estimate.toFixed(4)}. Last retrieval: {usage.last || 'None'}.</p>
        <ul>{usage.breakdown.map(item => <li key={item.location+'-'+item.operation}>{item.location} · {item.operation} · {item.count}</li>)}</ul>
      </> : <p>Usage unavailable in the demo.</p>}</div>}
      {['Overview','Qualified clients','Awaiting evidence','Unwanted Clients'].includes(tab) && <><label>Find a registered business<input value={filter} onChange={event=>setFilter(event.target.value)}/></label>
        <div className="actions">{rows.filter(row=>{
          const c=row.qualification?.category || 3;
          return row.name.toLowerCase().includes(filter.toLowerCase()) &&
            (tab==='Overview'||tab==='Qualified clients'&&c<=2||tab==='Awaiting evidence'&&c===3||tab==='Unwanted Clients'&&c===4);
        }).map(row=><button key={row.id} onClick={()=>select(row.id)}>{row.name} · {labels[(row.qualification?.category||3)-1]}</button>)}</div></>}
    </section>}
    {record && !['Eligibility policy','API usage','New assessment'].includes(tab) && <>
      <section className="qualification-hero">
        <figure><img src={'/demo-assets/'+picture[imageCategory]} alt="Illustrative business scene"/><figcaption>Illustrative photograph</figcaption></figure>
        <div><p className="eyebrow">{location.name}</p><h2>{staff ? labels[category-1] : record.title}</h2>
          <p>{record.reason}</p>{staff && record.legacy && <p>Existing client. Previous audit history is available while you complete qualification.</p>}{record.model && <p>Business model: {record.model.replaceAll('_',' ').toLowerCase()}</p>}
          {record.updatedAt && <p>Last assessed {new Date(record.updatedAt).toLocaleString()}</p>}
          {record.needed?.length>0 && <p>Still needed: {record.needed.map(key=>questions[key]||'What kind of premises do you operate from?').join(' ')}</p>}
          {record.fix && <p>{record.fix}</p>}
          {!staff && imageCategory===4 && <p>We want to avoid charging you for a Google Business Profile service that cannot meaningfully benefit your business.</p>}
        </div>
      </section>
      {staff && record.clientSubmissions?.length>0 && <section><h2>Client submissions requiring staff review</h2><ul>
        {record.clientSubmissions.map((item,index)=><li key={index}>{questions[item.field]||'Premises'} · {String(item.value)} · {item.reference}</li>)}
      </ul></section>}
      {previous && Object.keys(previous).length>0 && <section><h2>{staff?'Recorded evidence':'Information you confirmed'}</h2><ul>
        {Object.entries(previous).map(([key,item])=><li key={key}>{questions[key]||'Premises'} · {item.value===true?'Yes':item.value===false?'No':item.value} · {item.source} · {item.at?.slice(0,10)} · {item.reference}</li>)}
      </ul></section>}
      {(!staff || tab==='Assessment history') && <section><h2>Assessment history</h2>{record.history.length ? <ul>{record.history.map(item=><li key={item.at}>{item.at.slice(0,10)} · {staff?labels[item.category-1]:item.title}</li>)}</ul>:<p>No decisions recorded yet.</p>}</section>}
      {!demo && (staff || imageCategory===3) && <section><h2>{staff?'Assess business eligibility':'Tell us about your business'}</h2>
        <form key={id+'-'+(record.updatedAt||'new')} className="form-grid" onSubmit={event=>{
          event.preventDefault();const values=new FormData(event.currentTarget);const answers={};
          for (const key of Object.keys(questions)) if(values.get(key)) answers[key]=values.get(key)==='yes';
          if(values.get('premises')) answers.premises=values.get('premises');
          submit('','PUT',{answers,reference:values.get('reference'),confirmDecline:values.has('confirmDecline'),risk:values.get('risk')||'Medium'});
        }}>
          <label>Type of premises<select name="premises" defaultValue={previous?.premises?.value||''}><option value="">Unknown</option>{['commercial','home','coworking','virtual','online','none'].map(type=><option key={type}>{type}</option>)}</select></label>
          {Object.entries(questions).map(([key,label])=><label key={key}>{label}<select name={key} defaultValue={previous?.[key]?.value===true?'yes':previous?.[key]?.value===false?'no':''}><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></label>)}
          <label>Evidence notes or link<input name="reference" required minLength={5} maxLength={800}/></label>
          {staff && <><label>Intervention risk<select name="risk" defaultValue={caseItem?.risk||'Medium'}>{['Low','Medium','High','Critical'].map(level=><option key={level}>{level}</option>)}</select></label><label className="actions"><input type="checkbox" name="confirmDecline"/>I confirm that the evidence supports declining GBP management.</label></>}
          <button disabled={busy}>{staff?'Save assessment':'Send information'}</button>
        </form>
      </section>}
      {canIssueAccess && !demo && category!==4 && <section><h2>Client access</h2><form className="actions" onSubmit={event=>{
        event.preventDefault();const name=new FormData(event.currentTarget).get('name');
        action(async ()=>setInvite({id,token:(await json('/identities',{method:'POST',body:JSON.stringify({name,role:'client',tenant:location.client})})).token}));
      }}><label>Client contact name<input name="name" required minLength={2}/></label><button disabled={busy}>Issue client access key</button></form>
        {invite?.id===id && <p>Share privately with the named client. Key shown once: <code>{invite.token}</code></p>}</section>}
      <section><h2>Messages and updates</h2>
        {record.requests?.map(item=><p key={item.at}>{item.at.slice(0,10)} · {item.message} · {item.state.replaceAll('_',' ')}</p>)}
        {!demo && (staff && category!==4 || !staff) && <form className="actions" onSubmit={event=>{
          event.preventDefault();const values=new FormData(event.currentTarget);
          submit(staff?'/request':'',staff?'POST':'PUT',staff?{message:values.get('message')}:{reference:values.get('message')});
        }}><label>{staff?'Information to request':'What has changed?'}<input name="message" required minLength={5} maxLength={800}/></label><button disabled={busy}>{staff?'Send in-app request':'Request reassessment'}</button></form>}
      </section>
      {caseItem?.state && <section><h2>Proposed correction</h2><p>{caseItem.proposal} · {caseItem.state.replaceAll('_',' ').toLowerCase()}</p>{caseItem.verification && <p>{caseItem.verification}</p>}
        {staff && <p>Risk: {caseItem.risk}. Apply only through authorised Google management access after review.</p>}
        {!demo && ((staff && ['APPROVED','REVIEWED','AWAITING_VERIFICATION'].includes(caseItem.state)) || (!staff && caseItem.state==='AWAITING_APPROVAL')) && <form className="actions" onSubmit={event=>{
          event.preventDefault();const values=new FormData(event.currentTarget);submit('/case','POST',{action:event.nativeEvent.submitter.value,version:caseItem.version,evidence:values.get('evidence')});
        }}><label>{staff?'Action record or verification evidence':'Your approval or decline note'}<input name="evidence" required minLength={5} maxLength={800}/></label>
          {staff ? <button value={{APPROVED:'review',REVIEWED:'completed',AWAITING_VERIFICATION:'verify'}[caseItem.state]} disabled={busy}>{{APPROVED:'Record staff review',REVIEWED:'Record manual correction',AWAITING_VERIFICATION:'Verify correction'}[caseItem.state]}</button>:<><button value="approve" disabled={busy}>Approve</button><button value="decline" disabled={busy}>Decline</button></>}
        </form>}
      </section>}
    </>}
  </>;
}
