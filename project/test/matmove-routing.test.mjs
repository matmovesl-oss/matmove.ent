import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const source=await readFile(new URL('../src/lib/matmoveRouting.ts',import.meta.url),'utf8');
let moduleInstance=0;
async function loadRoutingModule(apiKey='test-geoapify-key',valhallaUrl='https://valhalla.test.invalid'){
 const built=await transform(source,{loader:'ts',format:'esm',target:'es2022'});
 let code=built.code.replace('import.meta.env?.VITE_GEOAPIFY_API_KEY',JSON.stringify(apiKey))
   .replace('import.meta.env?.VITE_MATMOVE_ROUTING_URL',JSON.stringify(valhallaUrl));
 code+='\n// isolated routing module '+(++moduleInstance);
 assert.ok(!code.includes('import.meta.env?.VITE_GEOAPIFY_API_KEY'));
 assert.ok(!code.includes('import.meta.env?.VITE_MATMOVE_ROUTING_URL'));
 return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
}
function geoFeature(options={}){
 const p={geometry:{type:'LineString',coordinates:[[-13.23,8.48],[-13.22,8.49]]},distance:2400,distance_units:'meters',time:420,
   instructions:['Head east on Main Street.','Turn right.'],...options};
 return {type:'Feature',geometry:p.geometry,properties:{distance:p.distance,distance_units:p.distance_units,time:p.time,
   legs:[{steps:p.instructions.map(text=>({instruction:{text}}))}]}};
}
function encodeSigned(value){let v=value<0?~(value<<1):value<<1,out='';while(v>=0x20){out+=String.fromCharCode((0x20|(v&0x1f))+63);v>>=5;}return out+String.fromCharCode(v+63);}
function encodePolyline6(points){let lat=0,lng=0,out='';for(const [x,y] of points){const nextLat=Math.round(y*1e6),nextLng=Math.round(x*1e6);out+=encodeSigned(nextLat-lat)+encodeSigned(nextLng-lng);lat=nextLat;lng=nextLng;}return out;}
function valhallaPayload(shape,options={}){return {trip:{status:options.status??0,status_message:options.message??'Found route',summary:{length:2.4,time:420},
  legs:[{shape,maneuvers:[{instruction:'Head east on Main Street.'},{instruction:'Turn right.'}]}]}};}
test('Geoapify is preferred when an API key is configured',async()=>{
 const {requestMatMoveRoute,matMoveRoutingProviderName}=await loadRoutingModule();const originalFetch=globalThis.fetch;let url,options;
 globalThis.fetch=async(u,o)=>{url=new URL(String(u));options=o;return new Response(JSON.stringify({features:[geoFeature()]}),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  const route=await requestMatMoveRoute({lat:8.48,lng:-13.23},{lat:8.5,lng:-13.21});
  assert.equal(matMoveRoutingProviderName,'Geoapify');assert.equal(url.origin,'https://api.geoapify.com');
  assert.equal(url.pathname,'/v1/routing');assert.equal(url.searchParams.get('mode'),'drive');
  assert.equal(url.searchParams.get('apiKey'),'test-geoapify-key');assert.equal(route.distanceKm,2.4);
  assert.equal(route.durationSeconds,420);assert.equal(options.method,'GET');
 }finally{globalThis.fetch=originalFetch;}
});
test('Geoapify uses its dedicated light-truck profile for MatMove vans',async()=>{
 const {requestMatMoveRoute,matMoveRouteModeForVehicleType}=await loadRoutingModule();
 const originalFetch=globalThis.fetch;let url;
 globalThis.fetch=async(u)=>{url=new URL(String(u));return new Response(JSON.stringify({features:[geoFeature()]}),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  const mode=matMoveRouteModeForVehicleType('van');
  await requestMatMoveRoute({lat:8.48,lng:-13.23},{lat:8.5,lng:-13.21},{mode});
  assert.equal(mode,'light_truck');
  assert.equal(url.searchParams.get('mode'),'light_truck');
 }finally{globalThis.fetch=originalFetch;}
});
test('Valhalla is the no-key fallback and decodes road geometry and directions',async()=>{
 const {requestMatMoveRoute,matMoveRoutingProviderName}=await loadRoutingModule('','https://valhalla.test.invalid');
 const originalFetch=globalThis.fetch;let url,options;
 const shape=encodePolyline6([[-13.23,8.48],[-13.22,8.49],[-13.21,8.5]]);
 globalThis.fetch=async(u,o)=>{url=new URL(String(u));options=o;return new Response(JSON.stringify(valhallaPayload(shape)),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  const route=await requestMatMoveRoute({lat:8.48,lng:-13.23},{lat:8.5,lng:-13.21});
  assert.equal(matMoveRoutingProviderName,'Valhalla');assert.equal(url.origin,'https://valhalla.test.invalid');
  assert.equal(url.pathname,'/route');assert.equal(options.method,'POST');
  assert.equal(options.headers['X-Client-Id'],'matmove.space');
  const body=JSON.parse(options.body);assert.equal(body.costing,'auto');assert.equal(body.units,'kilometers');
  assert.deepEqual(body.locations,[{lat:8.48,lon:-13.23,type:'break'},{lat:8.5,lon:-13.21,type:'break'}]);
  assert.deepEqual(route.coordinates,[[-13.23,8.48],[-13.22,8.49],[-13.21,8.5]]);
  assert.deepEqual(route.instructions,['Head east on Main Street.','Turn right.']);
 }finally{globalThis.fetch=originalFetch;}
});
test('Valhalla costing profiles map MatMove vehicle modes correctly',async()=>{
 const {requestMatMoveRoute}=await loadRoutingModule('','https://valhalla.test.invalid');
 const originalFetch=globalThis.fetch;const modes=[];
 const shape=encodePolyline6([[-13.23,8.48],[-13.22,8.49]]);
 globalThis.fetch=async(_u,o)=>{modes.push(JSON.parse(o.body).costing);return new Response(JSON.stringify(valhallaPayload(shape)),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  const points=[
   ['drive',8.4801],['light_truck',8.48015],['motorcycle',8.4802],['scooter',8.4803],['bicycle',8.4804]
  ];
  await Promise.all(points.map(([mode,lat])=>requestMatMoveRoute({lat,lng:-13.23},{lat:lat+0.01,lng:-13.22},{mode})));
  assert.deepEqual(modes.sort(),['auto','auto','bicycle','motor_scooter','motorcycle']);
 }finally{globalThis.fetch=originalFetch;}
});
test('MatMove vehicle types select their matching routing profile', async()=>{
 const {matMoveRouteModeForVehicleType}=await loadRoutingModule();
 assert.equal(matMoveRouteModeForVehicleType('bike'),'motorcycle');
 assert.equal(matMoveRouteModeForVehicleType('motorbike (Okada)'),'motorcycle');
 assert.equal(matMoveRouteModeForVehicleType('okada'),'motorcycle');
 assert.equal(matMoveRouteModeForVehicleType('keke'),'drive');
 assert.equal(matMoveRouteModeForVehicleType('car'),'drive');
 assert.equal(matMoveRouteModeForVehicleType('van'),'light_truck');
 assert.equal(matMoveRouteModeForVehicleType(null),'drive');
});
test('route adapters reject invalid pins and fail closed without a configured provider',async()=>{
 const {requestMatMoveRoute}=await loadRoutingModule('','');const originalFetch=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;throw new Error('unexpected provider call');};
 try{
  await assert.rejects(requestMatMoveRoute({lat:91,lng:-13},{lat:8.5,lng:-13.2}),/valid pickup and destination/);
  await assert.rejects(requestMatMoveRoute({lat:8.48,lng:-13.23},{lat:8.5,lng:-13.21}),/not configured yet/);
  assert.equal(calls,0);
 }finally{globalThis.fetch=originalFetch;}
});
test('MatMove routing serializes concurrent provider requests and retains bounded caches',async()=>{
 const {requestMatMoveRoute}=await loadRoutingModule();const originalFetch=globalThis.fetch;const times=[];
 globalThis.fetch=async()=>{times.push(Date.now());return new Response(JSON.stringify({features:[geoFeature()]}),{status:200,headers:{'Content-Type':'application/json'}});};
 try{
  await Promise.all([
   requestMatMoveRoute({lat:8.48001,lng:-13.23001},{lat:8.50001,lng:-13.21001}),
   requestMatMoveRoute({lat:8.48101,lng:-13.23101},{lat:8.50101,lng:-13.21101})
  ]);
  assert.equal(times.length,2);assert.ok(Math.abs(times[1]-times[0])>=1000);
 }finally{globalThis.fetch=originalFetch;}
});
test('route adapter source contains no Google Maps route services',()=>{
 assert.match(source,/VITE_GEOAPIFY_API_KEY/);assert.match(source,/VITE_MATMOVE_ROUTING_URL/);
 assert.match(source,/VITE_MATMOVE_ROUTING_URL/);assert.match(source,/VALHALLA_COSTING/);assert.match(source,/light_truck: 'auto'/);
 assert.match(source,/MIN_REQUEST_INTERVAL_MS = 1100/);assert.match(source,/CACHE_TTL_MS = 20_000/);
 assert.doesNotMatch(source,/google\.maps|computeRoutes|DirectionsService/i);
});
