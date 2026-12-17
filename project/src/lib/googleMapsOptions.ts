export const MATMOVE_SIERRA_LEONE_MAP_BOUNDS: google.maps.LatLngBoundsLiteral = {
  north: 10.05,
  south: 6.80,
  west: -13.45,
  east: -10.20,
};

export function createMatMoveGoogleMapOptions(
  center: google.maps.LatLngLiteral = { lat: 8.4808, lng: -13.2290 },
  zoom = 13,
): google.maps.MapOptions {
  return {
    mapId: String(import.meta.env.VITE_GOOGLE_MAP_ID || '').trim() || undefined,
    center,
    zoom,
    minZoom: 6,
    maxZoom: 20,
    mapTypeId: 'roadmap',
    backgroundColor: '#f1f7f4',
    disableDefaultUI: true,
    zoomControl: false,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
    clickableIcons: false,
    keyboardShortcuts: false,
    gestureHandling: 'greedy',
    restriction: {
      latLngBounds: MATMOVE_SIERRA_LEONE_MAP_BOUNDS,
      strictBounds: true,
    },
  };
}
