import React from 'react';

const DEMO_MAPS = {
  Sydney: [-33.8688,151.2093], Parramatta: [-33.8152,151.0011],
  'North Sydney': [-33.8390,151.2070], Chatswood: [-33.7960,151.1830],
  Newtown: [-33.8980,151.1790], Penrith: [-33.7510,150.6940],
  Liverpool: [-33.9190,150.9250], Burwood: [-33.8770,151.1030],
  Auckland: [-36.8510,174.7650]
};

export default function LocationPanel({location, mapsKey, uploadedPhoto, uploadPhoto, busy}) {
  const publicLocation = ['STOREFRONT', 'HYBRID'].includes(location.classification);
  const serviceArea = location.classification === 'SERVICE_AREA';
  const {address, latitude, longitude} = location.confirmed || {};
  const exact = publicLocation && Number.isFinite(latitude) && Number.isFinite(longitude);
  const pin = location.demo ? DEMO_MAPS[location.city] : exact ? [latitude, longitude] : null;
  const publicAddress = publicLocation && address?.trim();
  const city = [location.city, location.country].filter(Boolean).join(', ');
  const query = location.demo || serviceArea ? city : exact ? pin.join(',') : publicAddress;
  const embed = query && mapsKey && new URLSearchParams({key:mapsKey,q:query});
  const mapsUrl = query && ('https://www.google.com/maps/search/?' + new URLSearchParams({api:'1',query}));
  let osmUrl;
  if (pin) {
    const [lat,lng] = pin;
    const params = new URLSearchParams({bbox:[lng-.025,lat-.016,lng+.025,lat+.016].join(','),layer:'mapnik'});
    if (exact) params.set('marker',pin.join(','));
    osmUrl = 'https://www.openstreetmap.org/export/embed.html?' + params;
  }

  const photo = location.demo && (location.photo === 'appliance-showroom' ? 'storefront' : location.photo);
  const frontage = photo === 'storefront';
  const photoTitle = serviceArea ? 'Business photo' : 'Business front';
  return <section className="location-panel" aria-label="Business photo and location">
    <div className="location-card">
      <h2>{photoTitle}</h2>
      {uploadedPhoto ? <figure><img src={uploadedPhoto} alt={photoTitle + ' supplied for ' + location.name}/><figcaption>Supplied business photo</figcaption></figure> : photo ? <figure><img src={'/demo-assets/'+photo+'.webp'} alt={frontage ? 'Illustrative appliance storefront' : 'Illustrative ' + location.industry + ' business photo'} loading="lazy"/>
      <figcaption>{frontage ? 'Synthetic storefront example' : 'Synthetic business photo example'}</figcaption></figure> :
      <div className="location-empty">No {serviceArea ? 'business photo' : 'front photo'} has been supplied.</div>}
      {!location.demo && <label className="location-upload">{uploadedPhoto ? 'Replace photo' : 'Upload photo'}
        <input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.target.files[0];
          if (file) uploadPhoto(file);
          event.target.value = '';
        }}/>
      </label>}
    </div>
    <div className="location-card">
      <h2>{serviceArea ? 'Service area' : 'Map location'}</h2>
      {embed ? <iframe title={location.demo ? 'Google Maps demo area' : 'Google Maps location'} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" src={'https://www.google.com/maps/embed/v1/place?'+embed}/> :
      osmUrl ? <iframe title={location.demo ? 'Demo area map' : 'Public location map'} loading="lazy" referrerPolicy="no-referrer" src={osmUrl}/> :
      <div className="location-empty">{publicAddress || (serviceArea ? city : 'A public customer location has yet to be confirmed.')}</div>}
      <div className="location-map-caption">
        {location.demo ? <p>Demo area · {city}. The business is fictional.</p> : serviceArea ? <p>Service-area overview · {city}</p> : publicAddress && <p>{publicAddress}</p>}
        {mapsUrl && <a href={mapsUrl} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>}
      </div>
    </div>
  </section>;
}
