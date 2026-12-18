import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('merchant product creation makes multi-photo upload clear and supports swipe gallery navigation', async () => {
  const source = await readFile('src/components/ProductCatalog.tsx', 'utf8');
  assert.match(source, /Tap to upload product images/);
  assert.match(source, /Add at least 2 clear photos/);
  assert.match(source, /draft\.version===null&&draft\.paths\.length<2/);
  assert.match(source, /type="file" multiple/);
  assert.match(source, /onTouchStart/);
  assert.match(source, /onTouchEnd/);
  assert.match(source, /Swipe to view photos/);
});

test('trip receipt uses natural scrolling with one clear download instruction', async () => {
  const source = await readFile('src/components/TripHistory.tsx', 'utf8');
  assert.match(source, /Scroll down to download your receipt\./);
  assert.doesNotMatch(source, /ChevronDown|scrollToReceiptDetails|Full details/);
  assert.match(source, /Download \/ Share full receipt PDF/);
});
