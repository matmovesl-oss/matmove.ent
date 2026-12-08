import type { StyleSpecification } from 'maplibre-gl';

export type MatMoveMapTheme = 'light' | 'dark';

export const MATMOVE_OSM_ATTRIBUTION =
  'Map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

const source = (archiveUrl: string) => ({
  type: 'vector' as const,
  url: `pmtiles://${archiveUrl}`,
  attribution: MATMOVE_OSM_ATTRIBUTION,
});

const label = (field: string) => [
  'coalesce',
  ['get', 'name_en'],
  ['get', 'name'],
  field === 'ref' ? ['get', 'ref'] : '',
];

export function createMatMoveMapStyle(
  archiveUrl: string,
  theme: MatMoveMapTheme,
): StyleSpecification {
  const dark = theme === 'dark';
  const colors = dark
    ? {
        background: '#101b24',
        land: '#172630',
        forest: '#1d3b35',
        park: '#1d4037',
        site: '#253c3a',
        ocean: '#102c3b',
        water: '#16445a',
        waterLine: '#28627a',
        boundary: '#668493',
        countryBoundary: '#b0c8d3',
        roadCasing: '#192d3a',
        roadMajor: '#e2c98f',
        roadMinor: '#a9bac4',
        roadText: '#e1ebf0',
        placeText: '#f1f6f8',
        halo: '#13232d',
        building: '#304651',
        poi: '#a8d9df',
      }
    : {
        background: '#f4f8f7',
        land: '#f2f5ee',
        forest: '#dcebdc',
        park: '#d8eddf',
        site: '#e6efe7',
        ocean: '#d9edf4',
        water: '#b8dce9',
        waterLine: '#82bfce',
        boundary: '#a8b8bd',
        countryBoundary: '#6c8991',
        roadCasing: '#ffffff',
        roadMajor: '#f4c96e',
        roadMinor: '#ffffff',
        roadText: '#566b75',
        placeText: '#243a46',
        halo: '#ffffff',
        building: '#d8e1de',
        poi: '#177d77',
      };

  const style = {
    version: 8,
    name: dark ? 'MatMove Dark City Map' : 'MatMove Light City Map',
    sources: {
      matmove: source(archiveUrl),
    },
    layers: [
      {
        id: 'mm-background',
        type: 'background',
        paint: { 'background-color': colors.background },
      },
      {
        id: 'mm-ocean',
        type: 'fill',
        source: 'matmove',
        'source-layer': 'ocean',
        paint: { 'fill-color': colors.ocean },
      },
      {
        id: 'mm-land',
        type: 'fill',
        source: 'matmove',
        'source-layer': 'land',
        paint: {
          'fill-color': [
            'match',
            ['get', 'kind'],
            ['forest', 'grassland', 'grass', 'meadow', 'orchard', 'scrub', 'marsh', 'swamp'],
            colors.forest,
            ['park', 'garden', 'recreation_ground', 'village_green', 'playground'],
            colors.park,
            colors.land,
          ],
        },
      },
      {
        id: 'mm-sites',
        type: 'fill',
        source: 'matmove',
        'source-layer': 'sites',
        paint: { 'fill-color': colors.site, 'fill-opacity': 0.72 },
      },
      {
        id: 'mm-water-polygons',
        type: 'fill',
        source: 'matmove',
        'source-layer': 'water_polygons',
        paint: { 'fill-color': colors.water },
      },
      {
        id: 'mm-water-lines',
        type: 'line',
        source: 'matmove',
        'source-layer': 'water_lines',
        paint: {
          'line-color': colors.waterLine,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 14, 2.2],
          'line-opacity': 0.9,
        },
      },
      {
        id: 'mm-country-boundaries',
        type: 'line',
        source: 'matmove',
        'source-layer': 'boundaries',
        filter: ['==', ['get', 'admin_level'], 2],
        paint: {
          'line-color': colors.countryBoundary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 8, 1.4],
          'line-dasharray': [2, 1.5],
        },
      },
      {
        id: 'mm-state-boundaries',
        type: 'line',
        source: 'matmove',
        'source-layer': 'boundaries',
        filter: ['==', ['get', 'admin_level'], 4],
        paint: {
          'line-color': colors.boundary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 11, 1.1],
          'line-dasharray': [1.5, 1.5],
        },
      },
      {
        id: 'mm-road-casing',
        type: 'line',
        source: 'matmove',
        'source-layer': 'streets',
        minzoom: 5,
        filter: [
          'match',
          ['get', 'kind'],
          ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
          true,
          false,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': colors.roadCasing,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.1, 14, 7.5],
        },
      },
      {
        id: 'mm-road-major',
        type: 'line',
        source: 'matmove',
        'source-layer': 'streets',
        minzoom: 5,
        filter: [
          'match',
          ['get', 'kind'],
          ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
          true,
          false,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': colors.roadMajor,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5, 0.45,
            9, 1.4,
            14, 4.4,
          ],
        },
      },
      {
        id: 'mm-road-local',
        type: 'line',
        source: 'matmove',
        'source-layer': 'streets',
        minzoom: 11,
        filter: [
          'match',
          ['get', 'kind'],
          ['unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'track', 'footway', 'path', 'cycleway'],
          true,
          false,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': colors.roadMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.35, 14, 2.1],
        },
      },
      {
        id: 'mm-railways',
        type: 'line',
        source: 'matmove',
        'source-layer': 'streets',
        minzoom: 8,
        filter: ['==', ['get', 'rail'], true],
        paint: {
          'line-color': colors.boundary,
          'line-width': 1,
          'line-dasharray': [2, 1.5],
        },
      },
      {
        id: 'mm-buildings',
        type: 'fill',
        source: 'matmove',
        'source-layer': 'buildings',
        minzoom: 14,
        paint: {
          'fill-color': colors.building,
          'fill-opacity': 0.72,
          'fill-outline-color': dark ? '#405966' : '#c1cfca',
        },
      },
      {
        id: 'mm-boundary-labels',
        type: 'symbol',
        source: 'matmove',
        'source-layer': 'boundary_labels',
        minzoom: 3,
        layout: {
          'text-field': label('name'),
          'text-font': ['Arial'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10, 8, 13],
          'text-letter-spacing': 0.08,
          'text-transform': 'uppercase',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': colors.boundary,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.2,
        },
      },
      {
        id: 'mm-water-labels',
        type: 'symbol',
        source: 'matmove',
        'source-layer': 'water_polygons_labels',
        minzoom: 7,
        layout: {
          'text-field': label('name'),
          'text-font': ['Arial'],
          'text-size': 10,
          'text-max-width': 8,
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': dark ? '#a8cfdf' : '#4d8da2',
          'text-halo-color': colors.halo,
          'text-halo-width': 1,
        },
      },
      {
        id: 'mm-street-labels',
        type: 'symbol',
        source: 'matmove',
        'source-layer': 'street_labels',
        minzoom: 10,
        layout: {
          'symbol-placement': 'line',
          'text-field': label('ref'),
          'text-font': ['Arial'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 9, 14, 11],
          'text-max-angle': 30,
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': colors.roadText,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'mm-place-labels',
        type: 'symbol',
        source: 'matmove',
        'source-layer': 'place_labels',
        minzoom: 4,
        layout: {
          'text-field': label('name'),
          'text-font': ['Arial'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4, ['match', ['get', 'kind'], 'capital', 12, 'city', 11, 9],
            12, ['match', ['get', 'kind'], 'capital', 17, 'city', 15, 'town', 13, 11],
          ],
          'text-max-width': 9,
          'text-offset': [0, 0.25],
          'text-anchor': 'top',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': colors.placeText,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.6,
        },
      },
      {
        id: 'mm-poi-dots',
        type: 'circle',
        source: 'matmove',
        'source-layer': 'pois',
        minzoom: 14,
        filter: ['has', 'name'],
        paint: {
          'circle-radius': 2.5,
          'circle-color': colors.poi,
          'circle-stroke-color': colors.halo,
          'circle-stroke-width': 1,
        },
      },
      {
        id: 'mm-poi-labels',
        type: 'symbol',
        source: 'matmove',
        'source-layer': 'pois',
        minzoom: 14,
        filter: ['has', 'name'],
        layout: {
          'text-field': label('name'),
          'text-font': ['Arial'],
          'text-size': 10,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
          'text-allow-overlap': false,
        },
        paint: {
          'text-color': colors.placeText,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.2,
        },
      },
    ],
  } as unknown as StyleSpecification;

  return style;
}
