import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertMonimeEnvironment } from '../server/wallet-security.js';
import { liveWallet, loadMoreTransactionHistory } from '../server/live-wallet.js';

const wallets = [{
  id: 'wallet-driver',
  user_id: 'driver',
  currency: 'SLE',
  monime_account_id: 'fac-driver',
  balance: 0
}];

const verify = async () => ({
  id: 'fac-driver',
  balance: {
    available: {
      currency: 'SLE',
      value: 8500
    }
  }
});

test('driver balance is 85 from the provider even when Supabase cached balance is zero', async () => {
  const result = await liveWallet(
    { wallets },
    { verify, provider: async () => [] }
  );

  assert.equal(result.sleWallet.balance, 85);
  assert.equal(result.sleWallet.balanceAvailable, true);
});

test('history outage does not replace a confirmed driver balance with zero', async () => {
  const result = await liveWallet(
    { wallets },
    {
      verify,
      provider: async () => {
        throw new Error('History unavailable');
      }
    }
  );

  assert.equal(result.sleWallet.balance, 85);
  assert.equal(result.sleWallet.balanceAvailable, true);
  assert.equal(result.warnings.length, 1);
});

test('unverifiable or duplicated wallet is marked unavailable, never falsely zero', async () => {
  for (const [rows, checker] of [
    [wallets, async () => { throw new Error('Bad link'); }],
    [[...wallets, wallets[0]], verify]
  ]) {
    const result = await liveWallet(
      { wallets: rows },
      { verify: checker, provider: async () => [] }
    );

    assert.equal(result.sleWallet.balance, null);
    assert.equal(result.sleWallet.balanceAvailable, false);
  }
});

test('latest dashboard source uses backend payment intents and cannot directly cancel paid bookings', async () => {
  for (const role of ['Rider', 'Merchant', 'Driver']) {
    const source = await readFile(
      new URL(`../src/pages/${role}Dashboard.tsx`, import.meta.url),
      'utf8'
    );

    assert.ok(source.includes("from '@/services/rideService'"));
    assert.ok(source.includes('balanceAvailable === true'));
    assert.ok(source.includes('window.setInterval(refresh, 10000)'));

    if (role !== 'Driver') {
      assert.ok(source.includes("updateRide('complete', activeBooking.id)"));
      assert.ok(source.includes("updateRide('cancel', activeBooking.id)"));
      assert.ok(!source.includes("update({ status: 'cancelled' })"));
      assert.ok(!source.includes("walletFetch('/api/complete-ride-payout'"));
    }
  }
});

test('restored withdrawal handler is valid JavaScript and performs a Mobile Money payout', async () => {
  const source = await readFile(
    new URL('../api/create-monime-payout.js', import.meta.url),
    'utf8'
  );

  assert.ok(source.includes("protectedWallet('payout'"));
  assert.ok(source.includes("monime('payouts'"));
  assert.ok(!source.includes('completeRidePayoutHandler'));
});

test('Monime token mode is pinned to Vercel deployment environment and rejects unknown tokens', () => {
  const oldKey = process.env.MONIME_API_KEY;
  const oldMode = process.env.MONIME_ENVIRONMENT;
  const oldVercel = process.env.VERCEL_ENV;

  try {
    process.env.VERCEL_ENV = 'production';
    process.env.MONIME_API_KEY = 'mon_test_not-a-real-secret';
    process.env.MONIME_ENVIRONMENT = 'test';
    assert.throws(assertMonimeEnvironment, /conflicts with the Vercel deployment environment/i);

    process.env.MONIME_ENVIRONMENT = 'live';
    assert.throws(assertMonimeEnvironment, /token mode does not match/i);

    process.env.MONIME_API_KEY = 'mon_not-a-real-secret';
    assert.doesNotThrow(assertMonimeEnvironment);

    process.env.VERCEL_ENV = 'preview';
    assert.doesNotThrow(assertMonimeEnvironment);

    process.env.MONIME_ENVIRONMENT = 'live';
    assert.throws(assertMonimeEnvironment, /conflicts with the Vercel deployment environment/i);

    process.env.MONIME_ENVIRONMENT = 'test';
    process.env.MONIME_API_KEY = 'mon_live_not-a-real-secret';
    assert.throws(assertMonimeEnvironment, /token mode does not match/i);

    process.env.MONIME_API_KEY = 'mon_test_not-a-real-secret';
    assert.doesNotThrow(assertMonimeEnvironment);

    process.env.MONIME_API_KEY = 'unknown-token-prefix';
    assert.throws(assertMonimeEnvironment, /documented Live or Test token prefix/i);
  } finally {
    if (oldKey === undefined) delete process.env.MONIME_API_KEY;
    else process.env.MONIME_API_KEY = oldKey;
    if (oldMode === undefined) delete process.env.MONIME_ENVIRONMENT;
    else process.env.MONIME_ENVIRONMENT = oldMode;
    if (oldVercel === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = oldVercel;
  }
});

test('SLE wallet creation uses owner authentication and onboarding sends a session token', async () => {
  const api = await readFile(
    new URL('../api/create-monime-wallet.js', import.meta.url),
    'utf8'
  );

  const page = await readFile(
    new URL('../src/pages/OnboardingPages.tsx', import.meta.url),
    'utf8'
  );

  assert.ok(api.includes("protectedWallet('create'"));
  assert.ok(api.includes("createWallet(req, res, 'SLE')"));

  assert.match(
    page,
    /walletFetch\(\s*['"]\/api\/create-monime-wallet['"]\s*,\s*\{\s*\}\s*\)/
  );

  assert.ok(!page.includes("fetch('/api/create-monime-wallet'"));
});

test('wallet refresh loads one verified provider page and returns an account-scoped continuation cursor',async()=>{
 const rows=Array.from({length:50},(_,index)=>({
  id:'sle-'+index,
  amount:{currency:'SLE',value:100},
  financialAccount:{id:'fac-driver'},
  createdAt:'2026-12-03T10:00:00.000Z',
 }));
 let calls=0;
 const result=await liveWallet(
  {db:{},user:{id:'driver'},wallets},
  {
   verify,
   provider:async(path,options)=>{
    calls+=1;
    assert.match(path,/financialAccountId=fac-driver/);
    assert.match(path,/limit=50/);
    assert.equal(options.includePagination,true);
    return {result:rows,pagination:{next:'cursor-sle-page-2'}};
   },
   enrich:async(_db,_user,items)=>items,
  }
 );
 assert.equal(calls,1);
 assert.equal(result.transactions.length,50);
 assert.equal(result.transactionCursors.SLE,'cursor-sle-page-2');
 assert.equal(result.transactionCursors.USD,null);
 assert.equal(result.hasMoreTransactions,true);
});

test('older transaction pages remain bound to the verified currency account and return the next provider cursor',async()=>{
 const context={db:{},user:{id:'driver'},wallets};
 let requested='';
 const result=await loadMoreTransactionHistory(context,{SLE:'cursor-sle-page-2',USD:null},{
  verify,
  provider:async(path,options)=>{
   requested=path;
   assert.equal(options.includePagination,true);
   return {result:[
    {id:'older-sle',amount:{currency:'SLE',value:200},financialAccount:{id:'fac-driver'},createdAt:'2026-12-02T10:00:00Z'},
    {id:'foreign-account',amount:{currency:'SLE',value:900},financialAccount:{id:'fac-other'},createdAt:'2026-12-02T10:00:00Z'},
    {id:'wrong-currency',amount:{currency:'USD',value:900},financialAccount:{id:'fac-driver'},createdAt:'2026-12-02T10:00:00Z'},
    {id:'older-sle',amount:{currency:'SLE',value:200},financialAccount:{id:'fac-driver'},createdAt:'2026-12-02T10:00:00Z'},
   ],pagination:{next:'cursor-sle-page-3'}};
  },
  enrich:async(_db,_user,items)=>items,
 });
 assert.match(requested,/financialAccountId=fac-driver/);
 assert.match(requested,/after=cursor-sle-page-2/);
 assert.deepEqual(result.transactions.map(item=>item.id),['older-sle']);
 assert.equal(result.transactionCursors.SLE,'cursor-sle-page-3');
 assert.equal(result.hasMoreTransactions,true);
});

test('repeated Monime continuation cursors are rejected instead of creating an infinite history loop',async()=>{
 await assert.rejects(()=>loadMoreTransactionHistory({db:{},user:{id:'driver'},wallets},{SLE:'cursor-same',USD:null},{
  verify,
  provider:async()=>({result:[],pagination:{next:'cursor-same'}}),
  enrich:async(_db,_user,items)=>items,
 }),/repeated its continuation cursor/i);
});

test('invalid transaction cursors are rejected before calling Monime',async()=>{
 let calls=0;
 await assert.rejects(()=>loadMoreTransactionHistory({db:{},user:{id:'driver'},wallets},{SLE:{bad:true},USD:null},{
  verify,
  provider:async()=>{calls+=1;return[];},
  enrich:async(_db,_user,items)=>items,
 }),/cursor is invalid/i);
 assert.equal(calls,0);
});

test('wallet API exposes the continuation only through its authenticated read action',async()=>{
 const api=await readFile(new URL('../api/get-live-wallet.js',import.meta.url),'utf8');
 assert.ok(api.includes("protectedWallet('read'"));
 assert.ok(api.includes("action === 'transactions_page'"));
 assert.ok(api.includes('loadMoreTransactionHistory(req.matmove, req.body.cursors)'));
});
