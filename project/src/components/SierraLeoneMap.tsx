import { useEffect, useMemo, useRef, useState } from 'react';
import type mapboxgl from 'mapbox-gl';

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

export const SIERRA_LEONE_ROUTE_PRESETS: RoutePreset[] = [
  { label: 'CITY JOURNEY', from: 'Freetown', to: 'Waterloo', vehicle: 'car', detail: 'A road journey across the Western Area' },
  { label: 'SOUTH & EAST', from: 'Bo', to: 'Kenema', vehicle: 'keke', detail: 'A regional road connection between Bo and Kenema' },
  { label: 'NORTH WEST', from: 'Makeni', to: 'Port Loko', vehicle: 'van', detail: 'A road connection between Makeni and Port Loko' },
  { label: 'CITY RIDER', from: 'Freetown', to: 'Aberdeen', vehicle: 'okada', detail: 'An illustrative short city journey by motorcycle' },
];

const vehicleGlyphs: Record<RoutePreset['vehicle'], string> = {
  car: '<path d="M5 15.5 6.7 9.7A2.5 2.5 0 0 1 9.1 8h5.8a2.5 2.5 0 0 1 2.4 1.7l1.7 5.8v3h-2v-1.3H7v1.3H5zM8.2 14.2h7.6l-1-3.3a.8.8 0 0 0-.8-.6H10a.8.8 0 0 0-.8.6zM7.4 15.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2m9.2 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2"/>',
  keke: '<path d="M7 5.5h9.5c1.1 0 2 .9 2 2v5.1h-1.7v2.9H7.1v-2.9H5.5V8c0-1.4.7-2.5 1.5-2.5Zm1.1 2.4-.9 3.4h9.5l-1-3.4Z"/><circle cx="6.8" cy="17.1" r="1.6"/><circle cx="17.2" cy="17.1" r="1.6"/>',
  van: '<path d="M3.5 7.5h10.2v8.8H3.5zM13.7 10h3.4l3.4 3.4v2.9h-6.8zM15.2 11.6v2.2h3.1l-2.1-2.2z"/><circle cx="7" cy="17.2" r="1.6"/><circle cx="17.4" cy="17.2" r="1.6"/>',
  okada: '<path d="M5 15.8h2l2.1-5.6h4.2l2.3 4.7h2.2l.8 1.2h-3.6l-2.5-4.3h-2.3l-1.8 4.3H5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.8" cy="17.1" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17" cy="17.1" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.8 10.2 10 7.8h3.7l1.6 2.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

export function vehicleMarkerMarkup(vehicle: RoutePreset['vehicle']): string {
  return '<span class="mm-sl-route-vehicle-core"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + vehicleGlyphs[vehicle] + '</svg></span>';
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
const distance = (a: Coordinate, b: Coordinate) => {
  const lat1 = radians(a[1]), lat2 = radians(b[1]);
  const dLat = lat2 - lat1, dLon = radians(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const fallbackPoint = (coordinate: Coordinate) => ({
  x: 48 + (coordinate[0] + 13.5) * 103,
  y: 30 + (10 - coordinate[1]) * 139,
});

function StaticSierraLeoneMap({origin,destination,vehicle,playing,reducedMotion}:{origin:Place;destination:Place;vehicle:RoutePreset['vehicle'];playing:boolean;reducedMotion:boolean}) {
  const from=fallbackPoint(origin.coordinates),to=fallbackPoint(destination.coordinates);
  const routePath=`M ${from.x} ${from.y} Q ${(from.x+to.x)/2+24} ${(from.y+to.y)/2-34} ${to.x} ${to.y}`;
  const labels:Record<string,{dx:number;dy:number;anchor:'start'|'end'|'middle'}>={
    Freetown:{dx:10,dy:5,anchor:'start'},Waterloo:{dx:10,dy:20,anchor:'start'},Hastings:{dx:10,dy:19,anchor:'start'},
    Aberdeen:{dx:-10,dy:-10,anchor:'end'},Lumley:{dx:-10,dy:14,anchor:'end'},'Port Loko':{dx:10,dy:-10,anchor:'start'},
    Makeni:{dx:10,dy:-10,anchor:'start'},Bo:{dx:10,dy:17,anchor:'start'},Kenema:{dx:10,dy:17,anchor:'start'},
    Koidu:{dx:10,dy:-10,anchor:'start'},Kabala:{dx:10,dy:-10,anchor:'start'},Moyamba:{dx:-8,dy:18,anchor:'end'},
    Pujehun:{dx:10,dy:18,anchor:'start'},Lunsar:{dx:-10,dy:-9,anchor:'end'}
  };
  return <svg viewBox="0 0 440 480" role="img" aria-label="Illustrative geographic map of Sierra Leone showing towns and a moving MatMove vehicle" className="mm-sierra-fallback-svg">
    <defs>
      <linearGradient id="mm-sl-country-fill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e0f2e1"/><stop offset="1" stopColor="#c7e8d1"/></linearGradient>
      <linearGradient id="mm-sl-road" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0da77a"/><stop offset="1" stopColor="#087dbe"/></linearGradient>
      <filter id="mm-sl-map-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#164b4c" floodOpacity=".18"/></filter>
    </defs>
    <rect width="440" height="480" fill="#81d3eb"/>
    <path d="M0 0H440V480H300C279 451 250 440 218 447C188 450 165 432 142 413C115 394 90 381 63 351C43 329 33 305 25 278C18 247 12 222 0 204Z" fill="#79c49b"/>
    <path d="M127 35L291 35L311 49L322 76L347 93L360 126L385 158L390 190L374 213L383 239L373 270L357 290L366 316L344 338L332 366L301 382L283 411L255 438L222 448L190 434L169 415L137 411L117 393L88 379L64 356L44 329L31 300L35 270L27 246L41 218L38 192L56 170L60 145L76 129L79 100L97 86L103 61Z" fill="url(#mm-sl-country-fill)" stroke="#078a5f" strokeWidth="5" strokeLinejoin="round" filter="url(#mm-sl-map-shadow)"/>
    <path d="M51 186C96 180 112 219 155 211C186 205 190 179 225 184C267 190 281 166 306 151C328 139 338 122 363 114" fill="none" stroke="#83cbed" strokeWidth="5" strokeLinecap="round"/>
    <path d="M84 294C123 282 139 306 171 301C209 295 212 342 249 335C282 329 295 300 328 287C351 278 362 253 369 229" fill="none" stroke="#83cbed" strokeWidth="4" strokeLinecap="round"/>
    <path d="M142 407C162 382 189 382 205 357C224 329 239 322 253 300" fill="none" stroke="#83cbed" strokeWidth="4" strokeLinecap="round"/>
    <text x="215" y="244" textAnchor="middle" fontSize="25" fontWeight="900" letterSpacing="2" fill="#174735" opacity=".8">SIERRA LEONE</text>
    <text x="17" y="34" fontSize="12" fontWeight="900" fill="#176a58" letterSpacing="2">NORTH WEST</text>
    <text x="345" y="450" fontSize="12" fontWeight="900" fill="#176a58" letterSpacing="1.5">LIBERIA</text>
    <text x="15" y="461" fontSize="13" fontWeight="800" fill="#087eaf">ATLANTIC OCEAN</text>
    <path d={routePath} fill="none" stroke="#ffffff" strokeWidth="11" strokeLinecap="round" opacity=".9"/>
    <path d={routePath} fill="none" stroke="url(#mm-sl-road)" strokeWidth="5" strokeLinecap="round" strokeDasharray="9 5"/>
    {places.map(place=>{
      const point=fallbackPoint(place.coordinates),label=labels[place.name]||{dx:8,dy:-8,anchor:'start' as const};
      const selected=place.name===destination.name,starting=place.name===origin.name;
      return <g key={place.name} className="mm-sl-fallback-town">
        <circle cx={point.x} cy={point.y} r={selected||starting?6:3.5} fill={selected?'#f59e0b':starting?'#0a8b62':'#153f52'} stroke="#ffffff" strokeWidth="2"/>
        <text x={point.x+label.dx} y={point.y+label.dy} textAnchor={label.anchor} fontSize={selected||starting?11:9} fontWeight={selected||starting?850:700} fill="#173a43" paintOrder="stroke" stroke="#e4f2e5" strokeWidth="3" strokeLinejoin="round">{place.name}</text>
      </g>;
    })}
    {playing&&!reducedMotion
      ? <g className="mm-sl-fallback-vehicle" data-vehicle={vehicle}><circle r="11" fill="#087c61" stroke="#fff" strokeWidth="3"/><path d="M-6 2 -4 -4H4L7 2V5H-6Z" fill="#fff"/><animateMotion dur="18s" repeatCount="indefinite" rotate="auto" path={routePath}/></g>
      : <g transform={`translate(${from.x} ${from.y})`}><circle r="11" fill="#087c61" stroke="#fff" strokeWidth="3"/><path d="M-6 2 -4 -4H4L7 2V5H-6Z" fill="#fff"/></g>}
    <g transform="translate(405 34)"><path d="M0 20 10 0 20 20 10 15Z" fill="#174735"/><text x="10" y="34" textAnchor="middle" fontSize="10" fontWeight="900" fill="#174735">N</text></g>
    <text x="20" y="74" fontSize="10" fontWeight="750" fill="#176a58">SIERRA LEONE · TOWN ROUTE PREVIEW</text>
  </svg>;
}

export type SierraLeoneMapProps = {
  routeIndex?: number;
  playing?: boolean;
  heightClassName?: string;
};

export function SierraLeoneMap({ routeIndex = 0, playing = true, heightClassName = 'h-[280px] sm:h-[360px]' }: SierraLeoneMapProps) {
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
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [routeState, setRouteState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mapMessage, setMapMessage] = useState('');
  const [routeMessage, setRouteMessage] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);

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
      setMapMessage('Showing the built-in Sierra Leone map while the live map service is unavailable.');
      return () => { live = false; };
    }
    const mapLoadTimer=window.setTimeout(()=>{
      if(live)setMapState(current=>current==='loading'?'error':current);
      if(live)setMapMessage('Showing the built-in Sierra Leone geographic map.');
    },7000);

    void loadMapbox().then((module) => {
      if (!live || !host.current) return;
      mapbox.current = module;
      const sdk = module.default;
      sdk.accessToken = token;
      const created = new sdk.Map({
        container: host.current,
        style: 'mapbox://styles/mapbox/streets-v12',
        center: [-11.8, 8.45],
        zoom: 5.1,
        minZoom: 4.6,
        maxZoom: 13,
        attributionControl: true,
        cooperativeGestures: true,
        pitchWithRotate: false,
        dragRotate: false,
      });
      instance = created;
      map.current = created;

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
            paint: { 'line-color': '#087d62', 'line-width': 4, 'line-opacity': 0.96 },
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
        setMapMessage('Showing the built-in Sierra Leone geographic map.');
      });
    }).catch(() => {
      if (live) {
        window.clearTimeout(mapLoadTimer);
        setMapState('error');
        setMapMessage('Showing the built-in Sierra Leone geographic map.');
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
          features: [{ type: 'Feature', properties: { illustrative: true }, geometry: { type: 'LineString', coordinates: line } }],
        } as any);
        const markerElement = document.createElement('div');
        markerElement.className = 'mm-sl-route-vehicle';
        markerElement.dataset.vehicle = preset.vehicle;
        markerElement.dataset.illustrative = 'true';
        markerElement.setAttribute('aria-label', 'Illustrative ' + vehicleLabel(preset.vehicle) + ' moving along a road route');
        markerElement.innerHTML = vehicleMarkerMarkup(preset.vehicle);
        const sdk = mapbox.current?.default;
        if (sdk) {
          vehicleMarker.current = new sdk.Marker({ element: markerElement, anchor: 'center' })
            .setLngLat(line[0])
            .addTo(map.current);
        }
        const Bounds = (mapbox.current!.default as any).LngLatBounds;
        // Keep the national outline visible rather than zooming into a route and implying coverage.
        const countryBounds = new Bounds([-13.42, 6.95], [-10.18, 10.02]);
        map.current.fitBounds(countryBounds, { padding: 32, maxZoom: 5.35, duration: 850 });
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
  }, [mapState, routeIndex, origin, selectedPlace]);

  useEffect(() => {
    const line = routeCoordinates.current;
    const marker = vehicleMarker.current;
    if (!playing || reducedMotion || mapState !== 'ready' || routeState !== 'ready' || line.length < 2 || !marker) return;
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
      instance.setPaintProperty('mm-sl-place-points', 'circle-color', [
        'case', ['==', ['get', 'name'], selectedPlaceName], '#087c61', '#ffffff',
      ]);
    }
  }, [selectedPlaceName, mapState]);

  const displayVehicle = vehicleLabel(preset.vehicle);
  return (
    <div className="mm-sierra-map-wrap">
      <div className="mm-sierra-map-toolbar">
        <div className="min-w-0">
          <span className="mm-sierra-map-kicker">SIERRA LEONE · GEOGRAPHIC ROUTE VIEW</span>
          <h3 className="mm-sierra-map-title">{origin.name} <span aria-hidden="true">→</span> {selectedPlace.name}</h3>
          <p className="mm-sierra-map-copy">{preset.detail} · {displayVehicle}</p>
        </div>
        <span className="mm-sierra-map-chip">Illustrative · not live tracking</span>
      </div>
      <div className="mm-sierra-map-canvas" aria-label="Geographic map of Sierra Leone with selectable towns and an illustrative road route">
        {mapState !== 'ready' && (
          <div className="mm-sierra-map-fallback-wrap">
            <StaticSierraLeoneMap origin={origin} destination={selectedPlace} vehicle={preset.vehicle} playing={playing} reducedMotion={reducedMotion}/>
            <span className="mm-sierra-map-fallback-badge" role="status">Geographic preview · {mapMessage ? 'local map' : 'road vehicle in motion'}</span>
          </div>
        )}
        <div ref={host} className={'mm-sierra-map-host ' + heightClassName} style={{display:mapState==='ready'?'block':'none'}} />
        {mapState === 'ready' && routeState !== 'ready' && (
          <div className="mm-sierra-route-state" role="status">
            {routeState === 'loading' ? 'Preparing road route…' : routeMessage}
          </div>
        )}
        <div className="mm-sierra-map-north" aria-hidden="true">N ↑</div>
      </div>
      <div className="mm-sierra-map-locations">
        <div className="mm-sierra-map-location-intro">
          <span>Explore places on the map</span>
          <span>{selectedPlace.name} selected</span>
        </div>
        <div className="mm-sierra-map-place-list" aria-label="Select a destination in Sierra Leone">
          {places.map((place) => (
            <button
              key={place.name}
              type="button"
              aria-pressed={selectedPlaceName === place.name}
              onClick={() => setSelectedPlaceName(place.name)}
              className={selectedPlaceName === place.name ? 'mm-sierra-map-place is-selected' : 'mm-sierra-map-place'}
            >
              {place.name}
            </button>
          ))}
        </div>
        <p className="mm-sierra-map-disclaimer">Town markers provide geographic context only. They do not confirm MatMove service coverage; availability is checked when you book.</p>
      </div>
    </div>
  );
}

export default SierraLeoneMap;
