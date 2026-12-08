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

function getMapSnapshot(instance: maplibregl.Map) {
  try {
    const styleLayers = instance.getStyle()?.layers?.length ?? 0;
    const visibleFeatures = instance.queryRenderedFeatures().length;
    const sourceLoaded = instance.isSourceLoaded('matmove');
    const tilesLoaded = instance.areTilesLoaded();
    const mapContainer = instance.getContainer();
    const canvas = instance.getCanvas();
    const mapRect = mapContainer.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const canvasStyle = window.getComputedStyle(canvas);
    const canvasParentStyle = canvas.parentElement
      ? window.getComputedStyle(canvas.parentElement)
      : null;
    const px = (value: number) => Math.round(value);
    const canvasGeometry = `Map box: ${px(mapRect.width)}×${px(mapRect.height)} · Canvas buffer: ${canvas.width}×${canvas.height} · Canvas display: ${px(canvasRect.width)}×${px(canvasRect.height)}`;
    const canvasCss = `Canvas CSS: ${canvasStyle.display}/${canvasStyle.visibility} · opacity ${canvasStyle.opacity} · position ${canvasStyle.position} · z-index ${canvasStyle.zIndex} · parent ${canvasParentStyle?.position ?? 'none'}`;

    return [
      'Map engine: running',
      `Style layers: ${styleLayers}`,
      `PMTiles source: ${sourceLoaded ? 'loaded' : 'loading'}`,
      `Tiles: ${tilesLoaded ? 'settled' : 'loading'}`,
      `Rendered features: ${visibleFeatures}`,
      canvasGeometry,
      canvasCss,
    ].join(' · ');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Map engine: running · Diagnostic query failed: ${detail}`;
  }
}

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
  const [mapStatus, setMapStatus] = useState('Starting MapLibre…');

  currentTheme.current = theme;

  const archiveUrl = (url || configuredArchiveUrl()).trim();

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    if (!archiveUrl) {
      setState('error');
      setMessage('MatMove map data is not configured for this deployment.');
      setDiagnostic('VITE_MATMOVE_PMTILES_URL is empty in this deployment.');
      setMapStatus('Map data URL missing');
      return;
    }

    let live = true;
    let observer: ResizeObserver | null = null;
    let instance: maplibregl.Map | null = null;

    setState('loading');
    setMessage('');
    setDiagnostic('');
    setMapStatus('Creating map and opening the PMTiles source…');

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

      const updateSnapshot = () => {
        if (live && instance) setMapStatus(getMapSnapshot(instance));
      };

      instance.once('load', () => {
        if (!live) return;
        onMapReadyRef.current?.(instance!);
        setState('ready');
        setMessage('');
        updateSnapshot();
      });

      // Do not discard post-load errors. A style can load successfully while
      // its vector tiles fail, which otherwise leaves a blank map with no clue.
      instance.on('error', (event) => {
        if (!live) return;
        const error = event.error;
        const baseDetail = error instanceof Error
          ? error.message
          : String(error ?? 'Unknown MapLibre resource error');
        const detail = baseDetail;

        console.error('[MatMoveMap] MapLibre resource error:', error ?? event);
        setDiagnostic(detail);
        setMapStatus(instance?.loaded()
          ? 'Map engine started, but a map resource reported an error.'
          : 'MapLibre reported an error before the map finished loading.');

        if (!instance?.loaded()) {
          setState('error');
          setMessage('The MatMove map could not load. Check your connection and retry.');
        }
      });

      instance.on('sourcedata', (event) => {
        if (event.sourceId === 'matmove') updateSnapshot();
      });
      instance.on('idle', updateSnapshot);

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
      setMapStatus('Map failed during startup.');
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
      data-map-state={state}
    >
      <div
        ref={host}
        className="relative block h-full min-h-[220px] w-full"
        role="presentation"
        aria-label={ariaLabel}
      />
      {state === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-100/35 px-4 text-center text-xs font-medium text-slate-500" role="status">
          <span>Loading MatMove map…</span>
          {showErrorDetails && <span className="max-w-full text-[10px] font-normal">{mapStatus}</span>}
        </div>
      )}
      {state === 'error' && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-rose-200 bg-white/95 px-3 py-2 text-xs text-rose-800 shadow-sm" role="alert">
          {message || 'The MatMove map is unavailable.'}
          {showErrorDetails && (
            <details className="mt-2 rounded-lg bg-rose-50 p-2 text-[11px] text-rose-950" open>
              <summary className="cursor-pointer font-semibold">Technical diagnostics</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words">{diagnostic || mapStatus}</pre>
            </details>
          )}
        </div>
      )}
      {showErrorDetails && state === 'ready' && (
        <div className="pointer-events-auto absolute left-3 top-3 z-20 max-w-[min(92%,540px)] rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[10px] leading-relaxed text-slate-700 shadow-lg">
          <p className="font-semibold uppercase tracking-wide text-slate-500">Map diagnostics</p>
          <p className="mt-1 break-words">{mapStatus}</p>
          {diagnostic && (
            <details className="mt-1 rounded-md bg-rose-50 p-2 text-rose-900" open>
              <summary className="cursor-pointer font-semibold">Last MapLibre error</summary>
              <pre className="mt-1 whitespace-pre-wrap break-words">{diagnostic}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
