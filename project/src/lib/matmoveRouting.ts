export type MatMoveRoutePoint = { lat: number; lng: number };
export type MatMoveRoute = {
  coordinates: [number, number][];
  distanceKm: number;
  durationSeconds: number;
  instructions: string[];
};

type ValhallaManeuver = { instruction?: unknown };
type ValhallaLeg = {
  shape?: unknown;
  summary?: { length?: unknown; time?: unknown };
  maneuvers?: ValhallaManeuver[];
};
type ValhallaResponse = {
  trip?: {
    status?: number;
    status_message?: string;
    summary?: { length?: unknown; time?: unknown };
    legs?: ValhallaLeg[];
  };
  error?: string;
  error_code?: number;
};

const ROUTING_BASE_URL = (import.meta.env?.VITE_MATMOVE_ROUTING_URL || '').trim();
const CLIENT_ID = 'matmove.space';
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
  // A cancelled request must not poison the queue for later users of the map.
  providerRequestQueue = queued.catch(() => undefined);
  return queued;
}

const validPoint = (point: MatMoveRoutePoint) =>
  Number.isFinite(point.lat) &&
  Math.abs(point.lat) <= 90 &&
  Number.isFinite(point.lng) &&
  Math.abs(point.lng) <= 180;

function routeKey(origin: MatMoveRoutePoint, destination: MatMoveRoutePoint) {
  return [origin, destination]
    .map(point => `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`)
    .join(':');
}

function waitForProviderSlot(signal?: AbortSignal) {
  const delay = Math.max(0, MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt));
  if (signal?.aborted) return Promise.reject(new DOMException('Route request cancelled.', 'AbortError'));
  if (delay === 0) {
    lastRequestAt = Date.now();
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      lastRequestAt = Date.now();
      resolve();
    }, delay);
    const abort = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new DOMException('Route request cancelled.', 'AbortError'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function decodeValhallaPolyline6(encoded: string): [number, number][] {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > 2_000_000) return [];
  const coordinates: [number, number][] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  const readDelta = () => {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid route geometry.');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Invalid route geometry.');
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };

  while (index < encoded.length) {
    latitude += readDelta();
    longitude += readDelta();
    const lat = latitude / 1_000_000;
    const lng = longitude / 1_000_000;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('Route geometry is outside valid map coordinates.');
    }
    coordinates.push([lng, lat]);
    if (coordinates.length > 100_000) throw new Error('Route geometry is too large.');
  }
  return coordinates;
}

function validateRoute(payload: ValhallaResponse): MatMoveRoute {
  const trip = payload?.trip;
  const legs = Array.isArray(trip?.legs) ? trip.legs : [];
  if (!trip || trip.status !== 0 || !legs.length) {
    throw new Error(payload?.error || trip?.status_message || 'No drivable route was found between these locations.');
  }

  const coordinates: [number, number][] = [];
  for (const leg of legs) {
    if (typeof leg.shape !== 'string') continue;
    const decoded = decodeValhallaPolyline6(leg.shape);
    for (const coordinate of decoded) {
      const previous = coordinates[coordinates.length - 1];
      if (!previous || previous[0] !== coordinate[0] || previous[1] !== coordinate[1]) coordinates.push(coordinate);
    }
  }

  const distanceKm = Number(trip.summary?.length);
  const durationSeconds = Number(trip.summary?.time);
  if (
    coordinates.length < 2 ||
    !Number.isFinite(distanceKm) || distanceKm <= 0 ||
    !Number.isFinite(durationSeconds) || durationSeconds <= 0
  ) {
    throw new Error('The routing service returned incomplete route data.');
  }

  const instructions = legs
    .flatMap(leg => Array.isArray(leg.maneuvers) ? leg.maneuvers : [])
    .map(maneuver => typeof maneuver.instruction === 'string' ? maneuver.instruction.trim() : '')
    .filter(Boolean)
    .slice(0, 40);

  return { coordinates, distanceKm, durationSeconds, instructions };
}

export async function requestMatMoveRoute(
  origin: MatMoveRoutePoint,
  destination: MatMoveRoutePoint,
  options: { signal?: AbortSignal } = {},
): Promise<MatMoveRoute> {
  if (!validPoint(origin) || !validPoint(destination)) throw new Error('Choose valid pickup and destination points before routing.');
  if (Math.abs(origin.lat - destination.lat) < 1e-7 && Math.abs(origin.lng - destination.lng) < 1e-7) {
    throw new Error('Pickup and destination must be different locations.');
  }

  const key = routeKey(origin, destination);
  const cached = routeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.route;
  if (cached) routeCache.delete(key);

  const baseUrl = ROUTING_BASE_URL.replace(/\/+$/, '');
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new Error('MatMove road routing is not configured. Please try again later.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw new Error('MatMove road routing requires a secure HTTPS endpoint.');
  }

  await waitForProviderSlot(options.signal);
  const response = await fetch(`${endpoint.toString().replace(/\/+$/, '')}/route`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Client-Id': CLIENT_ID,
    },
    body: JSON.stringify({
      locations: [
        { lat: origin.lat, lon: origin.lng, type: 'break' },
        { lat: destination.lat, lon: destination.lng, type: 'break' },
      ],
      costing: 'auto',
      units: 'kilometers',
      language: 'en-GB',
      directions_type: 'instructions',
      format: 'json',
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error('Road routing is busy. Wait a moment and retry.');
    throw new Error(`Road routing is temporarily unavailable (HTTP ${response.status}).`);
  }

  const payload = await response.json() as ValhallaResponse;
  const route = validateRoute(payload);
  routeCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, route });
  if (routeCache.size > 100) {
    const now = Date.now();
    for (const [cacheKey, entry] of routeCache) if (entry.expiresAt <= now) routeCache.delete(cacheKey);
    while (routeCache.size > 100) routeCache.delete(routeCache.keys().next().value as string);
  }
  return route;
}
