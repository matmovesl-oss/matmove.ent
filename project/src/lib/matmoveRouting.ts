export type MatMoveRoutePoint = { lat: number; lng: number };
export type MatMoveRouteMode = 'drive' | 'motorcycle' | 'scooter' | 'bicycle';
export type MatMoveRoute = {
  coordinates: [number, number][];
  distanceKm: number;
  durationSeconds: number;
  instructions: string[];
};

type GeoapifyStep = {
  instruction?: unknown;
  transition_instruction?: unknown;
  pre_transition_instruction?: unknown;
};
type GeoapifyLeg = { steps?: unknown };
type GeoapifyRouteFeature = {
  geometry?: { type?: unknown; coordinates?: unknown };
  properties?: {
    distance?: unknown;
    distance_units?: unknown;
    time?: unknown;
    legs?: unknown;
  };
};
type GeoapifyResponse = { features?: unknown; message?: unknown };

const GEOAPIFY_API_KEY = (import.meta.env?.VITE_GEOAPIFY_API_KEY || '').trim();
const GEOAPIFY_ROUTING_URL = 'https://api.geoapify.com/v1/routing';
const MIN_REQUEST_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 20_000;
const routeCache = new Map<string, { expiresAt: number; route: MatMoveRoute }>();
let providerRequestQueue: Promise<void> = Promise.resolve();
let nextProviderRequestAt = 0;

function abortError() {
  return new DOMException('Route request cancelled.', 'AbortError');
}

function wait(milliseconds: number, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(abortError());
    };
    const timer = setTimeout(finish, milliseconds);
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

const validPoint = (point: MatMoveRoutePoint) =>
  Number.isFinite(point.lat) &&
  Math.abs(point.lat) <= 90 &&
  Number.isFinite(point.lng) &&
  Math.abs(point.lng) <= 180;

function routeKey(origin: MatMoveRoutePoint, destination: MatMoveRoutePoint, mode: MatMoveRouteMode) {
  return [origin, destination]
    .map(point => `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`)
    .concat(mode)
    .join(':');
}

function routeCoordinates(feature: GeoapifyRouteFeature): [number, number][] {
  const geometry = feature?.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  let lines: unknown[] = [];
  if (geometry.type === 'LineString') lines = [geometry.coordinates];
  else if (geometry.type === 'MultiLineString') lines = geometry.coordinates;
  else throw new Error('The routing service returned an unsupported route shape.');

  const coordinates: [number, number][] = [];
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    for (const item of line) {
      if (!Array.isArray(item) || item.length < 2) throw new Error('The routing service returned invalid route geometry.');
      const longitude = item[0], latitude = item[1];
      if (
        typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
        typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
      ) throw new Error('The route geometry is outside valid map coordinates.');
      const previous = coordinates[coordinates.length - 1];
      if (!previous || previous[0] !== longitude || previous[1] !== latitude) coordinates.push([longitude, latitude]);
      if (coordinates.length > 100_000) throw new Error('The route geometry is too large.');
    }
  }
  return coordinates;
}

function routeInstructions(legsValue: unknown): string[] {
  if (!Array.isArray(legsValue)) return [];
  return (legsValue as GeoapifyLeg[])
    .flatMap(leg => Array.isArray(leg?.steps) ? leg.steps as GeoapifyStep[] : [])
    .map(step => {
      const instruction = step?.instruction;
      if (typeof instruction === 'string') return instruction.trim();
      if (instruction && typeof instruction === 'object' && typeof (instruction as { text?: unknown }).text === 'string') {
        return ((instruction as { text: string }).text).trim();
      }
      return typeof step?.transition_instruction === 'string'
        ? step.transition_instruction.trim()
        : typeof step?.pre_transition_instruction === 'string'
          ? step.pre_transition_instruction.trim()
          : '';
    })
    .filter(Boolean)
    .slice(0, 40);
}

function validateRoute(payload: GeoapifyResponse): MatMoveRoute {
  const feature = Array.isArray(payload?.features) ? payload.features[0] as GeoapifyRouteFeature : null;
  if (!feature?.geometry || !feature.properties) {
    throw new Error(typeof payload?.message === 'string' ? payload.message : 'No drivable route was found between these locations.');
  }

  const coordinates = routeCoordinates(feature);
  const distance = Number(feature.properties.distance);
  const durationSeconds = Number(feature.properties.time);
  const units = typeof feature.properties.distance_units === 'string'
    ? feature.properties.distance_units.toLowerCase()
    : 'meters';
  const distanceMeters = units.startsWith('mile') ? distance * 1609.344 : distance;
  const distanceKm = distanceMeters / 1000;

  if (
    coordinates.length < 2 ||
    !Number.isFinite(distanceKm) || distanceKm <= 0 ||
    !Number.isFinite(durationSeconds) || durationSeconds <= 0
  ) {
    throw new Error('The routing service returned incomplete route data.');
  }

  return {
    coordinates,
    distanceKm,
    durationSeconds,
    instructions: routeInstructions(feature.properties.legs),
  };
}

/**
 * Returns a best-effort OSM-derived route from Geoapify. Estimates do not include
 * live traffic and must not be presented as guaranteed arrival times.
 */
export async function requestMatMoveRoute(
  origin: MatMoveRoutePoint,
  destination: MatMoveRoutePoint,
  options: { signal?: AbortSignal; mode?: MatMoveRouteMode } = {},
): Promise<MatMoveRoute> {
  if (!validPoint(origin) || !validPoint(destination)) throw new Error('Choose valid pickup and destination points before routing.');
  if (Math.abs(origin.lat - destination.lat) < 1e-7 && Math.abs(origin.lng - destination.lng) < 1e-7) {
    throw new Error('Pickup and destination must be different locations.');
  }
  if (!GEOAPIFY_API_KEY) throw new Error('MatMove road routing is not configured yet. Please try again later.');

  const mode = options.mode || 'drive';
  const key = routeKey(origin, destination, mode);
  const cached = routeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.route;
  if (cached) routeCache.delete(key);

  await waitForProviderSlot(options.signal);
  const url = new URL(GEOAPIFY_ROUTING_URL);
  url.searchParams.set('waypoints', `${origin.lat},${origin.lng}|${destination.lat},${destination.lng}`);
  url.searchParams.set('mode', mode);
  url.searchParams.set('details', 'instruction_details');
  url.searchParams.set('units', 'metric');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('format', 'geojson');
  url.searchParams.set('apiKey', GEOAPIFY_API_KEY);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    referrerPolicy: 'strict-origin-when-cross-origin',
    signal: options.signal,
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error('Road routing is busy. Wait a moment and retry.');
    if (response.status === 401 || response.status === 403) throw new Error('MatMove road routing could not authorize this request. Please contact support.');
    throw new Error(`Road routing is temporarily unavailable (HTTP ${response.status}).`);
  }

  const payload = await response.json() as GeoapifyResponse;
  const route = validateRoute(payload);
  routeCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, route });
  if (routeCache.size > 100) {
    const now = Date.now();
    for (const [cacheKey, entry] of routeCache) if (entry.expiresAt <= now) routeCache.delete(cacheKey);
    while (routeCache.size > 100) routeCache.delete(routeCache.keys().next().value as string);
  }
  return route;
}
