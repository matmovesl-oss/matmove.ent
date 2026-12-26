import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Customer offline install precaches every Vite entry without caching private customer data', async () => {
  const [vite, worker] = await Promise.all([
    readFile('vite.config.ts', 'utf8'),
    readFile('public/sw.js', 'utf8')
  ]);

  assert.match(vite, /manifest:\s*['"]manifest\.json['"]/);
  assert.match(worker, /fetch\('\/manifest\.json'/);
  assert.match(worker, /Object\.values\(manifest\)/);
  assert.match(worker, /entry\.file/);
  assert.match(worker, /entry\.css/);
  assert.match(worker, /entry\.assets/);
  assert.match(worker, /precacheBuildAssets\(cache\)/);
  assert.match(worker, /Cache shell files independently/);
  assert.match(worker, /cache\.put\(path, response\)/);
  assert.match(worker, /isVersionedViteAsset/);
  assert.match(worker, /matmove-shell-v10/);
  assert.match(worker, /VEHICLE_ART_ASSETS/);
  assert.match(worker, /VEHICLE_ART_ASSETS\.has\(url\.pathname\)/);
  for (const asset of ['matmove-vehicle-car.webp', 'matmove-vehicle-keke.webp', 'matmove-vehicle-bike.webp', 'matmove-vehicle-van.webp']) {
    assert.ok(worker.includes(asset), `offline vehicle artwork cache includes ${asset}`);
  }
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /auth\|wallet\|payment\|transaction\|profile\|booking/);
  assert.match(worker, /response\.ok && response\.type === 'basic'/);
  assert.doesNotMatch(worker, /cache\.put\([^\n]*(?:wallet|payment|transaction|profile|booking)Data/i);
});
