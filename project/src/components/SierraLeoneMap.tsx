import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type mapboxgl from 'mapbox-gl';
import { MATMOVE_VEHICLE_ASSETS } from '@/components/VehicleArtwork';

type MapboxModule = typeof import('mapbox-gl');
type Coordinate = [number, number];
type Place = { name: string; region: string; coordinates: Coordinate };
type RoutePreset = { label: string; from: string; to: string; vehicle: 'car' | 'keke' | 'van' | 'okada'; detail: string };

const places: Place[] = [
  { name: 'Freetown', region: 'Western Area', coordinates: [-13.236, 8.487] },
  { name: 'Waterloo', region: 'Western Area', coordinates: [-13.071, 8.339] },
  { name: 'Hastings', region: 'Western Area', coordinates: [-13.136926, 8.379939] },
  { name: 'Aberdeen', region: 'Western Area', coordinates: [-13.28493, 8.49117] },
  { name: 'Lumley', region: 'Western Area', coordinates: [-13.269756, 8.460628] },
  { name: 'Port Loko', region: 'North West', coordinates: [-12.787, 8.766] },
  { name: 'Makeni', region: 'North', coordinates: [-12.044, 8.886] },
  { name: 'Bo', region: 'South', coordinates: [-11.738, 7.965] },
  { name: 'Kenema', region: 'East', coordinates: [-11.19, 7.877] },
  { name: 'Koidu', region: 'East', coordinates: [-10.971, 8.644] },
  { name: 'Kabala', region: 'North', coordinates: [-11.553, 9.589] },
  { name: 'Moyamba', region: 'South', coordinates: [-12.748165, 8.192017] },
  { name: 'Pujehun', region: 'South', coordinates: [-11.720833, 7.358056] },
  { name: 'Lunsar', region: 'North West', coordinates: [-12.535, 8.684] },
];

// The public landing-page showcase intentionally uses a car marker for every regional route.
export const SIERRA_LEONE_ROUTE_PRESETS: RoutePreset[] = [
  { label: 'FREETOWN → BO', from: 'Freetown', to: 'Bo', vehicle: 'car', detail: 'A long-distance road route from the Western Area to Bo' },
  { label: 'FREETOWN → MAKENI', from: 'Freetown', to: 'Makeni', vehicle: 'car', detail: 'A northern road connection to Bombali District' },
  { label: 'FREETOWN → KENEMA', from: 'Freetown', to: 'Kenema', vehicle: 'car', detail: 'An eastern road journey to Kenema District' },
  { label: 'BO → KENEMA', from: 'Bo', to: 'Kenema', vehicle: 'car', detail: 'A regional road route between Bo and Kenema' },
  { label: 'MAKENI → KONO', from: 'Makeni', to: 'Koidu', vehicle: 'car', detail: 'A road route from Makeni toward Kono District and Koidu' },
];

const vehicleImages: Record<RoutePreset['vehicle'], string> = {
  car: MATMOVE_VEHICLE_ASSETS.car,
  keke: MATMOVE_VEHICLE_ASSETS.keke,
  van: MATMOVE_VEHICLE_ASSETS.van,
  okada: MATMOVE_VEHICLE_ASSETS.bike,
};

export function vehicleMarkerMarkup(vehicle: RoutePreset['vehicle']): string {
  return '<span class="mm-sl-route-vehicle-core"><img src="' + vehicleImages[vehicle] + '" alt="" /></span>';
}

function vehicleLabel(vehicle: RoutePreset['vehicle']): string {
  if (vehicle === 'keke') return 'Kekeh / tricycle';
  if (vehicle === 'van') return 'Delivery van';
  if (vehicle === 'okada') return 'Okada motorcycle';
  return 'Car / taxi';
}

const emptyFeatureCollection = { type: 'FeatureCollection' as const, features: [] as any[] };
const findPlace = (name: string) => places.find((place) => place.name === name)!;
const loadMapbox = async (): Promise<MapboxModule> => {
  const [module] = await Promise.all([import('mapbox-gl'), import('mapbox-gl/dist/mapbox-gl.css')]);
  return module;
};
const validLine = (coordinates: unknown): coordinates is Coordinate[] =>
  Array.isArray(coordinates) && coordinates.length >= 2 && coordinates.every(
    (point) => Array.isArray(point) && point.length >= 2 &&
      Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
      Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90,
  );
const radians = (value: number) => value * Math.PI / 180;
function orientRouteVehicle(marker: mapboxgl.Marker, mapInstance: mapboxgl.Map, from: Coordinate, to: Coordinate) {
  const image = marker.getElement().querySelector('img');
  if (!image) return;
  const start = mapInstance.project(from);
  const end = mapInstance.project(to);
  const angle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
  image.style.transformOrigin = 'center';
  image.style.transform = `rotate(${angle}deg) scaleX(-1)`;
}

const distance = (a: Coordinate, b: Coordinate) => {
  const lat1 = radians(a[1]), lat2 = radians(b[1]);
  const dLat = lat2 - lat1, dLon = radians(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

type DistrictFeature = {
  type: 'Feature';
  id: string;
  properties: { district_name: string; district_code: string; province_name: string };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: any };
};
type DistrictCollection = { type: 'FeatureCollection'; features: DistrictFeature[] };
export type MatMoveMapService = 'Rides' | 'Delivery' | 'Cargo' | 'Travel';

const DISTRICT_NAMES = ['Kambia','Karene','Koinadugu','Falaba','Bombali','Port Loko','Western Area Urban','Western Area Rural','Tonkolili','Kono','Kailahun','Moyamba','Bo','Bonthe','Pujehun','Kenema'];
const SERVICE_DETAILS: Record<MatMoveMapService,string> = {
  Rides: 'Passenger journeys between towns and local destinations',
  Delivery: 'Local item collection and delivery requests',
  Cargo: 'Larger loads and goods movement',
  Travel: 'Longer-distance travel and destination planning'
};
function districtRings(feature: DistrictFeature): number[][][] {
  const geometry=feature.geometry;
  return geometry.type==='Polygon'?geometry.coordinates:geometry.coordinates.flat(1);
}
function districtBounds(features:DistrictFeature[]) {
  let minLon=180,maxLon=-180,minLat=90,maxLat=-90;
  for(const feature of features)for(const ring of districtRings(feature))for(const point of ring){
    if(!Array.isArray(point)||!Number.isFinite(point[0])||!Number.isFinite(point[1]))continue;
    minLon=Math.min(minLon,point[0]);maxLon=Math.max(maxLon,point[0]);minLat=Math.min(minLat,point[1]);maxLat=Math.max(maxLat,point[1]);
  }
  return {minLon,maxLon,minLat,maxLat};
}
function projectDistrictPoint(point:Coordinate,bounds:ReturnType<typeof districtBounds>,width=440,height=470) {
  const spanLon=Math.max(.001,bounds.maxLon-bounds.minLon),spanLat=Math.max(.001,bounds.maxLat-bounds.minLat);
  const scale=Math.min((width-52)/spanLon,(height-48)/spanLat);
  const usedWidth=spanLon*scale,usedHeight=spanLat*scale;
  return {x:(width-usedWidth)/2+(point[0]-bounds.minLon)*scale,y:(height-usedHeight)/2+(bounds.maxLat-point[1])*scale};
}
function districtPath(feature:DistrictFeature,bounds:ReturnType<typeof districtBounds>) {
  return districtRings(feature).map(ring=>ring.map((point,i)=>{
    const p=projectDistrictPoint(point as Coordinate,bounds);
    return (i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2);
  }).join(' ')+' Z').join(' ');
}
function StaticSierraLeoneMap({districts,origin,destination,selectedDistrict,onSelectDistrict,hoveredDistrict,onHoverDistrict,zoom,reducedMotion}:{districts:DistrictFeature[];origin:Place;destination:Place;selectedDistrict:string;onSelectDistrict:(name:string)=>void;hoveredDistrict:string|null;onHoverDistrict:(name:string|null)=>void;zoom:number;reducedMotion:boolean}) {
  const bounds=useMemo(()=>districts.length?districtBounds(districts):null,[districts]);
  if(!bounds)return <div className="mm-sierra-map-empty" role="status">Loading the official Sierra Leone district boundaries…</div>;
  const towns=[origin,destination,...places.filter(place=>['Freetown','Bo','Makeni','Kenema','Koidu','Waterloo'].includes(place.name))];
  const routeStart=projectDistrictPoint(origin.coordinates,bounds);
  const routeEnd=projectDistrictPoint(destination.coordinates,bounds);
  const routePath=`M ${routeStart.x} ${routeStart.y} Q ${(routeStart.x+routeEnd.x)/2} ${Math.min(routeStart.y,routeEnd.y)-34} ${routeEnd.x} ${routeEnd.y}`;
  const routeMidpoint={x:(routeStart.x+routeEnd.x)/2,y:(routeStart.y+routeEnd.y)/2-17};
  return <svg viewBox="0 0 440 470" role="img" aria-label="Official Sierra Leone administrative district boundaries" className="mm-sierra-fallback-svg">
    <defs><filter id="mm-sl-district-shadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#020617" floodOpacity=".48"/></filter></defs>
    <rect width="440" height="470" rx="14" fill="#f1faf7"/>
    <text x="20" y="23" fontSize="9" fontWeight="800" letterSpacing="2" fill="#527184">SIERRA LEONE · 16 ADMINISTRATIVE DISTRICTS</text>
    <g transform={`translate(${220*(1-zoom)} ${235*(1-zoom)}) scale(${zoom})`}>
    <g filter="url(#mm-sl-district-shadow)">
      {districts.map(feature=>{
        const name=feature.properties.district_name,selected=name===selectedDistrict,hovered=name===hoveredDistrict;
        return <path key={feature.id} d={districtPath(feature,bounds)} fill={selected?'#0f9f75':hovered?'#9bdcf4':'#d9f1e8'} fillOpacity={selected ? 0.92 : hovered ? 0.82 : 0.88} stroke={selected?'#ffffff':hovered?'#58bce9':'#83b5a5'} strokeWidth={selected?2.1:1.15} strokeLinejoin="round" tabIndex={0} role="button" aria-label={name+' district'} aria-pressed={selected} onMouseEnter={()=>onHoverDistrict(name)} onMouseLeave={()=>onHoverDistrict(null)} onFocus={()=>onHoverDistrict(name)} onBlur={()=>onHoverDistrict(null)} onClick={()=>onSelectDistrict(name)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelectDistrict(name);}}}><title>{name} District</title></path>;
      })}
    </g>
    {towns.map((place,index)=>{const p=projectDistrictPoint(place.coordinates,bounds);const isOrigin=place.name===origin.name,isDestination=place.name===destination.name;return <g key={place.name+index} pointerEvents="none"><circle cx={p.x} cy={p.y} r={isOrigin||isDestination?5.4:3} fill={isDestination?'#0f9f75':isOrigin?'#58bce9':'#72bfa5'} stroke="#ffffff" strokeWidth="1.5"/><text x={p.x+6} y={p.y-5} fontSize="8" fontWeight="700" fill="#163b50" paintOrder="stroke" stroke="#ffffff" strokeWidth="2">{place.name}</text></g>;})}
    <path d={routePath} fill="none" stroke="#0f9f75" strokeWidth="3" strokeDasharray="7 7" strokeLinecap="round" opacity=".78"/>
    {reducedMotion
      ? <g className="mm-sl-fallback-vehicle" aria-hidden="true" transform={`translate(${routeMidpoint.x} ${routeMidpoint.y})`}><image href={MATMOVE_VEHICLE_ASSETS.car} x="-38" y="-24" width="76" height="48" preserveAspectRatio="xMidYMid meet" transform="scale(-1 1)"/></g>
      : <g className="mm-sl-fallback-vehicle" aria-hidden="true"><animateMotion dur="12s" repeatCount="indefinite" rotate="auto" path={routePath}/><image href={MATMOVE_VEHICLE_ASSETS.car} x="-38" y="-24" width="76" height="48" preserveAspectRatio="xMidYMid meet" transform="scale(-1 1)"/></g>}
    </g>
    <text x="20" y="450" fontSize="8" fill="#9aa8b5">Source: Government of Sierra Leone / OCHA COD-AB SLE v02 · CC BY-IGO</text>
  </svg>;
}

export type SierraLeoneMapProps = {
  routeIndex?: number;
  playing?: boolean;
  compact?: boolean;
  lockViewport?: boolean;
  heightClassName?: string;
  activeService?: MatMoveMapService;
};

function LegacySierraLeoneMap({ routeIndex = 0, playing = true, compact = false, lockViewport = false, heightClassName = 'h-[280px] sm:h-[360px]', activeService = 'Rides' }: SierraLeoneMapProps) {
  const preset = SIERRA_LEONE_ROUTE_PRESETS[Math.max(0, Math.min(SIERRA_LEONE_ROUTE_PRESETS.length - 1, routeIndex))];
  const origin = useMemo(() => findPlace(preset.from), [preset.from]);
  const [selectedPlaceName, setSelectedPlaceName] = useState(preset.to);
  const selectedPlace = useMemo(() => findPlace(selectedPlaceName) || findPlace(preset.to), [selectedPlaceName, preset.to]);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const mapbox = useRef<MapboxModule | null>(null);
  const vehicleMarker = useRef<mapboxgl.Marker | null>(null);
  const routeCoordinates = useRef<Coordinate[]>([]);
  const routeRequest = useRef<AbortController | null>(null);
  const [districts,setDistricts]=useState<DistrictFeature[]>([]);
  const [districtError,setDistrictError]=useState('');
  const [selectedDistrict,setSelectedDistrict]=useState('Western Area Urban');
  const [hoveredDistrict,setHoveredDistrict]=useState<string|null>(null);
  const [fallbackZoom,setFallbackZoom]=useState(1);
  const hoveredDistrictRef=useRef<string|null>(null);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [routeState, setRouteState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mapMessage, setMapMessage] = useState('');
  const [routeMessage, setRouteMessage] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(()=>{
    const controller=new AbortController();
    void fetch('/data/sierra-leone-districts.geojson',{signal:controller.signal,cache:'force-cache'}).then(response=>{
      if(!response.ok)throw new Error('Official district boundary file is unavailable.');
      return response.json();
    }).then((collection:DistrictCollection)=>{
      const names=(collection.features||[]).map(feature=>feature.properties?.district_name).sort();
      const expected=[...DISTRICT_NAMES].sort();
      if(collection.type!=='FeatureCollection'||names.length!==16||names.some((name,index)=>name!==expected[index]))throw new Error('Official district layer did not pass the 16-district check.');
      setDistricts(collection.features);
      setDistrictError('');
    }).catch(error=>{if(!controller.signal.aborted)setDistrictError(error instanceof Error?error.message:'Could not load official district boundaries.');});
    return()=>controller.abort();
  },[]);
  useEffect(() => setSelectedPlaceName(preset.to), [preset.to]);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    let live = true;
    let instance: mapboxgl.Map | null = null;
    const token = import.meta.env.VITE_MAPBOX_TOKEN || '';
    if (!token) {
      setMapState('error');
      setMapMessage('The official districts remain visible. Live road routing needs a configured Mapbox token.');
      setRouteState('error');
      setRouteMessage('Live driving directions are not configured.');
      return () => { live = false; };
    }
    const mapLoadTimer=window.setTimeout(()=>{
      if(live)setMapState(current=>current==='loading'?'error':current);
      if(live)setMapMessage('The live map could not load. Showing verified district boundaries.');
    },7000);

    void loadMapbox().then((module) => {
      if (!live || !host.current) return;
      mapbox.current = module;
      const sdk = module.default;
      sdk.accessToken = token;
      const created = new sdk.Map({
        container: host.current,
        style: 'mapbox://styles/mapbox/light-v11',
        center: [-11.8, 8.45],
        zoom: 5.1,
        minZoom: 4.6,
        maxZoom: 13,
        pitch: 22,
        maxPitch: 38,
        attributionControl: true,
        cooperativeGestures: !lockViewport,
        scrollZoom: !lockViewport,
        boxZoom: !lockViewport,
        dragPan: !lockViewport,
        keyboard: !lockViewport,
        doubleClickZoom: !lockViewport,
        touchZoomRotate: !lockViewport,
        pitchWithRotate: false,
        dragRotate: false,
      });
      instance = created;
      map.current = created;
      if (!lockViewport) created.addControl(new sdk.NavigationControl({showCompass:false}), 'top-right');

      created.on('load', () => {
        if (!live) return;
        window.clearTimeout(mapLoadTimer);
        try {
          created.addSource('mm-sl-country-boundary', {
            type: 'vector',
            url: 'mapbox://mapbox.country-boundaries-v1',
          });
          created.addLayer({
            id: 'mm-sl-country-fill',
            type: 'fill',
            source: 'mm-sl-country-boundary',
            'source-layer': 'country_boundaries',
            filter: ['==', ['get', 'iso_3166_1'], 'SL'],
            paint: { 'fill-color': '#16a47b', 'fill-opacity': 0.18 },
          });
          created.addSource('mm-sl-districts', {
            type: 'geojson',
            data: '/data/sierra-leone-districts.geojson',
            promoteId: 'district_code',
          });
          created.addLayer({
            id: 'mm-sl-district-fill',
            type: 'fill',
            source: 'mm-sl-districts',
            paint: {
              'fill-color': ['case',
                ['==',['get','district_name'],selectedDistrict], '#f59e0b',
                ['==',['get','district_name'],hoveredDistrict||''], '#d97706',
                '#22313d'
              ],
              'fill-opacity': .82,
            },
          });
          created.addLayer({
            id: 'mm-sl-district-borders',
            type: 'line',
            source: 'mm-sl-districts',
            paint: { 'line-color': '#c4d0d8', 'line-width': ['interpolate',['linear'],['zoom'],4,1,8,2.2], 'line-opacity': .96 },
          });
          created.addLayer({
            id: 'mm-sl-district-labels',
            type: 'symbol',
            source: 'mm-sl-districts',
            layout: { 'text-field':['get','district_name'], 'text-font':['Open Sans Semibold','Arial Unicode MS Regular'], 'text-size':['interpolate',['linear'],['zoom'],4,8,7,11], 'text-allow-overlap':false },
            paint: { 'text-color':'#163b50', 'text-halo-color':'#ffffff', 'text-halo-width':1.3 },
          });
          created.on('mousemove','mm-sl-district-fill',event=>{
            const name=event.features?.[0]?.properties?.district_name;
            const id=event.features?.[0]?.id;
            const previous=hoveredDistrictRef.current;
            if(previous!==null){
              const old=created.querySourceFeatures('mm-sl-districts',{filter:['==',['get','district_name'],previous]})[0];
              if(old?.id!==undefined)created.setFeatureState({source:'mm-sl-districts',id:old.id},{hover:false});
            }
            if(typeof name==='string'){
              hoveredDistrictRef.current=name;setHoveredDistrict(name);
              if(id!==undefined)created.setFeatureState({source:'mm-sl-districts',id},{hover:true});
              created.getCanvas().style.cursor='pointer';
            }
          });
          created.on('mouseleave','mm-sl-district-fill',()=>{
            const previous=hoveredDistrictRef.current;
            if(previous!==null){
              const old=created.querySourceFeatures('mm-sl-districts',{filter:['==',['get','district_name'],previous]})[0];
              if(old?.id!==undefined)created.setFeatureState({source:'mm-sl-districts',id:old.id},{hover:false});
            }
            hoveredDistrictRef.current=null;setHoveredDistrict(null);created.getCanvas().style.cursor='';
          });
          created.on('click','mm-sl-district-fill',event=>{
            const name=event.features?.[0]?.properties?.district_name;
            if(typeof name==='string'&&DISTRICT_NAMES.includes(name))setSelectedDistrict(name);
          });
          created.addLayer({
            id: 'mm-sl-country-outline',
            type: 'line',
            source: 'mm-sl-country-boundary',
            'source-layer': 'country_boundaries',
            filter: ['==', ['get', 'iso_3166_1'], 'SL'],
            paint: {
              'line-color': '#087c61',
              'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 8, 3.5],
              'line-opacity': 0.98,
            },
          });
          created.addSource('mm-sl-road-route', { type: 'geojson', data: emptyFeatureCollection as any });
          created.addLayer({
            id: 'mm-sl-road-route-glow',
            type: 'line',
            source: 'mm-sl-road-route',
            paint: { 'line-color': '#11b88a', 'line-width': 11, 'line-opacity': 0.18, 'line-blur': 3 },
          });
          created.addLayer({
            id: 'mm-sl-road-route-line',
            type: 'line',
            source: 'mm-sl-road-route',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#f59e0b', 'line-width': 4.2, 'line-opacity': 0.98 },
          });
          created.addSource('mm-sl-places', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: places.map((place) => ({
                type: 'Feature',
                properties: { name: place.name, region: place.region },
                geometry: { type: 'Point', coordinates: place.coordinates },
              })),
            } as any,
          });
          created.addLayer({
            id: 'mm-sl-place-points',
            type: 'circle',
            source: 'mm-sl-places',
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 8, 6],
              'circle-color': ['case', ['==', ['get', 'name'], selectedPlaceName], '#087c61', '#ffffff'],
              'circle-stroke-color': '#087c61',
              'circle-stroke-width': 2,
            },
          });
          created.addLayer({
            id: 'mm-sl-place-labels',
            type: 'symbol',
            source: 'mm-sl-places',
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Semibold', 'Arial Unicode MS Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 4.5, 9, 8, 12],
              'text-offset': [0, 1.2],
              'text-anchor': 'top',
              'text-allow-overlap': false,
            },
            paint: { 'text-color': '#123449', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4, 'text-halo-blur': 0.5 },
          });
          created.on('click', 'mm-sl-place-points', (event) => {
            const name = event.features?.[0]?.properties?.name;
            if (typeof name === 'string' && places.some((place) => place.name === name)) setSelectedPlaceName(name);
          });
          created.on('mouseenter', 'mm-sl-place-points', () => { created.getCanvas().style.cursor = 'pointer'; });
          created.on('mouseleave', 'mm-sl-place-points', () => { created.getCanvas().style.cursor = ''; });
          setMapState('ready');
        } catch {
          setMapState('error');
          setMapMessage('The Sierra Leone map layer could not be loaded. Check the Mapbox boundaries entitlement.');
        }
      });
      created.on('error', (event) => {
        if (!live) return;
        const message = String(event.error?.message || '').toLowerCase();
        setMapState(current => current === 'loading' ? 'error' : current);
        if (message.includes('token') || message.includes('unauthorized') || message.includes('style') || message.includes('forbidden')) {
          window.clearTimeout(mapLoadTimer);
        }
        setMapMessage('The live map could not load. Showing verified district boundaries.');
      });
    }).catch(() => {
      if (live) {
        window.clearTimeout(mapLoadTimer);
        setMapState('error');
        setMapMessage('The live map could not load. Showing verified district boundaries.');
      }
    });

    return () => {
      live = false;
      window.clearTimeout(mapLoadTimer);
      routeRequest.current?.abort();
      vehicleMarker.current?.remove();
      vehicleMarker.current = null;
      instance?.remove();
      map.current = null;
      mapbox.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance || mapState !== 'ready') return;
    const accessToken = import.meta.env.VITE_MAPBOX_TOKEN || '';
    const destination = selectedPlace;
    const controller = new AbortController();
    routeRequest.current?.abort();
    routeRequest.current = controller;
    setRouteState('loading');
    setRouteMessage('');
    routeCoordinates.current = [];
    vehicleMarker.current?.remove();
    vehicleMarker.current = null;
    const source = instance.getSource('mm-sl-road-route') as mapboxgl.GeoJSONSource | undefined;
    source?.setData(emptyFeatureCollection as any);
    if (!accessToken) {
      setRouteState('error');
      setRouteMessage('Road directions are not configured.');
      return () => controller.abort();
    }
    if (origin.name === destination.name) {
      setRouteState('error');
      setRouteMessage('Choose a different destination to preview a road route.');
      return () => controller.abort();
    }

    const coordinates = String(origin.coordinates[0]) + ',' + String(origin.coordinates[1]) + ';' +
      String(destination.coordinates[0]) + ',' + String(destination.coordinates[1]);
    const query = new URLSearchParams({
      alternatives: 'false',
      geometries: 'geojson',
      overview: 'full',
      steps: 'false',
      access_token: accessToken,
    });
    const directionsUrl = 'https://api.mapbox.com/directions/v5/mapbox/driving/' + coordinates + '?' + query.toString();
    void fetch(directionsUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Directions request was not accepted.');
        return response.json();
      })
      .then((body) => {
        if (controller.signal.aborted || !map.current || !validLine(body?.routes?.[0]?.geometry?.coordinates)) {
          if (!controller.signal.aborted) throw new Error('No verified road route was returned.');
          return;
        }
        const line = body.routes[0].geometry.coordinates as Coordinate[];
        routeCoordinates.current = line;
        const routeSource = map.current.getSource('mm-sl-road-route') as mapboxgl.GeoJSONSource | undefined;
        routeSource?.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { source: 'Mapbox Directions driving route', verifiedRoadGeometry: true }, geometry: { type: 'LineString', coordinates: line } }],
        } as any);
        const markerElement = document.createElement('div');
        markerElement.className = 'mm-sl-route-vehicle';
        markerElement.dataset.vehicle = preset.vehicle;
        markerElement.dataset.illustrative = 'true';
        markerElement.setAttribute('aria-label', 'Animated ' + vehicleLabel(preset.vehicle) + ' preview following a verified road route, not live tracking');
        markerElement.innerHTML = vehicleMarkerMarkup(preset.vehicle);
        const sdk = mapbox.current?.default;
        const mapInstance = map.current;
        if (sdk && mapInstance) {
          const marker = new sdk.Marker({ element: markerElement, anchor: 'center' })
            .setLngLat(line[0])
            .addTo(mapInstance);
          vehicleMarker.current = marker;
          orientRouteVehicle(marker, mapInstance, line[0], line[1]);
        }
        if (!lockViewport) {
          const Bounds = (mapbox.current!.default as any).LngLatBounds;
          // The interactive customer map may animate to a verified national route.
          const countryBounds = new Bounds([-13.42, 6.95], [-10.18, 10.02]);
          map.current.fitBounds(countryBounds, { padding: 32, maxZoom: 5.35, duration: 850 });
        }
        setRouteState('ready');
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setRouteState('error');
          setRouteMessage(error instanceof Error && error.message.toLowerCase().includes('directions')
            ? 'Road directions are unavailable. Check that this token allows Directions API access.'
            : 'A verified road route could not be loaded. Map locations remain available.');
        }
      });
    return () => controller.abort();
  }, [mapState, routeIndex, origin, selectedPlace, lockViewport]);

  useEffect(() => {
    const line = routeCoordinates.current;
    const marker = vehicleMarker.current;
    const mapInstance = map.current;
    if (!mapInstance || !playing || reducedMotion || mapState !== 'ready' || routeState !== 'ready' || line.length < 2 || !marker) return;
    const lengths = [0];
    for (let index = 1; index < line.length; index += 1) lengths.push(lengths[index - 1] + distance(line[index - 1], line[index]));
    const total = lengths[lengths.length - 1];
    if (!Number.isFinite(total) || total <= 0) return;
    let frame = 0;
    let started = 0;
    const animate = (timestamp: number) => {
      if (!started) started = timestamp;
      const progress = ((timestamp - started) % 24000) / 24000;
      const target = progress * total;
      let index = 1;
      while (index < lengths.length - 1 && lengths[index] < target) index += 1;
      const segmentLength = lengths[index] - lengths[index - 1] || 1;
      const fraction = (target - lengths[index - 1]) / segmentLength;
      const from = line[index - 1], to = line[index];
      orientRouteVehicle(marker, mapInstance, from, to);
      marker.setLngLat([
        from[0] + (to[0] - from[0]) * fraction,
        from[1] + (to[1] - from[1]) * fraction,
      ]);
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, reducedMotion, mapState, routeState, selectedPlaceName, routeIndex]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || mapState !== 'ready') return;
    if (instance.getLayer('mm-sl-place-points')) {
      const serviceColor=activeService==='Delivery'?'#f59e0b':activeService==='Cargo'?'#d97706':activeService==='Travel'?'#eab308':'#ffffff';
      instance.setPaintProperty('mm-sl-place-points', 'circle-color', [
        'case', ['==', ['get', 'name'], selectedPlaceName], serviceColor, '#e2e8f0',
      ]);
    }
    if(instance.getLayer('mm-sl-district-fill'))instance.setPaintProperty('mm-sl-district-fill','fill-color',['case',['==',['get','district_name'],selectedDistrict],'#f59e0b',['==',['get','district_name'],hoveredDistrict||''],'#d97706','#22313d']);
  }, [selectedPlaceName, selectedDistrict, activeService, mapState]);

  useEffect(() => {
    if (!lockViewport || mapState !== 'ready' || !map.current || !mapbox.current || districts.length === 0) return;
    const bounds = districtBounds(districts);
    const Bounds = (mapbox.current.default as any).LngLatBounds;
    if (!Bounds) return;
    const countryBounds = new Bounds([bounds.minLon, bounds.minLat], [bounds.maxLon, bounds.maxLat]);
    // Fit to the validated official district data, not an approximate viewport.
    // The public landing map stays fixed at the national scale with no zoom controls.
    map.current.fitBounds(countryBounds, {
      padding: { top: 22, right: 26, bottom: 22, left: 26 },
      maxZoom: 5.2,
      duration: 0,
    });
  }, [lockViewport, mapState, districts]);

  const displayVehicle = vehicleLabel(preset.vehicle);
  const routeStatusLabel=mapState==='ready'&&routeState==='ready'?'REAL ROAD DIRECTIONS':'GEOGRAPHIC DISTRICT MAP';
  const activeDistrict=districts.find(feature=>feature.properties.district_name===selectedDistrict);
  return (
    <div className="mm-sierra-map-wrap mm-sierra-map-dark">
      <div className="mm-sierra-map-toolbar">
        <div className="min-w-0">
          <span className="mm-sierra-map-kicker">MATMOVE · SIERRA LEONE GEOSPATIAL NETWORK</span>
          <h3 className="mm-sierra-map-title">{origin.name} <span aria-hidden="true">→</span> {selectedPlace.name}</h3>
          <p className="mm-sierra-map-copy">{SERVICE_DETAILS[activeService]} · {displayVehicle}</p>
        </div>
        <span className="mm-sierra-map-chip">{routeStatusLabel}</span>
      </div>
      <div className="mm-sierra-map-canvas mm-sierra-map-dark-canvas" aria-label="Interactive map of Sierra Leone's official 16 districts and road route previews">
        {mapState !== 'ready' && (
          <div className="mm-sierra-map-fallback-wrap mm-sierra-map-fallback-dark">
            <StaticSierraLeoneMap districts={districts} origin={origin} destination={selectedPlace} selectedDistrict={selectedDistrict} onSelectDistrict={setSelectedDistrict} hoveredDistrict={hoveredDistrict} onHoverDistrict={setHoveredDistrict} zoom={fallbackZoom} reducedMotion={reducedMotion}/>
            {!lockViewport && (<div className="absolute bottom-3 right-3 z-20 flex flex-col overflow-hidden rounded-xl border border-white/20 bg-[#101821]/90 shadow-xl backdrop-blur"><button type="button" aria-label="Zoom in on Sierra Leone map" onClick={()=>setFallbackZoom(value=>Math.min(2.4,Number((value+.2).toFixed(2))))} className="grid h-10 w-10 place-items-center text-lg font-bold text-white hover:bg-white/10">+</button><span className="h-px bg-white/15"/><button type="button" aria-label="Zoom out on Sierra Leone map" disabled={fallbackZoom<=1} onClick={()=>setFallbackZoom(value=>Math.max(1,Number((value-.2).toFixed(2))))} className="grid h-10 w-10 place-items-center text-lg font-bold text-white hover:bg-white/10 disabled:opacity-35">−</button><span className="h-px bg-white/15"/><button type="button" aria-label="Reset Sierra Leone map zoom" onClick={()=>setFallbackZoom(1)} className="grid h-10 w-10 place-items-center text-[10px] font-bold text-white hover:bg-white/10">Fit</button></div>)}
            {!districts.length&&<span className="mm-sierra-map-fallback-badge" role="status">{districtError||'Loading official district boundaries…'}</span>}
          </div>
        )}
        <div ref={host} className={'mm-sierra-map-host ' + heightClassName} style={{display:mapState==='ready'?'block':'none'}} />
        {mapState === 'ready' && routeState !== 'ready' && (
          <div className="mm-sierra-route-state" role="status">{routeState==='loading'?'Fetching real road directions…':routeMessage}</div>
        )}
        <div className="mm-sierra-map-north" aria-hidden="true">N ↑</div>
      </div>
      {!compact && <div className="mm-sierra-map-explore">
        <div className="mm-sierra-map-explore-header">
          <div><p className="mm-sierra-map-kicker">DISTRICT EXPLORER · SELECTED AREA</p><p className="mm-sierra-map-title">{activeDistrict?.properties.district_name||selectedDistrict}</p><p className="mm-sierra-map-copy">{activeDistrict?.properties.province_name ? activeDistrict.properties.province_name+' Province · ' : ''}Explore transport and logistics services for this district.</p></div>
          <span className="mm-sierra-map-chip">16 districts</span>
        </div>
        <div className="mm-sierra-district-grid" aria-label="Select one of Sierra Leone's 16 districts">
          {DISTRICT_NAMES.map(name=><button type="button" key={name} aria-pressed={selectedDistrict===name} onMouseEnter={()=>setHoveredDistrict(name)} onMouseLeave={()=>setHoveredDistrict(null)} onClick={()=>setSelectedDistrict(name)} className={selectedDistrict===name?'is-active':''}>{name}</button>)}
        </div>
        <div className="mm-sierra-map-service-row" aria-live="polite">
          <span>Services in {selectedDistrict}</span><strong>{activeService}</strong>
          <small>{SERVICE_DETAILS[activeService]}. Select another service above to update this district view. Coverage and provider availability are confirmed when booking.</small>
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="MatMove service categories">
            {(['Rides','Delivery','Cargo','Travel'] as MatMoveMapService[]).map(service=><span key={service} className={service===activeService?'rounded-full bg-amber-400 px-2.5 py-1 text-[10px] font-extrabold text-slate-950':'rounded-full border border-white/15 bg-white/[.05] px-2.5 py-1 text-[10px] font-bold text-slate-300'}>{service}</span>)}
          </div>
        </div>
        <div className="mm-sierra-map-place-list" aria-label="Select a destination in Sierra Leone">
          {places.map(place=>(
            <button key={place.name} type="button" aria-pressed={selectedPlaceName===place.name} onClick={()=>setSelectedPlaceName(place.name)} className={selectedPlaceName===place.name?'mm-sierra-map-place is-selected':'mm-sierra-map-place'}>{place.name}</button>
          ))}
        </div>
        <p className="mm-sierra-map-disclaimer">District geometry: Government of Sierra Leone / OCHA COD-AB SLE v02, CC BY-IGO. Route lines are returned by Mapbox Directions driving routing. Moving vehicle is a visual route preview, not live tracking.</p>
      </div>}
    </div>
  );
}


const LazySierraLeoneMapLibre = lazy(() => import('./SierraLeoneMapLibre'));

export function SierraLeoneMap(props: SierraLeoneMapProps) {
  if (import.meta.env.VITE_MATMOVE_SIERRA_MAPLIBRE === '1') {
    return (
      <Suspense fallback={<div className="mm-sierra-map-empty" role="status">Loading MatMove map…</div>}>
        <LazySierraLeoneMapLibre {...props} />
      </Suspense>
    );
  }
  return <LegacySierraLeoneMap {...props} />;
}

export default SierraLeoneMap;
