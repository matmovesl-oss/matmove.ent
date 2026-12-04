import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('full Trips history is rendered in a document-level portal with a left-side Back action',async()=>{
 const source=await readFile(new URL('../src/components/TripHistory.tsx',import.meta.url),'utf8');
 assert.match(source,/import \{ createPortal \} from 'react-dom'/);
 assert.match(source,/createPortal\(historySection,document\.body\)/);
 assert.match(source,/mm-history-fullscreen fixed inset-0 z-\[10000\]/);
 const css=await readFile(new URL('../src/index.css',import.meta.url),'utf8');
 assert.match(css,/\.mm-history-fullscreen\s*\{[^}]*z-index:2147483000 !important/s);
 assert.match(source,/aria-label="Back to recent trips"/);
 assert.match(source,/RefreshCw/);
 assert.ok(source.includes('return showAllTrips ? createPortal(historySection,document.body) : historySection;'));
});
test('full Transactions history is rendered above application stacking contexts with a left-side Back action',async()=>{
 const source=await readFile(new URL('../src/components/TransactionHistory.tsx',import.meta.url),'utf8');
 assert.match(source,/import \{ createPortal \} from 'react-dom'/);
 assert.match(source,/createPortal\(transactionSection,document\.body\)/);
 assert.match(source,/mm-history-fullscreen fixed inset-0 z-\[10000\]/);
 assert.match(source,/aria-label="Back to wallet"/);
});

test('rider shop order history escapes the account stacking context when opened',async()=>{
 const source=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
 assert.match(source,/import \{ createPortal \} from 'react-dom'/);
 assert.match(source,/createPortal\(riderOrdersWorkspace,document\.body\)/);
 assert.match(source,/mm-history-fullscreen fixed inset-0 z-\[10000\]/);
});
test('merchant complete order history escapes the merchant dashboard stacking context',async()=>{
 const source=await readFile(new URL('../src/pages/MerchantDashboard.tsx',import.meta.url),'utf8');
 assert.match(source,/import \{ createPortal \} from 'react-dom'/);
 assert.match(source,/createPortal\(merchantOrdersWorkspace,document\.body\)/);
 assert.match(source,/mm-history-fullscreen fixed inset-0 z-\[10000\]/);
});
