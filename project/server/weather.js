const FRESH_SECONDS = 600;
const SIERRA_LEONE = { minLat: 5.35, maxLat: 10.1, minLon: -14.85, maxLon: -10.1 };

function json(res, status, payload) {
  return res.status(status).json(payload);
}

function readCoordinate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function requestWeather(url, apiKey) {
  const target = new URL(url);
  target.searchParams.set('appid', apiKey);
  target.searchParams.set('units', 'metric');
  target.searchParams.set('lang', 'en');
  const response = await fetch(target, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.data) || payload.data.length === 0) {
    const error = new Error('Weather provider unavailable.');
    error.status = response.status === 401 || response.status === 403 ? 503 : 502;
    throw error;
  }
  return payload.data;
}

export async function servePublicWeather(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  const latValue = readCoordinate(req.query?.lat);
  const lonValue = readCoordinate(req.query?.lon);
  if (latValue === null || lonValue === null ||
      latValue < SIERRA_LEONE.minLat || latValue > SIERRA_LEONE.maxLat ||
      lonValue < SIERRA_LEONE.minLon || lonValue > SIERRA_LEONE.maxLon) {
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 400, { error: 'A valid Sierra Leone weather location is required.' });
  }

  const lat = Math.round(latValue * 100) / 100;
  const lon = Math.round(lonValue * 100) / 100;
  const apiKey = String(process.env.OPENWEATHER_API_KEY || '').trim();
  if (!apiKey) {
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 503, { error: 'weather_not_configured' });
  }

  try {
    const root = 'https://api.openweathermap.org/data/4.0/onecall';
    const currentUrl = `${root}/current?lat=${lat}&lon=${lon}`;
    const hourlyUrl = `${root}/timeline/1h?lat=${lat}&lon=${lon}`;
    const [current, hourly] = await Promise.all([
      requestWeather(currentUrl, apiKey),
      requestWeather(hourlyUrl, apiKey),
    ]);
    const currentRecord = current[0];
    if (!currentRecord || !Array.isArray(currentRecord.weather)) {
      throw new Error('Weather provider returned an incomplete current forecast.');
    }
    const forecast = hourly
      .filter(point => Number.isFinite(Number(point?.dt)))
      .slice(0, 6)
      .map(point => ({
        dt: Number(point.dt),
        temp: Number.isFinite(Number(point.temp)) ? Number(point.temp) : null,
        pop: Number.isFinite(Number(point.pop)) ? Math.min(1, Math.max(0, Number(point.pop))) : null,
        weather: Array.isArray(point.weather) ? point.weather.slice(0, 1).map(item => ({
          main: String(item?.main || ''),
          description: String(item?.description || ''),
          icon: String(item?.icon || ''),
        })) : [],
      }));

    res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${FRESH_SECONDS}, stale-while-revalidate=900`);
    res.setHeader('Vary', 'Accept-Encoding');
    return json(res, 200, {
      location: { lat, lon },
      current: {
        dt: Number(currentRecord.dt),
        temp: Number(currentRecord.temp),
        feels_like: Number(currentRecord.feels_like),
        humidity: Number(currentRecord.humidity),
        wind_speed: Number(currentRecord.wind_speed),
        weather: currentRecord.weather.slice(0, 1).map(item => ({
          main: String(item?.main || ''),
          description: String(item?.description || ''),
          icon: String(item?.icon || ''),
        })),
      },
      hourly: forecast,
      attribution: 'OpenWeather',
      updatedAt: new Date().toISOString(),
    });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 502, { error: 'Weather information is temporarily unavailable.' });
  }
}
