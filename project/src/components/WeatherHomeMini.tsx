import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow,
  CloudSun, Droplets, MapPin, Navigation, RefreshCw, Sun, Wind, X,
  type LucideIcon,
} from 'lucide-react';

type WeatherPoint = {
  dt: number;
  temp: number | null;
  pop?: number | null;
  weather?: Array<{ main?: string; description?: string; icon?: string }>;
};
type WeatherPayload = {
  current: {
    dt: number;
    temp: number;
    feels_like?: number;
    humidity?: number;
    wind_speed?: number;
    weather?: Array<{ main?: string; description?: string; icon?: string }>;
  };
  hourly: WeatherPoint[];
  attribution?: string;
};
type Place = { lat: number; lon: number; label: string };

const Freetown: Place = { lat: 8.484, lon: -13.2299, label: 'Freetown' };
const STORAGE_KEY = 'matmove:weather-location:v1';

function initialPlace(): Place {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    if (value) {
      const parsed = JSON.parse(value);
      const lat = Number(parsed?.lat), lon = Number(parsed?.lon);
      if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180) {
        return { lat, lon, label: 'Your area' };
      }
    }
  } catch { /* Weather defaults to Freetown when browser storage is unavailable. */ }
  return Freetown;
}

function conditionIcon(main?: string, icon?: string): LucideIcon {
  const value = String(main || '').toLowerCase();
  if (value.includes('thunder')) return CloudLightning;
  if (value.includes('drizzle')) return CloudDrizzle;
  if (value.includes('rain')) return CloudRain;
  if (value.includes('snow')) return CloudSnow;
  if (value.includes('fog') || value.includes('mist') || value.includes('haze')) return CloudFog;
  if (value.includes('cloud')) return CloudSun;
  if (value.includes('clear')) return String(icon || '').endsWith('n') ? Cloud : Sun;
  return CloudSun;
}
function temperature(value: unknown) {
  return Number.isFinite(Number(value)) ? `${Math.round(Number(value))}°` : '—';
}
function hourLabel(value: number) {
  return new Date(value * 1000).toLocaleTimeString([], { hour: 'numeric' });
}
function weatherText(point?: { weather?: Array<{ description?: string; main?: string }> }) {
  const value = point?.weather?.[0]?.description || point?.weather?.[0]?.main || 'Conditions unavailable';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function WeatherHomeMini() {
  const [place, setPlace] = useState<Place>(initialPlace);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [locationNotice, setLocationNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const query = new URLSearchParams({ lat: place.lat.toFixed(2), lon: place.lon.toFixed(2) });
      const response = await fetch(`/api/get-live-wallet?action=weather_public&${query.toString()}`, { method: 'GET', headers: { Accept: 'application/json' }, signal });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (payload?.error === 'weather_not_configured') throw new Error('Weather setup is not complete yet.');
        throw new Error('Weather is temporarily unavailable.');
      }
      if (!payload?.current || !Array.isArray(payload.hourly)) throw new Error('Weather data could not be verified.');
      setWeather(payload as WeatherPayload);
      setError('');
    } catch (cause: any) {
      if (cause?.name !== 'AbortError') setError(cause?.message || 'Weather is temporarily unavailable.');
    }
  }, [place.lat, place.lon]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void load();
    }, 10 * 60 * 1000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load, refreshKey]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const useMyLocation = () => {
    setLocationNotice('');
    if (!navigator.geolocation) {
      setLocationNotice('This browser cannot share a location. Weather is still set to Freetown.');
      return;
    }
    navigator.geolocation.getCurrentPosition(position => {
      const next: Place = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        label: 'Your area',
      };
      setPlace(next);
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ lat: next.lat, lon: next.lon })); } catch { /* Weather remains available for this session. */ }
      setLocationNotice('Weather location updated. Your ride pickup and destination were not changed.');
    }, () => {
      setLocationNotice('Location was not shared. Weather remains set to Freetown.');
    }, { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 });
  };

  const CurrentIcon = conditionIcon(weather?.current?.weather?.[0]?.main, weather?.current?.weather?.[0]?.icon);
  const condition = weatherText(weather?.current);
  const buttonDescription = weather ? `${temperature(weather.current.temp)}, ${condition}, ${place.label}` : 'Weather forecast';

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={buttonDescription} title={buttonDescription} className="inline-flex h-11 min-w-0 max-w-[104px] items-center gap-1.5 rounded-2xl border border-sky-100 bg-white/95 px-2.5 text-left text-slate-800 shadow-sm transition hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600">
        <CurrentIcon size={20} className="shrink-0 text-sky-600"/>
        <span className="min-w-0 leading-tight">
          <strong className="block text-sm font-extrabold tabular-nums">{weather ? temperature(weather.current.temp) : 'Weather'}</strong>
          <small className="block truncate text-[9px] font-semibold text-slate-500">{weather ? place.label : error ? 'Unavailable' : 'Forecast'}</small>
        </span>
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-[10020] flex items-end justify-center bg-slate-950/45 p-2 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="mm-weather-title" className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-[1.75rem] border border-white/80 bg-white p-4 shadow-2xl sm:p-5">
            <header className="flex items-center justify-between gap-3">
              <div><p className="text-[10px] font-black uppercase tracking-[.16em] text-sky-700">MatMove local forecast</p><h2 id="mm-weather-title" className="text-xl font-black text-slate-950">Weather · {place.label}</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close weather" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600"><X size={18}/></button>
            </header>

            {weather ? (
              <>
                <section className="mt-4 rounded-2xl bg-gradient-to-br from-sky-50 via-white to-emerald-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div><p className="text-xs font-semibold text-slate-500">Current conditions</p><p className="mt-1 text-5xl font-black tracking-tight text-slate-950">{temperature(weather.current.temp)}</p><p className="mt-1 text-sm font-bold text-slate-700">{condition}</p><p className="mt-1 text-xs text-slate-500">Feels like {temperature(weather.current.feels_like)}</p></div>
                    <CurrentIcon size={64} strokeWidth={1.5} className="text-sky-600"/>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-white/85 p-2.5"><Droplets size={15} className="text-sky-600"/><p className="mt-1 text-[10px] text-slate-500">Humidity</p><p className="text-sm font-extrabold text-slate-900">{Number.isFinite(Number(weather.current.humidity)) ? `${Math.round(Number(weather.current.humidity))}%` : '—'}</p></div>
                    <div className="rounded-xl bg-white/85 p-2.5"><Wind size={15} className="text-emerald-700"/><p className="mt-1 text-[10px] text-slate-500">Wind</p><p className="text-sm font-extrabold text-slate-900">{Number.isFinite(Number(weather.current.wind_speed)) ? `${Number(weather.current.wind_speed).toFixed(1)} m/s` : '—'}</p></div>
                    <div className="rounded-xl bg-white/85 p-2.5"><MapPin size={15} className="text-sky-700"/><p className="mt-1 text-[10px] text-slate-500">Location</p><p className="truncate text-sm font-extrabold text-slate-900">{place.label}</p></div>
                  </div>
                </section>
                <section className="mt-4">
                  <h3 className="text-sm font-extrabold text-slate-900">Next hours</h3>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {weather.hourly.slice(0, 6).map((point, index) => {
                      const Icon = conditionIcon(point.weather?.[0]?.main, point.weather?.[0]?.icon);
                      return <div key={point.dt || index} className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 text-center">
                        <p className="text-[10px] font-semibold text-slate-500">{index === 0 ? 'Now' : hourLabel(point.dt)}</p>
                        <Icon size={21} className="mx-auto my-1 text-sky-600"/>
                        <p className="text-sm font-extrabold tabular-nums text-slate-900">{temperature(point.temp)}</p>
                        {point.pop != null && <p className="mt-1 text-[10px] font-semibold text-sky-700">{Math.round(point.pop * 100)}% rain</p>}
                      </div>;
                    })}
                  </div>
                </section>
              </>
            ) : (
              <section className="mt-4 rounded-2xl border border-sky-100 bg-sky-50 p-4">
                <div className="flex items-center gap-2 text-sky-800"><CloudSun size={23}/><p className="text-sm font-bold">Live weather is not available yet.</p></div>
                <p className="mt-2 text-xs leading-5 text-slate-600">{error || 'Weather information is loading in the background.'} MatMove will show current conditions and the next hours here once the provider is configured.</p>
              </section>
            )}

            {locationNotice && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">{locationNotice}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={useMyLocation} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-bold text-sky-900"><Navigation size={15}/>Use my location</button>
              <button type="button" onClick={() => setRefreshKey(value => value + 1)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700"><RefreshCw size={15}/>Refresh</button>
            </div>
            <p className="mt-3 text-center text-[10px] text-slate-400">Weather data by <a href="https://openweathermap.org/" target="_blank" rel="noopener noreferrer" className="font-semibold underline">OpenWeather</a>. Forecasts can change.</p>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}
