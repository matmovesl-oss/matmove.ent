const FRESH_SECONDS = 600;

function sendJson(res, status, payload) {
  return res.status(status).json(payload);
}

function coordinate(value, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return Math.round(parsed * 100) / 100;
}

async function weatherRequest(url, apiKey) {
  const target = new URL(url);
  target.searchParams.set('appid', apiKey);
  target.searchParams.set('units', 'metric');
  target.searchParams.set('lang', 'en');
  const response = await fetch(target, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.data) || !payload.data.length) {
    const error = new Error('Weather provider unavailable.');
    error.status = response.status === 401 || response.status === 403 ? 503 : 502;
    throw error;
  }
  return payload.data;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const lat = coordinate(req.query?.lat, -90, 90);
  const lon = coordinate(req.query?.lon, -180, 180);
  if (lat === null || lon === null) return sendJson(res, 400, { error: 'A valid location is required.' });

  const apiKey = String(process.env.OPENWEATHER_API_KEY || '').trim();
  if (!apiKey) {
    res.setHeader('Cache-Control', 'no-store');
    return sendJson(res, 503, { error: 'weather_not_configured' });
  }

  try {
    const root = 'https://api.openweathermap.org/data/4.0/onecall';
    const currentUrl = `${root}/current?lat=${lat}&lon=${lon}`;
    const hourlyUrl = `${root}/timeline/1h?lat=${lat}&lon=${lon}`;
    const [current, hourly] = await Promise.all([
      weatherRequest(currentUrl, apiKey),
      weatherRequest(hourlyUrl, apiKey),
    ]);
    const currentRecord = current[0];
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
    if (!currentRecord || !Array.isArray(currentRecord.weather)) throw new Error('Weather provider returned an incomplete forecast.');

    res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${FRESH_SECONDS}, stale-while-revalidate=900`);
    res.setHeader('Vary', 'Accept-Encoding');
    return sendJson(res, 200, {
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
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return sendJson(res, error?.status || 502, { error: 'Weather information is temporarily unavailable.' });
  }
}
