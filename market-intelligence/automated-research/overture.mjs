import {PMTiles} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';

const release='2026-11-18.0';
const url='https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/'+release+'/places.pmtiles';
const parse=value=>{
  if(typeof value!=='string')return value;
  try {return JSON.parse(value);}catch{return value;}
};
const clean=value=>typeof value==='string'?value.trim().slice(0,220):'';
const bounds={south:-33.8698,west:151.0071,north:-33.8302,east:151.0549};

export function parsePlace(feature) {
  const p=feature.properties;
  const names=parse(p.names);
  const name=clean(names?.primary||p.name||p.names_primary||p['names.primary']);
  const values=[p.category,p.primary_category,p.subtype,p['categories.primary'],parse(p.categories)?.primary,
    p['taxonomy.primary'],parse(p.taxonomy)?.primary];
  const category=values.map(clean).find(value=>/butcher|meat[_ -]shop|meat[_ -]market/i.test(value));
  if(!name||!category)return null;
  const address=parse(p.addresses)?.[0]||parse(p.address)||{};
  const street=clean(address.freeform||address.street_address||p.address_freeform||p['addresses[0].freeform']);
  const locality=clean(address.locality||address.city||p.locality||p['addresses[0].locality']);
  const postcode=clean(address.postcode||address.postal_code||p.postcode||p['addresses[0].postcode']);
  const addressConfirmed=postcode==='2144'&&/^(?:auburn|sydney)?$/i.test(locality)&&/^\d[\dA-Za-z/–-]*(?:\s+|, )\S/.test(street);
  // Australia Post lists Auburn NSW as the sole delivery locality for 2144.
  const streetWithoutLocality=street.replace(/(?:,?\s+Auburn)(?:\s+NSW)?(?:\s+2144)?$/i,'');
  const full=addressConfirmed?streetWithoutLocality+', Auburn NSW 2144':[street,locality,postcode].filter(Boolean).join(' ');
  const id=clean(p.id||p.gers_id);
  if(!id)return null;
  return {kind:'candidate',subject:name,source:'Overture Maps Places '+release,source_ref:url,
    source_id:id,category,street,locality,postcode,
    ...(addressConfirmed?{geography_ref:'https://auspost.com.au/postcode/2144',validatedAddress:full}:{}),
    verification:addressConfirmed?'source_address_and_category':'directory_candidate',
    observation:[category,full,addressConfirmed?'source-backed Auburn address':'address not verified'].filter(Boolean).join(' · '),
    limitation:'Overture Maps · CDLA-Permissive-2.0 / Apache-2.0 Overture Places data · upstream provenance via GERS · inspection release '+release+
      '. Existence, trading and halal status require separate checks.'};
}

export async function overtureAuburn(trace) {
  const archive=new PMTiles(url);
  const signal=AbortSignal.timeout(10000);
  const header=await archive.getHeader();
  const z=Math.min(header.maxZoom,14), n=2**z;
  const tx=lon=>Math.floor((lon+180)/360*n);
  const ty=lat=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n);
  const tiles=[];
  for(let x=tx(bounds.west);x<=tx(bounds.east);x++)for(let y=ty(bounds.north);y<=ty(bounds.south);y++)tiles.push([x,y]);
  trace.tiles=tiles.map(([x,y])=>[z,x,y]);
  const distinct=new Map();
  let scanned=0;
  const keys=new Set();
  for(const [x,y] of tiles){
    const response=await archive.getZxy(z,x,y,signal);
    if(!response)continue;
    const vector=new VectorTile(new PbfReader(new Uint8Array(response.data)));
    for(const layer of Object.values(vector.layers)){
      for(let i=0;i<layer.length;i++){
        const feature=layer.feature(i);
        if(feature.type!==1)continue;
        const point=feature.toGeoJSON(x,y,z).geometry.coordinates;
        const [lon,lat]=point;
        if(lat<bounds.south||lat>bounds.north||lon<bounds.west||lon>bounds.east)continue;
        scanned++;
        for(const key of Object.keys(feature.properties))keys.add(key);
        const place=parsePlace(feature);
        if(place)distinct.set(place.source_id,place);
      }
    }
  }
  trace.scanned=scanned;
  trace.fields=[...keys].slice(0,50);
  trace.rawCount=distinct.size;
  return [...distinct.values()];
}
export const overtureSource=url;
