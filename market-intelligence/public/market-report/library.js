'use strict';

const evidenceSections = [
  ['cover'], ['summary'], ['demand', 'trends'], ['products', 'varieties', 'benchmark'], ['business'],
  ['supply', 'matrix'], ['competitors'], ['geography'], ['preferences', 'intent'], ['ratings'], ['experts'], ['heritage'],
  ['discoverability'], ['opportunities'], ['positioning'], ['marketing'], ['roadmap'], ['gaps', 'appendix'],
];
const unavailable = {
  4: 'Business-specific intelligence requires an exact, verified business listing.',
  6: 'Comparable local competitors and market leaders have yet to be verified.',
  9: 'No permitted rating or review sample was verified for this scope.',
  10: 'No eligible expert or influencer evidence was included in this report.',
  11: 'No eligible heritage evidence was included in this report.',
  12: 'No scoped SEO, AEO or GEO observations were included in this report.',
};
const pageQuery = new URLSearchParams(location.search);
const libraryStatus = message => { $('libraryStatus').textContent = message; };
const topicFields=['industry','category','product','variation'];
const sydneyAreas={
  'Western Sydney':[['Auburn','Auburn NSW 2144'],['Lidcombe'],['Parramatta'],['Harris Park'],['Wentworthville'],['Toongabbie']],
  'South Western Sydney':[],'Northern Sydney':[],'Inner West':[],'Eastern Suburbs':[],'Southern Sydney':[],
  'Canterbury–Bankstown':[['Lakemba']],'Northern Beaches':[],'Sydney CBD':[],
};
function syncGeography() {
  const area=$('geoArea').value;
  const suburb=$('geoSuburb').value;
  const entries=sydneyAreas[area]||[];
  $('geoSuburb').replaceChildren(new Option(area?'All suburbs in '+area:'All Sydney suburbs',''),
    ...entries.map(([value,label])=>new Option(label||value,value)));
  $('geoSuburb').value=entries.some(([value])=>value===suburb)?suburb:'';
  $('geoSuburb').disabled=!entries.length;
  $('geo').value=$('geoSuburb').value||area||$('geoCity').value;
}
for(const area of Object.keys(sydneyAreas))$('geoArea').append(new Option(area,area));
syncGeography();

const sydneyMonth=new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit'}).format(new Date());
function syncPeriod() {
  const mode=$('periodMode').value;
  $('periodStartLabel').hidden=mode!=='custom';
  $('periodEndLabel').hidden=mode!=='custom'&&mode!=='month';
  $('periodEndText').textContent=mode==='custom'?'End month':'Observation month';
  $('period').max=$('periodStart').max=sydneyMonth;
}
function getPeriod() {
  const mode=$('periodMode').value;
  if(mode==='month')return {period:$('period').value};
  if(mode==='custom')return {period:$('period').value,periodStart:$('periodStart').value};
  const [year,month]=sydneyMonth.split('-').map(Number);
  const start=new Date(Date.UTC(year,month-Number(mode),1)).toISOString().slice(0,7);
  return {period:sydneyMonth,periodStart:start};
}
syncPeriod();

let taxonomy=[];
const topicKey=value=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();

const butcherProducts={
  Chicken:['Chicken breast','Boneless chicken','Bone-in chicken','Chicken thigh','Chicken drumsticks','Chicken wings','Whole chicken','Chicken mince'],
  Lamb:['Lamb chops','Lamb shoulder','Lamb leg','Lamb shanks','Lamb mince','Diced lamb'],
  Goat:['Bone-in goat','Boneless goat','Goat leg','Goat shoulder','Diced goat','Goat mince'],
  Fish:['Whole fish','Fish fillets','Fish steaks','Skinless fish fillets'],
  Beef:['Beef mince','Beef steak','Diced beef','Beef brisket','Beef ribs','Beef chuck','Beef rump'],
  Turkey:['Turkey breast','Turkey mince','Whole turkey'],
  Duck:['Duck breast','Duck legs','Whole duck'],
};
const butcherCategory=()=>/\bbutchers?\b/.test(topicKey($('category').value));
const porkLabel=value=>/\bpork\b/.test(topicKey(value));

function suggestTopics() {
  for(const [index,field] of topicFields.entries()){
    const parents=topicFields.slice(0,index).map(id=>topicKey($(id).value));
    const matches=taxonomy.filter(node=>node.path.length===index+1 && parents.every((parent,i)=>parent===node.path[i]));
    let labels=matches.map(node=>node.label);
    if(butcherCategory() && index>=2){
      const suggestions=index===2?Object.keys(butcherProducts):
        Object.entries(butcherProducts).find(([name])=>topicKey(name)===parents[2])?.[1]||[];
      labels=[...labels,...suggestions].filter(label=>!porkLabel(label));
    }
    const unique=new Map(labels.map(label=>[topicKey(label),label]));
    $(field+'Topics').replaceChildren(...Array.from(unique.values(),label=>new Option(label,label)));
  }
}

let requestGeneration = 0;
let activeConfiguration;
let displayedReport;
const controls = $('industry').closest('details');

async function libraryRequest(path, body) {
  const response = await fetch('/api/' + path, body ? {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Research request failed.');
  return result;
}

function drawChart(rows) {
  if (!rows?.length) return '';
  const maximum = Math.max(1, ...rows.map(({metric}) => metric.max));
  const formatter = new Intl.NumberFormat('en-AU');
  return '<div class="tablewrap"><table><thead><tr><th>Keyword</th><th>Month</th><th>Reported searches/month</th><th>Source</th></tr></thead><tbody>' +
    rows.map(row => {
      const {min,max,exact} = row.metric;
      const title = exact ? formatter.format(min) : formatter.format(min) + '–' + formatter.format(max);
      const label = row.keyword + ' · ' + title + ' · ' + row.geo + ' · ' + row.period;
      return `<tr><td>${esc(row.keyword)}</td><td>${esc(row.period||'')}</td><td>${esc(title)} <meter value="${max}" min="0" max="${maximum}" aria-label="${esc(label)}"></meter></td><td>${esc(row.source || 'Unspecified')}</td></tr>`;
    }).join('') + '</tbody></table></div><p>Bar length uses the upper bound for a reported range. Keywords may overlap.</p>';
}

function drawReferences(refs, evidence) {
  const ids = new Set((refs || []).map(String));
  const relevant = evidence.filter(row => ids.has(String(row.id)));
  if (!relevant.length) return '';
  return '<details><summary>Supporting observations</summary><ul>' + relevant.map(row => {
    const label = [row.id, row.keyword || row.subject, row.source, row.geo || row.geography, row.observed_on || row.period].filter(Boolean).join(' · ');
    const reference = /^https:\/\//.test(row.source_ref || '') ?
      ` <a href="${esc(row.source_ref)}" target="_blank" rel="noopener noreferrer">Source</a>` : '';
    return '<li>' + esc(label) + (row.observation ? ' · ' + esc(row.observation) : '') + reference + '</li>';
  }).join('') + '</ul></details>';
}

function drawBenchmark(table) {
  if (!table) return '';
  return '<div class="tablewrap"><table><thead><tr>' + table.columns.map(cell=>'<th>'+esc(cell)+'</th>').join('') +
    '</tr></thead><tbody>' + table.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('') +
    '</tbody></table></div>';
}

function renderLibraryReport({configuration, document: report, evidence = []}) {
  if (!configuration.publicMarket) throw new Error('Open this earlier report in Saved reports.');
  displayedReport = {configuration, document:report, evidence};
  const sections = new Map(report.sections.map(section => [section.key, section]));
  const label = report.summary.label;
  const licensedIllustration = (sections.get('benchmark') || sections.get('products'))?.illustration === 'biryani-commons';
  const image = {url:'/positioning-assets/biryani.jpg', alt:'Illustrative chicken biryani presentation',
    kind:'Illustrative photograph', credit:'Chinchu.c · Wikimedia Commons · CC BY-SA 4.0'};
  reportPayload = {scopeKey:key(), images: {...(licensedIllustration ? {0:image, 3:image}:{}),...report.visuals?.images}};
  apply();
  const scope = [label, configuration.geography, configuration.periodStart ? configuration.periodStart+' to '+configuration.period : configuration.period, configuration.automatedResearch && Array.from($('depth').options).find(option=>option.value.toLowerCase()===configuration.researchDepth)?.textContent].filter(Boolean).join(' · ');
  const localDemand = sections.get('demand')?.chart?.length;
  const coverage = report.summary.coverage;
  const researchSummary = configuration.businessPilot ? [
    report.summary.businessesDiscovered + ' discovered · ' + report.summary.businessesResearched + ' researched Auburn venues',
    report.summary.verified + ' verified public observations · ' + report.summary.reviewsSampled + ' featured comments sampled',
    report.summary.sourceBackedFindings + ' source-backed findings',
  ] : [
    report.summary.observations + ' observations matched this scope',
    report.summary.keywordCount + ' keywords with historical readings',
    coverage === null ? 'No keyword coverage target recorded' : coverage + '% of scoped keywords measured',
  ];
  for (const [index, keys] of evidenceSections.entries()) {
    const chapter = $('c' + index);
    const navigation = chapter.querySelector('.next');
    const calculator = index === 13 ? $('calcresult')?.closest('.panel') : null;
    const illustration = visual(esc(label),index);
    const sectionsHtml = keys.map(name => sections.get(name)).filter(Boolean).map(section => {
      const lines = section.lines || [];
      const heading = nameLabel(section);
      return panel(esc(heading), drawChart(section.chart) + drawBenchmark(section.table) +
        (lines.length ? '<ul>' + lines.map(line => '<li>' + esc(replaceStatus(line)) + '</li>').join('') + '</ul>' : '<p>No matching observations available.</p>') +
        drawReferences(section.refs || section.chart?.map(row=>row.id), evidence));
    }).join('');
    const preliminary = configuration.businessPilot ?
      (index === 0 ? '<p class="note">Public-source snapshot · local search demand and Google review evidence remain unavailable.</p>' : '') :
      '<p class="note">Preliminary research · ' +
      (localDemand ? 'Historical readings reflect the uploaded source and require independent verification before commercial use.' : 'Matching historical local search demand is unavailable.') + '</p>';
    chapter.innerHTML = `<div class="eyebrow">${String(index + 1).padStart(2,'0')} / ${esc(names[index])}</div>
      <p class="scope">${esc(scope)}</p>` +
      (index === 0 ? `<div class="hero">${illustration}<h1>${esc(configuration.title)}</h1><p>${esc(scope)}</p></div>` : `<h2>${esc(names[index])}</h2>${illustration}`) +
      preliminary +
      (index === 0 || index === 1 || index === 17 ? '<ul>' + researchSummary.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>' : '') +
      (index===17 && report.visuals ? panel('Visual coverage',drawBenchmark({
        columns:['Image category','Discovery query','Eligible references'],
        rows:report.visuals.coverage.map(item=>[item.kind,item.query,String(item.count)]),
      })+'<p>Illustrations are unassociated with the selected business. Actual business and competitor imagery has not been verified.</p>') : '') +
      (sectionsHtml || (unavailable[index] ? `<p>${esc(unavailable[index])}</p>` : ''));
    if (calculator) chapter.append(calculator);
    chapter.append(navigation);
  }
}

function nameLabel(section) {
  return section.key === 'trends' ? 'Reported trends and comparisons' : section.title;
}

function replaceStatus(line) {
  return line.replace(/verified historical/gi,'matching historical')
    .replace(/verified terms/gi,'reported terms')
    .replace(/verified search origins/gi,'reported search origins')
    .replace(/verified geographic demand/gi,'matching geographic demand');
}

function invalidate() {
  requestGeneration++;
  activeConfiguration = null;
  displayedReport = null;
  $('saveReport').disabled = true;
}

$('applyLibrary').addEventListener('click', async () => {
  const business=$('mode').value==='Existing business'?$('biz').value.trim():'';
  const website=business?$('bizweb').value.trim():'';
  if ($('mode').value==='Existing business'&&!business) return libraryStatus('Enter the full business name.');
  if (website&&!$('bizweb').checkValidity()) return libraryStatus('Enter a complete public website URL.');
  const labels=topicFields.map(id=>$(id).value.trim());
  while(labels.length&&!labels.at(-1))labels.pop();
  const selectedPeriod=getPeriod();
  if(!labels.length||labels.some(label=>!label)) {
    return libraryStatus('Enter an industry and observation month. Fill each parent field before adding a more specific topic.');
  }
  if(!selectedPeriod.period || ($('periodMode').value==='custom'&&!selectedPeriod.periodStart)){
    return libraryStatus('Select the required month or both start and end months.');
  }
  if(butcherCategory()&&labels.slice(2).some(porkLabel))return libraryStatus('Pork is excluded from butcher research.');
  const path=labels.map(topicKey);
  invalidate();
  const generation = requestGeneration;
  const configuration = {publicMarket:true, automatedResearch:true,researchBusiness:business,researchWebsite:website,path, topicLabels:labels, researchDepth:$('depth').value.toLowerCase(), geography:$('geo').value,
    ...selectedPeriod, format:'comprehensive', title:(business||labels.at(-1)) + ' Market Intelligence'};
  apply();
  libraryStatus('Checking saved evidence and researching public sources for ' + configuration.geography + '…');
  try {
    let collection=await libraryRequest('reports/collect', configuration);
    for(let retry=0; collection.status==='running' && retry<3 && generation===requestGeneration;retry++){
      await new Promise(resolve=>setTimeout(resolve,6000));
      if(generation!==requestGeneration)return;
      collection=await libraryRequest('reports/collect', configuration);
    }
    if(collection.topicCreated && !taxonomy.some(node=>JSON.stringify(node.path)===JSON.stringify(path))){
      for(const [i,label] of labels.entries()){
        const branch=path.slice(0,i+1);
        if(!taxonomy.some(node=>JSON.stringify(node.path)===JSON.stringify(branch)))taxonomy.push({path:branch,label});
      }
      suggestTopics();
    }
    const result = await libraryRequest('reports/preview', configuration);
    if (generation !== requestGeneration) return;
    renderLibraryReport(result);
    activeConfiguration = configuration;
    $('saveReport').disabled = false;
    libraryStatus(collection.status==='completed'?(collection.observations?'Research complete · '+collection.observations+' source records collected. Review evidence coverage.':
      'Research attempted. No qualifying observations returned. See Research & evidence for source outcomes.'):
      collection.status==='reused'?'Existing research reused · '+collection.observations+' source records. Review evidence coverage.':
      collection.message || (collection.status==='limit'?'Daily public-source quota reached. Showing available evidence.':'Showing available evidence. Public-source research is still in progress.'));
  } catch (error) {
    if (generation === requestGeneration) libraryStatus(error.message);
  }
});

for(const field of topicFields) $(field).addEventListener('input',suggestTopics);
controls.addEventListener('change', () => {
  syncGeography();
  syncPeriod();
  $('bizwebLabel').hidden=$('mode').value!=='Existing business';
  invalidate();
  suggestTopics();
  reportPayload = null;
  apply();
  libraryStatus('Criteria changed. Apply the selection to retrieve research.');
});
$('clearLibrary').addEventListener('click', () => {
  $('geoArea').value=$('geoSuburb').value='';
  syncGeography();
  $('depth').value='Detailed';
  $('periodMode').value='month';
  $('period').value=$('periodStart').value='';
  $('mode').selectedIndex=0;
  $('biz').value=$('bizweb').value='';
  for(const field of topicFields)$(field).value='';
  controls.dispatchEvent(new Event('change'));
});
$('saveReport').addEventListener('click', async () => {
  if (!activeConfiguration) return;
  const generation = requestGeneration;
  $('saveReport').disabled = true;
  libraryStatus('Saving the report and its evidence snapshot…');
  try {
    const result = await libraryRequest('reports', activeConfiguration);
    if (generation === requestGeneration) location.assign('?report=' + result.id + '&version=' + result.version);
  } catch (error) {
    if (generation === requestGeneration) {
      $('saveReport').disabled = false;
      libraryStatus(error.message);
    }
  }
});

document.addEventListener('click', event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const chapter = /^(?:\$\('chapters'\)\.close\(\);)?go\((\d+)\)$/.exec(action);
  if (chapter) {
    $('chapters').close();
    go(Number(chapter[1]));
    return;
  }
  const dialog = /^\$\('(assets|chapters)'\)\.(showModal|close)\(\)$/.exec(action);
  if (dialog) return $(dialog[1])[dialog[2]]();
  if (action === 'window.print()') window.print();
  if (action === "document.body.classList.toggle('hideads')") document.body.classList.toggle('hideads');
});
document.addEventListener('change', event => {
  if (event.target.dataset.change === 'dimension') changeDimension();
  if (event.target.dataset.change === 'progress') progress();
  if (event.target.dataset.change === 'geography') validateGeo();
});
document.addEventListener('report-photo-change', () => {
  if (displayedReport) renderLibraryReport(displayedReport);
  else apply();
});
document.addEventListener('input', event => {
  if (event.target.dataset.input === 'calc') calc();
});

async function initializeLibrary() {
  if (pageQuery.has('report')) {
    controls.hidden = true;
    try {
      const id = pageQuery.get('report');
      const query = pageQuery.has('version') ? '?version=' + encodeURIComponent(pageQuery.get('version')) : '';
      const result = await libraryRequest('reports/' + encodeURIComponent(id) + query);
      $('product').value=result.document.summary.label;
      $('geo').value = result.configuration.geography;
      $('period').value = result.configuration.period;
      renderLibraryReport(result);
      $('upload').disabled = true;
      libraryStatus('Saved report · version ' + result.version);
    } catch (error) {
      $('report').replaceChildren();
      libraryStatus(error.message);
    }
    return;
  }
  try {
    const catalog = await libraryRequest('reports/catalog');
    if (catalog.client) return libraryStatus('Open your assigned report from Saved reports.');
    taxonomy=catalog.taxonomy;
    suggestTopics();
    libraryStatus('Select an existing topic or type a new one. Applying criteria saves new topics within your permissions.');
  } catch (error) {
    libraryStatus(error.message);
  }
}
$('bizwebLabel').hidden=$('mode').value!=='Existing business';
initializeLibrary();
