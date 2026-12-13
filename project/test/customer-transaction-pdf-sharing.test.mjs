import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const logoSource = await read('../src/lib/matmoveLogo.ts');

test('transaction receipt helper builds the MatMove-branded PDF from ledger data', async () => {
  const helper = await read('../src/lib/pdfReceipt.ts');
  assert.match(helper, /export async function shareTransactionReceiptPdf/);
  assert.match(helper, /shareReceiptPdf\(/);
  assert.match(helper, /MatMove Transaction Receipt/);
  assert.match(helper, /Transaction reference/);
  assert.match(helper, /transactionAmount\(tx\)/);
  assert.match(helper, /MATMOVE_LOGO_JPEG_BASE64/);
});

test('transaction history and details both share the PDF helper', async () => {
  const history = await read('../src/components/TransactionHistory.tsx');
  const modal = await read('../src/components/TransactionModal.tsx');
  assert.match(history, /shareTransactionReceiptPdf\(tx\)/);
  assert.match(modal, /shareTransactionReceiptPdf\(tx\)/);
  assert.match(modal, /Share PDF receipt/);
});

test('MatMove receipt logo asset is present in the public app bundle', async () => {
  await access(new URL('../public/logo.jpg', import.meta.url));
});


test('transaction PDF embeds the bundled MatMove JPEG without a runtime network dependency', async () => {
  const helper = await read('../src/lib/pdfReceipt.ts');
  const encoded = logoSource.match(/MATMOVE_LOGO_JPEG_BASE64\s*=\s*'([A-Za-z0-9+/=]+)'/);
  assert.ok(encoded, 'the bundled MatMove logo must be a base64 JPEG asset');
  const image = Buffer.from(encoded[1], 'base64');
  assert.ok(image.length > 1000, 'the bundled logo must contain the real image bytes');
  assert.deepEqual([...image.subarray(0, 2)], [0xff, 0xd8], 'logo must be a JPEG');
  assert.deepEqual([...image.subarray(-2)], [0xff, 0xd9], 'logo JPEG must be complete');
  assert.match(helper, /atob\(MATMOVE_LOGO_JPEG_BASE64\)/);
  assert.match(helper, /Subtype \/Image/);
  assert.match(helper, /Filter \/DCTDecode/);
  assert.doesNotMatch(helper, /fetch\([^\n]*logo\.jpg/i);
});
