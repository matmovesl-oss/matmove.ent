import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol, PMTiles } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';
import './MatMoveMap.css';
import {
  createMatMoveMapStyle,
  type MatMoveMapTheme,
} from '@/lib/matmoveMapStyle';

export type MatMoveMapProps = {
  url?: string;
  theme?: MatMoveMapTheme;
  center?: [number, number];
  zoom?: number;
  className?: string;
  ariaLabel?: string;
  showNavigationControls?: boolean;
  showErrorDetails?: boolean;
  onMapReady?: (map: maplibregl.Map | null) => void;
};

type MapLoadState = 'loading' | 'ready' | 'error';

// MapLibre GL JS v6 ships its renderer in a separate worker file. Vite must
// bundle that worker explicitly so the production asset URL is correct.
setWorkerUrl(mapLibreWorkerUrl);

let pmtilesProtocol: Protocol | null = null;
const registeredArchives = new Set<string>();

function registerPmtilesArchive(url: string) {
  if (!pmtilesProtocol) {
    pmtilesProtocol = new Protocol();
    maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile);
  }

  if (!registeredArchives.has(url)) {
    pmtilesProtocol.add(new PMTiles(url));
    registeredArchives.add(url);
  }
}

const configuredArchiveUrl = () =>
  String(import.meta.env.VITE_MATMOVE_PMTILES_URL || '').trim();

export default function MatMoveMap({
  url,
  theme = 'light',
  center = [-13.2, 8.46],
  zoom = 6,
  className = '',
  ariaLabel = 'MatMove map of Sierra Leone',
  showNavigationControls = false,
  showErrorDetails = false,
  onMapReady,
}: MatMoveMapProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const onMapReadyRef = useRef(onMapReady);
  onMapReadyRef.current = onMapReady;
  const currentTheme = useRef(theme);
  const appliedTheme = useRef(theme);
  const [state, setState] = useState<MapLoadState>('loading');
  const [message, setMessage] = useState('');
  const [diagnostic, setDiagnostic] = useState('');

  currentTheme.current = theme;

  const archiveUrl = (url || configuredArchiveUrl()).trim();

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    if (!archiveUrl) {
      setState('error');
      setMessage('MatMove map data is not configured for this deployment.');
      return;
    }

    let live = true;
    let observer: ResizeObserver | null = null;
    let instance: maplibregl.Map | null = null;

    setState('loading');
    setMessage('');
    setDiagnostic('');

    try {
      registerPmtilesArchive(archiveUrl);

      appliedTheme.current = currentTheme.current;
      instance = new maplibregl.Map({
        container: element,
        style: createMatMoveMapStyle(archiveUrl, currentTheme.current),
        center,
        zoom,
        minZoom: 4,
        maxZoom: 18,
        attributionControl: false,
        cooperativeGestures: true,
        pitchWithRotate: false,
        dragRotate: false,
        renderWorldCopies: false,
      });

      map.current = instance;
      instance.addControl(
        new maplibregl.AttributionControl({ compact: false }),
        'bottom-right',
      );

      if (showNavigationControls) {
        instance.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          'top-right',
        );
      }

      instance.once('load', () => {
        if (!live) return;
        onMapReadyRef.current?.(instance!);
        setState('ready');
        setMessage('');
      });

      instance.on('error', (event) => {
        if (!live || instance?.loaded()) return;
        const error = event.error;
        const detail = error instanceof Error ? error.message : String(error ?? 'Unknown MapLibre error');
        console.error('[MatMoveMap] MapLibre failed before the map loaded:', error ?? event);
        setDiagnostic(detail);
        setState('error');
        setMessage('The MatMove map could not load. Check your connection and retry.');
      });

      const resize = () => {
        if (live) instance?.resize();
      };

      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(resize);
        observer.observe(element);
      }

      window.addEventListener('resize', resize);
      instance.once('load', resize);

      return () => {
        live = false;
        observer?.disconnect();
        window.removeEventListener('resize', resize);
        if (map.current === instance) map.current = null;
        onMapReadyRef.current?.(null);
        instance?.remove();
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error ?? 'Unknown map startup error');
      console.error('[MatMoveMap] Map startup failed:', error);
      setDiagnostic(detail);
      setState('error');
      setMessage('The MatMove map could not start. Please retry.');
      return () => {
        live = false;
        observer?.disconnect();
        if (map.current === instance) map.current = null;
        onMapReadyRef.current?.(null);
        instance?.remove();
      };
    }
  }, [archiveUrl, center[0], center[1], zoom, showNavigationControls]);

  useEffect(() => {
    if (!map.current || state !== 'ready' || appliedTheme.current === theme) return;
    appliedTheme.current = theme;
    map.current.setStyle(createMatMoveMapStyle(archiveUrl, theme));
  }, [theme, archiveUrl, state]);

  return (
    <div
      className={`mm-maplibre relative h-full min-h-[220px] w-full overflow-hidden ${className}`.trim()}
      data-map-theme={theme}
    >
      <div
        ref={host}
        className="absolute inset-0"
        role="presentation"
        aria-label={ariaLabel}
      />
      {state === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-100/35 text-xs font-medium text-slate-500" role="status">
          Loading MatMove map…
        </div>
      )}
      {state === 'error' && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-rose-200 bg-white/95 px-3 py-2 text-xs text-rose-800 shadow-sm" role="alert">
          {message || 'The MatMove map is unavailable.'}
          {showErrorDetails && diagnostic && (
            <details className="mt-2 rounded-lg bg-rose-50 p-2 text-[11px] text-rose-950">
              <summary className="cursor-pointer font-semibold">Technical error details</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words">{diagnostic}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
