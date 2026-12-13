import { useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import MatMoveMap from '@/components/MatMoveMap';

const places = [
  { id: 'country', label: 'Sierra Leone', center: [-11.8, 8.46] as [number, number], zoom: 6 },
  { id: 'freetown', label: 'Freetown', center: [-13.23, 8.48] as [number, number], zoom: 12 },
  { id: 'bo', label: 'Bo', center: [-11.74, 7.96] as [number, number], zoom: 12 },
  { id: 'makeni', label: 'Makeni', center: [-11.95, 8.88] as [number, number], zoom: 12 },
] as const;

type SampleMarkerKind = 'pickup' | 'destination' | 'driver' | 'customer';
const samplePoints: Array<{ kind: SampleMarkerKind; label: string; coords: [number, number] }> = [
  { kind: 'pickup', label: 'Sample pickup', coords: [-13.2390, 8.4840] },
  { kind: 'destination', label: 'Sample destination', coords: [-13.2180, 8.4890] },
  { kind: 'driver', label: 'Sample driver vehicle', coords: [-13.2300, 8.4750] },
  { kind: 'customer', label: 'Sample passenger', coords: [-13.2360, 8.4800] },
];
const sampleRoute: [number, number][] = [
  [-13.2390, 8.4840], [-13.2350, 8.4815], [-13.2310, 8.4825], [-13.2260, 8.4860], [-13.2180, 8.4890],
];

function makeSampleMarker(kind: SampleMarkerKind) {
  const element = document.createElement('div');
  element.className = `mm-trip-marker mm-trip-marker-${kind}`;
  const labels: Record<SampleMarkerKind, string> = {
    pickup: 'Sample pickup location',
    destination: 'Sample destination location',
    driver: 'Sample driver vehicle',
    customer: 'Sample passenger location',
  };
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', labels[kind]);
  const icons: Record<SampleMarkerKind, string> = {
    driver: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 18.5 8.2 11c.5-1.6 1.6-2.5 3.1-2.5h9.4c1.5 0 2.6.9 3.1 2.5l2.2 7.5v6h-3v-2H9v2H6v-6Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M8.2 17h15.6M11 11.5h10M10 21h.2M22 21h.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    customer: '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="10" r="5" fill="currentColor"/><path d="M6.5 27c.8-6.2 4.1-9.2 9.5-9.2s8.7 3 9.5 9.2" fill="currentColor"/></svg>',
    pickup: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28s9-8.4 9-16A9 9 0 1 0 7 12c0 7.6 9 16 9 16Z" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="16" cy="12" r="3.2" fill="currentColor"/></svg>',
    destination: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28s9-8.4 9-16A9 9 0 1 0 7 12c0 7.6 9 16 9 16Z" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m12 12 2.6 2.6L20 9.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  element.innerHTML = icons[kind];
  return element;
}

export default function MapLibrePreviewPage() {
  const [placeId, setPlaceId] = useState<(typeof places)[number]['id']>('country');
  const [mode, setMode] = useState<'basemap' | 'trip' | 'picker'>('basemap');
  const selected = places.find((place) => place.id === placeId) ?? places[0];
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Array<import('maplibre-gl').Marker>>([]);
  const pickerMapRef = useRef<MapLibreMap | null>(null);
  const pickerMarkersRef = useRef<Array<import('maplibre-gl').Marker>>([]);
  const [pickerPickup, setPickerPickup] = useState<[number, number]>([-13.2390, 8.4840]);
  const [pickerDestination, setPickerDestination] = useState<[number, number]>([-13.2180, 8.4890]);

  const handleTripMapReady = (instance: MapLibreMap | null) => {
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];
    const previous = mapRef.current;
    if (previous?.getLayer('mm-active-trip-preview-route')) previous.removeLayer('mm-active-trip-preview-route');
    if (previous?.getSource('mm-active-trip-preview-route')) previous.removeSource('mm-active-trip-preview-route');
    mapRef.current = instance;
    if (!instance) return;

    void import('maplibre-gl').then(({ Marker, Popup, LngLatBounds }) => {
      if (mapRef.current !== instance) return;
      for (const point of samplePoints) {
        markersRef.current.push(
          new Marker({ element: makeSampleMarker(point.kind), anchor: 'center' })
            .setLngLat(point.coords)
            .setPopup(new Popup({ offset: 26 }).setText(point.label))
            .addTo(instance)
        );
      }
      const routeFeature = {
        type: 'Feature' as const,
        properties: { previewOnly: true },
        geometry: { type: 'LineString' as const, coordinates: sampleRoute },
      };
      instance.addSource('mm-active-trip-preview-route', { type: 'geojson', data: routeFeature });
      instance.addLayer({
        id: 'mm-active-trip-preview-route',
        type: 'line',
        source: 'mm-active-trip-preview-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#14765d', 'line-width': 5, 'line-opacity': 0.92 },
      }, 'mm-place-labels');
      const visibleCoordinates = [...sampleRoute, ...samplePoints.map(point => point.coords)];
      const bounds = visibleCoordinates.reduce((value, coordinate) => value.extend(coordinate), new LngLatBounds(visibleCoordinates[0], visibleCoordinates[0]));
      instance.fitBounds(bounds, { padding: 72, duration: 450, maxZoom: 14 });
    }).catch(() => {
      // The basemap remains usable if the optional sample overlay cannot be drawn.
    });
  };

  const handlePickerMapReady = (instance: MapLibreMap | null) => {
    for (const marker of pickerMarkersRef.current) marker.remove();
    pickerMarkersRef.current = [];
    const previous = pickerMapRef.current;
    if (previous?.getLayer('mm-location-picker-preview-line')) previous.removeLayer('mm-location-picker-preview-line');
    if (previous?.getSource('mm-location-picker-preview-line')) previous.removeSource('mm-location-picker-preview-line');
    pickerMapRef.current = instance;
    if (!instance) return;

    void import('maplibre-gl').then(({ Marker, Popup, LngLatBounds }) => {
      if (pickerMapRef.current !== instance) return;
      let pickup = pickerPickup;
      let destination = pickerDestination;
      const drawLine = () => {
        const feature = {
          type: 'Feature' as const,
          properties: { previewOnly: true },
          geometry: { type: 'LineString' as const, coordinates: [pickup, destination] },
        };
        const existing = instance.getSource('mm-location-picker-preview-line') as any;
        if (existing) existing.setData(feature);
        else instance.addSource('mm-location-picker-preview-line', { type: 'geojson', data: feature });
        if (!instance.getLayer('mm-location-picker-preview-line')) {
          instance.addLayer({
            id: 'mm-location-picker-preview-line',
            type: 'line',
            source: 'mm-location-picker-preview-line',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#14765d', 'line-width': 4, 'line-opacity': 0.76, 'line-dasharray': [2, 2] },
          }, 'mm-place-labels');
        }
      };

      const pickupMarker = new Marker({ element: makeSampleMarker('pickup'), anchor: 'center', draggable: true })
        .setLngLat(pickup)
        .setPopup(new Popup({ offset: 26 }).setText('Sample pickup · drag to move'))
        .addTo(instance);
      pickupMarker.on('dragend', () => {
        const point = pickupMarker.getLngLat();
        pickup = [point.lng, point.lat];
        setPickerPickup(pickup);
        drawLine();
      });

      const destinationMarker = new Marker({ element: makeSampleMarker('destination'), anchor: 'center', draggable: true })
        .setLngLat(destination)
        .setPopup(new Popup({ offset: 26 }).setText('Sample destination · drag to move'))
        .addTo(instance);
      destinationMarker.on('dragend', () => {
        const point = destinationMarker.getLngLat();
        destination = [point.lng, point.lat];
        setPickerDestination(destination);
        drawLine();
      });

      pickerMarkersRef.current = [pickupMarker, destinationMarker];
      drawLine();
      const bounds = new LngLatBounds(pickup, pickup).extend(destination);
      instance.fitBounds(bounds, { padding: 80, duration: 450, maxZoom: 15 });
    }).catch(() => {
      // The basemap remains usable if the local marker overlay cannot be drawn.
    });
  };

  const formatPickerPoint = (point: [number, number]) => point[1].toFixed(5) + ', ' + point[0].toFixed(5);
  return (
    <main className="min-h-screen bg-[#f3f8f7] text-[#426477]">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#087b5a]">MatMove · Internal Preview</p>
          <h1 className="mt-1 text-lg font-bold text-[#087b5a] sm:text-xl">MatMove Branded Map</h1>
          <p className="mt-1 text-xs text-[#526b7b]">Self-hosted Sierra Leone vector tiles · MapLibre · PMTiles</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-[#d9ece7] bg-white p-1" role="group" aria-label="Map preview type">
            <button type="button" aria-pressed={mode === 'basemap'} onClick={() => setMode('basemap')} className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${mode === 'basemap' ? 'bg-[#087b5a] text-white' : 'text-[#426477]'}`}>Basemap</button>
            <button type="button" aria-pressed={mode === 'trip'} onClick={() => { setMode('trip'); setPlaceId('freetown'); }} className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${mode === 'trip' ? 'bg-[#087b5a] text-white' : 'text-[#426477]'}`}>Active trip sample</button>
            <button type="button" aria-pressed={mode === 'picker'} onClick={() => { setMode('picker'); setPlaceId('freetown'); }} className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${mode === 'picker' ? 'bg-[#087b5a] text-white' : 'text-[#426477]'}`}>Pickup & destination sample</button>
          </div>
          {mode === 'basemap' && <>
            <label className="sr-only" htmlFor="mm-map-preview-place">Map area</label>
            <select id="mm-map-preview-place" value={placeId} onChange={(event) => setPlaceId(event.target.value as typeof placeId)} className="min-h-10 rounded-xl border border-[#d9ece7] bg-white px-3 text-xs font-semibold text-[#426477] outline-none focus:ring-2 focus:ring-sky-400">
              {places.map((place) => <option key={place.id} value={place.id}>{place.label}</option>)}
            </select>
          </>}
        </div>
      </header>
      <section className="mx-auto max-w-7xl px-3 pb-4 sm:px-6 sm:pb-6">
        {mode === 'picker' && <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900">
          <strong>Sample only.</strong> Drag either pin to update its coordinates. This preview uses local MapLibre markers only; it does not use GPS, Google Places, Google Routes, address lookup, road-distance calculation, fare estimates, booking or payment.
          <div className="mt-2 grid gap-1 font-semibold sm:grid-cols-2" aria-live="polite">
            <span>Pickup: {formatPickerPoint(pickerPickup)}</span>
            <span>Destination: {formatPickerPoint(pickerDestination)}</span>
          </div>
          <p className="mt-1 text-[11px] font-normal">The dashed line only connects the sample pins; it is not a road route and must not be used for distance or fare.</p>
        </div>}
        {mode === 'trip' && <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900">
          <strong>Sample only.</strong> This illustrates pickup, destination, driver and passenger markers with a drawn sample line. It does not use live GPS, calculate road directions, create a ride, or request payment. The line is not a road route and must not be used for distance or fare estimates.
        </div>}
        <div className="overflow-hidden rounded-3xl border border-[#d9ece7] bg-white shadow-xl">
          <div className="h-[72dvh] min-h-[460px] max-h-[820px]">
            {mode === 'trip' ? (
              <MatMoveMap
                key="active-trip-sample"
                center={[-13.229, 8.4808]}
                zoom={13}
                showNavigationControls
                showErrorDetails
                ariaLabel="MatMove active trip sample map with pickup destination driver and passenger markers"
                onMapReady={handleTripMapReady}
              />
            ) : mode === 'picker' ? (
              <MatMoveMap
                key="location-picker-sample"
                center={[-13.229, 8.484]}
                zoom={13}
                showNavigationControls
                showErrorDetails
                ariaLabel="MatMove pickup and destination sample with draggable map pins"
                onMapReady={handlePickerMapReady}
              />
            ) : (
              <MatMoveMap
                key={selected.id}
                center={selected.center}
                zoom={selected.zoom}
                showNavigationControls
                showErrorDetails
                ariaLabel={`MatMove map preview centred on ${selected.label}`}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[11px] text-[#526b7b]">
            <span>Preview only · Sierra Leone vector basemap</span>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">Data licence</a>
          </div>
        </div>
      </section>
    </main>
  );
}
