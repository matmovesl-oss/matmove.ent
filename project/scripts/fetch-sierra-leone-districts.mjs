#!/usr/bin/env node
/**
 * Fetch the Government of Sierra Leone / OCHA COD-AB district layer.
 * Source archive is pinned by SHA-256; only the official 16 Admin-2
 * districts are emitted. Attribution is published beside the GeoJSON.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = resolve(ROOT, 'public/data/sierra-leone-districts.geojson');
const ATTRIBUTION = resolve(ROOT, 'public/data/sierra-leone-districts-ATTRIBUTION.txt');
const SOURCE_URL = 'https://data.humdata.org/dataset/a4816317-a913-4619-b1e9-d89e21c056b4/resource/dfd53f5f-9846-4f14-bda7-953d3c767279/download/sle_admin_boundaries.geojson.zip';
const SOURCE_SHA256 = '33f5a966603937437ae39463b1196901ddccc3a10275bb25b7eda75878487816';
const SOURCE_LICENSE = 'Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO)';
const DISTRICTS = [
  'Kambia','Karene','Koinadugu','Falaba','Bombali','Port Loko',
  'Western Area Urban','Western Area Rural','Tonkolili','Kono',
  'Kailahun','Moyamba','Bo','Bonthe','Pujehun','Kenema'
];

export function zipEntry(buffer, wantedName) {
  let eocd = -1;
  const lowerBound = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= lowerBound; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('The official boundary archive is not a valid ZIP file.');
  const entries = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('The official ZIP directory is malformed.');
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (name.toLowerCase().endsWith(wantedName.toLowerCase())) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('The district GeoJSON ZIP entry is malformed.');
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = buffer.subarray(start, start + compressedSize);
      const data = method === 0 ? Buffer.from(compressed)
        : method === 8 ? inflateRawSync(compressed)
        : (() => { throw new Error('Unsupported ZIP compression for the official GeoJSON.'); })();
      if (data.length !== uncompressedSize) throw new Error('The district GeoJSON archive entry failed its size check.');
      return data;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('The official archive did not contain sle_admin2.geojson.');
}

function geometryPositions(geometry, output = []) {
  if (!geometry || typeof geometry !== 'object') throw new Error('A district geometry is missing.');
  const visit = value => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
      output.push([value[0], value[1]]);
      return;
    }
    for (const child of value) visit(child);
  };
  visit(geometry.coordinates);
  return output;
}

export function validateDistrictFeatureCollection(collection) {
  if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    throw new Error('The official Admin-2 layer is not a GeoJSON FeatureCollection.');
  }
  const normalized = collection.features.map(feature => {
    const p = feature?.properties || {};
    const sourceName = String(p.district_name || p.adm2_name || p.ADM2_EN || p.name || '').trim();
    const districtName = sourceName === 'Fabala' ? 'Falaba' : sourceName;
    const geometry = feature?.geometry;
    if (!districtName || !['Polygon','MultiPolygon'].includes(geometry?.type) || geometryPositions(geometry).length < 4) {
      throw new Error('An Admin-2 district has invalid name or boundary geometry.');
    }
    return {
      type: 'Feature',
      id: String(p.district_code || p.adm2_pcode || p.ADM2_PCODE || districtName),
      properties: {
        district_name: districtName,
        district_code: String(p.district_code || p.adm2_pcode || p.ADM2_PCODE || districtName),
        province_name: String(p.province_name || p.adm1_name || p.ADM1_EN || '')
      },
      geometry
    };
  });
  const names = normalized.map(f => f.properties.district_name).sort();
  const expected = [...DISTRICTS].sort();
  if (names.length !== expected.length || names.some((name, i) => name !== expected[i])) {
    throw new Error('The official Admin-2 layer did not validate against Sierra Leone’s current 16-district list.');
  }
  return { type: 'FeatureCollection', name: 'Sierra Leone official Admin-2 districts', features: normalized };
}

async function main() {
  try {
    const existing = JSON.parse(await readFile(OUTPUT, 'utf8'));
    validateDistrictFeatureCollection(existing);
    console.log('Verified existing Sierra Leone district GeoJSON.');
    return;
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('Refreshing the district layer:', error.message);
  }
  const response = await fetch(SOURCE_URL, { headers: { 'user-agent': 'MatMove-Geospatial-Landing/1.0' }, signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error('The official OCHA district archive could not be downloaded (HTTP ' + response.status + ').');
  const archive = Buffer.from(await response.arrayBuffer());
  const digest = createHash('sha256').update(archive).digest('hex');
  if (digest !== SOURCE_SHA256) throw new Error('The OCHA source archive checksum changed. Review the new source vintage before publishing it.');
  const geojsonBytes = zipEntry(archive, 'sle_admin2.geojson');
  const collection = validateDistrictFeatureCollection(JSON.parse(geojsonBytes.toString('utf8')));
  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, JSON.stringify(collection));
  await writeFile(ATTRIBUTION,
    'Administrative boundaries: Government of Sierra Leone, configured and published by OCHA Field Information Services / Humanitarian Data Exchange.\n' +
    'Dataset: Sierra Leone - Subnational Administrative Boundaries (COD-AB SLE), v02; Admin-2 district layer.\n' +
    'Resource: ' + SOURCE_URL + '\n' +
    'Licence: ' + SOURCE_LICENSE + ' (CC BY-IGO).\n' +
    'MatMove modification: retained only the 16 Admin-2 district features and the display properties district_name, district_code and province_name; corrected the source spelling Fabala to Falaba. Geometry is not redrawn or simplified.\n'
  );
  console.log('Generated validated official Sierra Leone district geometry (' + collection.features.length + ' districts).');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
