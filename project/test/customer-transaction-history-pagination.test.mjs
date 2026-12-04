import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('customer transaction View All is in the section header and supports paginated continuation',async()=>{
 const [history,portal,api,server]=await Promise.all([
  read('../src/components/TransactionHistory.tsx'),
  read('../src/components/PortalHome.tsx'),
  read('../api/get-live-wallet.js'),
  read('../server/live-wallet.js')
 ]);
 const header=history.indexOf('<div className="mb-4 flex flex-wrap items-center justify-between gap-3">');
 const dateFilter=history.indexOf('<HistoryDateFilter');
 const viewAll=history.indexOf('View All');
 assert.ok(header>=0&&viewAll>header&&viewAll<dateFilter);
 assert.match(history,/hasMore&&<button/);
 assert.match(history,/onClick=\{\(\)=>onLoadMore\?\.\(\)\}/);
 assert.match(portal,/const merged = \[\.\.\.previous, \.\.\.data\.transactions\]/);
 assert.match(portal,/return unique\.sort\(\(a, b\) => transactionTime\(b\) - transactionTime\(a\)\)/);
 assert.match(history,/Load more transactions/);
 assert.match(history,/All available ledger records have been loaded/);
 assert.match(portal,/action: 'transactions_page'/);
 assert.match(portal,/setTransactionCursors\(data\.transactionCursors\)/);
 assert.match(portal,/setHasMoreTransactions\(data\.hasMoreTransactions\)/);
 assert.match(api,/action === 'transactions_page'/);
 assert.match(server,/INITIAL_FINANCIAL_TRANSACTION_PAGES = 1/);
 assert.match(server,/loadMoreTransactionHistory/);
 assert.match(server,/transactionCursors/);
});
