import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps } from '@/lib/googleMapsLoader';
import { createMatMoveGoogleMapOptions } from '@/lib/googleMapsOptions';

export type GoogleMapCanvasProps = {
  center?: [number, number];
  zoom?: number;
  className?: string;
  ariaLabel?: string;
  onMapReady?: (map: google.maps.Map | null) => void;
  onMapError?: (detail: string) => void;
};

export default function GoogleMapCanvas({
  center = [-13.2290, 8.4808],
  zoom = 13,
  className = '',
  ariaLabel = 'MatMove map of Sierra Leone',
  onMapReady,
  onMapError,
}: GoogleMapCanvasProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<google.maps.Map | null>(null);
  const onMapReadyRef = useRef(onMapReady);
  const onMapErrorRef = useRef(onMapError);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');

  onMapReadyRef.current = onMapReady;
  onMapErrorRef.current = onMapError;

  useEffect(() => {
    let live = true;
    let instance: google.maps.Map | null = null;
    setError('');
    void loadGoogleMaps(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').then(() => {
      if (!live || !host.current) return;
      instance = new google.maps.Map(
        host.current,
        createMatMoveGoogleMapOptions({ lng: center[0], lat: center[1] }, zoom),
      );
      map.current = instance;
      onMapReadyRef.current?.(instance);
    }).catch(reason => {
      if (!live) return;
      const detail = reason instanceof Error ? reason.message : 'Google Maps is unavailable.';
      setError(detail);
      onMapErrorRef.current?.(detail);
    });

    return () => {
      live = false;
      if (instance) {
        google.maps.event.clearInstanceListeners(instance);
        if (map.current === instance) map.current = null;
        instance = null;
      }
      onMapReadyRef.current?.(null);
    };
  }, [center[0], center[1], zoom, retry]);

  return (
    <div
      className={`mm-google-map relative h-full min-h-[220px] w-full overflow-hidden ${className}`.trim()}
      data-map-provider="google"
      data-map-country="SL"
    >
      <div ref={host} role="presentation" aria-label={ariaLabel} className="absolute inset-0 h-full w-full" />
      {error && (
        <div role="alert" className="absolute inset-x-3 bottom-3 z-20 rounded-xl border border-rose-200 bg-white/95 px-3 py-2 text-xs text-rose-800 shadow-sm">
          <p>{error}</p>
          <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-1 min-h-10 font-bold underline">Retry map</button>
        </div>
      )}
    </div>
  );
}
