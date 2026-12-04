import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('merchant order controls can complete pending orders but cannot reopen terminal orders',async()=>{
 const merchant=await readFile('src/pages/MerchantDashboard.tsx','utf8');
 assert.match(merchant,/useState<'all' \| 'pending' \| 'completed' \| 'cancelled'>\('all'\)/);
 assert.match(merchant,/\['all', 'pending', 'completed', 'cancelled'\] as const/);
 assert.match(merchant,/disabled=\{updatingOrder !== null \|\| order\.status !== 'pending'\}/);
 assert.match(merchant,/handleUpdateOrderStatus\(order\.id, 'completed'\)/);
 assert.doesNotMatch(merchant,/order\.status === 'pending' \? 'completed' : 'pending'/);
});

test('riders can filter cancelled orders separately from pending and delivered',async()=>{
 const app=await readFile('src/App.tsx','utf8');
 assert.match(app,/type RiderOrderStatus = 'all' \| 'pending' \| 'completed' \| 'cancelled'/);
 assert.match(app,/\['all', 'pending', 'completed', 'cancelled'\] as const/);
 assert.match(app,/o\.status === 'cancelled'/);
});

test('database trigger makes completed and cancelled orders terminal for customer clients while preserving service-role refunds',async()=>{
 const migration=await readFile('supabase/migrations/20261204134516_matmove_terminal_order_states_v1.sql','utf8');
 assert.match(migration,/current_user not in \('postgres','service_role','supabase_admin'\)/);
 assert.match(migration,/old\.status in \('completed','cancelled'\)/);
 assert.match(migration,/new\.status is distinct from old\.status/);
 assert.match(migration,/Finalized orders cannot be reopened/);
 assert.match(migration,/Wallet payment receipts require server authorization/);
 assert.match(migration,/Paid order amounts and ownership cannot be changed/);
});
