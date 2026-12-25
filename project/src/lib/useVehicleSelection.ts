import { useCallback, useEffect, useState } from 'react';
import type { MatMoveVehicleKind } from '@/components/VehicleArtwork';

type StoredVehicleChoice = {
  version: 1;
  userId: string;
  vehicleType: MatMoveVehicleKind;
  savedAt: number;
};

const VEHICLE_TYPES = new Set<MatMoveVehicleKind>(['keke', 'bike', 'car', 'van']);

function isVehicleType(value: unknown): value is MatMoveVehicleKind {
  return typeof value === 'string' && VEHICLE_TYPES.has(value as MatMoveVehicleKind);
}

function readChoice(key: string, userId: string): StoredVehicleChoice | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVehicleChoice>;
    if (parsed.version !== 1 || parsed.userId !== userId || !isVehicleType(parsed.vehicleType)) return null;
    return parsed as StoredVehicleChoice;
  } catch {
    return null;
  }
}

function writeChoice(key: string, choice: StoredVehicleChoice): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(choice));
    return true;
  } catch {
    return false;
  }
}

function removeChoice(key: string): void {
  try { localStorage.removeItem(key); } catch { /* In-memory selection still works when storage is blocked. */ }
}

/**
 * Vehicle selection is a local preference, not a booking or payment operation.
 * The one-item offline queue is last-choice-wins and is replayed into the local
 * preference cache when connectivity returns. Ride requests remain server-confirmed.
 */
export function useVehicleSelection(userId: string, initialVehicleType: MatMoveVehicleKind | null = null) {
  const cacheKey = `matmove:vehicle-selection:last:v1:${userId}`;
  const queueKey = `matmove:vehicle-selection:queue:v1:${userId}`;

  const [vehicleType, setVehicleType] = useState<MatMoveVehicleKind>(() => {
    if (isVehicleType(initialVehicleType)) return initialVehicleType;
    const queued = readChoice(queueKey, userId);
    if (queued) return queued.vehicleType;
    const cached = readChoice(cacheKey, userId);
    return cached?.vehicleType || 'car';
  });
  const [queuedOffline, setQueuedOffline] = useState(() => Boolean(readChoice(queueKey, userId)));

  useEffect(() => {
    let active = true;

    const replayOfflineChoice = () => {
      const queued = readChoice(queueKey, userId);
      if (!queued) {
        if (active) setQueuedOffline(false);
        return;
      }
      writeChoice(cacheKey, queued);
      removeChoice(queueKey);
      if (active) {
        setVehicleType(queued.vehicleType);
        setQueuedOffline(false);
      }
    };

    // A vehicle explicitly chosen from Home takes precedence over an older queued choice.
    if (isVehicleType(initialVehicleType)) {
      writeChoice(cacheKey, {
        version: 1,
        userId,
        vehicleType: initialVehicleType,
        savedAt: Date.now(),
      });
      removeChoice(queueKey);
      setQueuedOffline(false);
    } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      replayOfflineChoice();
    }

    window.addEventListener('online', replayOfflineChoice);
    return () => {
      active = false;
      window.removeEventListener('online', replayOfflineChoice);
    };
  }, [cacheKey, initialVehicleType, queueKey, userId]);

  const selectVehicleType = useCallback((nextVehicleType: MatMoveVehicleKind) => {
    // Update the UI immediately; storage and queue persistence follow optimistically.
    setVehicleType(nextVehicleType);
    const choice: StoredVehicleChoice = {
      version: 1,
      userId,
      vehicleType: nextVehicleType,
      savedAt: Date.now(),
    };
    writeChoice(cacheKey, choice);

    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      writeChoice(queueKey, choice);
      setQueuedOffline(true);
    } else {
      removeChoice(queueKey);
      setQueuedOffline(false);
    }
  }, [cacheKey, queueKey, userId]);

  return { vehicleType, selectVehicleType, queuedOffline };
}
