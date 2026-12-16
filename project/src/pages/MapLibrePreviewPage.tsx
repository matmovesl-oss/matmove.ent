import { useState } from 'react';
import MatMoveMap from '@/components/MatMoveMap';
import SierraLeoneMapLibre from '@/components/SierraLeoneMapLibre';

const places = [
  { id: 'country', label: 'Sierra Leone', center: [-11.8, 8.46] as [number, number], zoom: 6 },
  { id: 'freetown', label: 'Freetown', center: [-13.23, 8.48] as [number, number], zoom: 12 },
  { id: 'bo', label: 'Bo', center: [-11.74, 7.96] as [number, number], zoom: 12 },
  { id: 'makeni', label: 'Makeni', center: [-11.95, 8.88] as [number, number], zoom: 12 },
] as const;

export default function MapLibrePreviewPage() {
  const [placeId, setPlaceId] = useState<(typeof places)[number]['id']>('country');
  const selected = places.find((place) => place.id === placeId) ?? places[0];

  return (
    <main className="min-h-screen bg-[#f3f8f7] text-[#426477]">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#087b5a]">MatMove · Internal Preview</p>
          <h1 className="mt-1 text-lg font-bold text-[#087b5a] sm:text-xl">MatMove Branded Map</h1>
          <p className="mt-1 text-xs text-[#526b7b]">Self-hosted Sierra Leone vector tiles · MapLibre · PMTiles</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="mm-map-preview-place">Map area</label>
          <select id="mm-map-preview-place" value={placeId} onChange={(event) => setPlaceId(event.target.value as typeof placeId)} className="min-h-10 rounded-xl border border-[#d9ece7] bg-white px-3 text-xs font-semibold text-[#426477] outline-none focus:ring-2 focus:ring-sky-400">
            {places.map((place) => <option key={place.id} value={place.id}>{place.label}</option>)}
          </select>
        </div>
      </header>
      <section className="mx-auto max-w-7xl px-3 pb-4 sm:px-6 sm:pb-6">
        <div className="overflow-hidden rounded-3xl border border-[#d9ece7] bg-white shadow-xl">
          <div className="h-[72dvh] min-h-[460px] max-h-[820px]">
            <MatMoveMap
              key={selected.id}
              center={selected.center}
              zoom={selected.zoom}
              showNavigationControls
              showErrorDetails
              ariaLabel={`MatMove map preview centred on ${selected.label}`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[11px] text-[#526b7b]">
            <span>Preview only · Sierra Leone vector basemap</span>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">Data licence</a>
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-3 pb-8 sm:px-6">
        <div className="mb-3">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#087b5a]">Sierra Leone · 16 districts</p>
          <h2 className="mt-1 text-base font-bold text-[#087b5a] sm:text-lg">National district overview</h2>
          <p className="mt-1 text-xs text-[#526b7b]">Official district boundaries, MatMove places and the MapLibre road-map layer. Automatic route animation is paused in this no-budget Preview.</p>
        </div>
        <div className="overflow-hidden rounded-3xl border border-[#d9ece7] bg-white shadow-xl">
          <SierraLeoneMapLibre routeIndex={0} playing={false} heightClassName="h-[420px] sm:h-[560px]" />
        </div>
      </section>
    </main>
  );
}
