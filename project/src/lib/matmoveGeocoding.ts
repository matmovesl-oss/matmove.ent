export type MatMoveGeocodedPlace = {
  id: string;
  label: string;
  coordinates: [number, number];
};

export type MatMoveGeocodingBias = { lat: number; lng: number };

type PhotonFeature = {
  type?: unknown;
  geometry?: { type?: unknown; coordinates?: unknown };
  properties?: Record<string, unknown>;
};

type PhotonResponse = { features?: unknown };

const GEOCODING_BASE_URL = (import.meta.env?.VITE_MATMOVE_GEOCODING_URL || '').trim();
const CLIENT_ID = 'matmove.space';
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
  // A cancelled request must not poison the queue for the next map component.
  providerRequestQueue = queued.catch(() => undefined);
  return queued;
}

function formatPhotonPlace(feature: PhotonFeature): MatMoveGeocodedPlace | null {
  if (feature?.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null;
  const [longitude, latitude] = feature.geometry.coordinates;
  if (
    typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
    typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
  ) return null;

  const properties = feature.properties || {};
  const name = textValue(properties.name);
  const houseNumber = textValue(properties.housenumber);
  const street = textValue(properties.street);
  const streetLine = [houseNumber, street].filter(Boolean).join(' ');
  const city = textValue(properties.city) || textValue(properties.town) ||
    textValue(properties.village) || textValue(properties.locality);
  const district = textValue(properties.district) || textValue(properties.suburb);
  const region = textValue(properties.state) || textValue(properties.county);
  const postcode = textValue(properties.postcode);
  const country = textValue(properties.country);

  const primary = name || streetLine || district || city || country;
  if (!primary) return null;
  const tail = [streetLine, postcode, city, district, region, country]
    .filter(Boolean)
    .filter((part, index, all) => part !== primary && all.indexOf(part) === index);
  const label = [primary, ...tail].join(', ');
  const osmType = textValue(properties.osm_type);
  const osmId = properties.osm_id;
  const id = osmType && (typeof osmId === 'string' || typeof osmId === 'number')
    ? `${osmType}:${osmId}`
    : `${longitude.toFixed(6)}:${latitude.toFixed(6)}:${label.toLowerCase()}`;

  return { id, label, coordinates: [longitude, latitude] };
}

function cacheKey(query: string, bias?: MatMoveGeocodingBias) {
  const location = validBias(bias) ? `${bias.lat.toFixed(3)},${bias.lng.toFixed(3)}` : '';
  return `${query.trim().toLocaleLowerCase('en')}: ${location}`;
}

/**
 * Explicit, user-submitted place search against a configured Photon endpoint.
 * This intentionally does not implement automatic autocomplete or reverse geocoding.
 */
export async function searchMatMovePlaces(
  query: string,
  options: { bias?: MatMoveGeocodingBias; signal?: AbortSignal } = {},
): Promise<MatMoveGeocodedPlace[]> {
  const normalizedQuery = typeof query === 'string' ? query.trim().slice(0, 300) : '';
  if (normalizedQuery.length < 3) throw new Error('Enter at least three characters to search for a place.');

  const baseUrl = GEOCODING_BASE_URL.replace(/\/+$/, '');
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new Error('OpenStreetMap place search is not configured in this MatMove environment.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw new Error('Place search requires a secure HTTPS endpoint.');
  }

  const key = cacheKey(normalizedQuery, options.bias);
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.places;
  if (cached) resultCache.delete(key);

  await waitForProviderSlot(options.signal);
  const url = new URL('/api/', endpoint);
  url.searchParams.set('q', normalizedQuery);
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'en');
  if (validBias(options.bias)) {
    url.searchParams.set('lat', String(options.bias.lat));
    url.searchParams.set('lon', String(options.bias.lng));
  }

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Client-Id': CLIENT_ID,
    },
    signal: options.signal,
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Place search is busy. Wait a moment and retry.');
    throw new Error(`Place search is temporarily unavailable (HTTP ${response.status}).`);
  }

  const payload = await response.json() as PhotonResponse;
  const features = Array.isArray(payload?.features) ? payload.features as PhotonFeature[] : [];
  const places = features.map(formatPhotonPlace).filter((place): place is MatMoveGeocodedPlace => !!place).slice(0, 6);

  resultCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, places });
  if (resultCache.size > 100) {
    const now = Date.now();
    for (const [cacheKey, entry] of resultCache) if (entry.expiresAt <= now) resultCache.delete(cacheKey);
    while (resultCache.size > 100) resultCache.delete(resultCache.keys().next().value as string);
  }
  return places;
}
