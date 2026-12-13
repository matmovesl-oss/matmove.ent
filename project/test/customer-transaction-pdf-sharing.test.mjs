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

test('generated transaction PDF contains the real MatMove JPEG XObject with network access unavailable', async () => {
  const { build } = await import('esbuild');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');

  const tempDir = await mkdtemp(join(process.cwd(), '.receipt-pdf-test-'));
  const output = join(tempDir, 'pdfReceipt.mjs');
  const bundledLogo = logoSource.match(/MATMOVE_LOGO_JPEG_BASE64\s*=\s*'([A-Za-z0-9+/=]+)'/);
  assert.ok(bundledLogo, 'the bundled MatMove logo must be available to the runtime PDF test');
  const originals = Object.fromEntries(
    ['File', 'navigator', 'fetch'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );

  const restoreGlobal = (key) => {
    const descriptor = originals[key];
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  };

  try {
    await build({
      entryPoints: ['src/lib/pdfReceipt.ts'],
      outfile: output,
      bundle: true,
      platform: 'node',
      format: 'esm',
      alias: { '@': join(process.cwd(), 'src') },
      tsconfig: 'tsconfig.app.json',
    });
    const receipt = await import(pathToFileURL(output).href);

    // Provide the small subset of the browser File/share APIs used by the helper.
    globalThis.File = class TestFile extends Blob {
      constructor(parts, name, options) {
        super(parts, options);
        this.name = name;
      }
    };

    let sharedFile = null;
    let capturedPdf = null;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls++;
      throw new Error('Network access is unavailable in this test.');
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: ({ files }) => Array.isArray(files) && files.length === 1,
        share: async ({ files }) => {
          sharedFile = files[0];
          capturedPdf = Buffer.from(await files[0].arrayBuffer());
        },
      },
    });

    const outcome = await receipt.shareTransactionReceiptPdf({
      id: 'MM-RECEIPT-TEST-001',
      timestamp: '2026-12-13T12:00:00.000Z',
      status: 'completed',
      amount: { value: 125, currency: 'SLE' },
      description: 'MatMove test transaction',
      type: 'credit',
    });

    assert.equal(outcome, 'shared');
    assert.ok(sharedFile, 'the actual PDF File should be passed to the share API');
    assert.equal(sharedFile.type, 'application/pdf');
    assert.equal(sharedFile.name, 'MatMove-transaction-MM-RECEIPT-TEST-001.pdf');
    assert.ok(capturedPdf?.subarray(0, 8).toString('ascii').startsWith('%PDF-1.'));
    assert.ok(capturedPdf.includes(Buffer.from('/Type /XObject /Subtype /Image')));
    assert.ok(capturedPdf.includes(Buffer.from('/Filter /DCTDecode')));
    assert.ok(capturedPdf.includes(Buffer.from('/Logo Do')));
    assert.ok(capturedPdf.includes(Buffer.from(bundledLogo[1], 'base64')),
      'the complete bundled JPEG bytes must be embedded in the PDF image stream');
    assert.equal(fetchCalls, 0, 'receipt generation must not depend on a runtime logo fetch');
  } finally {
    restoreGlobal('File');
    restoreGlobal('navigator');
    restoreGlobal('fetch');
    await rm(tempDir, { recursive: true, force: true });
  }
});

