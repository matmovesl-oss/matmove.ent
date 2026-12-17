const DRIVER_GPS_MAX_ACCURACY_METERS = 150;
const DRIVER_GPS_MAX_SAMPLE_AGE_MS = 30_000;

type DriverGpsWarmupOptions = {
  timeoutMs?: number;
  onProgress?: (accuracyMeters: number | null) => void;
};

/** Wait for a fresh, accurate GPS sample before marking a driver online. */
export function getFreshDriverPosition({
  timeoutMs = 30_000,
  onProgress,
}: DriverGpsWarmupOptions = {}): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location services are unavailable. Enable GPS to go online.'));
      return;
    }

    let watchId: number | null = null;
    let timeoutId: number | null = null;
    let finished = false;
    let lastAccuracy: number | null = null;

    const stop = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      timeoutId = null;
      watchId = null;
    };
    const fail = (message: string, code?: number) => {
      if (finished) return;
      finished = true;
      stop();
      const error = new Error(message) as Error & { code?: number };
      if (code !== undefined) error.code = code;
      reject(error);
    };
    const succeed = (position: GeolocationPosition) => {
      if (finished) return;
      finished = true;
      stop();
      resolve(position);
    };

    timeoutId = window.setTimeout(() => {
      fail(lastAccuracy !== null
        ? `GPS is still about ${Math.round(lastAccuracy)} metres accurate. Move to a clearer location and try again; MatMove needs 150 metres or better.`
        : 'MatMove could not get a fresh GPS fix. Check device Location Services and try again.');
    }, Math.max(1_000, timeoutMs));

    try {
      watchId = navigator.geolocation.watchPosition(
        position => {
          const { latitude, longitude, accuracy } = position.coords;
          const ageMs = Date.now() - position.timestamp;
          const validCoordinates = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
            && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
          const freshTimestamp = Number.isFinite(position.timestamp)
            && ageMs >= -10_000 && ageMs <= DRIVER_GPS_MAX_SAMPLE_AGE_MS;
          if (!validCoordinates || !freshTimestamp || !Number.isFinite(accuracy) || accuracy < 0) {
            try { onProgress?.(null); } catch { /* Progress UI must not interrupt GPS collection. */ }
            return;
          }
          lastAccuracy = accuracy;
          if (accuracy <= DRIVER_GPS_MAX_ACCURACY_METERS) {
            succeed(position);
            return;
          }
          try { onProgress?.(accuracy); } catch { /* Progress UI must not interrupt GPS collection. */ }
        },
        error => {
          if (error.code === 1) {
            fail('Location permission is required to go online. Enable location access and retry.', 1);
            return;
          }
          try { onProgress?.(null); } catch { /* Keep waiting for a better GPS sample. */ }
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: Math.min(timeoutMs, 15_000) },
      );
    } catch {
      fail('Could not start GPS. Check device Location Services and try again.');
    }
  });
}
