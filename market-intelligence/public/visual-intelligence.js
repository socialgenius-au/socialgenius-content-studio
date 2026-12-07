'use strict';
const $=id=>document.getElementById(id);
const value=(tag,content)=>Object.assign(document.createElement(tag),{textContent:content});
async function load(){
  try{
    const response=await fetch('/api/visual-intelligence');
    if(!response.ok)throw Error('Sign in as a Market Intelligence administrator.');
    const result=await response.json();
    $('status').textContent=result.assets.length+' recent references · 0 bytes of image storage · A$0 paid API charges';
    $('assets').replaceChildren(...result.assets.map(row=>{
      const card=value('p',row.asset.alt+' · '+row.asset.licence+' · '+row.asset.credit+' · '+row.topics.join(', ')+' ');
      const link=value('a','Source');
      link.href=row.asset.sourceUrl;
      const button=value('button',row.rejected?'Restore':'Reject');
      button.onclick=async()=>{
        const action=await fetch('/api/visual-intelligence/review',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:row.id,rejected:!row.rejected})});
        if(action.ok)await load();
        else $('status').textContent='Could not update the asset.';
      };
      card.append(link,' ',button);
      return card;
    }));
    $('searches').replaceChildren(...result.searches.map(row=>value('p',[
      row.details.query,row.details.status,row.details.error,
      row.details.status==='checked'?row.details.accepted+' eligible, '+row.details.duplicates+' duplicates avoided':'',
    ].filter(Boolean).join(' · '))));
  }catch(error){$('status').textContent=error.message;}
}
load();
