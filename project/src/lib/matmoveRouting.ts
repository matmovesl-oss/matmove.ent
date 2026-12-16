export type MatMoveRoutePoint = { lat: number; lng: number };
export type MatMoveRouteMode = 'drive' | 'light_truck' | 'motorcycle' | 'scooter' | 'bicycle';
export type MatMoveRoute = { coordinates: [number, number][]; distanceKm: number; durationSeconds: number; instructions: string[] };
type GeoapifyStep = { instruction?: unknown; transition_instruction?: unknown; pre_transition_instruction?: unknown };
type GeoapifyRouteFeature = { geometry?: { type?: unknown; coordinates?: unknown }; properties?: { distance?: unknown; distance_units?: unknown; time?: unknown; legs?: unknown } };
type GeoapifyResponse = { features?: unknown; message?: unknown };
type ValhallaLeg = { shape?: unknown; maneuvers?: { instruction?: unknown }[] };
type ValhallaResponse = { trip?: { status?: number; status_message?: string; summary?: { length?: unknown; time?: unknown }; legs?: ValhallaLeg[] }; error?: string };
const GEOAPIFY_API_KEY = (import.meta.env?.VITE_GEOAPIFY_API_KEY || '').trim();
const VALHALLA_BASE_URL = (import.meta.env?.VITE_MATMOVE_ROUTING_URL || '').trim();
const GEOAPIFY_ROUTING_URL = 'https://api.geoapify.com/v1/routing';
const MIN_REQUEST_INTERVAL_MS = 1100, CACHE_TTL_MS = 20_000;
export const matMoveRoutingProviderName = GEOAPIFY_API_KEY ? 'Geoapify' : 'Valhalla';
export const matMoveRoutingProviderUrl = GEOAPIFY_API_KEY ? 'https://www.geoapify.com/' : 'https://valhalla.github.io/valhalla/';

/**
 * Bike is MatMove's motorbike/Okada service. Geoapify has a light-truck
 * profile for vans; Valhalla's Preview fallback intentionally maps vans to auto
 * until their actual dimensions are known (its truck defaults are heavy-truck sized).
 */
export function matMoveRouteModeForVehicleType(vehicleType: unknown): MatMoveRouteMode {
  const normalized = typeof vehicleType === 'string'
    ? vehicleType.toLowerCase().replace(/[\s_-]+/g, '')
    : '';
  if (['bike', 'motorbike', 'motorcycle', 'okada'].some(kind => normalized.includes(kind))) return 'motorcycle';
  if (normalized.includes('van')) return 'light_truck';
  return 'drive';
}
const VALHALLA_COSTING: Record<MatMoveRouteMode, string> = {
  drive: 'auto', light_truck: 'auto', motorcycle: 'motorcycle', scooter: 'motor_scooter', bicycle: 'bicycle',
};
const routeCache = new Map<string, { expiresAt: number; route: MatMoveRoute }>();
let providerRequestQueue: Promise<void> = Promise.resolve(), nextProviderRequestAt = 0;
function abortError() { return new DOMException('Route request cancelled.', 'AbortError'); }
function wait(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const finish = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(abortError()); };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
function waitForProviderSlot(signal?: AbortSignal) {
  const queued = providerRequestQueue.then(async () => {
    if (signal?.aborted) throw abortError();
    const delay = Math.max(0, nextProviderRequestAt - Date.now());
    if (delay > 0) await wait(delay, signal);
    if (signal?.aborted) throw abortError();
    nextProviderRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS;
  });
  providerRequestQueue = queued.catch(() => undefined);
  return queued;
}
const validPoint = (p: MatMoveRoutePoint) => Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
function routeKey(a: MatMoveRoutePoint, b: MatMoveRoutePoint, mode: MatMoveRouteMode) {
  return [a, b].map(p => p.lat.toFixed(6) + ',' + p.lng.toFixed(6)).concat(mode).join(':');
}
function geoapifyCoordinates(feature: GeoapifyRouteFeature): [number, number][] {
  const geometry = feature?.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] :
    geometry.type === 'MultiLineString' ? geometry.coordinates : [];
  const coordinates: [number, number][] = [];
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    for (const item of line) {
      if (!Array.isArray(item) || item.length < 2) throw new Error('The routing service returned invalid route geometry.');
      const lng = item[0], lat = item[1];
      if (typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180 ||
          typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90) throw new Error('Route geometry is outside valid map coordinates.');
      const prev = coordinates[coordinates.length - 1];
      if (!prev || prev[0] !== lng || prev[1] !== lat) coordinates.push([lng, lat]);
      if (coordinates.length > 100_000) throw new Error('Route geometry is too large.');
    }
  }
  return coordinates;
}
function geoapifyInstructions(legsValue: unknown): string[] {
  if (!Array.isArray(legsValue)) return [];
  return (legsValue as { steps?: unknown }[]).flatMap(leg => Array.isArray(leg?.steps) ? leg.steps as GeoapifyStep[] : [])
    .map(step => typeof step.instruction === 'string' ? step.instruction.trim() :
      (step.instruction && typeof step.instruction === 'object' && typeof (step.instruction as { text?: unknown }).text === 'string'
        ? String((step.instruction as { text: string }).text).trim()
        : typeof step.transition_instruction === 'string' ? step.transition_instruction.trim()
        : typeof step.pre_transition_instruction === 'string' ? step.pre_transition_instruction.trim() : ''))
    .filter(Boolean).slice(0, 40);
}
function validateGeoapify(payload: GeoapifyResponse): MatMoveRoute {
  const feature = Array.isArray(payload.features) ? payload.features[0] as GeoapifyRouteFeature : null;
  if (!feature?.geometry || !feature.properties) throw new Error(typeof payload.message === 'string' ? payload.message : 'No drivable route was found.');
  const coordinates = geoapifyCoordinates(feature);
  const distance = Number(feature.properties.distance), durationSeconds = Number(feature.properties.time);
  const units = typeof feature.properties.distance_units === 'string' ? feature.properties.distance_units.toLowerCase() : 'meters';
  const distanceKm = (units.startsWith('mile') ? distance * 1609.344 : distance) / 1000;
  if (coordinates.length < 2 || !Number.isFinite(distanceKm) || distanceKm <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('The routing service returned incomplete route data.');
  }
  return { coordinates, distanceKm, durationSeconds, instructions: geoapifyInstructions(feature.properties.legs) };
}
export function decodeValhallaPolyline6(encoded: string): [number, number][] {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > 2_000_000) return [];
  const coordinates: [number, number][] = [];
  let index = 0, latValue = 0, lngValue = 0;
  const delta = () => {
    let result = 0, shift = 0, byte = 0;
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid route geometry.');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Invalid route geometry.');
      result |= (byte & 0x1f) << shift; shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < encoded.length) {
    latValue += delta(); lngValue += delta();
    const lat = latValue / 1_000_000, lng = lngValue / 1_000_000;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Route geometry is outside valid map coordinates.');
    coordinates.push([lng, lat]);
    if (coordinates.length > 100_000) throw new Error('Route geometry is too large.');
  }
  return coordinates;
}
function validateValhalla(payload: ValhallaResponse): MatMoveRoute {
  const trip = payload.trip, legs = Array.isArray(trip?.legs) ? trip.legs : [];
  if (!trip || trip.status !== 0 || !legs.length) throw new Error(payload.error || trip?.status_message || 'No drivable route was found.');
  const coordinates: [number, number][] = [];
  for (const leg of legs) {
    if (typeof leg.shape !== 'string') continue;
    for (const pt of decodeValhallaPolyline6(leg.shape)) {
      const prev = coordinates[coordinates.length - 1];
      if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) coordinates.push(pt);
    }
  }
  const distanceKm = Number(trip.summary?.length), durationSeconds = Number(trip.summary?.time);
  if (coordinates.length < 2 || !Number.isFinite(distanceKm) || distanceKm <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('The routing service returned incomplete route data.');
  }
  const instructions = legs.flatMap(leg => Array.isArray(leg.maneuvers) ? leg.maneuvers : [])
    .map(m => typeof m.instruction === 'string' ? m.instruction.trim() : '').filter(Boolean).slice(0, 40);
  return { coordinates, distanceKm, durationSeconds, instructions };
}
async function requestGeoapify(origin: MatMoveRoutePoint, dest: MatMoveRoutePoint, mode: MatMoveRouteMode, signal?: AbortSignal) {
  const url = new URL(GEOAPIFY_ROUTING_URL);
  url.searchParams.set('waypoints', origin.lat + ',' + origin.lng + '|' + dest.lat + ',' + dest.lng);
  url.searchParams.set('mode', mode);
  url.searchParams.set('details', 'instruction_details');
  url.searchParams.set('units', 'metric');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('format', 'geojson');
  url.searchParams.set('apiKey', GEOAPIFY_API_KEY);
  const response = await fetch(url.toString(), { method: 'GET', headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin', signal });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Road routing is busy. Wait a moment and retry.');
    if (response.status === 401 || response.status === 403) throw new Error('MatMove road routing could not authorize this request. Please contact support.');
    throw new Error('Road routing is temporarily unavailable (HTTP ' + response.status + ').');
  }
  return validateGeoapify(await response.json() as GeoapifyResponse);
}
async function requestValhalla(origin: MatMoveRoutePoint, dest: MatMoveRoutePoint, mode: MatMoveRouteMode, signal?: AbortSignal) {
  let endpoint: URL;
  try { endpoint = new URL(VALHALLA_BASE_URL); }
  catch { throw new Error('MatMove road routing is not configured yet. Please try again later.'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('MatMove road routing requires a secure HTTPS endpoint.');
  const response = await fetch(endpoint.toString().replace(/\/+$/, '') + '/route', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Client-Id': 'matmove.space' },
    body: JSON.stringify({
      locations: [{ lat: origin.lat, lon: origin.lng, type: 'break' }, { lat: dest.lat, lon: dest.lng, type: 'break' }],
      costing: VALHALLA_COSTING[mode], units: 'kilometers', language: 'en-GB', directions_type: 'instructions', format: 'json'
    }),
    signal
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Road routing is busy. Wait a moment and retry.');
    throw new Error('Road routing is temporarily unavailable (HTTP ' + response.status + ').');
  }
  return validateValhalla(await response.json() as ValhallaResponse);
}
export async function requestMatMoveRoute(
  origin: MatMoveRoutePoint,
  destination: MatMoveRoutePoint,
  options: { signal?: AbortSignal; mode?: MatMoveRouteMode } = {},
): Promise<MatMoveRoute> {
  if (!validPoint(origin) || !validPoint(destination)) throw new Error('Choose valid pickup and destination points before routing.');
  if (Math.abs(origin.lat - destination.lat) < 1e-7 && Math.abs(origin.lng - destination.lng) < 1e-7) throw new Error('Pickup and destination must be different locations.');
  const mode = options.mode || 'drive';
  if (!GEOAPIFY_API_KEY && !VALHALLA_BASE_URL) throw new Error('MatMove road routing is not configured yet. Please try again later.');
  const key = routeKey(origin, destination, mode), cached = routeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.route;
  if (cached) routeCache.delete(key);
  await waitForProviderSlot(options.signal);
  const route = GEOAPIFY_API_KEY
    ? await requestGeoapify(origin, destination, mode, options.signal)
    : await requestValhalla(origin, destination, mode, options.signal);
  routeCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, route });
  if (routeCache.size > 100) {
    const now = Date.now();
    for (const [k, entry] of routeCache) if (entry.expiresAt <= now) routeCache.delete(k);
    while (routeCache.size > 100) routeCache.delete(routeCache.keys().next().value as string);
  }
  return route;
}
