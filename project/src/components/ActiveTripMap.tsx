import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import type {Map as MapLibreMap,GeoJSONSource} from 'maplibre-gl';
import {supabase} from '@/lib/supabase';
import {loadGoogleMaps} from '@/lib/googleMapsLoader';
import {portalIsUnlocked,onPortalPrivacyChange} from '@/lib/portalPrivacy';
import MapScrollCue from '@/components/MapScrollCue';
import SafetyEmergency from '@/components/SafetyEmergency';
const MatMoveMap=lazy(()=>import('@/components/MatMoveMap'));
type MapLibreModule=typeof import('maplibre-gl');
type TripMapMarker=import('maplibre-gl').Marker;
const loadMapLibre=async():Promise<MapLibreModule>=>import('maplibre-gl');
type Point={lat:number;lng:number};
type Snapshot={bookingId:string;viewerId:string;riderId:string;driverId:string;status:'accepted'|'in_progress';pickup:Point|null;destination:Point|null;position:(Point&{accuracy:number;observedAt:string;receivedAt:string})|null;locationState:'fresh'|'waiting'|'stale';serverTime:string};
const pageVisible=(userId?:string)=>document.visibilityState!=='hidden'&&(!userId||portalIsUnlocked(userId));

const point=(p:any)=>p&&typeof p.lat==='number'&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&typeof p.lng==='number'&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180;
function makeTripMarker(kind:'pickup'|'destination'|'driver'|'customer'){
 const el=document.createElement('div');
 const labels={pickup:'Pickup point',destination:'Destination',driver:'Assigned driver vehicle',customer:'Passenger location'};
 el.className=`mm-trip-marker mm-trip-marker-${kind}`;
 el.setAttribute('role','img');
 el.setAttribute('aria-label',labels[kind]);
 const icons:Record<typeof kind,string>={
  driver:'<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 18.5 8.2 11c.5-1.6 1.6-2.5 3.1-2.5h9.4c1.5 0 2.6.9 3.1 2.5l2.2 7.5v6h-3v-2H9v2H6v-6Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M8.2 17h15.6M11 11.5h10M10 21h.2M22 21h.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  customer:'<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="10" r="5" fill="currentColor"/><path d="M6.5 27c.8-6.2 4.1-9.2 9.5-9.2s8.7 3 9.5 9.2" fill="currentColor"/></svg>',
  pickup:'<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28s9-8.4 9-16A9 9 0 1 0 7 12c0 7.6 9 16 9 16Z" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="16" cy="12" r="3.2" fill="currentColor"/></svg>',
  destination:'<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28s9-8.4 9-16A9 9 0 1 0 7 12c0 7.6 9 16 9 16Z" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m12 12 2.6 2.6L20 9.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
 };
 el.innerHTML=icons[kind];
 return el;
}
export function tripPinFields(pickup:[number,number],destination:[number,number]){
 if(!Array.isArray(pickup)||pickup.length!==2||!Array.isArray(destination)||destination.length!==2||!point({lng:pickup[0],lat:pickup[1]})||!point({lng:destination[0],lat:destination[1]}))throw Error('Confirm both map locations before requesting.');
 return{matmove_pickup_lat:pickup[1],matmove_pickup_lng:pickup[0],matmove_destination_lat:destination[1],matmove_destination_lng:destination[0]};
}
export function validateTripSnapshot(data:any,userId:string,bookingId:string,driver:boolean):Snapshot{
 if(data?.bookingId!==bookingId||data.viewerId!==userId||typeof data.riderId!=='string'||typeof data.driverId!=='string'||data.riderId===data.driverId||(driver?data.driverId:data.riderId)!==userId||!['accepted','in_progress'].includes(data.status)||!['fresh','waiting','stale'].includes(data.locationState)||!Number.isFinite(Date.parse(data.serverTime))||
  (data.pickup!==null&&!point(data.pickup))||(data.destination!==null&&!point(data.destination))||
  (data.position!==null&&(!point(data.position)||typeof data.position.accuracy!=='number'||!Number.isFinite(data.position.accuracy)||data.position.accuracy<0||data.position.accuracy>150||!Number.isFinite(Date.parse(data.position.observedAt))||!Number.isFinite(Date.parse(data.position.receivedAt))))||
  (data.locationState==='fresh')!==(data.position!==null))throw Error('Trip location could not be verified. Retry the trip map.');
 return data;
}
export async function tripLocationRpc(userId:string,bookingId:string,action:'read'|'start'|'publish'|'clear',sample?:{lat:number;lng:number;accuracy:number;observed:string},shareKey?:string,customer=false){
 const before=await supabase.auth.getSession();if(before.error||before.data.session?.user.id!==userId||!before.data.session.access_token)throw Error('Your sign-in changed. Reopen your trip.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{const {data,error}=await supabase.rpc(customer?'matmove_customer_trip_location':'matmove_trip_location',{p_booking:bookingId,p_action:action,...(shareKey?{p_share:shareKey}:{}),...(sample?{p_lat:sample.lat,p_lng:sample.lng,p_accuracy:sample.accuracy,p_observed:sample.observed}:{})}).setHeader('Authorization',`Bearer ${before.data.session.access_token}`).abortSignal(controller.signal);
  if(error)throw Error('Trip location is unavailable. Retry after checking your connection.');const after=await supabase.auth.getSession();if(after.error||after.data.session?.user.id!==userId)throw Error('Your sign-in changed. Reopen your trip.');return data;
 }finally{clearTimeout(timer);}
}
export default function ActiveTripMap({userId,bookingId,driver=false}:{userId:string;bookingId:string;driver?:boolean}){
 const [customerSnapshot,setCustomerSnapshot]=useState<Snapshot|null>(null),[customerLocationError,setCustomerLocationError]=useState('');
 const [safetyOpen,setSafetyOpen]=useState(false);
 const wantsSharing=useRef(false);
 const [navigating,setNavigating]=useState(false),[routeText,setRouteText]=useState(''),[routeSteps,setRouteSteps]=useState<string[]>([]);
 const routeAttempt=useRef(0),routeTimer=useRef<ReturnType<typeof setTimeout>|null>(null),routesLibrary=useRef<Promise<google.maps.RoutesLibrary>|null>(null),lastRoute=useRef({key:'',time:0});
 const snapshotNow=useRef<Snapshot|null>(null);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0),[sharing,setSharing]=useState(false),[gpsError,setGpsError]=useState(''),[mapError,setMapError]=useState(''),[mapReady,setMapReady]=useState(false),[mapRetry,setMapRetry]=useState(0);
 const map=useRef<MapLibreMap|null>(null),mapLibreModule=useRef<MapLibreModule|null>(null),markers=useRef<Record<string,TripMapMarker>>({}),centered=useRef(false),latest=useRef({userId,bookingId});latest.current={userId,bookingId};
 snapshotNow.current=snapshot;
 const acceptSnapshot=(d:Snapshot)=>setSnapshot(old=>!old||Date.parse(d.serverTime)>=Date.parse(old.serverTime)?d:old);
 useEffect(()=>{let live=true,busy=false,epoch=0;setSnapshot(null);setError('');setLoading(true);setSharing(false);wantsSharing.current=false;setGpsError('');setCustomerSnapshot(null);setCustomerLocationError('');
  async function read(){if(!live||!pageVisible(userId))return;setSnapshot(old=>old?.position&&Date.now()-Date.parse(old.position.receivedAt)>45000?{...old,position:null,locationState:'stale'}:old);setCustomerSnapshot(old=>old?.position&&Date.now()-Date.parse(old.position.receivedAt)>45000?{...old,position:null,locationState:'stale'}:old);if(busy)return;busy=true;const ownEpoch=epoch;
   try{const d=validateTripSnapshot(await tripLocationRpc(userId,bookingId,'read'),userId,bookingId,driver);if(live&&epoch===ownEpoch&&pageVisible(userId)){acceptSnapshot(d);setError('');}
    if(!live||epoch!==ownEpoch||!pageVisible(userId))return;
    try{const customer=validateTripSnapshot(await tripLocationRpc(userId,bookingId,'read',undefined,undefined,true),userId,bookingId,driver);if(live&&epoch===ownEpoch&&pageVisible(userId)){setCustomerSnapshot(customer);setCustomerLocationError('');}}catch{if(live&&epoch===ownEpoch){setCustomerSnapshot(null);setCustomerLocationError('Customer location is unavailable. Check the customer tracking setup or retry.');}}}
   catch(e){if(live){setSnapshot(null);setError(e instanceof Error?e.message:'Trip location unavailable.');}}
   finally{busy=false;if(live)setLoading(false);}
  }
  const visibility=()=>{if(!pageVisible(userId)){epoch++;setSnapshot(null);setCustomerSnapshot(null);setSharing(false);}else{void read();if(wantsSharing.current)setSharing(true);}};
  const stopPrivacy=onPortalPrivacyChange(id=>{if(id===userId)visibility();});
  void read();const interval=window.setInterval(()=>void read(),5000);document.addEventListener('visibilitychange',visibility);
  return()=>{live=false;stopPrivacy();window.clearInterval(interval);document.removeEventListener('visibilitychange',visibility);};
 },[userId,bookingId,driver,retry]);
 useEffect(()=>{if(!sharing)return;let live=true,watch:number|undefined,publishing=false,lastSent=0,shareKey:string|undefined;setGpsError('');
  const valid=()=>live&&pageVisible(userId)&&latest.current.userId===userId&&latest.current.bookingId===bookingId;
  const fail=(message:string)=>{if(live){wantsSharing.current=false;setGpsError(message);setSharing(false);}};
  if(!navigator.geolocation){fail('Live GPS is unavailable. You can still use the saved trip pins.');return;}
  void(async()=>{
   try{const raw=await tripLocationRpc(userId,bookingId,'start',undefined,undefined,!driver);if(typeof raw?.shareKey!=='string'||!/^[-0-9a-f]{36}$/i.test(raw.shareKey))throw Error('Sharing session was not confirmed.');shareKey=raw.shareKey;const d=validateTripSnapshot(raw,userId,bookingId,driver);if(!valid()){void tripLocationRpc(userId,bookingId,'clear',undefined,shareKey,!driver).catch(()=>{});return;}if(driver)acceptSnapshot(d);else setCustomerSnapshot(d);
    watch=navigator.geolocation.watchPosition(position=>{
     if(!valid()||publishing||Date.now()-lastSent<5000)return;
     const {latitude:lat,longitude:lng,accuracy}=position.coords;
     if(!point({lat,lng})||!Number.isFinite(accuracy)||accuracy<0||accuracy>150||!Number.isFinite(position.timestamp)||Date.now()-position.timestamp>60000||position.timestamp-Date.now()>15000){setGpsError('GPS is approximate or stale. Move to a clearer signal; your old position is not sent.');return;}
     publishing=true;lastSent=Date.now();
     void tripLocationRpc(userId,bookingId,'publish',{lat,lng,accuracy,observed:new Date(position.timestamp).toISOString()},shareKey,!driver).then(raw=>{const d=validateTripSnapshot(raw,userId,bookingId,driver);if(valid()){if(driver)acceptSnapshot(d);else setCustomerSnapshot(d);setError('');setGpsError('');}}).catch(()=>fail('Location sharing could not be confirmed. Check your connection and choose Share live location again.')).finally(()=>{publishing=false;});
    },error=>fail(error.code===1?'MatMove location permission is denied. Allow Location in your phone or browser settings, then tap Share live location again.':error.code===3?'The phone GPS timed out. Turn on Location Services and retry sharing.':'The phone could not get a GPS fix. Move to a clearer signal and retry sharing.'),{enableHighAccuracy:true,timeout:12000,maximumAge:5000});
   }catch{fail('Could not confirm your assigned trip. Reload before sharing GPS.');}
  })();
  return()=>{live=false;if(watch!==undefined)navigator.geolocation.clearWatch(watch);if(shareKey)void tripLocationRpc(userId,bookingId,'clear',undefined,shareKey,!driver).catch(()=>{});};
 },[userId,bookingId,driver,sharing]);
 const handleMapReady=(instance:MapLibreMap|null)=>{
  if(!instance){
   routeAttempt.current++;
   if(routeTimer.current)clearTimeout(routeTimer.current);routeTimer.current=null;
   for(const marker of Object.values(markers.current))marker.remove();
   markers.current={};map.current=null;mapLibreModule.current=null;centered.current=false;setMapReady(false);
   return;
  }
  map.current=instance;centered.current=false;setMapError('');
  void loadMapLibre().then(module=>{
   if(map.current!==instance)return;
   mapLibreModule.current=module;setMapReady(true);
  }).catch(()=>{
   if(map.current===instance){mapLibreModule.current=null;setMapReady(false);setMapError('Map tools could not start. Retry the trip map.');}
  });
 };
 useEffect(()=>{const maplibre=mapLibreModule.current;if(!map.current||!mapReady||!maplibre)return;
  const positions:Record<string,Point|null>={pickup:snapshot?.pickup||null,destination:snapshot?.destination||null,driver:snapshot?.position||null,customer:customerSnapshot?.position||null};
  for(const name of Object.keys(positions) as Array<'pickup'|'destination'|'driver'|'customer'>){const p=positions[name];if(!p){markers.current[name]?.remove();delete markers.current[name];continue;}
   if(!markers.current[name])markers.current[name]=new maplibre.Marker({element:makeTripMarker(name),anchor:'center'}).setLngLat([p.lng,p.lat]).setPopup(new maplibre.Popup({offset:26}).setText(name==='driver'?'Assigned driver vehicle':name==='customer'?'Passenger location':name==='pickup'?'Pickup':'Destination')).addTo(map.current);
   else markers.current[name].setLngLat([p.lng,p.lat]);
  }
  if(snapshot&&!centered.current){const p=snapshot.position||snapshot.pickup||snapshot.destination;if(p){map.current.easeTo({center:[p.lng,p.lat],duration:500});centered.current=true;}}
 },[snapshot,customerSnapshot,mapReady]);
 useEffect(()=>{
  const maplibre=mapLibreModule.current;
  const trip=snapshot,position=trip?.locationState==='fresh'?trip.position:null;
  const target=trip?.status==='accepted'?trip.pickup:trip?.destination;
  if(!trip||!maplibre||(driver&&!navigating)||!mapReady||!position||!target||!pageVisible(userId)){
   routeAttempt.current++;
   if(routeTimer.current)clearTimeout(routeTimer.current);routeTimer.current=null;
   if(map.current?.getSource('matmove-active-route')){map.current.removeLayer('matmove-active-route');map.current.removeSource('matmove-active-route');}
   lastRoute.current={key:'',time:0};setRouteSteps([]);
   setRouteText(driver?(navigating?'Waiting for a fresh shared GPS location and saved trip pins.':''):'Waiting for the driver to share a fresh GPS location before estimating arrival.');
   return;
  }
  const key=`${bookingId}:${trip.status}:${target.lat}:${target.lng}`;
  if(lastRoute.current.key===key&&Date.now()-lastRoute.current.time<30000)return;
  lastRoute.current={key,time:Date.now()};const attempt=++routeAttempt.current;
  const isCurrent=()=>routeAttempt.current===attempt&&latest.current.userId===userId&&latest.current.bookingId===bookingId&&pageVisible(userId)&&snapshotNow.current?.status===trip.status;
  if(routeTimer.current)clearTimeout(routeTimer.current);
  setRouteText(driver?'Loading route guidance…':'Updating the driver’s arrival estimate…');

  routeTimer.current=setTimeout(()=>{
   if(isCurrent()){
    routeAttempt.current++;
    setRouteText(driver?'Route request timed out. Stop and restart navigation to retry.':'Arrival estimate timed out. Waiting for the next GPS update.');
   }
  },15000);

  void loadGoogleMaps(import.meta.env.VITE_GOOGLE_MAPS_API_KEY||'').then(async()=>{
   if(!isCurrent())return;
   if(!routesLibrary.current)routesLibrary.current=google.maps.importLibrary('routes') as Promise<google.maps.RoutesLibrary>;
   return routesLibrary.current;
  }).then(library=>{
   if(!library||!isCurrent())return;
   const service=new library.DirectionsService();
   service.route({
    origin:{lat:position.lat,lng:position.lng},
    destination:{lat:target.lat,lng:target.lng},
    travelMode:google.maps.TravelMode.DRIVING
   },(result,status)=>{
    if(!isCurrent())return;
    if(routeTimer.current)clearTimeout(routeTimer.current);routeTimer.current=null;
    const route=result?.routes?.[0],leg=route?.legs?.[0];
    const meters=leg?.distance?.value,durationSeconds=leg?.duration?.value;
    if(status!=='OK'||!route||!leg||typeof meters!=='number'||!Number.isFinite(meters)||meters<=0||typeof durationSeconds!=='number'||!Number.isFinite(durationSeconds)||durationSeconds<=0){
     setRouteText(status==='REQUEST_DENIED'
      ?'Road directions are unavailable. Check the Google Maps Routes API configuration; saved trip pins remain visible.'
      :'Could not calculate the road route. Saved trip pins remain visible; retry navigation when connected.');
     return;
    }
    const coordinates=(route.overview_path||[])
     .map(point=>[point.lng(),point.lat()] as [number,number])
     .filter(([lng,lat])=>Number.isFinite(lng)&&Number.isFinite(lat)&&Math.abs(lng)<=180&&Math.abs(lat)<=90);
    if(coordinates.length<2||!map.current){
     setRouteText('The route service returned no usable road geometry. Saved trip pins remain visible.');
     return;
    }
    const feature={type:'Feature',properties:{},geometry:{type:'LineString',coordinates}} as const;
    if(map.current.getSource('matmove-active-route'))(map.current.getSource('matmove-active-route') as GeoJSONSource).setData(feature as any);
    else map.current.addSource('matmove-active-route',{type:'geojson',data:feature as any});
    if(!map.current.getLayer('matmove-active-route')){
     map.current.addLayer({
      id:'matmove-active-route',type:'line',source:'matmove-active-route',
      layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':'#2563eb','line-width':5,'line-opacity':0.85}
     },'mm-place-labels');
    }
    const etaMinutes=Math.max(1,Math.round(durationSeconds/60));
    const etaClock=new Date(Date.now()+durationSeconds*1000).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    const routeKm=(meters/1000).toFixed(1);
    setRouteText(driver
     ? `${routeKm} km · about ${etaMinutes} min · ETA ${etaClock}`
     : trip.status==='accepted'
      ? `Driver arriving in about ${etaMinutes} min · ETA ${etaClock}`
      : `Destination arrival in about ${etaMinutes} min · ETA ${etaClock}`);
    setRouteSteps(driver?(leg.steps||[]).slice(0,30).map(step=>String(step.instructions||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\\s+/g,' ').trim()).filter(Boolean):[]);
    const bounds=coordinates.reduce((b,c)=>b.extend(c),new maplibre.LngLatBounds(coordinates[0],coordinates[0]));
    map.current.fitBounds(bounds,{padding:48,maxZoom:16,duration:500});
   });
  }).catch(()=>{
   if(routeTimer.current)clearTimeout(routeTimer.current);routeTimer.current=null;
   routesLibrary.current=null;
   if(isCurrent())setRouteText('Google Maps road directions could not start. Check the map connection and Routes API configuration.');
  });
 },[navigating,driver,mapReady,snapshot,userId,bookingId]);
 useEffect(()=>{if(navigating&&snapshot?.locationState==='fresh'&&snapshot.position&&map.current)map.current.easeTo({center:[snapshot.position.lng,snapshot.position.lat],duration:400});},[navigating,snapshot]);
 const fresh=snapshot?.locationState==='fresh'&&snapshot.position;
 const destination=driver?(snapshot?.status==='accepted'?snapshot.pickup:snapshot?.destination):null;
 return <section aria-label="Active trip map" className="min-w-0 space-y-3 rounded-2xl border bg-white p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{driver?'Your assigned trip':'Your driver’s location'}</h3><button type="button" onClick={()=>setSafetyOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-rose-50 px-3 text-xs font-bold text-rose-800 shadow-sm"><svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3 21 7v5c0 5-3.4 8-9 9-5.6-1-9-4-9-9V7l9-4Z"/><path d="M12 8v5m0 3h.01"/></svg>Safety & Emergency</button></div>
  {loading&&!snapshot?<p role="status" className="text-sm">Loading private trip location…</p>:error?<p role="alert" className="text-sm text-red-700">{error}<button type="button" onClick={()=>setRetry(n=>n+1)} className="min-h-11 px-2 font-bold underline">Retry trip location</button></p>:<p role="status" className="text-sm">{fresh?`Location updated ${new Date(fresh.receivedAt).toLocaleTimeString()}. Accuracy about ${Math.ceil(fresh.accuracy)} m.`:snapshot?.locationState==='stale'?'Driver location is out of date and hidden. Waiting for a fresh GPS reading.':'Waiting for the assigned driver to share a fresh GPS location.'}</p>}
  {<div className="space-y-2"><p className="text-xs text-slate-600">{driver?'Share GPS with this trip’s customer':'Share GPS with your assigned driver'} and authorised MatMove Dispatch staff while this screen is open. Stop sharing at any time. Backgrounding or closing this screen stops sharing; an unreachable last update expires within 45 seconds.</p><button type="button" disabled={!sharing&&(!snapshot||!!error)} onClick={()=>{wantsSharing.current=!sharing;setSharing(v=>!v);}} className="min-h-11 rounded-xl border px-3 font-bold disabled:opacity-50">{sharing?'Stop sharing location':'Share live location'}</button>{gpsError&&<p role="alert" className="text-sm text-amber-900">{gpsError}</p>}</div>}
  {customerLocationError&&<p role="status" className="text-xs text-amber-900">{customerLocationError}</p>}
  {driver&&customerSnapshot&&<p className="text-xs text-slate-600">{customerSnapshot.locationState==='fresh'?'Customer GPS is shared on the map.':'Waiting for the customer to share their location. The saved pickup pin remains unchanged.'}</p>}
  {snapshot&&(!snapshot.pickup||!snapshot.destination)&&<p className="text-xs text-amber-900">This older request has no saved map pins. Check its written pickup and destination; no substitute coordinates have been invented.</p>}
  {destination&&<button type="button" onClick={()=>{setNavigating(v=>!v);lastRoute.current={key:'',time:0};if(!navigating){wantsSharing.current=true;setSharing(true);}}} className="min-h-11 rounded-xl bg-blue-700 px-3 text-sm font-bold text-white">{navigating?'Stop in-app navigation':`Navigate inside MatMove to ${snapshot?.status==='accepted'?'pickup':'destination'}`}</button>}
  {(navigating||(!driver&&fresh))&&<div className="mm-trip-eta rounded-xl bg-blue-50 p-3 text-sm"><p role="status" className="font-bold text-blue-900">{routeText}</p>{driver&&routeSteps.length>0&&<details className="mt-2"><summary className="cursor-pointer font-bold">Route instructions</summary><ol className="mt-2 list-decimal space-y-2 pl-5">{routeSteps.map((step,i)=><li key={i}>{step}</li>)}</ol></details>}<p className="mt-2 text-xs text-slate-600">Arrival times are estimates from the latest fresh GPS location and road route. Conditions can change.</p></div>}
  <p className="text-xs text-slate-500">A = pickup · B = destination · D = assigned driver · C = customer (when shared). GPS is supplied by the driver’s device and does not authorize a fare or payment.</p>
  {mapError?<p role="alert" className="text-sm text-red-700">{mapError}<button type="button" onClick={()=>{setMapError('');setMapRetry(n=>n+1);}} className="min-h-11 px-2 font-bold underline">Retry trip map</button></p>:!mapReady&&<p role="status" className="text-sm">Loading MatMove map…</p>}
  <div className="relative" style={{height:'clamp(260px,42dvh,440px)',minHeight:260}}>
   <Suspense fallback={<div role="status" className="flex h-full items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-500">Loading MatMove map…</div>}>
    <MatMoveMap key={`active-trip-map:${bookingId}:${mapRetry}`} center={[-13.2290,8.4808]} zoom={13} className="rounded-xl bg-slate-100" ariaLabel="Assigned trip pickup, destination and driver map" onMapReady={handleMapReady} onMapError={()=>setMapError('MatMove map resources are unavailable. Retry the trip map.')} />
   </Suspense>
   <MapScrollCue/>
  </div>
  {safetyOpen&&<div role="dialog" aria-modal="true" aria-label="Safety and Emergency support" className="fixed inset-0 z-[120] overflow-y-auto bg-slate-950/55 p-2 pt-[calc(env(safe-area-inset-top)+.5rem)] backdrop-blur-md sm:p-5"><div className="mx-auto min-h-full max-w-4xl rounded-3xl bg-slate-50 shadow-2xl"><SafetyEmergency userId={userId} role={driver?'driver':'rider'} onBack={()=>setSafetyOpen(false)}/></div></div>}
 </section>;
}
