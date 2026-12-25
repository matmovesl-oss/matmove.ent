export type MatMoveGeocodedPlace = { id: string; label: string; coordinates: [number, number] };
export type MatMoveGeocodingBias = { lat: number; lng: number };
type PlaceFeature = { type?: unknown; geometry?: { type?: unknown; coordinates?: unknown }; properties?: Record<string, unknown> };
type GeoapifyResponse = { features?: unknown; message?: unknown };
const GEOAPIFY_API_KEY = (import.meta.env?.VITE_GEOAPIFY_API_KEY || '').trim();
const PHOTON_BASE_URL = (import.meta.env?.VITE_MATMOVE_GEOCODING_URL || '').trim();
const GEOAPIFY_GEOCODING_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const MIN_REQUEST_INTERVAL_MS = 1100, CACHE_TTL_MS = 30_000;
export const matMoveGeocodingProviderName = GEOAPIFY_API_KEY ? 'Geoapify' : 'Photon';
export const matMoveGeocodingProviderUrl = GEOAPIFY_API_KEY ? 'https://www.geoapify.com/' : 'https://github.com/komoot/photon';
const resultCache = new Map<string, { expiresAt: number; places: MatMoveGeocodedPlace[] }>();
let providerRequestQueue: Promise<void> = Promise.resolve(), nextProviderRequestAt = 0;
const textValue = (v: unknown) => typeof v === 'string' ? v.trim() : '';

// Treat "Street A by Street B" as an intersection request, not a fuzzy nearby-place search.
export function intersectionStreetNames(query: string): [string, string] | null {
  const match = String(query || '').trim().match(/^(.+?)\\s+(?:by|&|and|at)\\s+(.+)$/i);
  if (!match) return null;
  const clean = (value: string) => value.replace(/[,;]+/g, ' ').replace(/\\s+/g, ' ').trim().toLocaleLowerCase('en');
  const first = clean(match[1]), second = clean(match[2]);
  return first.length >= 4 && second.length >= 4 ? [first, second] : null;
}
export function isIntersectionQuery(query: string): boolean {
  return intersectionStreetNames(query) !== null;
}
function matchesIntersection(label: string, streets: [string, string]): boolean {
  const normalized = label.toLocaleLowerCase('en').replace(/[^a-z0-9]+/g, ' ').replace(/\\s+/g, ' ').trim();
  return streets.every(street => {
    const needle = street.replace(/[^a-z0-9]+/g, ' ').replace(/\\s+/g, ' ').trim();
    return needle.length > 0 && normalized.includes(needle);
  });
}
function validBias(b?: MatMoveGeocodingBias): b is MatMoveGeocodingBias {
  return !!b && Number.isFinite(b.lat) && Math.abs(b.lat) <= 90 && Number.isFinite(b.lng) && Math.abs(b.lng) <= 180;
}
function abortError() { return new DOMException('Place search cancelled.', 'AbortError'); }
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
function formatPlace(feature: PlaceFeature): MatMoveGeocodedPlace | null {
  if (feature?.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null;
  const longitude = feature.geometry.coordinates[0], latitude = feature.geometry.coordinates[1];
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null;
  const p = feature.properties || {};
  const countryCode = textValue(p.country_code || p.countrycode).toLowerCase();
  if (countryCode !== 'sl') return null;
  const name = textValue(p.name);
  const street = [textValue(p.housenumber), textValue(p.street)].filter(Boolean).join(' ');
  const city = textValue(p.city) || textValue(p.town) || textValue(p.village);
  const parts = [p.formatted, name, street, city, p.state || p.county, p.country]
    .map(textValue).filter((x, i, all) => x && all.indexOf(x) === i);
  const label = textValue(p.formatted) || parts.slice(1).join(', ');
  if (!label) return null;
  const id = textValue(p.place_id) ||
    (textValue(p.osm_type) && (typeof p.osm_id === 'number' || typeof p.osm_id === 'string')
      ? textValue(p.osm_type) + ':' + p.osm_id
      : longitude.toFixed(6) + ':' + latitude.toFixed(6) + ':' + label.toLowerCase());
  return { id, label, coordinates: [longitude, latitude] };
}
function cacheKey(query: string, bias?: MatMoveGeocodingBias) {
  const location = validBias(bias) ? bias.lat.toFixed(3) + ',' + bias.lng.toFixed(3) : '';
  return query.trim().toLocaleLowerCase('en') + ': ' + location;
}
async function fetchPlaces(query: string, bias?: MatMoveGeocodingBias, signal?: AbortSignal) {
  let url: URL;
  if (GEOAPIFY_API_KEY) {
    url = new URL(GEOAPIFY_GEOCODING_URL);
    url.searchParams.set('text', query);
    url.searchParams.set('limit', '6');
    url.searchParams.set('lang', 'en');
    url.searchParams.set('format', 'geojson');
    url.searchParams.set('filter', 'countrycode:sl');
    if (validBias(bias)) url.searchParams.set('bias', 'proximity:' + bias.lng + ',' + bias.lat);
    url.searchParams.set('apiKey', GEOAPIFY_API_KEY);
  } else {
    let endpoint: URL;
    try { endpoint = new URL(PHOTON_BASE_URL); }
    catch { throw new Error('MatMove place search is not configured yet. Please try again later.'); }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
      throw new Error('Place search requires a secure HTTPS endpoint.');
    }
    url = new URL('/api/', endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '6');
    url.searchParams.set('lang', 'en');
    if (validBias(bias)) {
      url.searchParams.set('lat', String(bias.lat));
      url.searchParams.set('lon', String(bias.lng));
    }
  }
  const response = await fetch(url.toString(), {
    method: 'GET', headers: { Accept: 'application/json' },
    referrerPolicy: 'strict-origin-when-cross-origin', signal,
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Place search is busy. Wait a moment and retry.');
    if (response.status === 401 || response.status === 403) throw new Error('MatMove place search could not authorize this request. Please contact support.');
    throw new Error('Place search is temporarily unavailable (HTTP ' + response.status + ').');
  }
  const payload = await response.json() as GeoapifyResponse;
  const features = Array.isArray(payload?.features) ? payload.features as PlaceFeature[] : [];
  return features.map(formatPlace).filter((p): p is MatMoveGeocodedPlace => !!p).slice(0, 6);
}
export async function searchMatMovePlaces(
  query: string,
  options: { bias?: MatMoveGeocodingBias; signal?: AbortSignal } = {},
): Promise<MatMoveGeocodedPlace[]> {
  const normalized = typeof query === 'string' ? query.trim().slice(0, 300) : '';
  if (normalized.length < 3) throw new Error('Enter at least three characters to search for a place.');
  if (!GEOAPIFY_API_KEY && !PHOTON_BASE_URL) throw new Error('MatMove place search is not configured yet. Please try again later.');
  const key = cacheKey(normalized, options.bias), cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.places;
  if (cached) resultCache.delete(key);
  await waitForProviderSlot(options.signal);
  const streets = intersectionStreetNames(normalized);
  const lookupQuery = streets ? normalized + ', Freetown, Sierra Leone' : normalized;
  const fetched = await fetchPlaces(lookupQuery, options.bias, options.signal);
  // Never return a nearby street as if it were the requested intersection.
  const places = streets ? fetched.filter(place => matchesIntersection(place.label, streets)) : fetched;
  resultCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, places });
  if (resultCache.size > 100) {
    const now = Date.now();
    for (const [cacheKey, entry] of resultCache) if (entry.expiresAt <= now) resultCache.delete(cacheKey);
    while (resultCache.size > 100) resultCache.delete(resultCache.keys().next().value as string);
  }
  return places;
}
