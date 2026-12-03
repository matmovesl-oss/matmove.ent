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
  assert.match(page, /View All/);
  assert.match(page, /\.range\(offset,offset\+49\)/);
  assert.match(page, /query\.gte\('created_at'/);
  assert.match(page, /query\.lt\('created_at'/);
  assert.match(page, /query\.ilike\('product_name'/);
  assert.match(page, /Load 50 more orders/);
  assert.match(page, /from[(]'app_orders'[)]/);
  assert.match(page, /postgres_changes/);
  assert.match(page, /handleUpdateOrderStatus/);
  assert.match(page, /handleWhatsAppCustomer/);
  assert.ok(page.includes(".select('*, rider:profiles!app_orders_rider_id_fkey(full_name, phone)',{count:'exact'})"));
  assert.match(page, /\.eq\('merchant_id',profile\.id\)/);
  assert.match(page, /\.range\(offset,offset\+49\)/);
  assert.match(page, /query\.gte\('created_at'/);
  assert.match(page, /query\.lt\('created_at'/);
  assert.match(page, /query\.ilike\('product_name'/);
  assert.match(page, /View All/);
  assert.match(page, /Load 50 more orders/);
  assert.doesNotMatch(page, /statusOrders\.filter\(order=>isWithinDateRange/);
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


test('full Trip History retrieves every authorised page with database-side status and Freetown date filters', async () => {
  const trip = await read('../project/src/components/TripHistory.tsx');
  assert.match(trip, /\.select\('\*',\{count:'exact'\}\)/);
  assert.match(trip, /\.eq\(role==='driver'\?'driver_id':'rider_id',id\)/);
  assert.match(trip, /\.in\('status',tripStatuses\[tripView\]\)/);
  assert.match(trip, /query\.gte\('created_at'/);
  assert.match(trip, /query\.lt\('created_at'/);
  assert.match(trip, /\.range\(offset,offset\+49\)/);
  assert.match(trip, /result\.count as number/);
  assert.match(trip, /Trip ownership or status could not be verified/);
  assert.match(trip, /Load 50 more trips/);
  assert.match(trip, /allTripsTotal/);
  assert.match(trip, /showAllTrips&&<HistoryDateFilter/);
  assert.match(trip, /View all trips/);
  assert.doesNotMatch(trip, /filteredTrips\.length>0&&<button[^>]*>View all trips/s);
});


test('customer travel reservations have an owner-scoped, paginated date and status filtered View All history', async () => {
  const portal = await read('../project/src/components/PortalHome.tsx');
  assert.match(portal, /from\('travel_bookings'\)/);
  assert.match(portal, /\.eq\('user_id',uid\)/);
  assert.match(portal, /\.select\('id,user_id,passengers_count,fare_amount,departure_date,status,is_paid,created_at,payment_id,cancel_reason,cancel_requested_at',\{count:'exact'\}\)/);
  assert.match(portal, /query\.gte\('created_at'/);
  assert.match(portal, /query\.lt\('created_at'/);
  assert.match(portal, /\.range\(start,end\)/);
  assert.match(portal, /travelHistoryGeneration\.current/);
  assert.match(portal, /showAllTravelHistory&&<HistoryDateFilter/);
  assert.match(portal, /View All/);
  assert.match(portal, /Load 50 more bookings/);
  assert.match(portal, /travelHistoryRefreshRef\.current\(\)/);
  assert.match(portal, /timeZone:'Africa\/Freetown'/);
  assert.doesNotMatch(portal, /select\('\*'\).*travel_bookings/);
});


test('customer marketplace shows a five-product preview and paginated public-only catalog', async () => {
  const portal = await read('../project/src/components/PortalHome.tsx');
  const shop = portal.slice(portal.indexOf('function RiderShop('), portal.indexOf('function RiderTrips('));
  assert.match(shop, /\.eq\('is_available',true\)/);
  assert.match(shop, /\.is\('deleted_at',null\)/);
  assert.match(shop, /\.range\(showAllProducts\?offset:0,showAllProducts\?offset\+49:4\)/);
  assert.match(shop, /query\.ilike\('name'/);
  assert.match(shop, /View All/);
  assert.match(shop, /Load 50 more products/);
  assert.match(shop, /rows\.some\(\(product:any\)=>product\.is_available!==true\|\|product\.deleted_at!=null\)/);
  assert.match(shop, /catalogCheckoutAllowed\(product\)/);
  assert.match(shop, /session\.data\.session\.user\.id!==profile\.id/);
  assert.match(shop, /rider_id: profile\.id/);
});
