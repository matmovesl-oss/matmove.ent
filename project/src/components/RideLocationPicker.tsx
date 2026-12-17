import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap, GeoJSONSource } from 'maplibre-gl';
import { Home, Briefcase, Check, MapPin, Crosshair, ArrowLeft, Mic, MicOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { searchMatMovePlaces, matMoveGeocodingProviderName, matMoveGeocodingProviderUrl, type MatMoveGeocodedPlace } from '@/lib/matmoveGeocoding';
import { requestMatMoveRoute, matMoveRouteModeForVehicleType, matMoveRoutingProviderName, matMoveRoutingProviderUrl } from '@/lib/matmoveRouting';
import { locationVoiceAvailable, startLocationVoice } from '@/lib/voiceLocation';

const MatMoveMap = lazy(() => import('@/components/MatMoveMap'));
type MapLibreModule = typeof import('maplibre-gl');
type RideMapMarker = import('maplibre-gl').Marker;
const ROUTE_SOURCE_ID = 'mm-ride-preview-route';
const ROUTE_CASING_LAYER_ID = 'mm-ride-preview-route-casing';
const ROUTE_LAYER_ID = 'mm-ride-preview-route';

type Point = { coords: [number, number]; address: string };
type Target = 'pickup' | 'destination';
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
export function RideLocationPicker({ onChange, userId, vehicleType = 'car', layout = 'default', onBack, onBackToSelection, bookingReady = false, bookingSheetExpanded = true, onRouteEditingChange }: { onChange: (value: TripLocations) => void; userId?: string; vehicleType?: string | null; layout?: 'default' | 'map-first'; onBack?: () => void; onBackToSelection?: () => void; bookingReady?: boolean; bookingSheetExpanded?: boolean; onRouteEditingChange?: (editing: boolean) => void }) {
  const map = useRef<MapLibreMap | null>(null);
  const mapLibreModule = useRef<MapLibreModule | null>(null);
  const markers = useRef<Partial<Record<Target, RideMapMarker>>>({});
  const routeAbort = useRef<AbortController | null>(null);
  const mapCanvasReady = useRef(false);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange;
  const value = useRef<TripLocations>({ pickup: null, destination: null, distanceKm: null });
  const generation = useRef(0);
  const tokens = useRef({ pickup: 0, destination: 0, route: 0 });
  const textsRef = useRef({ pickup: '', destination: '' });
  const timers = useRef(new Set<number>());
  const placeSearchDebounce = useRef<number | null>(null);
  const searchEpoch=useRef(0);
  const savedRef = useRef<SavedPlace[]>([]);
  const saveBusy = useRef(false);
  const [texts, setTexts] = useState({ pickup: '', destination: '' });
  const [activeTarget, setActiveTarget] = useState<Target>('pickup');
  const activeTargetRef = useRef<Target>('pickup');
  const mapPinningEnabledRef = useRef(true);
  const selectTarget = (target: Target) => { activeTargetRef.current = target; setActiveTarget(target); };
  const [voiceTarget, setVoiceTarget] = useState<Target | null>(null);
  const [ready, setReady] = useState(false);
  const placeSearchAbort = useRef<AbortController | null>(null);
  const voiceCancelRef = useRef<(() => void) | null>(null);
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
  const [results, setResults] = useState<{ target: Target; items: MatMoveGeocodedPlace[] } | null>(null);
  const [matmovePlaces,setMatmovePlaces]=useState<MatMovePlace[]>([]);
  const [showRoutePreview, setShowRoutePreview] = useState(false);
  const [saved, setSaved] = useState<SavedPlace[]>([]);
  const [savedLoading, setSavedLoading] = useState(!!userId);
  const [savedError, setSavedError] = useState('');
  const [saving, setSaving] = useState(false);
  const [preferencesRetry, setPreferencesRetry] = useState(0);

  const emit = () => onChangeRef.current({ ...value.current });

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
      for (const marker of Object.values(markers.current)) marker?.remove();
      markers.current = {};
      setMapReady(false);
      setLocating(false);
      setReady(false);
      return;
    }

    map.current = instance;
    if (layout === 'map-first') {
      instance.on('click', event => {
        if (!mapPinningEnabledRef.current) return;
        const target = activeTargetRef.current;
        selectCoordinates(target, [event.lngLat.lng, event.lngLat.lat]);
        if (target === 'pickup') {
          selectTarget('destination');
          setMessage('Pickup pinned. Tap the map again to choose your drop-off.');
        } else {
          setMessage('Drop-off pinned. Drag either pin to fine-tune the route.');
        }
      });
    }
    void import('maplibre-gl').then(module => {
      if (map.current !== instance) return;
      mapLibreModule.current = module;
      mapCanvasReady.current = true;
      setMapReady(true);
      setReady(true);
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
        // The map can still be pinned directly when the optional curated directory is unavailable.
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
    routeAbort.current?.abort();routeAbort.current=null;
    tokens.current.route++; value.current.distanceKm = null;
    setDistance(null); setEstimatedDriveTime(null); setRouting(false); removeRouteOverlay();
  };
  const invalidate = (target: Target, text: string) => {
    if(placeSearchDebounce.current!==null){window.clearTimeout(placeSearchDebounce.current);placeSearchDebounce.current=null;}
    placeSearchAbort.current?.abort(); placeSearchAbort.current = null;
    setEditingRoute(true);
    onRouteEditingChange?.(true);
    searchEpoch.current++;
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
    setMessage('');
  }

  function later(callback: () => void, ms = 12000) {
    const id = window.setTimeout(() => { timers.current.delete(id); callback(); }, ms);
    timers.current.add(id); return () => { window.clearTimeout(id); timers.current.delete(id); };
  }
  function putPoint(target: Target, point: Point) {
    if(!validCoords(point.coords)){setMessage('This location could not be confirmed. Choose another result.');return;}
    if(placeSearchDebounce.current!==null){window.clearTimeout(placeSearchDebounce.current);placeSearchDebounce.current=null;}
    placeSearchAbort.current?.abort();placeSearchAbort.current=null;
    searchEpoch.current++;
    tokens.current[target]++;
    value.current[target] = point; textsRef.current[target] = point.address;
    setTexts({ ...textsRef.current }); setResults(null); setSearching(null); setShowRoutePreview(false); clearRoute();
    const position = { lat: point.coords[1], lng: point.coords[0] };
    const maplibre = mapLibreModule.current;
    if (map.current && maplibre) {
      if (!markers.current[target]) {
        const markerColour = target === 'pickup' ? '#059669' : '#dc2626';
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
      map.current.easeTo({ center: [point.coords[0], point.coords[1]], zoom: Math.max(map.current.getZoom(), 15), duration: 650 });
    }
    emit();
  }
  function selectCoordinates(target: Target, coords: [number, number]) {
    if(!validCoords(coords)){setMessage('Your location could not be confirmed. Search or place a map pin.');return;}
    const fallback = `Pinned location · ${coords[1].toFixed(6)}, ${coords[0].toFixed(6)}`;
    putPoint(target, { coords, address: fallback });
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
      report('Location is unavailable in this browser. Enter your pickup manually.', true);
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
        report('Could not confirm your location. Try again or enter pickup manually.', true);
        return;
      }

      // A pickup needs a useful position, not merely a city-level network estimate.
      const accuracyLimit = networkFallback ? 500 : 250;
      if (accuracy > accuracyLimit) {
        report('Your location is not accurate enough yet. Try again or enter pickup manually.', true);
        return;
      }

      report('Pickup set to your current location.', true);
      putPoint('pickup', { coords, address: 'Current location' });
      if (explicit) {
        selectTarget('destination');
        setMessage('Live pickup pinned. Tap the map to choose your drop-off.');
      }
    };

    const retryWithNetworkLocation = (reason: GeolocationPositionError) => {
      if (!isCurrent() || finished) return;
      if (reason.code === 1) {
        report('Chrome could not access your iPhone location. Check Settings → Privacy & Security → Location Services → Chrome, then retry. You can also search for your pickup manually.', true);
        return;
      }
      report('GPS is taking longer than expected. Trying the phone’s network-assisted location…');
      try {
        navigator.geolocation.getCurrentPosition(
          position => acceptPosition(position, true),
          fallbackError => {
            if (!isCurrent() || finished) return;
            report(fallbackError.code === 1
              ? 'Chrome could not access your iPhone location. Check iPhone Location Services for Chrome, then retry or search for your pickup manually.'
              : fallbackError.code === 3
                ? 'Location timed out. Try again or enter pickup manually.'
                : 'Your phone could not provide a location. Check device Location Services or enter pickup manually.', true);
          },
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 }
        );
      } catch {
        report('Could not start location. Check device settings or enter pickup manually.', true);
      }
    };

    try {
      navigator.geolocation.getCurrentPosition(
        position => acceptPosition(position),
        retryWithNetworkLocation,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    } catch {
      report('Could not start location in Chrome. Check iPhone Location Services for Chrome, then retry or enter pickup manually.', true);
    }
  }

  useEffect(()=>{
    if(!map.current||layout!=='map-first')return;
    const center=map.current.getCenter();
    map.current.resize();
    if(center)map.current.setCenter(center);
  },[bookingReady,bookingSheetExpanded,editingRoute,layout]);

  useEffect(() => {
    setReady(false);
    setMapError('');
    return () => {
      generation.current++;
      tokens.current.pickup++; tokens.current.destination++; tokens.current.route++;
      if(placeSearchDebounce.current!==null){window.clearTimeout(placeSearchDebounce.current);placeSearchDebounce.current=null;}
      placeSearchAbort.current?.abort();placeSearchAbort.current=null;
      routeAbort.current?.abort();routeAbort.current=null;
      for (const timer of timers.current) window.clearTimeout(timer); timers.current.clear();
      voiceCancelRef.current?.(); voiceCancelRef.current = null;
      removeRouteOverlay();
      for (const marker of Object.values(markers.current)) marker?.remove();
      markers.current = {};
      map.current = null;
      mapLibreModule.current = null;
      mapCanvasReady.current = false;
      setMapReady(false);
      setReady(false);
      setSearching(null);
    };
  }, [retry]);

  useEffect(() => {
    if (!mapReady || !map.current || !mapLibreModule.current) return;
    for (const target of ['pickup','destination'] as Target[]) {
      if (value.current[target]) putPoint(target, value.current[target]!);
    }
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

  function typeAddress(target:Target,text:string){
    invalidate(target,text);
    setShowRoutePreview(false);
    setMessage('');
    if(text.trim().length>=3){
      setSearching(target);
      placeSearchDebounce.current=window.setTimeout(()=>{
        placeSearchDebounce.current=null;
        void searchAddress(target);
      },420);
    }
  }

  function speakAddress(target: Target) {
    if (voiceTarget === target) {
      voiceCancelRef.current?.();
      voiceCancelRef.current = null;
      setVoiceTarget(null);
      return;
    }
    voiceCancelRef.current?.();
    selectTarget(target);
    setMessage('');
    if (!locationVoiceAvailable()) {
      const userAgent = navigator.userAgent || '';
      const isIOS = /iPhone|iPad|iPod/i.test(userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      document.getElementById(`mm-${target}-address`)?.focus();
      setMessage(isIOS
        ? `To speak your ${target}, tap the microphone on your iPhone keyboard. Your spoken words will fill this field for MatMove to search.`
        : 'Voice recognition is not supported in this browser. You can type the address instead.');
      return;
    }
    setVoiceTarget(target);
    voiceCancelRef.current = startLocationVoice({
      onText: transcript => typeAddress(target, transcript),
      onMessage: setMessage,
      onEnd: () => {
        voiceCancelRef.current = null;
        setVoiceTarget(null);
      },
    });
  }

  async function searchAddress(target: Target, savedPlace?: SavedPlace) {
    const query = (savedPlace?.address || textsRef.current[target]).trim();
    if (query.length < 3) {
      setMessage('Enter at least three characters, including the area or landmark.');
      return;
    }

    invalidate(target, query);
    const token = tokens.current[target], ownGeneration = generation.current;
    const controller = new AbortController();
    placeSearchAbort.current = controller;
    const valid = () => generation.current === ownGeneration &&
      tokens.current[target] === token && placeSearchAbort.current === controller;
    setSearching(target);
    setResults(null);
    setMessage('');
    let completed = false;
    const stopTimeout = later(() => {
      if (!valid()) return;
      completed = true;
      controller.abort();
      setSearching(null);
      setMessage('Place search timed out. Try again.');
    }, 12000);

    try {
      const center = map.current?.getCenter();
      const items = await searchMatMovePlaces(query, {
        bias: center ? { lat: center.lat, lng: center.lng } : undefined,
        signal: controller.signal,
      });
      stopTimeout();
      if (completed || !valid()) return;
      completed = true;
      setResults({ target, items });
      setSearching(null);
      setMessage(items.length ? '' : 'No matching places. Try another spelling.');
    } catch (error) {
      stopTimeout();
      if (completed || !valid() || (error instanceof Error && error.name === 'AbortError')) return;
      completed = true;
      setSearching(null);
      setMessage(error instanceof Error
        ? error.message
        : 'Place search is unavailable. Check your connection and retry.');
    } finally {
      stopTimeout();
      if (placeSearchAbort.current === controller) placeSearchAbort.current = null;
      if (generation.current === ownGeneration && tokens.current[target] === token) setSearching(null);
    }
  }

  function useSaved(target: Target, place: SavedPlace) {
    if (place.latitude !== null && place.longitude !== null && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)) {
      putPoint(target, { address: place.address, coords: [place.longitude, place.latitude] });
      setMessage('');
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
      setMessage(`${kind === 'home' ? 'Home' : 'Work'} saved.`);
    } catch (error: any) {
      if (generation.current === ownGeneration) { setSavedError(error.message || 'Could not save the address.'); setMessage('Your locations are still selected. Retry saving.'); }
    } finally { saveBusy.current = false; if (generation.current === ownGeneration) setSaving(false); }
  }
  function previewRoute() {
    const { pickup, destination } = value.current;
    if (!map.current || !mapLibreModule.current || !pickup || !destination || !validCoords(pickup.coords) || !validCoords(destination.coords)) { setMessage('Choose pickup and destination first.'); return; }
    if(Math.abs(pickup.coords[0]-destination.coords[0])<1e-7&&Math.abs(pickup.coords[1]-destination.coords[1])<1e-7){setMessage('Choose two different locations.');return;}
    clearRoute(); setShowRoutePreview(false); emit(); const token = tokens.current.route, ownGeneration = generation.current;
    const controller = new AbortController(); routeAbort.current = controller;
    setRouting(true); setMessage('Finding route…'); let completed = false;
    const isCurrent = () => generation.current === ownGeneration && tokens.current.route === token;
    const stopTimeout = later(() => {
      if (isCurrent()) {
        completed = true; controller.abort(); routeAbort.current = null;
        setRouting(false); setMessage('Route request timed out. Try again.');
      }
    }, 15000);

    void requestMatMoveRoute(
      { lat: pickup.coords[1], lng: pickup.coords[0] },
      { lat: destination.coords[1], lng: destination.coords[0] },
      { signal: controller.signal, mode: matMoveRouteModeForVehicleType(vehicleType) },
    ).then(route => {
      stopTimeout();
      if (completed || !isCurrent()) return;
      completed = true; setRouting(false);
      if (route.coordinates.length < 2 || !map.current || !mapLibreModule.current) {
        routeAbort.current = null;
        setMessage('No road route found. Check the selected locations and retry.');
        return;
      }
      const feature = {
        type: 'Feature' as const,
        properties: { source: matMoveRoutingProviderName + ' / OpenStreetMap road route' },
        geometry: { type: 'LineString' as const, coordinates: route.coordinates },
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
      const bounds = new mapLibreModule.current.LngLatBounds(pickup.coords, pickup.coords);
      bounds.extend(destination.coords);
      route.coordinates.forEach(coordinate => bounds.extend(coordinate));
      map.current.fitBounds(bounds, { padding: { top: 92, right: 36, bottom: 318, left: 36 }, duration: 700, maxZoom: 15 });
      value.current.distanceKm = route.distanceKm;
      setDistance(route.distanceKm);
      setEstimatedDriveTime(formatEstimatedDriveTime(route.durationSeconds * 1000));
      routeAbort.current = null;
      setMessage('');
      setEditingRoute(true);
      setShowRoutePreview(true);
      setLocationSheetSnap('collapsed');
      onRouteEditingChange?.(true);
      emit();
    }).catch(error => {
      stopTimeout();
      if (routeAbort.current === controller) routeAbort.current = null;
      if (completed || !isCurrent() || error?.name === 'AbortError') return;
      completed = true;
      setRouting(false);
      setMessage(error instanceof Error ? error.message : 'Road routing is unavailable. Check your connection and retry.');
    });
  }

  const mapFirst = layout === 'map-first';
  const routePreviewReady = Boolean(showRoutePreview && editingRoute && value.current.pickup && value.current.destination && distance !== null && !routing);
  useEffect(() => {
    mapPinningEnabledRef.current = mapFirst && editingRoute && !routePreviewReady;
  }, [mapFirst, editingRoute, routePreviewReady]);
  return <section className={mapFirst?"fixed inset-0 z-30 h-[100dvh] w-full overflow-hidden bg-[#e9eef1]":"relative z-10 w-full min-w-0 space-y-3 rounded-2xl border bg-white p-3 sm:p-4"} aria-label="Trip locations">
    {mapFirst&&<div className="absolute inset-0 z-0 w-full overflow-hidden bg-[#e9eef1]">
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center bg-slate-100 text-sm text-slate-500">Loading MatMove map…</div>}>
        <MatMoveMap key={`ride-location-map:${layout}:${retry}`} center={[CENTER.lng,CENTER.lat]} zoom={13} className="h-full w-full" ariaLabel="Choose pickup and destination on the map" onMapReady={handleMapReady} onMapError={detail=>setMapError(detail||'MatMove map resources are unavailable. Retry when connected.')}/>
      </Suspense>
    </div>}
    {mapFirst&&onBack&&<button type="button" onClick={onBack} aria-label="Back to Home" title="Back to Home" className="fixed left-4 top-[calc(env(safe-area-inset-top)+14px)] z-[60] flex h-12 w-12 items-center justify-center rounded-2xl border border-white/90 bg-white/92 text-slate-900 shadow-xl backdrop-blur-md transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><ArrowLeft size={21} strokeWidth={2.5}/></button>}
    {mapFirst&&editingRoute&&!routePreviewReady&&<>
      <div className="absolute left-[4.5rem] right-4 top-[calc(env(safe-area-inset-top)+14px)] z-50 flex justify-end">
        <div className="flex items-center gap-1 rounded-2xl border border-white/80 bg-white/95 p-1 shadow-xl backdrop-blur-xl">
          <button type="button" aria-pressed={activeTarget==='pickup'} onClick={()=>selectTarget('pickup')} className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-extrabold transition ${activeTarget==='pickup'?'bg-emerald-50 text-emerald-800':'text-slate-600 hover:bg-slate-50'}`}><span className="h-2 w-2 rounded-full bg-emerald-600"/>Pickup</button>
          <button type="button" aria-pressed={activeTarget==='destination'} onClick={()=>selectTarget('destination')} className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-extrabold transition ${activeTarget==='destination'?'bg-rose-50 text-rose-800':'text-slate-600 hover:bg-slate-50'}`}><span className="h-2 w-2 rounded-full bg-rose-600"/>Drop-off</button>
          <button type="button" disabled={!mapReady||locating} onClick={()=>{selectTarget('pickup');locate(true);}} aria-label="Use live location for pickup" title="Use my current location" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-800 transition hover:bg-sky-100 disabled:opacity-40"><Crosshair size={18}/></button>
        </div>
      </div>
      <p className="pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top)+68px)] z-40 -translate-x-1/2 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 text-[10px] font-bold text-slate-600 shadow-lg backdrop-blur">Tap map to place {activeTarget==='pickup'?'pickup':'drop-off'} · Drag to adjust</p>
    </>}
    {mapFirst&&bookingReady&&!editingRoute&&<div className="absolute left-4 right-4 top-[calc(env(safe-area-inset-top)+72px)] z-20 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/95 p-3 shadow-lg backdrop-blur"><div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">Route selected</p><p className="truncate text-xs font-bold text-slate-800">From: {textsRef.current.pickup||'Pickup selected'}</p><p className="truncate text-xs text-slate-500">To: {textsRef.current.destination||'Destination selected'}</p>{distance!==null&&<p className="mt-1 text-xs font-extrabold text-sky-800">{distance.toFixed(1)} km · {estimatedDriveTime||'Drive time unavailable'}</p>}</div>{onBackToSelection&&<button type="button" onClick={()=>{setEditingRoute(true);onRouteEditingChange?.(true);onBackToSelection();}} className="min-h-10 shrink-0 rounded-xl bg-sky-50 px-3 text-xs font-extrabold text-sky-800">Edit route</button>}</div>}
    {(!mapFirst||!bookingReady||editingRoute)&&<div id={mapFirst?'mm-ride-location-sheet':undefined} data-snap-state={mapFirst?locationSheetSnap:undefined} className={mapFirst?'mm-ride-location-sheet fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-none min-w-0 overflow-visible rounded-t-[2rem] border border-white/80 bg-white/95 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-18px_50px_rgba(15,23,42,.22)] backdrop-blur-2xl sm:px-6':"relative z-20 space-y-3 rounded-2xl border bg-white p-3 sm:p-4"} style={mapFirst?{height:locationSheetDragging?'clamp(164px,calc('+locationDragStartHeight.current+'px - '+locationDragDelta+'px),min(88dvh,820px))':routePreviewReady&&locationSheetSnap==='collapsed'?'292px':locationSheetSnap==='expanded'?'min(88dvh,820px)':locationSheetSnap==='half'?'min(68dvh,460px)':'164px',maxHeight:'min(88dvh,820px)',transition:locationSheetDragging?'none':'height 260ms cubic-bezier(.22,1,.36,1)',willChange:'height'}:undefined}>
      
      {mapFirst&&<><button type="button" aria-controls="mm-ride-location-sheet" aria-expanded={locationSheetSnap!=='collapsed'} aria-label={locationSheetSnap==='collapsed'?'Expand Plan your ride panel':locationSheetSnap==='half'?'Expand or reduce Plan your ride panel':'Reduce Plan your ride panel'} onPointerDown={event=>{locationWasDragged.current=false;locationPointerStart.current=event.clientY;const max=Math.min(window.innerHeight*.88,820),half=Math.min(max,Math.max(320,window.innerHeight*.68));locationDragStartHeight.current=routePreviewReady&&locationSheetSnap==='collapsed'?292:locationSheetSnap==='expanded'?max:locationSheetSnap==='half'?half:164;setLocationSheetDragging(true);setLocationDragDelta(0);event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{if(locationPointerStart.current!==null){const max=Math.min(window.innerHeight*.88,820),delta=event.clientY-locationPointerStart.current;setLocationDragDelta(Math.max(locationDragStartHeight.current-max,Math.min(locationDragStartHeight.current-164,delta)));}}} onPointerUp={event=>{const startY=locationPointerStart.current;if(startY===null)return;const delta=event.clientY-startY;if(Math.abs(delta)>6){locationWasDragged.current=true;const max=Math.min(window.innerHeight*.88,820),half=Math.min(max,Math.max(320,window.innerHeight*.68)),height=Math.max(164,Math.min(max,locationDragStartHeight.current-delta)),snaps=[{position:'collapsed' as const,height:routePreviewReady?292:164},{position:'half' as const,height:half},{position:'expanded' as const,height:max}];snaps.sort((a,b)=>Math.abs(a.height-height)-Math.abs(b.height-height));setLocationSheetSnap(snaps[0].position);}locationPointerStart.current=null;setLocationDragDelta(0);setLocationSheetDragging(false);}} onPointerCancel={()=>{locationPointerStart.current=null;setLocationDragDelta(0);setLocationSheetDragging(false);}} onClick={()=>{if(locationWasDragged.current){locationWasDragged.current=false;return;}setLocationSheetSnap(value=>value==='collapsed'?'half':value==='half'?'expanded':'collapsed');}} className="mx-auto mb-2 flex h-7 w-20 touch-none select-none items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><span className="h-1.5 w-12 rounded-full bg-slate-300"/></button><div className="sticky top-0 z-20 -mx-4 mb-3 flex items-center justify-between gap-3 bg-white/95 px-4 pb-1 pt-1 backdrop-blur sm:-mx-6 sm:px-6"><h2 className="text-lg font-black tracking-tight text-slate-950">Plan your ride</h2></div></>}
      {routePreviewReady ? (
        <div className="space-y-2 px-1" aria-label="Route preview summary">
          <div className="flex min-w-0 items-center gap-3"><span className="h-3 w-3 shrink-0 rounded-full bg-emerald-600 ring-4 ring-emerald-100"/><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Pickup</p><p className="truncate text-sm font-bold text-slate-900">{value.current.pickup?.address}</p></div></div>
          <div className="flex min-w-0 items-center gap-3"><span className="h-3 w-3 shrink-0 rounded-full bg-red-600 ring-4 ring-red-100"/><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Destination</p><p className="truncate text-sm font-bold text-slate-900">{value.current.destination?.address}</p></div></div>
          <div className="flex items-center justify-between pt-1"><p className="text-sm font-extrabold text-sky-800">{distance?.toFixed(1)} km <span className="text-slate-400">·</span> {estimatedDriveTime||'Time unavailable'}</p><button type="button" onClick={()=>{setShowRoutePreview(false);setLocationSheetSnap('half');setMessage('');}} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600 hover:bg-slate-100">Edit</button></div>
          <button type="button" onClick={()=>{setEditingRoute(false);onRouteEditingChange?.(false);}} className="min-h-12 w-full rounded-2xl bg-emerald-600 px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[.99]">Continue</button>
        </div>
      ) : (
        <>
          {savedError&&<p role="alert" className="mb-2 text-xs text-rose-700">Saved places unavailable. <button type="button" className="min-h-11 px-2 font-bold underline" onClick={()=>setPreferencesRetry(n=>n+1)}>Retry</button></p>}
          <div className="space-y-3">
            {(['pickup','destination'] as Target[]).map(target=>{
              const query=texts[target].trim().toLocaleLowerCase('en');
              const verified=query.length>=2?matmovePlaces.filter(place=>[place.name,place.address,place.city,place.region,place.country_code].some(part=>String(part||'').toLocaleLowerCase('en').includes(query))).slice(0,4):[];
              const hasSuggestions=verified.length>0||results?.target===target||searching===target;
              return <div key={target} className={`relative min-w-0 ${hasSuggestions?'z-[70]':'z-10'}`}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={'mm-'+target+'-address'} className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-500">{target}</label>
                  <button type="button" onClick={() => speakAddress(target)} disabled={voiceTarget !== null && voiceTarget !== target} aria-label={voiceTarget === target ? `Stop speaking ${target}` : `Speak ${target}`} aria-pressed={voiceTarget === target} title={voiceTarget === target ? 'Listening' : `Speak ${target}`} className={`inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full p-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 disabled:opacity-40 ${voiceTarget === target ? 'bg-sky-100 text-sky-800' : 'text-sky-700 hover:bg-sky-50'}`}>
                    <span className="sr-only">{voiceTarget === target ? `Stop speaking ${target}` : `Speak ${target}`}</span>
                    {voiceTarget === target ? <MicOff size={15}/> : <Mic size={15}/>}
                  </button>
                </div>
                <div className="relative">
                  <input id={'mm-'+target+'-address'} aria-label={target==='pickup'?'Pickup address':'Destination address'} type="search" autoComplete="off" value={texts[target]} maxLength={300} placeholder={target==='pickup'?'Current location or enter pickup':'Where to?'} onFocus={()=>selectTarget(target)} onChange={e=>typeAddress(target,e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){if(placeSearchDebounce.current!==null){window.clearTimeout(placeSearchDebounce.current);placeSearchDebounce.current=null;}placeSearchAbort.current?.abort();placeSearchAbort.current=null;tokens.current[target]++;setResults(null);setSearching(null);setMessage('');}else if(e.key==='Enter'){e.preventDefault();if(placeSearchDebounce.current!==null){window.clearTimeout(placeSearchDebounce.current);placeSearchDebounce.current=null;}void searchAddress(target);}}} className={`min-h-14 w-full min-w-0 rounded-2xl border border-slate-200 bg-white py-3 pl-4 pr-4 text-base font-semibold text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100`}/>
                </div>
                {hasSuggestions&&<div className="absolute left-0 right-0 top-full z-[80] mt-2 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-2xl" role="listbox" aria-label={target==='pickup'?'Pickup address suggestions':'Destination address suggestions'}>
                  {searching===target&&<p role="status" className="px-3 py-3 text-xs font-medium text-slate-500">Searching places…</p>}
                  {verified.map(place=><button key={'verified-'+place.id} type="button" role="option" aria-selected="false" onClick={()=>{chooseMatMovePlace(target,place);setMessage('');}} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"><MapPin size={17} className="shrink-0 text-emerald-700"/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-900">{place.name}</span><span className="block truncate text-xs text-slate-500">{[place.address,place.city,place.region].filter(Boolean).join(', ')}</span></span></button>)}
                  {results?.target===target&&results.items.map(item=><button key={'search-'+item.id} type="button" role="option" aria-selected="false" onClick={()=>{putPoint(target,{address:item.label,coords:item.coordinates});setMessage('');}} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"><MapPin size={17} className="shrink-0 text-sky-700"/><span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{item.label}</span></button>)}
                  {results?.target===target&&results.items.length===0&&verified.length===0&&<p className="px-3 py-3 text-xs text-slate-500">No matching places. Try another spelling.</p>}
                  {results?.target===target&&results.items.length>0&&<p className="px-3 pb-2 pt-1 text-[10px] text-slate-400">Search by <a href={matMoveGeocodingProviderUrl} target="_blank" rel="noreferrer" className="underline">{matMoveGeocodingProviderName}</a></p>}
                </div>}
              </div>;
            })}
          </div>
          {saved.length>0&&<div className="flex flex-wrap items-center gap-2 pt-1" aria-label="Saved places">
            <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Saved</span>
            {saved.map(place=>{const PlaceIcon=place.kind==='home'?Home:Briefcase;return <button key={place.kind} type="button" disabled={!ready||savedLoading||!!savedError} onClick={()=>useSaved(activeTarget,place)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-bold capitalize text-slate-700 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50"><PlaceIcon size={14}/>{place.kind==='home'?'Home':'Work'}</button>;})}
          </div>}
          {userId&&value.current[activeTarget]&&<div className="flex flex-wrap items-center gap-2 pt-1" aria-label="Save selected location">
            {(['home','work'] as const).map(kind=>{const existing=saved.find(place=>place.kind===kind),PlaceIcon=kind==='home'?Home:Briefcase;return <button key={'save-'+kind} type="button" disabled={saving||savedLoading||!!savedError} onClick={()=>void savePlace(activeTarget,kind)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"><PlaceIcon size={13}/>{existing?'Update':'Save'} {kind}</button>;})}
          </div>}
          {message&&<p role="status" className="mt-2 text-xs leading-5 text-rose-700">{message}</p>}
          <button type="button" onClick={()=>previewRoute()} disabled={!ready||routing||!value.current.pickup||!value.current.destination} className="mt-3 min-h-[52px] w-full rounded-2xl bg-gradient-to-r from-emerald-600 to-sky-600 px-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-900/10 transition hover:brightness-105 active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-45">{routing?'Finding route…':'Preview route'}</button>
          {mapError?<p role="alert" className="mt-2 text-xs text-rose-700">{mapError} <button type="button" className="min-h-11 px-2 font-bold underline" onClick={()=>setRetry(n=>n+1)}>Retry map</button></p>:!ready&&<p role="status" className="mt-2 text-xs text-slate-500">Loading map…</p>}
        </>
      )}
    </div>}
    {mapFirst&&bookingReady&&!editingRoute&&<div className="relative z-20 mx-auto my-3 max-w-xl px-4 text-center"><span className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/90 px-4 py-2 text-xs font-bold text-slate-700 shadow-md"><span className="h-2 w-2 rounded-full bg-emerald-500"/>{distance!==null?`Route ready · ${distance.toFixed(1)} km${estimatedDriveTime?` · ${estimatedDriveTime}`:''}`:'Route selected'} · Review your fare below</span></div>}
    {!mapFirst&&<div style={{height:'clamp(260px,42dvh,440px)',minHeight:260}} className="w-full overflow-hidden rounded-xl bg-slate-100">
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center text-sm text-slate-500">Loading MatMove map…</div>}>
        <MatMoveMap key={`ride-location-map:${layout}:${retry}`} center={[CENTER.lng,CENTER.lat]} zoom={13} className="h-full w-full" ariaLabel="Choose pickup and destination on the map" onMapReady={handleMapReady} onMapError={detail=>setMapError(detail||'MatMove map resources are unavailable. Retry when connected.')}/>
      </Suspense>
    </div>}
  </section>;
}
