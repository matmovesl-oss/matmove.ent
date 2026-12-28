import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import MatMoveMap from '@/components/MatMoveMap';
import { requestMatMoveRoute, matMoveRoutingProviderName, matMoveRoutingProviderUrl } from '@/lib/matmoveRouting';
import { MATMOVE_VEHICLE_ASSETS } from '@/components/VehicleArtwork';

type Coordinate = [number, number];
type Place = { name: string; region: string; coordinates: Coordinate };
type DistrictFeature = {
  type: 'Feature';
  id?: string | number;
  properties: { district_name: string; district_code: string; province_name: string };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
};
type DistrictCollection = { type: 'FeatureCollection'; features: DistrictFeature[] };
type MapService = 'Rides' | 'Delivery' | 'Cargo' | 'Travel';

type Props = {
  routeIndex?: number;
  playing?: boolean;
  compact?: boolean;
  lockViewport?: boolean;
  heightClassName?: string;
  activeService?: MapService;
};

const PLACES: Place[] = [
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

const ROUTES = [
  { from: 'Freetown', to: 'Bo', vehicle: 'car' },
  { from: 'Freetown', to: 'Makeni', vehicle: 'car' },
  { from: 'Freetown', to: 'Kenema', vehicle: 'car' },
  { from: 'Bo', to: 'Kenema', vehicle: 'car' },
  { from: 'Makeni', to: 'Koidu', vehicle: 'car' },
] as const;

const DISTRICT_NAMES = [
  'Kambia', 'Karene', 'Koinadugu', 'Falaba', 'Bombali', 'Port Loko',
  'Western Area Urban', 'Western Area Rural', 'Tonkolili', 'Kono',
  'Kailahun', 'Moyamba', 'Bo', 'Bonthe', 'Pujehun', 'Kenema',
];

const SERVICE_DETAILS: Record<MapService, string> = {
  Rides: 'Passenger journeys between towns and local destinations',
  Delivery: 'Local item collection and delivery requests',
  Cargo: 'Larger loads and goods movement',
  Travel: 'Longer-distance travel and destination planning',
};

const EMPTY: any = { type: 'FeatureCollection', features: [] };
const findPlace = (name: string) => PLACES.find((place) => place.name === name) ?? PLACES[0];
const vehicleMarkup = '<span class="mm-sl-route-vehicle-core"><img src="' + MATMOVE_VEHICLE_ASSETS.car + '" alt="" /></span>';

function validLine(value: unknown): value is Coordinate[] {
  return Array.isArray(value) && value.length >= 2 && value.every((point) =>
    Array.isArray(point) && point.length >= 2 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90
  );
}

function orientRouteVehicle(marker: maplibregl.Marker, mapInstance: maplibregl.Map, from: Coordinate, to: Coordinate) {
  const image = marker.getElement().querySelector('img');
  if (!image) return;
  const start = mapInstance.project(from);
  const end = mapInstance.project(to);
  const angle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
  image.style.transformOrigin = 'center';
  image.style.transform = `rotate(${angle}deg) scaleX(-1)`;
}

function haversine(a: Coordinate, b: Coordinate) {
  const rad = (n: number) => n * Math.PI / 180;
  const lat1 = rad(a[1]), lat2 = rad(b[1]);
  const dLat = lat2 - lat1, dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function rings(feature: DistrictFeature): number[][][] {
  return feature.geometry.type === 'Polygon'
    ? feature.geometry.coordinates as number[][][]
    : (feature.geometry.coordinates as number[][][][]).flat(1);
}

function boundsOf(features: DistrictFeature[]) {
  let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
  for (const feature of features) for (const ring of rings(feature)) for (const point of ring) {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
    minLon = Math.min(minLon, point[0]); maxLon = Math.max(maxLon, point[0]);
    minLat = Math.min(minLat, point[1]); maxLat = Math.max(maxLat, point[1]);
  }
  return { minLon, maxLon, minLat, maxLat };
}

function districtPoint(point: Coordinate, bounds: ReturnType<typeof boundsOf>, width = 440, height = 470) {
  const spanLon = Math.max(.001, bounds.maxLon - bounds.minLon);
  const spanLat = Math.max(.001, bounds.maxLat - bounds.minLat);
  const scale = Math.min((width - 52) / spanLon, (height - 48) / spanLat);
  const usedWidth = spanLon * scale, usedHeight = spanLat * scale;
  return {
    x: (width - usedWidth) / 2 + (point[0] - bounds.minLon) * scale,
    y: (height - usedHeight) / 2 + (bounds.maxLat - point[1]) * scale,
  };
}

function StaticDistrictFallback({
  districts, selectedDistrict, onSelectDistrict, hoveredDistrict, onHoverDistrict, zoom,
}: {
  districts: DistrictFeature[];
  selectedDistrict: string;
  onSelectDistrict: (name: string) => void;
  hoveredDistrict: string | null;
  onHoverDistrict: (name: string | null) => void;
  zoom: number;
}) {
  const bounds = useMemo(() => districts.length ? boundsOf(districts) : null, [districts]);
  if (!bounds) return <div className="mm-sierra-map-empty" role="status">Loading the official Sierra Leone district boundaries…</div>;
  return (
    <svg viewBox="0 0 440 470" role="img" aria-label="Official Sierra Leone administrative district boundaries" className="mm-sierra-fallback-svg">
      <rect width="440" height="470" rx="14" fill="#f1faf7"/>
      <text x="20" y="23" fontSize="9" fontWeight="800" letterSpacing="2" fill="#527184">SIERRA LEONE · 16 ADMINISTRATIVE DISTRICTS</text>
      <g transform={'translate(' + (220 * (1 - zoom)) + ' ' + (235 * (1 - zoom)) + ') scale(' + zoom + ')'}>
        {districts.map((feature, index) => {
          const name = feature.properties.district_name;
          const path = rings(feature).map((ring) => ring.map((point, i) => {
            const projected = districtPoint(point as Coordinate, bounds);
            return (i ? 'L' : 'M') + projected.x.toFixed(2) + ' ' + projected.y.toFixed(2);
          }).join(' ') + ' Z').join(' ');
          const selected = name === selectedDistrict, hovered = name === hoveredDistrict;
          return <path key={feature.id ?? name ?? index} d={path}
            fill={selected ? '#0f9f75' : hovered ? '#9bdcf4' : '#d9f1e8'}
            fillOpacity={selected ? .92 : hovered ? .82 : .88}
            stroke={selected ? '#fff' : hovered ? '#58bce9' : '#83b5a5'}
            strokeWidth={selected ? 2.1 : 1.15} strokeLinejoin="round"
            tabIndex={0} role="button" aria-label={name + ' district'} aria-pressed={selected}
            onMouseEnter={() => onHoverDistrict(name)} onMouseLeave={() => onHoverDistrict(null)}
            onFocus={() => onHoverDistrict(name)} onBlur={() => onHoverDistrict(null)}
            onClick={() => onSelectDistrict(name)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectDistrict(name); } }}>
            <title>{name} District</title>
          </path>;
        })}
      </g>
      <text x="20" y="450" fontSize="8" fill="#81929d">Source: Government of Sierra Leone / OCHA COD-AB SLE v02 · CC BY-IGO</text>
    </svg>
  );
}

export default function SierraLeoneMapLibre({
  routeIndex = 0,
  playing = true,
  compact = false,
  lockViewport = false,
  heightClassName = 'h-[280px] sm:h-[360px]',
  activeService = 'Rides',
}: Props) {
  const preset = ROUTES[Math.max(0, Math.min(ROUTES.length - 1, routeIndex))];
  const origin = useMemo(() => findPlace(preset.from), [preset.from]);
  const [selectedPlaceName, setSelectedPlaceName] = useState<string>(preset.to);
  const selectedPlace = useMemo(() => findPlace(selectedPlaceName), [selectedPlaceName]);
  const [districts, setDistricts] = useState<DistrictFeature[]>([]);
  const [districtError, setDistrictError] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('Western Area Urban');
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null);
  const [fallbackZoom, setFallbackZoom] = useState(1);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [routeState, setRouteState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [routeMessage, setRouteMessage] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);
  const routeCoordinates = useRef<Coordinate[]>([]);
  const vehicleMarker = useRef<maplibregl.Marker | null>(null);
  const routeRequest = useRef<AbortController | null>(null);
  const mapTimeout = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/data/sierra-leone-districts.geojson', {
      signal: controller.signal, cache: 'force-cache',
    }).then((response) => {
      if (!response.ok) throw new Error('Official district boundary file is unavailable.');
      return response.json();
    }).then((collection: DistrictCollection) => {
      const names = (collection.features || []).map((feature) => feature.properties?.district_name).sort();
      const expected = [...DISTRICT_NAMES].sort();
      if (collection.type !== 'FeatureCollection' || names.length !== 16 ||
          names.some((name, index) => name !== expected[index])) {
        throw new Error('Official district layer did not pass the 16-district check.');
      }
      setDistricts(collection.features);
      setDistrictError('');
    }).catch((error) => {
      if (!controller.signal.aborted) setDistrictError(error instanceof Error ? error.message : 'Could not load official district boundaries.');
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    setSelectedPlaceName(preset.to);
  }, [preset.to]);

  useEffect(() => {
    if (map || mapState !== 'loading') return;
    mapTimeout.current = window.setTimeout(() => setMapState('error'), 9000);
    return () => { if (mapTimeout.current !== null) window.clearTimeout(mapTimeout.current); };
  }, [map, mapState]);

  useEffect(() => {
    if (!map || mapState !== 'ready') return;
    try {
      if (districts.length && !map.getSource('mm-sl-districts')) {
        map.addSource('mm-sl-districts', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: districts } as any,
          promoteId: 'district_code',
        });
        map.addLayer({
          id: 'mm-sl-district-fill',
          type: 'fill',
          source: 'mm-sl-districts',
          paint: {
            'fill-color': ['case',
              ['==', ['get', 'district_name'], selectedDistrict], '#0f9f75',
              ['==', ['get', 'district_name'], hoveredDistrict || ''], '#1599c8',
              '#dcefe7',
            ],
            'fill-opacity': .34,
          },
        }, 'mm-road-casing');
        map.addLayer({
          id: 'mm-sl-district-borders',
          type: 'line',
          source: 'mm-sl-districts',
          paint: { 'line-color': '#9bc5b8', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 8, 2.2], 'line-opacity': .96 },
        }, 'mm-road-casing');
        map.addLayer({
          id: 'mm-sl-district-labels',
          type: 'symbol',
          source: 'mm-sl-districts',
          minzoom: 4.8,
          layout: {
            'text-field': ['get', 'district_name'],
            'text-font': ['Arial', 'Roboto', 'Noto Sans', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4.8, 8, 7, 11],
            'text-letter-spacing': 0.03,
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#174b5c',
            'text-halo-color': '#ffffff',
            'text-halo-width': 1.5,
          },
        });
        map.on('click', 'mm-sl-district-fill', (event) => {
          const name = event.features?.[0]?.properties?.district_name;
          if (typeof name === 'string' && DISTRICT_NAMES.includes(name)) setSelectedDistrict(name);
        });
        map.on('mousemove', 'mm-sl-district-fill', (event) => {
          const name = event.features?.[0]?.properties?.district_name;
          if (typeof name === 'string') setHoveredDistrict(name);
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'mm-sl-district-fill', () => {
          setHoveredDistrict(null);
          map.getCanvas().style.cursor = '';
        });
      }

      if (!map.getSource('mm-sl-places')) {
        map.addSource('mm-sl-places', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: PLACES.map((place) => ({
              type: 'Feature',
              properties: { name: place.name, region: place.region },
              geometry: { type: 'Point', coordinates: place.coordinates },
            })),
          } as any,
        });
        map.addLayer({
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
        map.addLayer({
          id: 'mm-sl-place-labels',
          type: 'symbol',
          source: 'mm-sl-places',
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['Arial', 'Roboto', 'Noto Sans', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4.5, 9, 8, 12],
            'text-offset': [0, 1.2],
            'text-anchor': 'top',
            'text-allow-overlap': false,
          },
          paint: { 'text-color': '#123449', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4, 'text-halo-blur': .5 },
        });
      }

      if (!map.getSource('mm-sl-road-route')) {
        map.addSource('mm-sl-road-route', { type: 'geojson', data: EMPTY });
        map.addLayer({
          id: 'mm-sl-road-route-glow',
          type: 'line',
          source: 'mm-sl-road-route',
          paint: { 'line-color': '#11b88a', 'line-width': 11, 'line-opacity': .18, 'line-blur': 3 },
        });
        map.addLayer({
          id: 'mm-sl-road-route-line',
          type: 'line',
          source: 'mm-sl-road-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0f9f75', 'line-width': 4.2, 'line-opacity': .98 },
        });
      }
    } catch {
      setMapState('error');
    }
  }, [map, mapState, districts, selectedDistrict, hoveredDistrict, selectedPlaceName]);

  useEffect(() => {
    if (!map || mapState !== 'ready') return;
    if (map.getLayer('mm-sl-place-points')) {
      const serviceColor = activeService === 'Delivery' ? '#1599c8' :
        activeService === 'Cargo' ? '#087b5a' : activeService === 'Travel' ? '#176b9d' : '#0f9f75';
      map.setPaintProperty('mm-sl-place-points', 'circle-color', [
        'case', ['==', ['get', 'name'], selectedPlaceName], serviceColor, '#b7d9e8',
      ]);
    }
    if (map.getLayer('mm-sl-district-fill')) {
      map.setPaintProperty('mm-sl-district-fill', 'fill-color', [
        'case',
        ['==', ['get', 'district_name'], selectedDistrict], '#0f9f75',
        ['==', ['get', 'district_name'], hoveredDistrict || ''], '#1599c8',
        '#dcefe7',
      ]);
    }
  }, [map, mapState, selectedPlaceName, selectedDistrict, hoveredDistrict, activeService]);

  useEffect(() => {
    if (!map || mapState !== 'ready' || !districts.length || !lockViewport) return;
    const bounds = boundsOf(districts);
    map.fitBounds(
      [[bounds.minLon, bounds.minLat], [bounds.maxLon, bounds.maxLat]],
      { padding: { top: 22, right: 26, bottom: 22, left: 26 }, maxZoom: 5.2, duration: 0 },
    );
  }, [map, mapState, districts, lockViewport]);

  useEffect(() => {
    if (!map || mapState !== 'ready' || !map.getSource('mm-sl-road-route')) return;
    const controller = new AbortController();
    routeRequest.current?.abort();
    routeRequest.current = controller;
    routeCoordinates.current = [];
    vehicleMarker.current?.remove();
    vehicleMarker.current = null;
    (map.getSource('mm-sl-road-route') as maplibregl.GeoJSONSource).setData(EMPTY);
    setRouteState('loading');
    setRouteMessage('');

    // Keep the no-budget Preview passive only when its dedicated route-disable flag is set.
    // Enabling the MapLibre landing map no longer disables its production road routes.
    if (import.meta.env.VITE_MATMOVE_SIERRA_MAP_ROUTES_DISABLED === '1') {
      setRouteState('error');
      setRouteMessage('Road-route animation is disabled in this Preview configuration. Districts and place markers remain available.');
      return () => controller.abort();
    }

    if (origin.name === selectedPlace.name) {
      setRouteState('error');
      setRouteMessage('Choose a different destination to preview a road route.');
      return () => controller.abort();
    }

    void requestMatMoveRoute(
      { lat: origin.coordinates[1], lng: origin.coordinates[0] },
      { lat: selectedPlace.coordinates[1], lng: selectedPlace.coordinates[0] },
      { signal: controller.signal },
    ).then(route => {
      if (controller.signal.aborted) return;
      const line = route.coordinates;
      if (!validLine(line)) {
        setRouteState('error');
        setRouteMessage('The routing service returned no usable road geometry. Districts and places remain available.');
        return;
      }
      routeCoordinates.current = line;
      (map.getSource('mm-sl-road-route') as maplibregl.GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          properties: { source: matMoveRoutingProviderName + ' / OpenStreetMap road route', distanceKm: route.distanceKm, durationSeconds: route.durationSeconds },
          geometry: { type: 'LineString', coordinates: line },
        }],
      } as any);
      const markerElement = document.createElement('div');
      markerElement.className = 'mm-sl-route-vehicle';
      markerElement.dataset.vehicle = 'car';
      markerElement.dataset.illustrative = 'true';
      markerElement.setAttribute('aria-label', 'Animated car preview following an OpenStreetMap road route, not live tracking');
      markerElement.innerHTML = vehicleMarkup;
      const marker = new maplibregl.Marker({ element: markerElement, anchor: 'center' })
        .setLngLat(line[0]).addTo(map);
      vehicleMarker.current = marker;
      orientRouteVehicle(marker, map, line[0], line[1]);
      if (!lockViewport) {
        const countryBounds = new maplibregl.LngLatBounds([-13.42, 6.95], [-10.18, 10.02]);
        map.fitBounds(countryBounds, { padding: 32, maxZoom: 5.35, duration: 850 });
      }
      setRouteState('ready');
    }).catch(error => {
      if (!controller.signal.aborted) {
        setRouteState('error');
        setRouteMessage(error instanceof Error ? error.message : 'Road routing is temporarily unavailable. Districts and places remain available.');
      }
    });

    return () => controller.abort();
  }, [map, mapState, routeIndex, origin, selectedPlace, lockViewport]);

  useEffect(() => {
    const line = routeCoordinates.current;
    const marker = vehicleMarker.current;
    if (!map || !playing || reducedMotion || mapState !== 'ready' || routeState !== 'ready' || line.length < 2 || !marker) return;
    const lengths = [0];
    for (let i = 1; i < line.length; i += 1) lengths.push(lengths[i - 1] + haversine(line[i - 1], line[i]));
    const total = lengths[lengths.length - 1];
    if (!Number.isFinite(total) || total <= 0) return;
    let frame = 0, started = 0;
    const animate = (timestamp: number) => {
      if (!started) started = timestamp;
      const target = (((timestamp - started) % 24000) / 24000) * total;
      let index = 1;
      while (index < lengths.length - 1 && lengths[index] < target) index += 1;
      const segmentLength = lengths[index] - lengths[index - 1] || 1;
      const fraction = (target - lengths[index - 1]) / segmentLength;
      const from = line[index - 1], to = line[index];
      orientRouteVehicle(marker, map, from, to);
      marker.setLngLat([
        from[0] + (to[0] - from[0]) * fraction,
        from[1] + (to[1] - from[1]) * fraction,
      ]);
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, reducedMotion, mapState, routeState, selectedPlaceName, routeIndex]);

  const activeDistrict = districts.find((feature) => feature.properties.district_name === selectedDistrict);
  const vehicleLabel = 'Car / taxi';
  const mapReady = (instance: maplibregl.Map | null) => {
    if (mapTimeout.current !== null) window.clearTimeout(mapTimeout.current);
    if (instance) {
      setMap(instance);
      setMapState('ready');
    } else {
      setMap(null);
      setMapState((current) => current === 'error' ? 'error' : 'loading');
    }
  };

  return (
    <div className="mm-sierra-map-wrap mm-sierra-map-light">
      <div className="mm-sierra-map-toolbar">
        <div className="min-w-0">
          <span className="mm-sierra-map-kicker">MATMOVE · SIERRA LEONE GEOSPATIAL NETWORK</span>
          <h3 className="mm-sierra-map-title">{origin.name} <span aria-hidden="true">→</span> {selectedPlace.name}</h3>
          <p className="mm-sierra-map-copy">{SERVICE_DETAILS[activeService]} · {vehicleLabel}</p>
        </div>
        <span className="mm-sierra-map-chip">
          {mapState === 'ready' && routeState === 'ready' ? 'OPENSTREETMAP ROAD ROUTE' : 'GEOGRAPHIC DISTRICT MAP'}
        </span>
      </div>

      <div className="mm-sierra-map-canvas mm-sierra-map-light-canvas" aria-label="Interactive map of Sierra Leone's official 16 districts and road route previews">
        {mapState !== 'error' && (
          <MatMoveMap
            
            center={[-11.8, 8.45]}
            zoom={5.1}
            className={heightClassName}
            showNavigationControls={!lockViewport}
            onMapReady={mapReady}
            ariaLabel="MatMove map of Sierra Leone and its 16 administrative districts"
          />
        )}
        {mapState !== 'ready' && (
          <div className="mm-sierra-map-fallback-wrap mm-sierra-map-fallback-light">
            <StaticDistrictFallback
              districts={districts}
              selectedDistrict={selectedDistrict}
              onSelectDistrict={setSelectedDistrict}
              hoveredDistrict={hoveredDistrict}
              onHoverDistrict={setHoveredDistrict}
              zoom={fallbackZoom}
            />
            {!lockViewport && (
              <div className="absolute bottom-3 right-3 z-20 flex flex-col overflow-hidden rounded-xl border border-[#cde8e1] bg-white/95 shadow-xl backdrop-blur">
                <button type="button" aria-label="Zoom in on Sierra Leone map" onClick={() => setFallbackZoom((v) => Math.min(2.4, Number((v + .2).toFixed(2))))} className="grid h-10 w-10 place-items-center text-lg font-bold text-[#176b9d] hover:bg-[#eaf8f3]">+</button>
                <span className="h-px bg-[#dcefe9]"/>
                <button type="button" aria-label="Zoom out on Sierra Leone map" disabled={fallbackZoom <= 1} onClick={() => setFallbackZoom((v) => Math.max(1, Number((v - .2).toFixed(2))))} className="grid h-10 w-10 place-items-center text-lg font-bold text-white hover:bg-white/10 disabled:opacity-35">−</button>
                <span className="h-px bg-white/15"/>
                <button type="button" aria-label="Reset Sierra Leone map zoom" onClick={() => setFallbackZoom(1)} className="grid h-10 w-10 place-items-center text-[10px] font-bold text-white hover:bg-white/10">Fit</button>
              </div>
            )}
            {!districts.length && <span className="mm-sierra-map-fallback-badge" role="status">{districtError || 'Loading official district boundaries…'}</span>}
          </div>
        )}
        {mapState === 'ready' && routeState !== 'ready' && (
          <div className="mm-sierra-route-state" role="status">
            {routeState === 'loading' ? 'Loading OpenStreetMap road route…' : routeMessage}
          </div>
        )}
        <div className="mm-sierra-map-north" aria-hidden="true">N ↑</div>
      </div>

      {!compact && (
        <div className="mm-sierra-map-explore">
          <div className="mm-sierra-map-explore-header">
            <div>
              <p className="mm-sierra-map-kicker">DISTRICT EXPLORER · SELECTED AREA</p>
              <p className="mm-sierra-map-title">{activeDistrict?.properties.district_name || selectedDistrict}</p>
              <p className="mm-sierra-map-copy">
                {activeDistrict?.properties.province_name ? activeDistrict.properties.province_name + ' Province · ' : ''}
                Explore transport and logistics services for this district.
              </p>
            </div>
            <span className="mm-sierra-map-chip">16 districts</span>
          </div>
          <div className="mm-sierra-district-grid" aria-label="Select one of Sierra Leone's 16 districts">
            {DISTRICT_NAMES.map((name) => (
              <button type="button" key={name} aria-pressed={selectedDistrict === name}
                onMouseEnter={() => setHoveredDistrict(name)} onMouseLeave={() => setHoveredDistrict(null)}
                onClick={() => setSelectedDistrict(name)} className={selectedDistrict === name ? 'is-active' : ''}>
                {name}
              </button>
            ))}
          </div>
          <div className="mm-sierra-map-service-row" aria-live="polite">
            <span>Services in {selectedDistrict}</span><strong>{activeService}</strong>
            <small>{SERVICE_DETAILS[activeService]}. Select another service above to update this district view. Coverage and provider availability are confirmed when booking.</small>
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="MatMove service categories">
              {(['Rides', 'Delivery', 'Cargo', 'Travel'] as MapService[]).map((service) => (
                <span key={service} className={service === activeService
                  ? 'rounded-full border border-[#bfe8da] bg-[#e4f8ef] px-2.5 py-1 text-[10px] font-extrabold text-[#087b5a]'
                  : 'rounded-full border border-[#d9ece7] bg-white px-2.5 py-1 text-[10px] font-bold text-[#426477]'}>
                  {service}
                </span>
              ))}
            </div>
          </div>
          <div className="mm-sierra-map-place-list" aria-label="Select a destination in Sierra Leone">
            {PLACES.map((place) => (
              <button key={place.name} type="button" aria-pressed={selectedPlaceName === place.name}
                onClick={() => setSelectedPlaceName(place.name)}
                className={selectedPlaceName === place.name ? 'mm-sierra-map-place is-selected' : 'mm-sierra-map-place'}>
                {place.name}
              </button>
            ))}
          </div>
          <p className="mm-sierra-map-disclaimer">
            District geometry: Government of Sierra Leone / OCHA COD-AB SLE v02, CC BY-IGO.
            Road route lines use {matMoveRoutingProviderName} with OpenStreetMap road data. The moving vehicle is a visual route preview, not live tracking.
            Road routing via <a href={matMoveRoutingProviderUrl} target="_blank" rel="noreferrer">{matMoveRoutingProviderName}</a> · Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.
          </p>
        </div>
      )}
    </div>
  );
}
