import { useEffect, useState } from 'react';

export type MatMoveVehicleKind = 'keke' | 'bike' | 'car' | 'van';
type Props = {
  type: MatMoveVehicleKind;
  variant?: 'compact' | 'card' | 'hero' | 'map';
  alt?: string;
  animate?: boolean;
  className?: string;
};

const assets: Record<MatMoveVehicleKind, string> = {
  keke: '/matmove-vehicles.webp',
  bike: '/matmove-vehicles.webp',
  car: '/matmove-vehicles.webp',
  van: '/matmove-vehicles.webp',
};
const labels: Record<MatMoveVehicleKind, string> = { keke: 'Keke', bike: 'Bike', car: 'Car', van: 'Van' };

export function resolveVehicleKind(value: unknown): MatMoveVehicleKind {
  const normalized = String(value || '').trim().toLowerCase().replace(/[_ -]+/g, '');
  if (normalized.includes('keke') || normalized.includes('tricycle') || normalized.includes('rickshaw')) return 'keke';
  if (normalized.includes('bike') || normalized.includes('motorcycle') || normalized.includes('okada')) return 'bike';
  if (normalized.includes('van') || normalized.includes('cargo') || normalized.includes('delivery')) return 'van';
  return 'car';
}

export default function VehicleArtwork({ type, variant = 'card', alt, animate = true, className = '' }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [type]);

  return (
    <span
      className={`mm-vehicle-art mm-vehicle-art-${variant} mm-vehicle-art-kind-${type} ${animate ? 'is-animated' : ''} ${className}`.trim()}
      data-vehicle={type}
      data-load-state={failed ? 'fallback' : loaded ? 'loaded' : 'loading'}
    >
      {!loaded && !failed && <span className="mm-vehicle-art-skeleton" aria-hidden="true"><span /></span>}
      {failed ? (
        <span className="mm-vehicle-art-fallback" role="img" aria-label={alt || `${labels[type]} vehicle`}>
          <span>{labels[type]}</span>
        </span>
      ) : (
        <>
          <img
            src={assets[type]}
            alt={alt || `${labels[type]} vehicle`}
            className={`mm-vehicle-art-sprite mm-vehicle-art-sprite-${type}`}
            loading={variant === 'compact' ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => { setFailed(true); setLoaded(false); }}
          />
        </>
      )}
    </span>
  );
}
