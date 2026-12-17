import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const source = await readFile(new URL('../src/lib/matmoveGeocoding.ts', import.meta.url), 'utf8');
let moduleInstance = 0;
async function loadGeocodingModule(apiKey = 'test-geoapify-key', photonUrl = 'https://photon.test.invalid') {
  const built = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  let code = built.code
    .replace('import.meta.env?.VITE_GEOAPIFY_API_KEY', JSON.stringify(apiKey))
    .replace('import.meta.env?.VITE_MATMOVE_GEOCODING_URL', JSON.stringify(photonUrl));
  code += '\n// isolated geocoding module ' + (++moduleInstance);
  assert.ok(!code.includes('import.meta.env?.VITE_GEOAPIFY_API_KEY'));
  assert.ok(!code.includes('import.meta.env?.VITE_MATMOVE_GEOCODING_URL'));
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
function geoapifyPlace(options = {}) {
  const p = { label:'Lumley Beach, Freetown, Western Area, Sierra Leone', longitude:-13.27, latitude:8.49, id:'5123456789', ...options };
  return { type:'Feature', geometry:{type:'Point',coordinates:[p.longitude,p.latitude]},
    properties:{formatted:p.label,place_id:p.id,name:'Lumley Beach',city:'Freetown',state:'Western Area',country:'Sierra Leone',country_code:'sl'} };
}
function photonPlace(options = {}) {
  const p = { name:'Lumley Beach', street:'Lumley Beach Road', city:'Freetown', state:'Western Area',
    country:'Sierra Leone', countrycode:'sl', longitude:-13.27, latitude:8.49, osm_type:'W', osm_id:123, ...options };
  return { type:'Feature', geometry:{type:'Point',coordinates:[p.longitude,p.latitude]}, properties:p };
}
test('Geoapify is preferred only when an API key is configured', async () => {
  const {searchMatMovePlaces,matMoveGeocodingProviderName}=await loadGeocodingModule();
  const originalFetch=globalThis.fetch;let url,options;
  globalThis.fetch=async(u,o)=>{url=new URL(String(u));options=o;return new Response(JSON.stringify({features:[geoapifyPlace()]}),{status:200,headers:{'Content-Type':'application/json'}});};
  try{
    const found=await searchMatMovePlaces(' Lumley Beach ',{bias:{lat:8.48,lng:-13.23}});
    assert.equal(matMoveGeocodingProviderName,'Geoapify');
    assert.equal(url.origin,'https://api.geoapify.com');assert.equal(url.pathname,'/v1/geocode/autocomplete');
    assert.equal(url.searchParams.get('text'),'Lumley Beach');assert.equal(url.searchParams.get('limit'),'6');
    assert.equal(url.searchParams.get('bias'),'proximity:-13.23,8.48');assert.equal(url.searchParams.get('filter'),'countrycode:sl');assert.equal(url.searchParams.get('apiKey'),'test-geoapify-key');
    assert.equal(options.method,'GET');assert.deepEqual(options.headers,{Accept:'application/json'});
    assert.equal(found.length,1);assert.equal(found[0].id,'5123456789');
  }finally{globalThis.fetch=originalFetch;}
});
test('Photon is used without a Geoapify key and returns validated OSM places', async () => {
  const {searchMatMovePlaces,matMoveGeocodingProviderName}=await loadGeocodingModule('','https://photon.test.invalid');
  const originalFetch=globalThis.fetch;let url,options;
  globalThis.fetch=async(u,o)=>{url=new URL(String(u));options=o;return new Response(JSON.stringify({features:[
    photonPlace(),photonPlace({name:'Aberdeen Ferry Terminal',street:'Cape Road',longitude:-13.255,latitude:8.5,osm_type:'N',osm_id:456})
  ]}),{status:200,headers:{'Content-Type':'application/json'}});};
  try{
    const found=await searchMatMovePlaces('Lumley Beach',{bias:{lat:8.48,lng:-13.23}});
    assert.equal(matMoveGeocodingProviderName,'Photon');assert.equal(url.origin,'https://photon.test.invalid');
    assert.equal(url.pathname,'/api/');assert.equal(url.searchParams.get('q'),'Lumley Beach');
    assert.equal(url.searchParams.get('lat'),'8.48');assert.equal(url.searchParams.get('lon'),'-13.23');
    assert.equal(options.method,'GET');assert.deepEqual(options.headers,{Accept:'application/json'});
    assert.equal(options.referrerPolicy,'strict-origin-when-cross-origin');
    assert.equal(found.length,2);assert.deepEqual(found[0].coordinates,[-13.27,8.49]);
    assert.equal(found[0].label,'Lumley Beach Road, Freetown, Western Area, Sierra Leone');
  }finally{globalThis.fetch=originalFetch;}
});
test('place search rejects invalid geometry, caches queries and enforces the request interval', async () => {
  const {searchMatMovePlaces}=await loadGeocodingModule('','https://photon.test.invalid');
  const originalFetch=globalThis.fetch;let calls=0;const times=[];
  globalThis.fetch=async()=>{calls++;times.push(Date.now());return new Response(JSON.stringify({features:[
    photonPlace(),photonPlace({countrycode:'gn'}),photonPlace({longitude:190}),{type:'Feature',geometry:{type:'LineString',coordinates:[[0,0],[1,1]]},properties:{name:'bad'}}
  ]}),{status:200,headers:{'Content-Type':'application/json'}});};
  try{
    const first=await searchMatMovePlaces('Lumley Beach');
    const cached=await searchMatMovePlaces(' lumley beach ');
    assert.equal(first.length,1);assert.equal(cached,first);assert.equal(calls,1);
    await Promise.all([searchMatMovePlaces('Aberdeen Ferry'),searchMatMovePlaces('Freetown Central')]);
    assert.equal(calls,3);assert.ok(Math.abs(times[2]-times[1])>=1000);
  }finally{globalThis.fetch=originalFetch;}
});
test('place search input, rate-limit and missing-provider states fail safely', async () => {
  const {searchMatMovePlaces}=await loadGeocodingModule('','');
  const originalFetch=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response('busy',{status:429});};
  try{
    await assert.rejects(searchMatMovePlaces(' '),/at least three characters/);assert.equal(calls,0);
    await assert.rejects(searchMatMovePlaces('Freetown'),/not configured yet/);assert.equal(calls,0);
  }finally{globalThis.fetch=originalFetch;}
  const {searchMatMovePlaces:limited}=await loadGeocodingModule('','https://photon.test.invalid');
  globalThis.fetch=async()=>new Response('busy',{status:429});
  try{await assert.rejects(limited('Freetown'),/Place search is busy/);}
  finally{globalThis.fetch=originalFetch;}
});
test('ride picker stays provider-aware and compact map attribution supplies the OSM credit', async () => {
  const picker=await readFile(new URL('../src/components/RideLocationPicker.tsx',import.meta.url),'utf8');
  assert.match(picker,/searchMatMovePlaces/);assert.match(picker,/matMoveGeocodingProviderName/);
  assert.match(picker,/matMoveGeocodingProviderUrl/);assert.match(picker,/placeSearchDebounce/);assert.match(picker,/text\.trim\(\)\.length>=3/);assert.match(picker,/role="listbox"/);
  const map=await readFile(new URL('../src/components/MatMoveMap.tsx',import.meta.url),'utf8');
  assert.match(map,/AttributionControl\(\{ compact: true \}\)/);
  assert.match(map,/scrollZoom: false/);
  assert.match(picker,/GoogleMapCanvas/);
  assert.match(picker,/new google\\.maps\\.marker\\.AdvancedMarkerElement/);
  assert.match(picker,/new google\\.maps\\.Polyline/);
  assert.match(picker,/country_code','SL'/);
  assert.doesNotMatch(picker,/maplibre|MapLibre|MatMoveMap/);
});
