import {readFile} from 'node:fs/promises';

export const auburnPilotId='67ad6234-7c53-4cda-bcfd-a7be491a2144';
export const auburnTopic=['Indian Non-Veg Restaurants','Rice dishes','Biryani'];
export const auburnTitle='Student Biryani Auburn · Public Business Intelligence';
const historical='https://www.broadsheet.com.au/sydney/food-and-drink/article/local-knowledge-student-biryani';
const illustration='https://commons.wikimedia.org/wiki/File:Chicken_Biryani_in_plate.jpg';
const aud=new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'});

export async function loadAuburnPilot() {
  return JSON.parse(await readFile(new URL('./auburn-pilot.json',import.meta.url),'utf8'));
}

export function auburnBusinessReport(data, config) {
  const {businesses,observedOn,geography,postcode,channel}=data;
  const evidence=[];
  function observe(id, subject, source, source_ref, observation, classification='Public source observation') {
    evidence.push({id, subject, source, source_ref, observation, classification, observed_on:observedOn,
      geo:geography, period:config.period, industry:config.path[0],category:config.path[1],product:config.path[2]});
    return id;
  }
  for (const [index,business] of businesses.entries()) {
    const n=index+1;
    const address=business.address+', Auburn NSW '+postcode;
    observe('I'+n,business.name,'Ordering listing and independent address cross-check',business.identity,
      address+' · ordering source '+business.menu);
    observe('P'+n,business.name,channel,business.menu,aud.format(business.chicken)+' · '+business.chickenFormat);
    observe('F'+n,business.name,channel,business.menu,aud.format(business.family)+' · '+business.familyFormat);
    observe('R'+n,business.name,channel,business.menu,business.rating.toFixed(1)+'/5 · '+business.count+' displayed venue ratings');
  }
  observe('H1',businesses[0].name,'Broadsheet',historical,
    '2017 profile at 42 Auburn Road described Karachi-style preparation and groups ordering biryani in a bucket. Historical corroboration only.');
  observe('C1',businesses[0].name,channel,businesses[0].menu,
    'Three featured comments reviewed from May–June 2023. One explicitly mentioned biryani. Others discussed broader order or delivery experience.',
    'Non-representative qualitative sample');
  observe('A1','Illustrative chicken biryani photograph','Wikimedia Commons',illustration,
    'Chinchu.c · CC BY-SA 4.0 · no connection to any of the measured restaurants','Licensed illustrative reference');

  const refs=(prefix)=>businesses.map((_,index)=>prefix+(index+1));
  const prices=businesses.map(row=>row.chicken);
  const range=aud.format(Math.min(...prices))+' to '+aud.format(Math.max(...prices));
  const benchmark=businesses.map((business,index)=>[
    index===0?'Selected business':'Reference competitor',
    business.name,
    business.address,
    aud.format(business.chicken),
    business.chickenFormat,
  ]);
  const findings=[
    {text:'Student Biryani’s Auburn branch is corroborated at 42 Auburn Road.',refs:['I1','H1']},
    {text:'All three sampled Auburn venues list a chicken biryani option on Uber Eats. The observed menu-price range is '+range+'.',refs:refs('P')},
    {text:'Student Biryani and Karachi Biryani & Karahi both list chicken biryani at A$17.00.',refs:['P1','P2']},
    {text:'Student Biryani and NAYAAB advertise chicken family packs for five with different inclusions.',refs:['F1','F3']},
    {text:'The three ordering listings show venue-level ratings with rounded count bands.',refs:refs('R')},
    {text:'One of the three featured Student Biryani comments explicitly mentioned biryani.',refs:['C1']},
  ];
  const opportunity=[
    {text:'Test a clear comparison between the single meal and the five-person pack. Show serves and inclusions together.',refs:['P1','F1','F3'],status:'Recommendation'},
    {text:'Validate the venue’s current cooking and heritage claims with the owner before placing them in public copy.',refs:['H1'],status:'Research task'},
  ];
  const section=(key,title,lines,refs=[],extra={})=>({key,title,lines,refs,...extra});
  const sections=[
    section('cover','Business and evidence scope',[
      'Student Biryani Auburn · 42 Auburn Road, Auburn NSW 2144.',
      'Public ordering listings and address sources reviewed on 7 December 2026 Sydney time. Indexed listings can predate that date.',
    ],['I1']),
    section('summary','What the evidence shows',findings.map(item=>item.text),findings.flatMap(item=>item.refs)),
    section('demand','Local search demand',[
      'No verified geographically targeted Keyword Planner or Trends export was supplied for this business study.',
      'The ordering sample establishes advertised local supply. Search volume, growth and seasonality remain unmeasured.',
    ],refs('P')),
    section('products','Advertised biryani formats',businesses.map(business=>
      business.name+' · '+business.chickenFormat+' '+aud.format(business.chicken)+' · '+business.familyFormat+' '+aud.format(business.family)
    ),[...refs('P'),...refs('F'),'A1'],{illustration:'biryani-commons'}),
    section('business','Selected branch and public ordering listing',[
      '42 Auburn Road, Auburn NSW 2144, corroborated by Uber Eats, EatClub and Broadsheet.',
      'Google Place ID is unconfirmed. The hosted Google Place ID finder did not expose a search field during this run.',
      'The Auburn-branded independent ordering-site address returned conflicting Wollongong metadata. The verified Auburn Uber Eats listing is the ordering reference.',
    ],['I1','P1','H1']),
    section('supply','Observed Auburn sample',[
      'One selected business plus two reference competitors within Auburn NSW 2144.',
      'Single chicken biryani options span '+range+' across the sampled menus. Portion weight and inclusions differ. Prices exclude checkout charges and promotions.',
    ],refs('P')),
    section('competitors','Like-channel comparison',[
      'Comparator eligibility required a corroboratable Auburn address and a named chicken biryani item on the same ordering platform.',
      'This is a purposive sample. Coverage of all Auburn sellers, verified sales leadership and market share remain unknown.',
    ],[...refs('I'),...refs('P')],{
      table:{columns:['Role','Business','Auburn street address','Advertised price','Menu format'],rows:benchmark},
    }),
    section('geography','Auburn NSW 2144',[
      'All three sampled storefronts are listed on Auburn Road. The comparison is confined to those addresses.',
      'Deliverability depends on the receiving address and service window. Usage outside the suburb was not evaluated.',
    ],refs('I')),
    section('preferences','Customer evidence',[
      'The featured Student Biryani review excerpt sample contained three comments from May–June 2023. One referenced biryani and the others concerned the broader order or delivery.',
      'Platform selection, age and sample size prevent a reliable sentiment rate or competitor comparison.',
    ],['C1']),
    section('ratings','Uber Eats reputation snapshot',businesses.map(business=>
      business.name+' · '+business.rating.toFixed(1)+'/5 · '+business.count+' venue ratings displayed'
    ).concat('Rounded count bands are retained as displayed. Google rating counts and Google review samples were not collected.'),[...refs('R'),'C1']),
    section('experts','Experts and influencers',[
      'No local chef or influencer sample passed verification for this report. The Broadsheet article is retained as historical editorial context.',
    ],['H1']),
    section('heritage','Historical editorial context',[
      'Broadsheet profiled the Auburn branch in 2017, describing Karachi-style preparation and group bucket orders. The venue should confirm current preparation and heritage claims before publication.',
    ],['H1']),
    section('discoverability','Observable ordering presence',[
      'Uber Eats provides a branch-specific ordering surface. EatClub provides an Auburn venue reference.',
      'The study did not measure organic rank, Google Business Profile performance, AEO or GEO visibility.',
    ],['I1','P1']),
    section('opportunities','Evidence-backed tests',opportunity.map(item=>item.text),opportunity.flatMap(item=>item.refs)),
    section('positioning','Proposed message to test',[
      'Lead with biryani for Auburn solo diners and groups. Make the serving format, accompaniments and ordering route clear at the point of choice.',
      'The advertised five-person meal shows a concrete group format. Both the selected venue and a competitor offer it. The useful distinction to test is clear communication of the package and its inclusions.',
    ],['P1','F1','F3']),
    section('marketing','Content direction',[
      'Use owner-approved images to show what comes with the solo biryani and the advertised five-person meal. Put the serves, inclusions and ordering link in the caption.',
      'Create a short ordering FAQ. Confirm pack availability, substitutions and current pricing with the business before publishing.',
    ],['P1','F1']),
    section('roadmap','Measurement sequence',[
      'First week · Confirm the exact Google Place ID, current menu, pack contents, ordering URL and permission to use business photography.',
      'First month · Recheck the same three platform listings and test the revised offer copy with the business.',
      'After a local search export is verified · Add Keyword Planner and Trends evidence for its actual geography and observation period.',
    ],['I1','P1','F1']),
    section('appendix','Evidence and limitations',[
      'Desk research from public ordering, venue and editorial pages. Menu figures are channel-specific snapshots, and review text and names are excluded.',
      'Verified observations here means address cross-checks, public listing fields and corroborated source facts. It does not establish audited sales, search demand, quality or market leadership.',
      'The illustrative food photograph is credited to Chinchu.c under CC BY-SA 4.0.',
    ],evidence.map(row=>row.id)),
  ];
  return {evidence,findings,opportunity,sections,
    summary:{label:'Student Biryani Auburn · Biryani',observations:evidence.length,verified:13,keywordCount:0,coverage:null,
      stale:0,incompleteForecasts:0,counts:[0,0,0,0],covered:0,expected:0,exact:0,ranges:0,unverified:0,forecast:0,origins:[],destinations:[],periods:[],
      businessesDiscovered:businesses.length,businessesResearched:businesses.length,reviewsSampled:3,sourceBackedFindings:findings.length},
    readiness:{available:sections.filter(item=>item.refs.length).map(item=>item.key),
      requiringEvidence:['demand','experts','discoverability'],commercialReady:false},
    gaps:['Google Place ID','Current business-specific photos','Verified local search demand','Google reviews'],
    quality:{missing:0,stale:0,unverified:0},
    scope:{geography,period:config.period,places:{},sources:[]},
  };
}
