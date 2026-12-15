export type MatMoveGeocodedPlace = {
  id: string;
  label: string;
  coordinates: [number, number];
};

export type MatMoveGeocodingBias = { lat: number; lng: number };

type GeoapifyFeature = {
  type?: unknown;
  geometry?: { type?: unknown; coordinates?: unknown };
  properties?: Record<string, unknown>;
};
type GeoapifyResponse = { features?: unknown; message?: unknown };

const GEOAPIFY_API_KEY = (import.meta.env?.VITE_GEOAPIFY_API_KEY || '').trim();
const GEOAPIFY_GEOCODING_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const MIN_REQUEST_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 30_000;
const resultCache = new Map<string, { expiresAt: number; places: MatMoveGeocodedPlace[] }>();
let providerRequestQueue: Promise<void> = Promise.resolve();
let nextProviderRequestAt = 0;

const textValue = (value: unknown) => typeof value === 'string' ? value.trim() : '';

function validBias(bias?: MatMoveGeocodingBias): bias is MatMoveGeocodingBias {
  return !!bias &&
    Number.isFinite(bias.lat) && Math.abs(bias.lat) <= 90 &&
    Number.isFinite(bias.lng) && Math.abs(bias.lng) <= 180;
}

function abortError() {
  return new DOMException('Place search cancelled.', 'AbortError');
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

function formatGeoapifyPlace(feature: GeoapifyFeature): MatMoveGeocodedPlace | null {
  if (feature?.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null;
  const [longitude, latitude] = feature.geometry.coordinates;
  if (
    typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
    typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
  ) return null;

  const properties = feature.properties || {};
  const label = textValue(properties.formatted) ||
    [properties.name, properties.city, properties.state, properties.country]
      .map(textValue).filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join(', ');
  if (!label) return null;
  const providerId = textValue(properties.place_id) || textValue(properties.datasource && (properties.datasource as Record<string, unknown>).raw && ((properties.datasource as Record<string, unknown>).raw as Record<string, unknown>).osm_id);
  const id = providerId || `${longitude.toFixed(6)}:${latitude.toFixed(6)}:${label.toLowerCase()}`;
  return { id, label, coordinates: [longitude, latitude] };
}

function cacheKey(query: string, bias?: MatMoveGeocodingBias) {
  const location = validBias(bias) ? `${bias.lat.toFixed(3)},${bias.lng.toFixed(3)}` : '';
  return `${query.trim().toLocaleLowerCase('en')}: ${location}`;
}

/**
 * Explicit, user-submitted address/place search using Geoapify's OSM-backed
 * autocomplete API. This deliberately avoids a request on each keystroke.
 */
export async function searchMatMovePlaces(
  query: string,
  options: { bias?: MatMoveGeocodingBias; signal?: AbortSignal } = {},
): Promise<MatMoveGeocodedPlace[]> {
  const normalizedQuery = typeof query === 'string' ? query.trim().slice(0, 300) : '';
  if (normalizedQuery.length < 3) throw new Error('Enter at least three characters to search for a place.');
  if (!GEOAPIFY_API_KEY) throw new Error('MatMove place search is not configured yet. Please try again later.');

  const key = cacheKey(normalizedQuery, options.bias);
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.places;
  if (cached) resultCache.delete(key);

  await waitForProviderSlot(options.signal);
  const url = new URL(GEOAPIFY_GEOCODING_URL);
  url.searchParams.set('text', normalizedQuery);
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'en');
  url.searchParams.set('format', 'geojson');
  if (validBias(options.bias)) {
    url.searchParams.set('bias', `proximity:${options.bias.lng},${options.bias.lat}`);
  }
  url.searchParams.set('apiKey', GEOAPIFY_API_KEY);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    referrerPolicy: 'strict-origin-when-cross-origin',
    signal: options.signal,
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Place search is busy. Wait a moment and retry.');
    if (response.status === 401 || response.status === 403) throw new Error('MatMove place search could not authorize this request. Please contact support.');
    throw new Error(`Place search is temporarily unavailable (HTTP ${response.status}).`);
  }

  const payload = await response.json() as GeoapifyResponse;
  const features = Array.isArray(payload?.features) ? payload.features as GeoapifyFeature[] : [];
  const places = features.map(formatGeoapifyPlace).filter((place): place is MatMoveGeocodedPlace => !!place).slice(0, 6);

  resultCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, places });
  if (resultCache.size > 100) {
    const now = Date.now();
    for (const [cacheKey, entry] of resultCache) if (entry.expiresAt <= now) resultCache.delete(cacheKey);
    while (resultCache.size > 100) resultCache.delete(resultCache.keys().next().value as string);
  }
  return places;
}
