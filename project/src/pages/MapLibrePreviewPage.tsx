import { useState } from 'react';
import MatMoveMap from '@/components/MatMoveMap';
import type { MatMoveMapTheme } from '@/lib/matmoveMapStyle';

const places = [
  { id: 'country', label: 'Sierra Leone', center: [-11.8, 8.46] as [number, number], zoom: 6 },
  { id: 'freetown', label: 'Freetown', center: [-13.23, 8.48] as [number, number], zoom: 12 },
  { id: 'bo', label: 'Bo', center: [-11.74, 7.96] as [number, number], zoom: 12 },
  { id: 'makeni', label: 'Makeni', center: [-11.95, 8.88] as [number, number], zoom: 12 },
] as const;

export default function MapLibrePreviewPage() {
  const [theme, setTheme] = useState<MatMoveMapTheme>('light');
  const [placeId, setPlaceId] = useState<(typeof places)[number]['id']>('country');
  const selected = places.find((place) => place.id === placeId) ?? places[0];

  return (
    <main className={`min-h-screen ${theme === 'dark' ? 'bg-[#0b1720] text-white' : 'bg-[#f3f7f6] text-slate-900'}`}>
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-600">MatMove · Internal Preview</p>
          <h1 className="mt-1 text-lg font-bold sm:text-xl">MatMove Branded Map</h1>
          <p className={`mt-1 text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Self-hosted Sierra Leone vector tiles · MapLibre · PMTiles</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className={`inline-flex rounded-xl p-1 ${theme === 'dark' ? 'bg-white/10' : 'bg-white shadow-sm'}`} aria-label="Map theme">
            <button type="button" onClick={() => setTheme('light')} aria-pressed={theme === 'light'} className={`rounded-lg px-3 py-2 text-xs font-semibold ${theme === 'light' ? 'bg-sky-100 text-sky-800' : ''}`}>Light</button>
            <button type="button" onClick={() => setTheme('dark')} aria-pressed={theme === 'dark'} className={`rounded-lg px-3 py-2 text-xs font-semibold ${theme === 'dark' ? 'bg-sky-400/20 text-sky-200' : ''}`}>Dark</button>
          </div>
          <label className="sr-only" htmlFor="mm-map-preview-place">Map area</label>
          <select id="mm-map-preview-place" value={placeId} onChange={(event) => setPlaceId(event.target.value as typeof placeId)} className={`min-h-10 rounded-xl border px-3 text-xs font-semibold outline-none focus:ring-2 focus:ring-sky-400 ${theme === 'dark' ? 'border-white/15 bg-[#172630] text-white' : 'border-slate-200 bg-white text-slate-800'}`}>
            {places.map((place) => <option key={place.id} value={place.id}>{place.label}</option>)}
          </select>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-3 pb-4 sm:px-6 sm:pb-6">
        <div className={`overflow-hidden rounded-3xl border shadow-xl ${theme === 'dark' ? 'border-white/10 bg-[#13232d]' : 'border-white bg-white'}`}>
          <div className="h-[72dvh] min-h-[460px] max-h-[820px]">
            <MatMoveMap
              key={selected.id}
              theme={theme}
              center={selected.center}
              zoom={selected.zoom}
              showNavigationControls
              showErrorDetails
              ariaLabel={`MatMove map preview centred on ${selected.label}`}
            />
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[11px] ${theme === 'dark' ? 'text-slate-300' : 'text-slate-500'}`}>
            <span>Preview only · Sierra Leone vector basemap</span>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">Data licence</a>
          </div>
        </div>
      </section>
    </main>
  );
}
