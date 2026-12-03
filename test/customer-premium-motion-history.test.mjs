import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('customer Trips and Transactions use compact previews and date-filtered full-history screens', async () => {
  const trip = await read('../project/src/components/TripHistory.tsx');
  const transactions = await read('../project/src/components/TransactionHistory.tsx');

  assert.match(trip, /showAllTrips/);
  assert.match(trip, /showAllTrips&&<HistoryDateFilter/);
  assert.match(trip, /visibleTrips[.]map/);
  assert.match(trip, /View all trips/);
  assert.match(transactions, /showAllTransactions/);
  assert.match(transactions, /showAllTransactions&&<HistoryDateFilter/);
  assert.match(transactions, /dateRows[.]slice[(]0, 5[)]/);
  assert.match(transactions, /View all transactions/);
});

test('merchant orders retain realtime updates and gain compact preview plus date-filtered view all', async () => {
  const page = await read('../project/src/pages/MerchantDashboard.tsx');
  assert.match(page, /showAllOrders/);
  assert.match(page, /HistoryDateFilter/);
  assert.match(page, /View all orders/);
  assert.match(page, /from[(]'app_orders'[)]/);
  assert.match(page, /postgres_changes/);
  assert.match(page, /handleUpdateOrderStatus/);
  assert.match(page, /handleWhatsAppCustomer/);
});

test('customer app uses reusable smooth motion with reduced-motion support', async () => {
  const styles = await read('../project/src/index.css');
  assert.match(styles, /mm-section-enter/);
  assert.match(styles, /mm-motion-list/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(styles, /cubic-bezier[(][.]2,0,0,1[)]/);
});


test('buyer order history has a five-record preview and complete backend-paginated listing', async () => {
  const app = await read('../project/src/App.tsx');
  assert.match(app, /\.range\(0, 4\)/);
  assert.match(app, /\.range\(offset, offset \+ 49\)/);
  assert.match(app, /\.eq\('rider_id', profile\.id\)/);
  assert.match(app, /showAllRiderOrders/);
  assert.match(app, /View All/);
  assert.match(app, /HistoryDateFilter/);
  assert.match(app, /onFromDateChange=\{setRiderOrderFromDate\}/);
  assert.match(app, /onToDateChange=\{setRiderOrderToDate\}/);
  assert.match(app, /query\.gte\('created_at'/);
  assert.match(app, /query\.lt\('created_at'/);
  assert.match(app, /query\.eq\('status', status\)/);
  assert.match(app, /query\.ilike\('product_name'/);
  assert.match(app, /timeZone: 'Africa\/Freetown'/);
  assert.match(app, /riderOrdersRequest\.current/);
});
