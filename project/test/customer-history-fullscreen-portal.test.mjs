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
 assert.match(source,/aria-label="Refresh trips"/);
 assert.match(source,/>Refresh<\/button>/);
 assert.doesNotMatch(source,/RefreshCw/,'Trips refresh is text-only, without a circular spinner glyph');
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

test('transaction receipt opens in a document-level portal above the all-transactions screen',async()=>{
 const modal=await readFile(new URL('../src/components/TransactionModal.tsx',import.meta.url),'utf8');
 assert.match(modal,/import \{ createPortal \} from 'react-dom'/);
 assert.match(modal,/createPortal\([\s\S]*document\.body\)/);
 assert.match(modal,/z-\[2147483001\]/);
 assert.match(modal,/Share PDF receipt/);
 assert.match(modal,/Close details/);
});


test('trip receipt uses natural scrolling with one clear download instruction',async()=>{
 const source=await readFile(new URL('../src/components/TripHistory.tsx',import.meta.url),'utf8');
 assert.match(source,/Scroll down to download your receipt/);
 assert.match(source,/Download \/ Share full receipt PDF/);
 assert.match(source,/max-h-\[88dvh\].*overflow-y-auto/);
 assert.doesNotMatch(source,/ChevronDown|scrollToReceiptDetails|receiptDetailsRef/);
});
