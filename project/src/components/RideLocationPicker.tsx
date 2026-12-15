import {locationVoiceAvailable,startLocationVoice} from '@/lib/voiceLocation';


import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap, GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import MapScrollCue from '@/components/MapScrollCue';
import { Home, Briefcase, Check, MapPin } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { loadGoogleMaps } from '@/lib/googleMapsLoader';

const MatMoveMap = lazy(() => import('@/components/MatMoveMap'));
type MapLibreModule = typeof import('maplibre-gl');
type RideMapMarker = import('maplibre-gl').Marker;
const ROUTE_SOURCE_ID = 'mm-ride-preview-route';
const ROUTE_CASING_LAYER_ID = 'mm-ride-preview-route-casing';
const ROUTE_LAYER_ID = 'mm-ride-preview-route';

type Point = { coords: [number, number]; address: string };
type Target = 'pickup' | 'destination';
type Prediction = google.maps.places.PlacePrediction;
type MatMovePlace={id:string;name:string;category:string;address:string;city:string|null;region:string|null;country_code:string;latitude:number;longitude:number;notes:string|null;display_order:number};
const validCoords=(coords:[number,number])=>Number.isFinite(coords[0])&&Number.isFinite(coords[1])&&Math.abs(coords[0])<=180&&Math.abs(coords[1])<=90;
const formatEstimatedDriveTime=(durationMillis?:number|null)=>{
  if(typeof durationMillis!=='number'||!Number.isFinite(durationMillis)||durationMillis<=0)return null;
  const totalMinutes=Math.max(1,Math.ceil(durationMillis/60000));
  const hours=Math.floor(totalMinutes/60),minutes=totalMinutes%60;
  return hours>0?(minutes?`${hours} hr ${minutes} min`:`${hours} hr`):`${totalMinutes} min`;
};
type SavedPlace = { kind: 'home' | 'work'; address: string; latitude: number | null; longitude: number | null; version: number };
export type TripLocations = { pickup: Point | null; destination: Point | null; distanceKm: number | null };
const CENTER = { lat: 8.4808, lng: -13.2290 };
export function RideLocationPicker({ onChange, userId, layout = 'default', onBack, hasSelectedRoute = false, onBackToSelection, bookingReady = false, bookingSheetExpanded = true, onRouteEditingChange }: { onChange: (value: TripLocations) => void; userId?: string; layout?: 'default' | 'map-first'; onBack?: () => void; hasSelectedRoute?: boolean; onBackToSelection?: () => void; bookingReady?: boolean; bookingSheetExpanded?: boolean; onRouteEditingChange?: (editing: boolean) => void }) {
  const map = useRef<MapLibreMap | null>(null);
  const mapLibreModule = useRef<MapLibreModule | null>(null);
  const mapClickHandler = useRef<((event: MapMouseEvent) => void) | null>(null);
  const markers = useRef<Partial<Record<Target, RideMapMarker>>>({});
  const geocoder = useRef<google.maps.Geocoder | null>(null);
  const routesLibrary = useRef<Promise<google.maps.RoutesLibrary> | null>(null);
  const mapCanvasReady = useRef(false);
  const googleServicesReady = useRef(false);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange;
  const value = useRef<TripLocations>({ pickup: null, destination: null, distanceKm: null });
  const generation = useRef(0);
  const tokens = useRef({ pickup: 0, destination: 0, route: 0 });
  const textsRef = useRef({ pickup: '', destination: '' });
  const pinRef = useRef<Target | null>(null);
  const timers = useRef(new Set<number>());
  const debounce=useRef<number|null>(null);
  const automaticRoute=useRef<number|null>(null);
  const voiceCancel=useRef<(()=>void)|null>(null);
  const [listening,setListening]=useState<Target|null>(null);
  const [voiceAvailable,setVoiceAvailable]=useState(false);
  const stopVoice=()=>{voiceCancel.current?.();voiceCancel.current=null;setListening(null);};
  const searchEpoch=useRef(0);
  const placesLibrary=useRef<Promise<google.maps.PlacesLibrary>|null>(null);
  const sessions=useRef<Partial<Record<Target,google.maps.places.AutocompleteSessionToken>>>({});
  const [suggestions,setSuggestions]=useState<{target:Target;items:Prediction[]}|null>(null);
  const [activeSuggestion,setActiveSuggestion]=useState(-1);
  const savedRef = useRef<SavedPlace[]>([]);
  const saveBusy = useRef(false);
  const [texts, setTexts] = useState({ pickup: '', destination: '' });
  const [ready, setReady] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [retry, setRetry] = useState(0);
  const [mapError, setMapError] = useState('');
  const [editingRoute,setEditingRoute]=useState(true);
  const [locationSheetSnap,setLocationSheetSnap]=useState<'collapsed'|'half'|'expanded'>('half');
  const [locationSheetDragging,setLocationSheetDragging]=useState(false);
  const [locationDragDelta,setLocationDragDelta]=useState(0);
  const locationPointerStart=useRef<number|null>(null);
  const locationDragStartHeight=useRef(0);
  const locationWasDragged=useRef(false);
  const [message, setMessage] = useState('');
  const [distance, setDistance] = useState<number | null>(null);
  const [estimatedDriveTime, setEstimatedDriveTime] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);
  const [searching, setSearching] = useState<Target | null>(null);
  const [results, setResults] = useState<{ target: Target; items: google.maps.GeocoderResult[] } | null>(null);
  const [matmovePlaces,setMatmovePlaces]=useState<MatMovePlace[]>([]);
  const [pinTarget, setPinTarget] = useState<Target | null>(null);
  const [saved, setSaved] = useState<SavedPlace[]>([]);
  const [savedLoading, setSavedLoading] = useState(!!userId);
  const [savedError, setSavedError] = useState('');
  const [saving, setSaving] = useState(false);
  const [preferencesRetry, setPreferencesRetry] = useState(0);

  const emit = () => onChangeRef.current({ ...value.current });

  const googleViewportBounds = () => {
    const bounds = map.current?.getBounds();
    if (!bounds || !window.google?.maps?.LatLngBounds) return undefined;
    return new google.maps.LatLngBounds(
      { lat: bounds.getSouth(), lng: bounds.getWest() },
      { lat: bounds.getNorth(), lng: bounds.getEast() },
    );
  };

  const removeRouteOverlay = () => {
    const instance = map.current;
    if (!instance) return;
    if (instance.getLayer(ROUTE_LAYER_ID)) instance.removeLayer(ROUTE_LAYER_ID);
    if (instance.getLayer(ROUTE_CASING_LAYER_ID)) instance.removeLayer(ROUTE_CASING_LAYER_ID);
    if (instance.getSource(ROUTE_SOURCE_ID)) instance.removeSource(ROUTE_SOURCE_ID);
  };

  const handleMapReady = (instance: MapLibreMap | null) => {
    if (!instance) {
      removeRouteOverlay();
      mapCanvasReady.current = false;
      map.current = null;
      mapLibreModule.current = null;
      mapClickHandler.current = null;
      for (const marker of Object.values(markers.current)) marker?.remove();
      markers.current = {};
      setMapReady(false);
      setLocating(false);
      setReady(false);
      return;
    }

    map.current = instance;
    void import('maplibre-gl').then(module => {
      if (map.current !== instance) return;
      mapLibreModule.current = module;
      const clickHandler = (event: MapMouseEvent) => {
        if (map.current !== instance || !pinRef.current) return;
        const target = pinRef.current;
        selectCoordinates(target, [event.lngLat.lng, event.lngLat.lat]);
        pinRef.current = null;
        setPinTarget(null);
        setMessage('Pin selected. Your route previews automatically once both pins are selected.');
      };
      mapClickHandler.current = clickHandler;
      instance.on('click', clickHandler);
      mapCanvasReady.current = true;
      setMapReady(true);
      setReady(googleServicesReady.current);
    }).catch(() => {
      if (map.current === instance) {
        mapLibreModule.current = null;
        mapCanvasReady.current = false;
        setMapReady(false);
        setReady(false);
        setMapError('MatMove map tools could not start. Retry when connected.');
      }
    });
  };

  useEffect(()=>{
    let live=true,busy=false;
    const load=async()=>{
      if(busy)return;busy=true;
      try{
        const {data,error}=await supabase.from('matmove_map_places')
          .select('id,name,category,address,city,region,country_code,latitude,longitude,notes,display_order')
          .eq('is_active',true).order('display_order',{ascending:true}).order('name',{ascending:true}).limit(500);
        if(error)throw error;
        if(live)setMatmovePlaces(Array.isArray(data)?data as MatMovePlace[]:[]);
      }catch{
        // Google Places remains available if the optional curated MatMove directory cannot load.
      }finally{busy=false;}
    };
    void load();
    const channel=supabase.channel('matmove-active-map-places')
      .on('postgres_changes',{event:'*',schema:'public',table:'matmove_map_places'},()=>void load()).subscribe();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load();},60000);
    const onVisible=()=>{if(document.visibilityState==='visible')void load();};
    document.addEventListener('visibilitychange',onVisible);
    return()=>{live=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);void supabase.removeChannel(channel);};
  },[]);

  useEffect(()=>{
    if(bookingReady){setEditingRoute(false);onRouteEditingChange?.(false);}
    else{setEditingRoute(true);onRouteEditingChange?.(true);}
  },[bookingReady]);
  const clearRoute = () => {
    if(automaticRoute.current!==null){window.clearTimeout(automaticRoute.current);timers.current.delete(automaticRoute.current);automaticRoute.current=null;}
    tokens.current.route++; value.current.distanceKm = null;
    setDistance(null); setEstimatedDriveTime(null); setRouting(false); removeRouteOverlay();
  };
  const invalidate = (target: Target, text: string) => {
    stopVoice();
    setEditingRoute(true);
    onRouteEditingChange?.(true);
    searchEpoch.current++;
    if(debounce.current!==null){window.clearTimeout(debounce.current);timers.current.delete(debounce.current);debounce.current=null;}
    setSuggestions(null);setActiveSuggestion(-1);
    tokens.current[target]++; value.current[target] = null;
    textsRef.current[target] = text;
    setTexts({ ...textsRef.current }); setResults(null); setSearching(null);
    markers.current[target]?.remove(); delete markers.current[target]; clearRoute(); emit();
  };
  function chooseMatMovePlace(target:Target,place:MatMovePlace){
    const position={lat:Number(place.latitude),lng:Number(place.longitude)};
    const coords:[number,number]=[position.lng,position.lat];
    if(!validCoords(coords)){setMessage('This official MatMove place has invalid coordinates. Choose another result.');return;}
    map.current?.easeTo({ center: [position.lng, position.lat], zoom: Math.max(map.current?.getZoom()||0,15), duration: 350 });
    const address=[place.address,place.city,place.region,place.country_code].filter(Boolean).join(', ');
    putPoint(target,{coords,address:address||place.name});
    setMessage(`${place.name} selected from MatMove's verified places. Your route previews automatically once both locations are selected.`);
  }

  function later(callback: () => void, ms = 12000) {
    const id = window.setTimeout(() => { timers.current.delete(id); callback(); }, ms);
    timers.current.add(id); return () => { window.clearTimeout(id); timers.current.delete(id); };
  }
  function putPoint(target: Target, point: Point) {
    stopVoice();
    if(!validCoords(point.coords)){setMessage('This location has invalid coordinates. Choose another result or place a map pin.');return;}
    searchEpoch.current++;
    if(debounce.current!==null){window.clearTimeout(debounce.current);timers.current.delete(debounce.current);debounce.current=null;}
    setSuggestions(null);setActiveSuggestion(-1);
    tokens.current[target]++;
    value.current[target] = point; textsRef.current[target] = point.address;
    setTexts({ ...textsRef.current }); setResults(null); setSearching(null); clearRoute();
    const position = { lat: point.coords[1], lng: point.coords[0] };
    const maplibre = mapLibreModule.current;
    if (map.current && maplibre) {
      if (!markers.current[target]) {
        const markerColour = target === 'pickup' ? '#059669' : '#0f172a';
        const markerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="60" viewBox="0 0 52 60"><defs><filter id="s" x="-40%" y="-30%" width="180%" height="180%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#0f172a" flood-opacity=".24"/></filter></defs><path filter="url(#s)" d="M26 2C12.75 2 2 12.75 2 26c0 17 24 32 24 32s24-15 24-32C50 12.75 39.25 2 26 2Z" fill="${markerColour}" stroke="#fff" stroke-width="3"/><circle cx="26" cy="25" r="10" fill="#fff"/><circle cx="26" cy="25" r="4" fill="${markerColour}"/></svg>`;
        const element = document.createElement('div');
        element.setAttribute('role', 'img');
        element.setAttribute('aria-label', target === 'pickup' ? 'Pickup location pin' : 'Destination location pin');
        element.style.width = '44px';
        element.style.height = '52px';
        element.style.cursor = 'grab';
        element.innerHTML = markerSvg;
        element.firstElementChild?.setAttribute('width', '100%');
        element.firstElementChild?.setAttribute('height', '100%');
        const marker = new maplibre.Marker({ element, anchor: 'bottom', draggable: true })
          .setLngLat([point.coords[0], point.coords[1]])
          .addTo(map.current);
        marker.getElement().style.zIndex = target === 'destination' ? '20' : '10';
        const ownGeneration = generation.current;
        marker.on('dragend', () => {
          if (generation.current !== ownGeneration || !map.current) return;
          const dragged = marker.getLngLat();
          selectCoordinates(target, [dragged.lng, dragged.lat]);
        });
        markers.current[target] = marker;
      } else {
        markers.current[target]!.addTo(map.current).setLngLat([point.coords[0], point.coords[1]]);
      }
      map.current.easeTo({ center: [point.coords[0], point.coords[1]], duration: 300 });
    }
    emit();
    if(value.current.pickup&&value.current.destination){
      const ownGeneration=generation.current,token=tokens.current.route;
      const id=window.setTimeout(()=>{timers.current.delete(id);automaticRoute.current=null;if(generation.current===ownGeneration&&tokens.current.route===token)previewRoute();},400);
      automaticRoute.current=id;timers.current.add(id);
    }
  }
  function selectCoordinates(target: Target, coords: [number, number]) {
    if(!validCoords(coords)){setMessage('Your location could not be confirmed. Search or place a map pin.');return;}
    const fallback = `${coords[1].toFixed(6)}, ${coords[0].toFixed(6)}`;
    putPoint(target, { coords, address: fallback });
    const ownGeneration = generation.current, token = tokens.current[target];
    geocoder.current?.geocode({ location: { lat: coords[1], lng: coords[0] } }, (items, status) => {
      if (generation.current !== ownGeneration || tokens.current[target] !== token) return;
      if (status === 'OK' && items?.[0]) {
        value.current[target] = { coords, address: items[0].formatted_address };
        textsRef.current[target] = items[0].formatted_address;
        setTexts({ ...textsRef.current }); emit();
      }
    });
  }
  function locate(explicit: boolean) {
    const ownGeneration = generation.current;
    const token = ++tokens.current.pickup;
    const isCurrent = () => generation.current === ownGeneration && tokens.current.pickup === token;
    let finished = false;
    const report = (message: string, complete = false) => {
      if (!isCurrent() || finished) return;
      setMessage(message);
      if (complete) {
        finished = true;
        setLocating(false);
      }
    };

    if (!navigator.geolocation) {
      report('This browser does not provide GPS access. Allow location for MatMove, or search for your pickup or place a map pin.', true);
      return;
    }

    setLocating(true);
    report(explicit ? 'Finding your current phone location…' : 'Checking your phone GPS for the pickup location…');

    const acceptPosition = (position: GeolocationPosition, networkFallback = false) => {
      if (!isCurrent() || finished) return;
      const { latitude, longitude, accuracy } = position.coords;
      const ageMs = Date.now() - position.timestamp;
      const coords: [number, number] = [longitude, latitude];
      if (!validCoords(coords) || !Number.isFinite(accuracy) || accuracy < 0 ||
          !Number.isFinite(position.timestamp) || ageMs > 60000 || ageMs < -15000) {
        report('The phone returned an old or invalid GPS reading. Tap Use live location to retry, or choose your pickup on the map.', true);
        return;
      }

      // A pickup needs a useful position, not merely a city-level network estimate.
      const accuracyLimit = networkFallback ? 500 : 250;
      if (accuracy > accuracyLimit) {
        report(`Your phone location is too approximate (about ${Math.ceil(accuracy)} m accuracy). Move to a clearer GPS signal, then retry, or search/place your pickup pin.`, true);
        return;
      }

      selectCoordinates('pickup', coords);
      report(`Phone GPS selected your pickup (about ${Math.ceil(accuracy)} m accuracy)${networkFallback ? ' using the available network-assisted location' : ''}. Check the map pin before requesting.`, true);
    };

    if (typeof navigator.permissions?.query === 'function') {
      void navigator.permissions.query({ name: 'geolocation' }).then(permission => {
        if (!isCurrent() || finished) return;
        if (permission.state === 'denied') {
          report('Location permission is blocked for MatMove. Allow Location for this site in your browser settings, then tap Use live location.', true);
        } else if (permission.state === 'prompt') {
          report('MatMove needs permission to use your phone location. Choose Allow when your phone asks.');
        }
      }).catch(() => {});
    }

    const retryWithNetworkLocation = (reason: GeolocationPositionError) => {
      if (!isCurrent() || finished) return;
      if (reason.code === 1) {
        report('MatMove does not have location permission. Allow Location for MatMove in your browser or phone settings, then tap Use live location.', true);
        return;
      }
      report('GPS is taking longer than expected. Trying the phone’s network-assisted location…');
      try {
        navigator.geolocation.getCurrentPosition(
          position => acceptPosition(position, true),
          fallbackError => {
            if (!isCurrent() || finished) return;
            report(fallbackError.code === 3
              ? 'Your phone GPS timed out. Check that Location Services are on, then tap Use live location again or choose a map pin.'
              : 'Your phone could not provide a usable location. Check Location Services, move near a window or outdoors, then retry or place a map pin.', true);
          },
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 }
        );
      } catch {
        report('Your phone could not start a location request. Check Location Services, then retry or choose a map pin.', true);
      }
    };

    try {
      navigator.geolocation.getCurrentPosition(
        position => acceptPosition(position),
        retryWithNetworkLocation,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    } catch {
      report('Your browser could not start GPS. Check Location permission for MatMove, then retry or choose a map pin.', true);
    }
  }

  useEffect(()=>{
    if(!map.current||layout!=='map-first')return;
    const center=map.current.getCenter();
    map.current.resize();
    if(center)map.current.setCenter(center);
  },[bookingReady,bookingSheetExpanded,editingRoute,layout]);

  useEffect(()=>{setVoiceAvailable(locationVoiceAvailable());return()=>{voiceCancel.current?.();voiceCancel.current=null;};},[userId]);
  function speak(target:Target){
    if(listening===target){stopVoice();return;}
    stopVoice();invalidate(target,textsRef.current[target]);pinRef.current=null;setPinTarget(null);
    const ownGeneration=generation.current,token=tokens.current[target];
    setListening(target);setMessage(`Listening for ${target}… Say the street, area or landmark.`);
    voiceCancel.current=startLocationVoice({onText:text=>{if(generation.current!==ownGeneration||tokens.current[target]!==token)return;typeAddress(target,text);},onMessage:text=>{if(generation.current===ownGeneration)setMessage(text);},onEnd:()=>{if(generation.current===ownGeneration)setListening(null);}});
  }

  useEffect(() => {
    let disposed = false;
    setReady(false);
    setMapError('');
    googleServicesReady.current = false;

    loadGoogleMaps(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').then(() => {
      if (disposed) return;
      geocoder.current = new google.maps.Geocoder();
      googleServicesReady.current = true;
      if (mapCanvasReady.current) setReady(true);
    }).catch(error => {
      if (!disposed) setMapError(error.message || 'Place search could not load. Retry when connected.');
    });

    return () => {
      voiceCancel.current?.();voiceCancel.current=null;
      disposed = true; generation.current++;
      tokens.current.pickup++; tokens.current.destination++; tokens.current.route++;
      for (const timer of timers.current) window.clearTimeout(timer); timers.current.clear();
      removeRouteOverlay();
      for (const marker of Object.values(markers.current)) marker?.remove();
      markers.current = {};
      if (map.current && mapClickHandler.current) map.current.off('click', mapClickHandler.current);
      mapClickHandler.current = null;
      map.current = null;
      mapLibreModule.current = null;
      mapCanvasReady.current = false;
      setMapReady(false);
      geocoder.current = null;
      googleServicesReady.current = false;
      sessions.current={};setSuggestions(null);setSearching(null);
    };
  }, [retry]);

  useEffect(() => {
    if (!mapReady || !map.current || !mapLibreModule.current) return;
    for (const target of ['pickup','destination'] as Target[]) {
      if (value.current[target]) putPoint(target, value.current[target]!);
    }
    if (!value.current.pickup && !textsRef.current.pickup) locate(false);
  }, [mapReady]);

  useEffect(() => {
    let disposed = false;
    savedRef.current = []; setSaved([]); setSavedLoading(!!userId); setSavedError('');
    if (!userId) return;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('matmove_home_preferences', { p_user_id: userId });
        if (error) throw error;
        const { data: session } = await supabase.auth.getSession();
        if (data?.user_id !== userId || session.session?.user.id !== userId || !Array.isArray(data.places)) throw new Error('Sign in again to load your saved places.');
        if (!disposed) { savedRef.current = data.places; setSaved(data.places); }
      } catch(error:any) { if (!disposed) setSavedError(`Could not load saved places. ${error?.message || 'Check your connection and retry.'}`); }
      finally { if (!disposed) setSavedLoading(false); }
    })();
    return () => { disposed = true; };
  }, [userId, preferencesRetry]);

  function suggest(target:Target,query:string) {
    if(!ready||query.trim().length<3)return;
    const token=tokens.current[target],ownGeneration=generation.current,epoch=searchEpoch.current;
    const valid=()=>generation.current===ownGeneration&&searchEpoch.current===epoch&&tokens.current[target]===token&&textsRef.current[target]===query;
    setSearching(target);setMessage('Looking for matching places…');
    let completed=false;
    const stopTimeout=later(()=>{completed=true;if(valid()){setSearching(null);setMessage('Suggestions timed out. Press Find or choose a map pin.');}},10000);
    void(async()=>{
      try{
        if(!placesLibrary.current)placesLibrary.current=google.maps.importLibrary('places') as Promise<google.maps.PlacesLibrary>;
        const lib=await placesLibrary.current;
        if(completed||!valid())return;
        sessions.current[target]??=new lib.AutocompleteSessionToken();
        const request:google.maps.places.AutocompleteRequest={input:query.trim(),sessionToken:sessions.current[target],language:'en'};
        const viewport=googleViewportBounds();
        if(viewport)request.locationBias=viewport;
        const {suggestions:found}=await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        if(completed||!valid())return;
        const items=found.map(s=>s.placePrediction).filter((p):p is Prediction=>!!p).slice(0,5);
        setSuggestions({target,items});setActiveSuggestion(-1);
        setMessage(items.length?'Choose a suggested place to confirm its map pin.':'No suggestions found. Include your area, press Find, or choose a map pin.');
      }catch{
        placesLibrary.current=null;
        if(!completed&&valid())setMessage('Live suggestions are unavailable. Press Find for address search or choose a map pin.');
      }finally{stopTimeout();if(!completed&&valid())setSearching(null);completed=true;}
    })();
  }
  function typeAddress(target:Target,text:string){
    invalidate(target,text);pinRef.current=null;setPinTarget(null);setMessage(text.trim().length<3?'Type at least three characters to search places.':'Looking for matching places…');
    if(!ready||text.trim().length<3)return;
    const id=window.setTimeout(()=>{timers.current.delete(id);debounce.current=null;suggest(target,text);},350);
    debounce.current=id;timers.current.add(id);
  }
  async function chooseSuggestion(target:Target,prediction:Prediction){
    const token=++tokens.current[target],ownGeneration=generation.current,epoch=++searchEpoch.current;
    setSuggestions(null);setActiveSuggestion(-1);setSearching(target);setMessage('Confirming selected location…');
    let completed=false;
    const valid=()=>generation.current===ownGeneration&&searchEpoch.current===epoch&&tokens.current[target]===token;
    const stopTimeout=later(()=>{completed=true;if(valid()){setSearching(null);setMessage('Place details timed out. Choose the result again, press Find, or place a map pin.');}},10000);
    try{
      const place=prediction.toPlace();
      await place.fetchFields({fields:['location','formattedAddress','displayName']});
      if(completed||!valid())return;
      const location=place.location;
      if(!location)throw new Error('No map coordinates were returned.');
      const coords:[number,number]=[location.lng(),location.lat()];
      if(!validCoords(coords))throw new Error('The returned map coordinates are invalid.');
      const address=place.formattedAddress||place.displayName||prediction.text.toString();
      putPoint(target,{coords,address});setMessage('Location selected. Your route previews automatically once both pins are selected.');
    }catch{if(!completed&&valid())setMessage('Could not confirm this place. Press Find or choose its exact map pin.');}
    finally{stopTimeout();delete sessions.current[target];if(!completed&&valid())setSearching(null);completed=true;}
  }

  function searchAddress(target: Target, savedPlace?: SavedPlace) {
    if (!ready || !geocoder.current) return;
    const query = savedPlace?.address || textsRef.current[target];
    if (query.trim().length < 3) { setMessage('Enter at least three characters, including the area or street.'); return; }
    invalidate(target, query);
    const token = tokens.current[target], ownGeneration = generation.current;
    setSearching(target); setMessage('');
    let completed = false;
    const stopTimeout = later(() => {
      if (generation.current === ownGeneration && tokens.current[target] === token) { completed = true; setSearching(null); setMessage('Address search timed out. Retry or place a map pin.'); }
    });
    const request:google.maps.GeocoderRequest={address:query};
    const viewport=googleViewportBounds();
    if(viewport)request.bounds=viewport;
    geocoder.current.geocode(request, (items, status) => {
      stopTimeout();
      if (completed || generation.current !== ownGeneration || tokens.current[target] !== token) return;
      completed = true; setSearching(null);
      if (status === 'OK' && items?.length) {
        setResults({ target, items: items.slice(0,5) });
        setMessage(savedPlace ? 'Choose the matching saved address below and confirm its pin.' : 'Choose an address below and confirm its pin.');
      } else setMessage(status === 'ZERO_RESULTS' ? 'No matching address found. Include the area or place a map pin.' : 'Address search could not complete. Retry or place a map pin.');
    });
  }
  function useSaved(target: Target, place: SavedPlace) {
    pinRef.current = null; setPinTarget(null);
    if (place.latitude !== null && place.longitude !== null && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)) {
      putPoint(target, { address: place.address, coords: [place.longitude, place.latitude] });
      setMessage(`${place.kind === 'home' ? 'Home' : 'Work'} selected for ${target}. Check the pin. Your route previews automatically once both locations are selected.`);
    } else searchAddress(target, place);
  }
  async function savePlace(target: Target, kind: 'home' | 'work') {
    const point = value.current[target];
    if (!userId || !point || saveBusy.current || savedLoading || savedError) return;
    saveBusy.current = true; setSaving(true); const ownGeneration = generation.current;
    try {
      const { data: session } = await supabase.auth.getSession();
      if (session.session?.user.id !== userId) throw new Error('Your account changed. Reopen the booking screen.');
      const old = savedRef.current.find(p => p.kind === kind);
      const { data, error } = await supabase.rpc('matmove_save_place', { p_user_id: userId, p_kind: kind, p_address: point.address, p_latitude: point.coords[1], p_longitude: point.coords[0], p_expected: old?.version ?? null });
      if (error) throw error;
      if (generation.current !== ownGeneration) return;
      if (!data || data.kind !== kind) throw new Error('Address save could not be confirmed. Reload saved places before retrying.');
      savedRef.current = [...savedRef.current.filter(p => p.kind !== kind), data]; setSaved(savedRef.current);
      setMessage(`${kind === 'home' ? 'Home' : 'Work'} saved. You can edit it from Home → Manage places.`);
    } catch (error: any) {
      if (generation.current === ownGeneration) { setSavedError(error.message || 'Could not save the address.'); setMessage('Your trip locations remain selected. Reload saved places before saving again.'); }
    } finally { saveBusy.current = false; if (generation.current === ownGeneration) setSaving(false); }
  }
  function previewRoute() {
    const { pickup, destination } = value.current;
    if (!map.current || !mapLibreModule.current || !pickup || !destination || !validCoords(pickup.coords) || !validCoords(destination.coords)) { setMessage('Choose pickup and destination first.'); return; }
    clearRoute(); emit(); const token = tokens.current.route, ownGeneration = generation.current;
    setRouting(true); setMessage('Previewing your driving route…'); let completed = false;
    const isCurrent = () => generation.current === ownGeneration && tokens.current.route === token;
    const stopTimeout = later(() => {
      if (isCurrent()) { completed = true; setRouting(false); setMessage('Route lookup timed out. Please retry.'); }
    }, 15000);

    // Load the current Routes API only when the user previews a driving route.
    if (!routesLibrary.current) {
      routesLibrary.current = google.maps.importLibrary('routes') as Promise<google.maps.RoutesLibrary>;
    }
    void routesLibrary.current.then(async library => {
      if (completed || !isCurrent()) return;
      const response = await library.Route.computeRoutes({
        origin: { lat: pickup.coords[1], lng: pickup.coords[0] },
        destination: { lat: destination.coords[1], lng: destination.coords[0] },
        travelMode: 'DRIVING',
        routingPreference: 'TRAFFIC_UNAWARE',
        fields: ['path', 'distanceMeters', 'durationMillis'],
      });
      stopTimeout();
      if (completed || !isCurrent()) return;
      completed = true; setRouting(false);
      const route = response.routes?.[0];
      const meters = route?.distanceMeters;
      if (route && typeof meters === 'number' && Number.isFinite(meters) && meters > 0) {
        const coordinates = (route.path || [])
          .map(point => [point.lng, point.lat] as [number,number])
          .filter(([lng,lat]) => Number.isFinite(lng) && Number.isFinite(lat) && validCoords([lng,lat]));
        if (coordinates.length < 2 || !map.current || !mapLibreModule.current) {
          setMessage('The route service returned no usable road geometry. Check both pins and retry.');
          return;
        }
        const feature = {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates },
        };
        const existing = map.current.getSource(ROUTE_SOURCE_ID) as GeoJSONSource | undefined;
        if (existing) existing.setData(feature as any);
        else map.current.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: feature as any });
        if (!map.current.getLayer(ROUTE_CASING_LAYER_ID)) {
          map.current.addLayer({
            id: ROUTE_CASING_LAYER_ID,
            type: 'line',
            source: ROUTE_SOURCE_ID,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.98 },
          }, 'mm-place-labels');
        }
        if (!map.current.getLayer(ROUTE_LAYER_ID)) {
          map.current.addLayer({
            id: ROUTE_LAYER_ID,
            type: 'line',
            source: ROUTE_SOURCE_ID,
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#1599c8', 'line-width': 6, 'line-opacity': 0.98 },
          }, 'mm-place-labels');
        }
        const bounds = new mapLibreModule.current.LngLatBounds(coordinates[0], coordinates[0]);
        coordinates.slice(1).forEach(coordinate => bounds.extend(coordinate));
        map.current.fitBounds(bounds, { padding: 56, duration: 450, maxZoom: 15 });
        value.current.distanceKm = meters / 1000;
        setDistance(meters / 1000);
        setEstimatedDriveTime(formatEstimatedDriveTime(route.durationMillis));
        setMessage('Route preview ready. Check both pins, the estimated drive time and the fare before requesting.');
        setEditingRoute(true);
        onRouteEditingChange?.(true);
        emit();
      } else setMessage('Could not calculate this driving route. Check both pins and retry.');
    }).catch(() => {
      stopTimeout();
      routesLibrary.current = null;
      if (completed || !isCurrent()) return;
      completed = true;
      setRouting(false);
      setMessage('Route service could not start. Check your connection and retry the preview.');
    });
  }

  const mapFirst = layout === 'map-first';
  return <section className={mapFirst?"relative z-10 w-full min-w-0 bg-[#e9eef1]":"w-full min-w-0 space-y-3 rounded-2xl border bg-white p-3 sm:p-4"} aria-label="Trip locations">
    {mapFirst&&<div className="relative h-[min(56dvh,520px)] min-h-[340px] w-full overflow-hidden bg-[#e9eef1]">
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center bg-slate-100 text-sm text-slate-500">Loading MatMove map…</div>}>
        <MatMoveMap key={`ride-location-map:${layout}:${retry}`} center={[CENTER.lng,CENTER.lat]} zoom={13} className="h-full w-full" ariaLabel="Choose pickup and destination on the map" onMapReady={handleMapReady} onMapError={detail=>setMapError(detail||'MatMove map resources are unavailable. Retry when connected.')}/>
      </Suspense>
      <MapScrollCue/><div className="pointer-events-none absolute right-4 top-[calc(env(safe-area-inset-top)+14px)] whitespace-nowrap rounded-full border border-white/70 bg-white/95 px-3 py-2 text-[11px] font-extrabold tracking-wide text-slate-700 shadow-md"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500"/>SIERRA LEONE · LIVE MAP</div></div>}
    {mapFirst&&bookingReady&&!editingRoute&&hasSelectedRoute&&onBackToSelection&&<button type="button" onClick={()=>{setEditingRoute(true);onRouteEditingChange?.(true);onBackToSelection();}} aria-label="Back to plan your ride" title="Change pickup and destination" className="absolute left-4 top-[calc(env(safe-area-inset-top)+24px)] z-40 flex h-11 w-11 items-center justify-center rounded-xl border border-white/90 bg-white text-slate-900 shadow-lg transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button>}
    {mapFirst&&bookingReady&&!editingRoute&&<div className="absolute left-16 right-4 top-[calc(env(safe-area-inset-top)+24px)] z-20 mx-auto max-w-xl rounded-2xl border border-white/80 bg-white/95 p-3 shadow-lg backdrop-blur"><div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">Route selected</p><p className="truncate text-xs font-bold text-slate-800">From: {textsRef.current.pickup||'Pickup selected'}</p><p className="truncate text-xs text-slate-500">To: {textsRef.current.destination||'Destination selected'}</p>{distance!==null&&<p className="mt-1 text-xs font-extrabold text-sky-800">{distance.toFixed(1)} km · {estimatedDriveTime||'Drive time unavailable'}</p>}</div></div>}
    {(!mapFirst||!bookingReady||editingRoute)&&<div id={mapFirst?'mm-ride-location-sheet':undefined} data-snap-state={mapFirst?locationSheetSnap:undefined} className={mapFirst?'mm-ride-location-sheet fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto w-full max-w-5xl min-w-0 overflow-y-auto overscroll-contain rounded-t-[2rem] border border-white/80 bg-white/95 px-4 pb-5 pt-2 shadow-[0_-18px_50px_rgba(15,23,42,.22)] backdrop-blur-2xl sm:px-6':"relative z-20 space-y-3"} style={mapFirst?{height:locationSheetDragging?'clamp(164px,calc('+locationDragStartHeight.current+'px - '+locationDragDelta+'px),min(72dvh,720px))':locationSheetSnap==='expanded'?'min(72dvh,720px)':locationSheetSnap==='half'?'min(48dvh,480px)':'164px',maxHeight:'min(72dvh,720px)',transition:locationSheetDragging?'none':'height 260ms cubic-bezier(.22,1,.36,1)',willChange:'height'}:undefined}>
      
      {mapFirst&&<><button type="button" aria-controls="mm-ride-location-sheet" aria-expanded={locationSheetSnap!=='collapsed'} aria-label={locationSheetSnap==='collapsed'?'Expand Plan your ride panel':locationSheetSnap==='half'?'Expand or reduce Plan your ride panel':'Reduce Plan your ride panel'} onPointerDown={event=>{locationWasDragged.current=false;locationPointerStart.current=event.clientY;const max=Math.min(window.innerHeight*.72,720),half=Math.min(max,Math.max(240,window.innerHeight*.48));locationDragStartHeight.current=locationSheetSnap==='expanded'?max:locationSheetSnap==='half'?half:164;setLocationSheetDragging(true);setLocationDragDelta(0);event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{if(locationPointerStart.current!==null){const max=Math.min(window.innerHeight*.72,720),delta=event.clientY-locationPointerStart.current;setLocationDragDelta(Math.max(locationDragStartHeight.current-max,Math.min(locationDragStartHeight.current-164,delta)));}}} onPointerUp={event=>{const startY=locationPointerStart.current;if(startY===null)return;const delta=event.clientY-startY;if(Math.abs(delta)>6){locationWasDragged.current=true;const max=Math.min(window.innerHeight*.72,720),half=Math.min(max,Math.max(240,window.innerHeight*.48)),height=Math.max(164,Math.min(max,locationDragStartHeight.current-delta)),snaps=[{position:'collapsed' as const,height:164},{position:'half' as const,height:half},{position:'expanded' as const,height:max}];snaps.sort((a,b)=>Math.abs(a.height-height)-Math.abs(b.height-height));setLocationSheetSnap(snaps[0].position);}locationPointerStart.current=null;setLocationDragDelta(0);setLocationSheetDragging(false);}} onPointerCancel={()=>{locationPointerStart.current=null;setLocationDragDelta(0);setLocationSheetDragging(false);}} onClick={()=>{if(locationWasDragged.current){locationWasDragged.current=false;return;}setLocationSheetSnap(value=>value==='collapsed'?'half':value==='half'?'expanded':'collapsed');}} className="mx-auto mb-2 flex h-7 w-20 touch-none select-none items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><span className="h-1.5 w-12 rounded-full bg-slate-300"/></button><div className="sticky top-0 z-20 -mx-4 mb-3 flex items-center justify-between gap-3 border-b border-slate-100 bg-white/95 px-4 pb-2 pt-1 backdrop-blur sm:-mx-6 sm:px-6"><div><p className="text-xs font-black uppercase tracking-[.14em] text-emerald-800">MatMove · Global place search</p><h2 className="mt-0.5 text-xl font-black tracking-tight text-slate-950">Plan your ride</h2></div><span className="rounded-full border border-sky-100 bg-sky-50 px-3 py-1.5 text-xs font-extrabold text-sky-900">Pickup & destination</span></div></>}
      {mapFirst&&editingRoute&&value.current.pickup&&value.current.destination&&distance!==null&&!routing&&<div className="mb-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs font-semibold text-emerald-900">Both locations and the route are ready. Review the pickup and destination, then continue.</p><button type="button" onClick={()=>{setEditingRoute(false);onRouteEditingChange?.(false);}} className="mt-3 min-h-11 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm active:scale-[.99]">Confirm locations & continue</button></div>}
    {userId && <div className="rounded-xl bg-slate-50 p-3 text-sm"><div className="flex items-center gap-2"><b>Saved Home & Work</b></div>{savedLoading ? <p role="status" className="mt-1 text-slate-600">Loading saved places…</p> : savedError ? <p role="alert" className="mt-1 text-red-700">{savedError} <button type="button" className="min-h-10 underline" onClick={() => setPreferencesRetry(n => n+1)}>Reload saved places</button></p> : !saved.length ? <p className="mt-1 text-xs text-slate-600">Choose a location, then save it as Home or Work.</p> : <p className="mt-1 text-xs text-slate-600">Your saved places are ready below.</p>}</div>}
    <p className="text-sm leading-6 text-slate-700">Enter both locations, choose a suggestion, or pin them directly on the map. Voice entry is optional. {!voiceAvailable&&'Typing and map pins are available.'}</p>
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      {(['pickup','destination'] as Target[]).map(target => <div key={target} className="min-w-0">
        <label className="block text-sm font-extrabold capitalize text-slate-800">{target}<input aria-label={target === 'pickup' ? 'Pickup address' : 'Destination address'} role="combobox" aria-autocomplete="list" aria-expanded={suggestions?.target===target&&suggestions.items.length>0} aria-controls={`mm-${target}-suggestions`} aria-activedescendant={suggestions?.target===target&&activeSuggestion>=0?`mm-${target}-suggestion-${activeSuggestion}`:undefined} autoComplete="off" value={texts[target]} maxLength={300} placeholder={target==='pickup'?'Enter pickup location':'Where are you going?'} onChange={e => typeAddress(target,e.target.value)} onKeyDown={e=>{const items=suggestions?.target===target?suggestions.items:[];if(e.key==='Escape'){tokens.current[target]++;setSuggestions(null);setSearching(null);setActiveSuggestion(-1);}else if(items.length&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();setActiveSuggestion(i=>(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length);}else if(e.key==='Enter'){e.preventDefault();if(items.length&&activeSuggestion>=0)void chooseSuggestion(target,items[activeSuggestion]);else searchAddress(target);}}} className="mt-1 min-h-[52px] w-full min-w-0 rounded-2xl border border-slate-200 bg-white p-3 text-base font-semibold text-slate-900 shadow-sm outline-none placeholder:text-slate-500 focus:border-sky-600 focus:bg-white focus:ring-4 focus:ring-sky-100"/></label>
        {texts[target].trim().length>=2&&matmovePlaces.filter(place=>[place.name,place.address,place.city,place.region,place.country_code].some(value=>String(value||'').toLowerCase().includes(texts[target].trim().toLowerCase()))).slice(0,4).length>0&&<div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/40 shadow-sm"><p className="px-3 pb-1 pt-2 text-xs font-black uppercase tracking-wide text-emerald-900">MatMove verified places</p>{matmovePlaces.filter(place=>[place.name,place.address,place.city,place.region,place.country_code].some(value=>String(value||'').toLowerCase().includes(texts[target].trim().toLowerCase()))).slice(0,4).map(place=><button key={place.id} type="button" onClick={()=>chooseMatMovePlace(target,place)} className="flex min-h-11 w-full items-center gap-2 border-t border-emerald-100 px-3 py-2 text-left"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white text-emerald-800"><MapPin size={14}/></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-slate-900">{place.name}</span><span className="block truncate text-xs text-slate-600">{[place.address,place.city,place.country_code].filter(Boolean).join(', ')}</span></span><span className="shrink-0 text-[11px] font-extrabold uppercase text-emerald-900">{place.category.replace(/_/g,' ')}</span></button>)}</div>}
        {suggestions?.target===target&&suggestions.items.length>0&&<div className="mt-2 rounded-xl border bg-white shadow-lg"><ul id={`mm-${target}-suggestions`} role="listbox" aria-label={`${target} place suggestions`} className="max-h-48 overflow-y-auto">{suggestions.items.map((item,index)=><li key={item.placeId} id={`mm-${target}-suggestion-${index}`} role="option" aria-selected={activeSuggestion===index}><button type="button" onClick={()=>void chooseSuggestion(target,item)} className={`min-h-11 w-full border-b p-3 text-left text-sm ${activeSuggestion===index?'bg-emerald-50':''}`}>{item.text.toString()}</button></li>)}</ul><p className="px-3 py-2 text-right text-xs text-slate-500">Google Maps</p></div>}
        <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={!ready||!voiceAvailable} aria-pressed={listening===target} onClick={()=>speak(target)} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50">{listening===target?'Stop microphone':`Speak ${target}`}</button><button type="button" disabled={!ready || searching === target || texts[target].trim().length < 3} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50" onClick={() => searchAddress(target)}>{searching === target ? 'Searching…' : `Find ${target}`}</button>{saved.map(place => <button key={place.kind} type="button" disabled={!ready || saving || savedLoading || !!savedError} onClick={() => useSaved(target,place)} className="min-h-10 rounded-xl border border-emerald-100 bg-emerald-50 px-3 text-[13px] font-extrabold capitalize text-emerald-900 shadow-sm">{place.kind}</button>)}</div>
        {results?.target === target && <ul aria-label={`${target} address matches`} className="mt-2 max-h-44 overflow-y-auto rounded-xl border bg-white">{results.items.map((item,index) => <li key={item.place_id || index}><button type="button" className="w-full border-b p-3 text-left text-sm" onClick={() => { const location=item.geometry.location; putPoint(target,{address:item.formatted_address,coords:[location.lng(),location.lat()]}); setMessage('Location selected. Your route previews automatically once both pins are selected.'); }}>{item.formatted_address}</button></li>)}</ul>}
        {userId && value.current[target] && <div className="mt-3 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-3"><div className="mb-2"><p className="text-xs font-extrabold text-slate-900">Save this {target}</p><p className="mt-0.5 text-xs text-slate-600">Keep this address ready for your next MatMove trip.</p></div><div className="grid grid-cols-2 gap-2">{(['home','work'] as const).map(kind => {const existing=saved.find(place=>place.kind===kind);const PlaceIcon=kind==='home'?Home:Briefcase;return <button key={kind} type="button" disabled={saving || savedLoading || !!savedError} onClick={() => void savePlace(target,kind)} className="group flex min-h-[66px] min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50/60 disabled:opacity-50"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-50 to-sky-50 text-emerald-700"><PlaceIcon size={17}/></span><span className="min-w-0 flex-1"><span className="block text-xs font-extrabold capitalize text-slate-800">{existing?'Update':'Save as'} {kind}</span><span className="mt-0.5 block truncate text-[11px] text-slate-600">{existing?existing.address:'Save this location'}</span></span><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 group-hover:bg-emerald-100 group-hover:text-emerald-700">{existing?<Check size={12}/>:<span className="text-xs">+</span>}</span></button>;})}</div></div>}
      </div>)}
    </div>
    <div className="flex flex-wrap gap-2"><button type="button" disabled={!mapReady || locating} onClick={() => {stopVoice();locate(true);}} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50">{locating ? 'Finding location…' : 'Use live location'}</button>{(['pickup','destination'] as Target[]).map(target => <button type="button" key={target} disabled={!ready} aria-pressed={pinTarget === target} onClick={() => { stopVoice();tokens.current.pickup++; tokens.current.destination++; setSearching(null); setResults(null); pinRef.current=target; setPinTarget(target); setMessage(`Tap the map to choose ${target}. Drag the pin to adjust it.`); }} className={`min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50 ${pinTarget === target ? 'border-sky-700 bg-sky-700 text-white hover:bg-sky-700' : ''}`}>Pin {target}</button>)}<button type="button" onClick={()=>previewRoute()} disabled={!ready || routing || !value.current.pickup || !value.current.destination} className="min-h-11 rounded-xl bg-gradient-to-r from-emerald-700 to-sky-700 px-4 text-[13px] font-extrabold text-white shadow-sm transition hover:brightness-105 active:scale-[.99] disabled:opacity-45">{routing ? 'Finding route…' : 'Preview route'}</button></div>
    {message && <p role="status" className="rounded-2xl border border-sky-100 bg-sky-50 p-4 text-sm leading-6 text-sky-950">{message}</p>}
    {distance !== null && <section aria-label="Route preview summary" className="rounded-2xl bg-gradient-to-br from-emerald-50 to-sky-50 p-3.5" aria-live="polite"><div className="mb-3 flex items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.14em] text-emerald-800">Route preview ready</p><p className="mt-0.5 text-xs font-medium text-slate-600">Check the road route before continuing.</p></div><span className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-extrabold text-emerald-800">Driving</span></div><div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-white/90 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Distance</p><p className="mt-1 text-lg font-black tabular-nums text-slate-950">{distance.toFixed(1)} <span className="text-xs font-bold text-slate-600">km</span></p></div><div className="rounded-xl bg-white/90 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Estimated drive</p><p className="mt-1 text-lg font-black tabular-nums text-slate-950">{estimatedDriveTime||'Unavailable'}</p></div></div><p className="mt-2 text-[11px] leading-5 text-slate-600">Time is a base driving estimate. Actual journey time may vary with traffic and road conditions.</p></section>}
    {mapError ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{mapError} <button type="button" className="min-h-10 px-2 font-bold underline" onClick={() => setRetry(n => n+1)}>Retry map</button></p> : !ready && <p role="status" className="p-3 text-sm text-slate-600">Loading map…</p>}
    </div>}
    {mapFirst&&bookingReady&&!editingRoute&&<div className="relative z-20 mx-auto my-3 max-w-xl px-4 text-center"><span className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/90 px-4 py-2 text-xs font-bold text-slate-700 shadow-md"><span className="h-2 w-2 rounded-full bg-emerald-500"/>{distance!==null?`Route ready · ${distance.toFixed(1)} km${estimatedDriveTime?` · ${estimatedDriveTime}`:''}`:'Route selected'} · Review your fare below</span></div>}
    {!mapFirst&&<div style={{height:'clamp(260px,42dvh,440px)',minHeight:260}} className="w-full overflow-hidden rounded-xl bg-slate-100">
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center text-sm text-slate-500">Loading MatMove map…</div>}>
        <MatMoveMap key={`ride-location-map:${layout}:${retry}`} center={[CENTER.lng,CENTER.lat]} zoom={13} className="h-full w-full" ariaLabel="Choose pickup and destination on the map" onMapReady={handleMapReady} onMapError={detail=>setMapError(detail||'MatMove map resources are unavailable. Retry when connected.')}/>
      </Suspense>
    </div>}
  </section>;
}
