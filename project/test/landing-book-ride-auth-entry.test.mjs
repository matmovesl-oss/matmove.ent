import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');

test('landing Book a Ride always keeps its label and opens the ride entry handler', () => {
  assert.match(source, /onClick=\{\(\)=>openVehicleBooking\('car'\)\}/);
  assert.match(source, />Book a Ride <ArrowUpRight/);
  assert.doesNotMatch(source, /onClick=\{\(\)=>session \? openVehicleBooking\('car'\) : navigate\('\/signup'\)\}/);
});

test('signed-out landing ride entry routes to login with ride intent and preserves the selected vehicle', () => {
  assert.match(source, /localStorage\.setItem\('matmove:requested-vehicle-type',vehicle\)/);
  assert.match(source, /localStorage\.setItem\('matmove:post-auth-section','ride'\)/);
  assert.match(source, /navigate\(session \? customerRideDestination\(session\) : '\/login\?next=ride'\)/);
});

test('login offers account creation while retaining the ride intent', async () => {
  const auth = await readFile(new URL('../src/pages/AuthPages.tsx', import.meta.url), 'utf8');
  assert.match(auth, /get\('next'\) === 'ride' \? '\/signup\?next=ride' : '\/signup'/);
});
