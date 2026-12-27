import { useEffect, useRef, useState } from 'react';

export type MatMoveVehicleKind = 'keke' | 'bike' | 'car' | 'van';
type Props = {
  type: MatMoveVehicleKind;
  variant?: 'compact' | 'card' | 'hero' | 'map';
  alt?: string;
  animate?: boolean;
  className?: string;
};

export const MATMOVE_VEHICLE_ASSETS: Record<MatMoveVehicleKind, string> = {
  car: '/vehicles/matmove-vehicle-car.webp',
  keke: '/vehicles/matmove-vehicle-keke.webp',
  bike: '/vehicles/matmove-vehicle-bike.webp',
  van: '/vehicles/matmove-vehicle-van.webp',
};
export const MATMOVE_VEHICLE_LABELS: Record<MatMoveVehicleKind, string> = {
  car: 'CAR', keke: 'KEKE', bike: 'BIKE', van: 'VAN',
};

export function resolveVehicleKind(value: unknown): MatMoveVehicleKind {
  const normalized = String(value || '').trim().toLowerCase().replace(/[_ -]+/g, '');
  if (normalized.includes('keke') || normalized.includes('tricycle') || normalized.includes('rickshaw')) return 'keke';
  if (normalized.includes('bike') || normalized.includes('motorcycle') || normalized.includes('okada')) return 'bike';
  if (normalized.includes('van') || normalized.includes('cargo') || normalized.includes('delivery')) return 'van';
  return 'car';
}

export default function VehicleArtwork({ type, variant = 'card', alt, animate = true, className = '' }: Props) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    const image = imageRef.current;
    // Cached images can finish before React attaches the load handler (notably in iOS PWA).
    if (image?.complete) {
      if (image.naturalWidth > 0) setLoaded(true);
      else setFailed(true);
    }
  }, [type]);

  const handleLoad = () => { setLoaded(true); setFailed(false); };
  const handleError = () => { setFailed(true); setLoaded(false); };

  return (
    <span
      className={`mm-vehicle-art mm-vehicle-art-${variant} ${animate ? 'is-animated' : ''} ${className}`.trim()}
      data-vehicle={type}
      data-load-state={failed ? 'fallback' : loaded ? 'loaded' : 'loading'}
    >
      {!loaded && !failed && <span className="mm-vehicle-art-skeleton" aria-hidden="true"><span /></span>}
      {failed ? (
        <span className="mm-vehicle-art-fallback" role="img" aria-label={alt || `${MATMOVE_VEHICLE_LABELS[type]} vehicle illustration`}>
          <span>{MATMOVE_VEHICLE_LABELS[type]}</span>
        </span>
      ) : (
        <img
          ref={imageRef}
          src={MATMOVE_VEHICLE_ASSETS[type]}
          alt={alt || `${MATMOVE_VEHICLE_LABELS[type]} vehicle`}
          loading="eager"
          fetchPriority={variant === 'compact' ? 'auto' : 'high'}
          decoding="async"
          draggable={false}
          onLoad={handleLoad}
          onError={handleError}
        />
      )}
    </span>
  );
}
