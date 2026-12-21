import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { liveWallet, loadMoreTransactionHistory } from '../server/live-wallet.js';
import { isWithinDateRange, localDateKey } from '../shared/activity-date-range.js';

const SLE_WALLET = [{
  id: 'wallet-sle',
  user_id: 'customer-1',
  currency: 'SLE',
  monime_account_id: 'fac-customer-1-sle',
  balance: 0,
}];

const account = (currency, uvan) => ({
  id: `fac-customer-1-${currency.toLowerCase()}`,
  uvan,
  currency,
  balance: { available: { currency, value: 12500 } },
});

test('SLE wallet exposes the Monime-provided UVAN and Get Paid URL without deriving it from the account ID', async () => {
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async () => [],
    },
  );

  assert.equal(result.sleWallet.monime_account_id, 'fac-customer-1-sle');
  assert.equal(result.sleWallet.monime_uvan, '027027550');
  assert.equal(result.sleWallet.monime_payment_url, 'https://pay.monime.io/027027550');
  assert.ok(!result.sleWallet.monime_payment_url.includes('fac-customer-1-sle'));
});

test('SLE Get Paid link is omitted when Monime does not return a valid UVAN', async () => {
  for (const uvan of [undefined, null, '', 'fac-customer-1', '02702/7550', '0270275500000000000000000']) {
    const result = await liveWallet(
      { wallets: SLE_WALLET, user: { id: 'customer-1' } },
      {
        verify: async () => account('SLE', uvan),
        provider: async () => [],
      },
    );

    assert.equal(result.sleWallet.monime_uvan, undefined);
    assert.equal(result.sleWallet.monime_payment_url, undefined);
  }
});

test('USD wallet does not show the SLE mobile-money Get Paid URL', async () => {
  const result = await liveWallet(
    {
      wallets: [{
        id: 'wallet-usd',
        user_id: 'customer-1',
        currency: 'USD',
        monime_account_id: 'fac-customer-1-usd',
      }],
      user: { id: 'customer-1' },
    },
    {
      verify: async () => account('USD', '027027550'),
      provider: async () => [],
    },
  );

  assert.equal(result.usdWallet.monime_uvan, '027027550');
  assert.equal(result.usdWallet.monime_payment_url, undefined);
});

test('Wallet Cards show account IDs only in Wallet Details while Get Paid exposes the secure link', async () => {
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.ok(cards.includes('<img src="/logo.jpg" alt="MatMove"'));
  assert.match(cards, /function verifiedAccountId/);
  assert.match(cards, /id="mm-wallet-details-dialog"/);
  assert.match(cards, /Copy account ID/);
  assert.doesNotMatch(cards, /SLE and USD account IDs|\{currency\} account ID|Copy \$\{currency\}/);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /Your MatMove payment link/);
  assert.match(panel, /Share your payment link with the person who is paying you/);
  assert.match(panel, /Copy link/);
  assert.match(panel, /Share link/);
  assert.match(panel, /Open link/);
  assert.ok(panel.includes('https://pay.monime.io/'));
  assert.match(panel, /Your account IDs are kept off the wallet overview/);
  assert.doesNotMatch(panel, /monime_account_id|usdWallet|Copy account ID|currency: 'USD'|currency: 'SLE'/);
});


test('Get Paid and Careers aliases stay within the Vercel Hobby function budget', async () => {
  const api = await readdir(new URL('../api/', import.meta.url));
  const source = await readFile(new URL('../api/get-live-wallet.js', import.meta.url), 'utf8');
  const walletCreate = await readFile(new URL('../api/create-monime-wallet.js', import.meta.url), 'utf8');
  const careers = await readFile(new URL('../api/careers.js', import.meta.url), 'utf8');
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rewrites = vercel.routes.filter(route => route.src && route.dest);

  assert.equal(api.length, 12);
  assert.match(source, /protectedWallet\('read'/);
  assert.match(source, /liveWallet\(req\.matmove\)/);
  assert.match(walletCreate, /req\.query\?\.currency === 'USD'/);
  assert.match(careers, /createCareerUploadHandler/);
  assert.match(careers, /createCareerApplicationHandler/);
  assert.ok(rewrites.some(route => route.src === '/api/careers-upload/?$' && route.dest === '/api/careers?action=upload'));
  assert.ok(rewrites.some(route => route.src === '/api/careers-apply/?$' && route.dest === '/api/careers?action=apply'));
  assert.ok(rewrites.some(route => route.src === '/api/create-usd-wallet/?$' && route.dest === '/api/create-monime-wallet?currency=USD'));
});

test('Activity date filtering is inclusive and handles one-sided ranges', () => {
  assert.equal(localDateKey('2026-11-26T12:00:00.000Z'), '2026-11-26');
  assert.equal(isWithinDateRange('2026-11-20T08:00:00.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-26T23:59:59.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-19T23:59:59.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', ''), true);
  assert.equal(isWithinDateRange('2026-11-19T00:00:00.000Z', '', '2026-11-20'), true);
  assert.equal(isWithinDateRange('not-a-date', '2026-11-20', ''), false);
  assert.equal(isWithinDateRange('not-a-date'), true);
});

test('Get Paid keeps the direct Monime checkout link and minimal receiving actions in-app', async () => {
  const source = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(source, /Get paid/);
  assert.match(source, /https:\/\/pay\.monime\.io/);
  assert.match(source, /Open link/);
  assert.match(source, /Copy link/);
  assert.match(source, /Share link/);
  assert.doesNotMatch(source, /MatMove-branded|personal MatMove payment page|Copy UVAN|Share payment link|receive_link_manage/);
});

test('account navigation renders the saved account identity photo instead of a permanent static icon', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/AccountProfile.tsx', import.meta.url), 'utf8');
  assert.match(app, /AccountIdentity = lazy/);
  assert.match(app, /<AccountIdentity[\s\S]*?userId=\{profile\.id\}/);
  assert.match(profile, /export function AccountIdentity/);
  assert.match(profile, /<Photo url=\{photoUrl\}/);
});

test('trip and transaction history both expose shared calendar date-range filtering', async () => {
  const [trips, transactions, filter] = await Promise.all([
    readFile(new URL('../src/components/TripHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HistoryDateFilter.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(trips, /HistoryDateFilter/);
  assert.match(trips, /isWithinDateRange\(t\.created_at/);
  assert.match(transactions, /HistoryDateFilter/);
  assert.match(transactions, /isWithinDateRange/);
  assert.match(filter, /type="date"/);
  assert.match(filter, /Last 7 Days/);
  assert.match(filter, /Last 30 Days/);
});

test('Monime transaction history loads the first page and preserves its continuation cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-first', '2026-10-01T10:00:00Z')],
          pagination: { next: 'cursor-2' },
        };
      },
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /limit=50/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-first']);
  assert.deepEqual(result.transactionCursors, { SLE: 'cursor-2', USD: null });
  assert.equal(result.hasMoreTransactions, true);
});

test('Monime transaction history continuation loads an older page using the verified account cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await loadMoreTransactionHistory(
    { db: {}, wallets: SLE_WALLET, user: { id: 'customer-1' } },
    { SLE: 'cursor-2', USD: null },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-second', '2026-10-02T10:00:00Z')],
          pagination: { next: null },
        };
      },
      enrich: async (_db, _userId, transactions) => transactions,
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /after=cursor-2/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-second']);
  assert.deepEqual(result.transactionCursors, { SLE: null, USD: null });
  assert.equal(result.hasMoreTransactions, false);
});

test('Monime transaction history reports older records through a cursor instead of silently stopping at a fixed page cap', async () => {
  let calls = 0;
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async () => {
        calls += 1;
        return { result: [], pagination: { next: 'cursor-' + calls } };
      },
    },
  );

  assert.equal(calls, 1);
  assert.equal(result.transactionCursors.SLE, 'cursor-1');
  assert.equal(result.hasMoreTransactions, true);
  assert.equal(result.warnings.length, 0);
});

test('date-filtered transactions show every matching record rather than the five-row recent preview', async () => {
  const source = await readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8');
  assert.match(source, /const dateFilterActive = Boolean\(dateFrom \|\| dateTo\)/);
  assert.match(source, /recent && !dateFilterActive \? dateRows\.slice\(0, 5\) : dateRows/);
});

test('Get Paid remains available while wallet IDs are private in their matching Wallet Details sheet', async () => {
 const pages = await Promise.all([
  readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
 ]);
 const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
 const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
 const portal = await readFile(new URL('../src/components/PortalHome.tsx', import.meta.url), 'utf8');
 for (const page of pages) {
  assert.match(page, /WalletCardsView/);
  assert.match(page, /onGetPaid=\{\(\) => setIsGetPaidOpen\(true\)\}/);
  assert.ok(page.includes('setIsGetPaidOpen(true)'));
  assert.ok(page.includes('<ReceiveMoneyPanel sleWallet={sleWallet}'));
  assert.doesNotMatch(page, /onTransactions=/);
 }
 assert.match(cards, /function verifiedAccountId/);
 assert.match(cards, /setDetailsCurrency\(currency\)/);
 assert.match(cards, /id="mm-wallet-details-dialog"/);
 assert.match(cards, /Copy account ID/);
 assert.match(cards, /role="dialog"/);
 assert.doesNotMatch(cards, /SLE and USD account IDs|\{currency\} account ID/);
 assert.match(panel, /Your account IDs are kept off the wallet overview/);
 assert.match(panel, /open Wallet Details on the matching card/);
 assert.doesNotMatch(panel, /monime_account_id|usdWallet|Copy account ID/);
 assert.match(panel, /Copy link/);
 assert.match(panel, /Share link/);
 assert.match(portal, /<ReceiveMoneyPanel sleWallet=\{sleWallet\} onClose=/);
});

test('SLE/USD account ID and Get Paid copy actions show accessible success feedback', async () => {
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(cards, /copyWalletId/);
  assert.match(cards, /setCopiedCurrency\(currency\)/);
  assert.match(cards, /role="status"/);
  assert.match(cards, /Copied/);
  assert.match(panel, /copiedLabel &&/);
  assert.match(panel, /copied successfully/);
  assert.match(panel, /role="status"/);
});

test('Rider, Driver and Merchant share the responsive expandable wallet action grid', async () => {
  const pages = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for (const page of pages) {
    assert.match(page, /WalletCardsView/);
    assert.match(page, /canAddMoney=/);
    assert.match(page, /canSendMoney=/);
    assert.match(page, /canWithdraw=/);
    assert.doesNotMatch(page, /onTransactions=/);
    assert.match(page, /id="mm-wallet-transactions" ref=\{walletTransactionsRef\}/);
  }
  assert.match(cards, /mm-wallet-action-grid/);
  assert.match(cards, /Add Money/);
  assert.match(cards, /Send/);
  assert.match(cards, /Withdraw/);
  assert.doesNotMatch(cards, /Transactions|onTransactions|History/);
  assert.match(cards, /aria-expanded=\{actionsExpanded\}/);
  const walletStyles = css.slice(css.lastIndexOf('/* MatMove Set 2 —'));
  assert.match(walletStyles, /grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /grid-template-columns: repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /prefers-reduced-motion: reduce/);
});

test('Payout phone entry uses visible black text and customer surfaces use responsive glass interactions', async () => {
  const payout = await readFile(new URL('../src/components/PayoutPanel.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(payout, /text-black caret-black/);
  assert.match(css, /input\[type="tel"\][\s\S]*?color: #000/);
  assert.match(css, /mm-glass-tile/);
  assert.match(css, /mm-customer-dialog-in/);
});
 && route.dest === '/api/careers?action=upload'));
  assert.ok(rewrites.some(route => route.src === '/api/careers-apply/?
});


test('Activity date filtering is inclusive and handles one-sided ranges', () => {
  assert.equal(localDateKey('2026-11-26T12:00:00.000Z'), '2026-11-26');
  assert.equal(isWithinDateRange('2026-11-20T08:00:00.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-26T23:59:59.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-19T23:59:59.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', ''), true);
  assert.equal(isWithinDateRange('2026-11-19T00:00:00.000Z', '', '2026-11-20'), true);
  assert.equal(isWithinDateRange('not-a-date', '2026-11-20', ''), false);
  assert.equal(isWithinDateRange('not-a-date'), true);
});

test('Get Paid keeps the direct Monime checkout link and minimal receiving actions in-app', async () => {
  const source = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(source, /Get paid/);
  assert.match(source, /https:\/\/pay\.monime\.io/);
  assert.match(source, /Open link/);
  assert.match(source, /Copy link/);
  assert.match(source, /Share link/);
  assert.doesNotMatch(source, /MatMove-branded|personal MatMove payment page|Copy UVAN|Share payment link|receive_link_manage/);
});

test('account navigation renders the saved account identity photo instead of a permanent static icon', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/AccountProfile.tsx', import.meta.url), 'utf8');
  assert.match(app, /AccountIdentity = lazy/);
  assert.match(app, /<AccountIdentity[\s\S]*?userId=\{profile\.id\}/);
  assert.match(profile, /export function AccountIdentity/);
  assert.match(profile, /<Photo url=\{photoUrl\}/);
});

test('trip and transaction history both expose shared calendar date-range filtering', async () => {
  const [trips, transactions, filter] = await Promise.all([
    readFile(new URL('../src/components/TripHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HistoryDateFilter.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(trips, /HistoryDateFilter/);
  assert.match(trips, /isWithinDateRange\(t\.created_at/);
  assert.match(transactions, /HistoryDateFilter/);
  assert.match(transactions, /isWithinDateRange/);
  assert.match(filter, /type="date"/);
  assert.match(filter, /Last 7 Days/);
  assert.match(filter, /Last 30 Days/);
});

test('Monime transaction history loads the first page and preserves its continuation cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-first', '2026-10-01T10:00:00Z')],
          pagination: { next: 'cursor-2' },
        };
      },
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /limit=50/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-first']);
  assert.deepEqual(result.transactionCursors, { SLE: 'cursor-2', USD: null });
  assert.equal(result.hasMoreTransactions, true);
});

test('Monime transaction history continuation loads an older page using the verified account cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await loadMoreTransactionHistory(
    { db: {}, wallets: SLE_WALLET, user: { id: 'customer-1' } },
    { SLE: 'cursor-2', USD: null },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-second', '2026-10-02T10:00:00Z')],
          pagination: { next: null },
        };
      },
      enrich: async (_db, _userId, transactions) => transactions,
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /after=cursor-2/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-second']);
  assert.deepEqual(result.transactionCursors, { SLE: null, USD: null });
  assert.equal(result.hasMoreTransactions, false);
});

test('Monime transaction history reports older records through a cursor instead of silently stopping at a fixed page cap', async () => {
  let calls = 0;
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async () => {
        calls += 1;
        return { result: [], pagination: { next: 'cursor-' + calls } };
      },
    },
  );

  assert.equal(calls, 1);
  assert.equal(result.transactionCursors.SLE, 'cursor-1');
  assert.equal(result.hasMoreTransactions, true);
  assert.equal(result.warnings.length, 0);
});

test('date-filtered transactions show every matching record rather than the five-row recent preview', async () => {
  const source = await readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8');
  assert.match(source, /const dateFilterActive = Boolean\(dateFrom \|\| dateTo\)/);
  assert.match(source, /recent && !dateFilterActive \? dateRows\.slice\(0, 5\) : dateRows/);
});

test('Get Paid remains available while wallet IDs are private in their matching Wallet Details sheet', async () => {
 const pages = await Promise.all([
  readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
 ]);
 const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
 const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
 const portal = await readFile(new URL('../src/components/PortalHome.tsx', import.meta.url), 'utf8');
 for (const page of pages) {
  assert.match(page, /WalletCardsView/);
  assert.match(page, /onGetPaid=\{\(\) => setIsGetPaidOpen\(true\)\}/);
  assert.ok(page.includes('setIsGetPaidOpen(true)'));
  assert.ok(page.includes('<ReceiveMoneyPanel sleWallet={sleWallet}'));
  assert.doesNotMatch(page, /onTransactions=/);
 }
 assert.match(cards, /function verifiedAccountId/);
 assert.match(cards, /setDetailsCurrency\(currency\)/);
 assert.match(cards, /id="mm-wallet-details-dialog"/);
 assert.match(cards, /Copy account ID/);
 assert.match(cards, /role="dialog"/);
 assert.doesNotMatch(cards, /SLE and USD account IDs|\{currency\} account ID/);
 assert.match(panel, /Your account IDs are kept off the wallet overview/);
 assert.match(panel, /open Wallet Details on the matching card/);
 assert.doesNotMatch(panel, /monime_account_id|usdWallet|Copy account ID/);
 assert.match(panel, /Copy link/);
 assert.match(panel, /Share link/);
 assert.match(portal, /<ReceiveMoneyPanel sleWallet=\{sleWallet\} onClose=/);
});

test('SLE/USD account ID and Get Paid copy actions show accessible success feedback', async () => {
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(cards, /copyWalletId/);
  assert.match(cards, /setCopiedCurrency\(currency\)/);
  assert.match(cards, /role="status"/);
  assert.match(cards, /Copied/);
  assert.match(panel, /copiedLabel &&/);
  assert.match(panel, /copied successfully/);
  assert.match(panel, /role="status"/);
});

test('Rider, Driver and Merchant share the responsive expandable wallet action grid', async () => {
  const pages = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for (const page of pages) {
    assert.match(page, /WalletCardsView/);
    assert.match(page, /canAddMoney=/);
    assert.match(page, /canSendMoney=/);
    assert.match(page, /canWithdraw=/);
    assert.doesNotMatch(page, /onTransactions=/);
    assert.match(page, /id="mm-wallet-transactions" ref=\{walletTransactionsRef\}/);
  }
  assert.match(cards, /mm-wallet-action-grid/);
  assert.match(cards, /Add Money/);
  assert.match(cards, /Send/);
  assert.match(cards, /Withdraw/);
  assert.doesNotMatch(cards, /Transactions|onTransactions|History/);
  assert.match(cards, /aria-expanded=\{actionsExpanded\}/);
  const walletStyles = css.slice(css.lastIndexOf('/* MatMove Set 2 —'));
  assert.match(walletStyles, /grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /grid-template-columns: repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /prefers-reduced-motion: reduce/);
});

test('Payout phone entry uses visible black text and customer surfaces use responsive glass interactions', async () => {
  const payout = await readFile(new URL('../src/components/PayoutPanel.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(payout, /text-black caret-black/);
  assert.match(css, /input\[type="tel"\][\s\S]*?color: #000/);
  assert.match(css, /mm-glass-tile/);
  assert.match(css, /mm-customer-dialog-in/);
});
 && route.dest === '/api/careers?action=apply'));
  assert.ok(rewrites.some(route => route.src === '/api/create-usd-wallet/?
});


test('Activity date filtering is inclusive and handles one-sided ranges', () => {
  assert.equal(localDateKey('2026-11-26T12:00:00.000Z'), '2026-11-26');
  assert.equal(isWithinDateRange('2026-11-20T08:00:00.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-26T23:59:59.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-19T23:59:59.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', ''), true);
  assert.equal(isWithinDateRange('2026-11-19T00:00:00.000Z', '', '2026-11-20'), true);
  assert.equal(isWithinDateRange('not-a-date', '2026-11-20', ''), false);
  assert.equal(isWithinDateRange('not-a-date'), true);
});

test('Get Paid keeps the direct Monime checkout link and minimal receiving actions in-app', async () => {
  const source = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(source, /Get paid/);
  assert.match(source, /https:\/\/pay\.monime\.io/);
  assert.match(source, /Open link/);
  assert.match(source, /Copy link/);
  assert.match(source, /Share link/);
  assert.doesNotMatch(source, /MatMove-branded|personal MatMove payment page|Copy UVAN|Share payment link|receive_link_manage/);
});

test('account navigation renders the saved account identity photo instead of a permanent static icon', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/AccountProfile.tsx', import.meta.url), 'utf8');
  assert.match(app, /AccountIdentity = lazy/);
  assert.match(app, /<AccountIdentity[\s\S]*?userId=\{profile\.id\}/);
  assert.match(profile, /export function AccountIdentity/);
  assert.match(profile, /<Photo url=\{photoUrl\}/);
});

test('trip and transaction history both expose shared calendar date-range filtering', async () => {
  const [trips, transactions, filter] = await Promise.all([
    readFile(new URL('../src/components/TripHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HistoryDateFilter.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(trips, /HistoryDateFilter/);
  assert.match(trips, /isWithinDateRange\(t\.created_at/);
  assert.match(transactions, /HistoryDateFilter/);
  assert.match(transactions, /isWithinDateRange/);
  assert.match(filter, /type="date"/);
  assert.match(filter, /Last 7 Days/);
  assert.match(filter, /Last 30 Days/);
});

test('Monime transaction history loads the first page and preserves its continuation cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-first', '2026-10-01T10:00:00Z')],
          pagination: { next: 'cursor-2' },
        };
      },
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /limit=50/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-first']);
  assert.deepEqual(result.transactionCursors, { SLE: 'cursor-2', USD: null });
  assert.equal(result.hasMoreTransactions, true);
});

test('Monime transaction history continuation loads an older page using the verified account cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await loadMoreTransactionHistory(
    { db: {}, wallets: SLE_WALLET, user: { id: 'customer-1' } },
    { SLE: 'cursor-2', USD: null },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-second', '2026-10-02T10:00:00Z')],
          pagination: { next: null },
        };
      },
      enrich: async (_db, _userId, transactions) => transactions,
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /after=cursor-2/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-second']);
  assert.deepEqual(result.transactionCursors, { SLE: null, USD: null });
  assert.equal(result.hasMoreTransactions, false);
});

test('Monime transaction history reports older records through a cursor instead of silently stopping at a fixed page cap', async () => {
  let calls = 0;
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async () => {
        calls += 1;
        return { result: [], pagination: { next: 'cursor-' + calls } };
      },
    },
  );

  assert.equal(calls, 1);
  assert.equal(result.transactionCursors.SLE, 'cursor-1');
  assert.equal(result.hasMoreTransactions, true);
  assert.equal(result.warnings.length, 0);
});

test('date-filtered transactions show every matching record rather than the five-row recent preview', async () => {
  const source = await readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8');
  assert.match(source, /const dateFilterActive = Boolean\(dateFrom \|\| dateTo\)/);
  assert.match(source, /recent && !dateFilterActive \? dateRows\.slice\(0, 5\) : dateRows/);
});

test('Get Paid remains available while wallet IDs are private in their matching Wallet Details sheet', async () => {
 const pages = await Promise.all([
  readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
 ]);
 const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
 const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
 const portal = await readFile(new URL('../src/components/PortalHome.tsx', import.meta.url), 'utf8');
 for (const page of pages) {
  assert.match(page, /WalletCardsView/);
  assert.match(page, /onGetPaid=\{\(\) => setIsGetPaidOpen\(true\)\}/);
  assert.ok(page.includes('setIsGetPaidOpen(true)'));
  assert.ok(page.includes('<ReceiveMoneyPanel sleWallet={sleWallet}'));
  assert.doesNotMatch(page, /onTransactions=/);
 }
 assert.match(cards, /function verifiedAccountId/);
 assert.match(cards, /setDetailsCurrency\(currency\)/);
 assert.match(cards, /id="mm-wallet-details-dialog"/);
 assert.match(cards, /Copy account ID/);
 assert.match(cards, /role="dialog"/);
 assert.doesNotMatch(cards, /SLE and USD account IDs|\{currency\} account ID/);
 assert.match(panel, /Your account IDs are kept off the wallet overview/);
 assert.match(panel, /open Wallet Details on the matching card/);
 assert.doesNotMatch(panel, /monime_account_id|usdWallet|Copy account ID/);
 assert.match(panel, /Copy link/);
 assert.match(panel, /Share link/);
 assert.match(portal, /<ReceiveMoneyPanel sleWallet=\{sleWallet\} onClose=/);
});

test('SLE/USD account ID and Get Paid copy actions show accessible success feedback', async () => {
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(cards, /copyWalletId/);
  assert.match(cards, /setCopiedCurrency\(currency\)/);
  assert.match(cards, /role="status"/);
  assert.match(cards, /Copied/);
  assert.match(panel, /copiedLabel &&/);
  assert.match(panel, /copied successfully/);
  assert.match(panel, /role="status"/);
});

test('Rider, Driver and Merchant share the responsive expandable wallet action grid', async () => {
  const pages = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for (const page of pages) {
    assert.match(page, /WalletCardsView/);
    assert.match(page, /canAddMoney=/);
    assert.match(page, /canSendMoney=/);
    assert.match(page, /canWithdraw=/);
    assert.doesNotMatch(page, /onTransactions=/);
    assert.match(page, /id="mm-wallet-transactions" ref=\{walletTransactionsRef\}/);
  }
  assert.match(cards, /mm-wallet-action-grid/);
  assert.match(cards, /Add Money/);
  assert.match(cards, /Send/);
  assert.match(cards, /Withdraw/);
  assert.doesNotMatch(cards, /Transactions|onTransactions|History/);
  assert.match(cards, /aria-expanded=\{actionsExpanded\}/);
  const walletStyles = css.slice(css.lastIndexOf('/* MatMove Set 2 —'));
  assert.match(walletStyles, /grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /grid-template-columns: repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /prefers-reduced-motion: reduce/);
});

test('Payout phone entry uses visible black text and customer surfaces use responsive glass interactions', async () => {
  const payout = await readFile(new URL('../src/components/PayoutPanel.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(payout, /text-black caret-black/);
  assert.match(css, /input\[type="tel"\][\s\S]*?color: #000/);
  assert.match(css, /mm-glass-tile/);
  assert.match(css, /mm-customer-dialog-in/);
});
 && route.dest === '/api/create-monime-wallet?currency=USD'));
  assert.match(await readFile(new URL('../api/careers.js', import.meta.url), 'utf8'), /createCareerUploadHandler/);

});


test('Activity date filtering is inclusive and handles one-sided ranges', () => {
  assert.equal(localDateKey('2026-11-26T12:00:00.000Z'), '2026-11-26');
  assert.equal(isWithinDateRange('2026-11-20T08:00:00.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-26T23:59:59.000Z', '2026-11-20', '2026-11-26'), true);
  assert.equal(isWithinDateRange('2026-11-19T23:59:59.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', '2026-11-26'), false);
  assert.equal(isWithinDateRange('2026-11-27T00:00:00.000Z', '2026-11-20', ''), true);
  assert.equal(isWithinDateRange('2026-11-19T00:00:00.000Z', '', '2026-11-20'), true);
  assert.equal(isWithinDateRange('not-a-date', '2026-11-20', ''), false);
  assert.equal(isWithinDateRange('not-a-date'), true);
});

test('Get Paid keeps the direct Monime checkout link and minimal receiving actions in-app', async () => {
  const source = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(source, /Get paid/);
  assert.match(source, /https:\/\/pay\.monime\.io/);
  assert.match(source, /Open link/);
  assert.match(source, /Copy link/);
  assert.match(source, /Share link/);
  assert.doesNotMatch(source, /MatMove-branded|personal MatMove payment page|Copy UVAN|Share payment link|receive_link_manage/);
});

test('account navigation renders the saved account identity photo instead of a permanent static icon', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/AccountProfile.tsx', import.meta.url), 'utf8');
  assert.match(app, /AccountIdentity = lazy/);
  assert.match(app, /<AccountIdentity[\s\S]*?userId=\{profile\.id\}/);
  assert.match(profile, /export function AccountIdentity/);
  assert.match(profile, /<Photo url=\{photoUrl\}/);
});

test('trip and transaction history both expose shared calendar date-range filtering', async () => {
  const [trips, transactions, filter] = await Promise.all([
    readFile(new URL('../src/components/TripHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HistoryDateFilter.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(trips, /HistoryDateFilter/);
  assert.match(trips, /isWithinDateRange\(t\.created_at/);
  assert.match(transactions, /HistoryDateFilter/);
  assert.match(transactions, /isWithinDateRange/);
  assert.match(filter, /type="date"/);
  assert.match(filter, /Last 7 Days/);
  assert.match(filter, /Last 30 Days/);
});

test('Monime transaction history loads the first page and preserves its continuation cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-first', '2026-10-01T10:00:00Z')],
          pagination: { next: 'cursor-2' },
        };
      },
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /limit=50/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-first']);
  assert.deepEqual(result.transactionCursors, { SLE: 'cursor-2', USD: null });
  assert.equal(result.hasMoreTransactions, true);
});

test('Monime transaction history continuation loads an older page using the verified account cursor', async () => {
  const calls = [];
  const tx = (id, createdAt) => ({
    id,
    amount: { currency: 'SLE', value: 1000 },
    createTime: createdAt,
  });
  const result = await loadMoreTransactionHistory(
    { db: {}, wallets: SLE_WALLET, user: { id: 'customer-1' } },
    { SLE: 'cursor-2', USD: null },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async (path, options) => {
        calls.push({ path, options });
        return {
          result: [tx('trn-second', '2026-10-02T10:00:00Z')],
          pagination: { next: null },
        };
      },
      enrich: async (_db, _userId, transactions) => transactions,
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.includePagination, true);
  assert.match(calls[0].path, /after=cursor-2/);
  assert.deepEqual(result.transactions.map(tx => tx.id), ['trn-second']);
  assert.deepEqual(result.transactionCursors, { SLE: null, USD: null });
  assert.equal(result.hasMoreTransactions, false);
});

test('Monime transaction history reports older records through a cursor instead of silently stopping at a fixed page cap', async () => {
  let calls = 0;
  const result = await liveWallet(
    { wallets: SLE_WALLET, user: { id: 'customer-1' } },
    {
      verify: async () => account('SLE', '027027550'),
      provider: async () => {
        calls += 1;
        return { result: [], pagination: { next: 'cursor-' + calls } };
      },
    },
  );

  assert.equal(calls, 1);
  assert.equal(result.transactionCursors.SLE, 'cursor-1');
  assert.equal(result.hasMoreTransactions, true);
  assert.equal(result.warnings.length, 0);
});

test('date-filtered transactions show every matching record rather than the five-row recent preview', async () => {
  const source = await readFile(new URL('../src/components/TransactionHistory.tsx', import.meta.url), 'utf8');
  assert.match(source, /const dateFilterActive = Boolean\(dateFrom \|\| dateTo\)/);
  assert.match(source, /recent && !dateFilterActive \? dateRows\.slice\(0, 5\) : dateRows/);
});

test('Get Paid remains available while wallet IDs are private in their matching Wallet Details sheet', async () => {
 const pages = await Promise.all([
  readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
 ]);
 const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
 const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
 const portal = await readFile(new URL('../src/components/PortalHome.tsx', import.meta.url), 'utf8');
 for (const page of pages) {
  assert.match(page, /WalletCardsView/);
  assert.match(page, /onGetPaid=\{\(\) => setIsGetPaidOpen\(true\)\}/);
  assert.ok(page.includes('setIsGetPaidOpen(true)'));
  assert.ok(page.includes('<ReceiveMoneyPanel sleWallet={sleWallet}'));
  assert.doesNotMatch(page, /onTransactions=/);
 }
 assert.match(cards, /function verifiedAccountId/);
 assert.match(cards, /setDetailsCurrency\(currency\)/);
 assert.match(cards, /id="mm-wallet-details-dialog"/);
 assert.match(cards, /Copy account ID/);
 assert.match(cards, /role="dialog"/);
 assert.doesNotMatch(cards, /SLE and USD account IDs|\{currency\} account ID/);
 assert.match(panel, /Your account IDs are kept off the wallet overview/);
 assert.match(panel, /open Wallet Details on the matching card/);
 assert.doesNotMatch(panel, /monime_account_id|usdWallet|Copy account ID/);
 assert.match(panel, /Copy link/);
 assert.match(panel, /Share link/);
 assert.match(portal, /<ReceiveMoneyPanel sleWallet=\{sleWallet\} onClose=/);
});

test('SLE/USD account ID and Get Paid copy actions show accessible success feedback', async () => {
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../src/components/ReceiveMoneyPanel.tsx', import.meta.url), 'utf8');
  assert.match(cards, /copyWalletId/);
  assert.match(cards, /setCopiedCurrency\(currency\)/);
  assert.match(cards, /role="status"/);
  assert.match(cards, /Copied/);
  assert.match(panel, /copiedLabel &&/);
  assert.match(panel, /copied successfully/);
  assert.match(panel, /role="status"/);
});

test('Rider, Driver and Merchant share the responsive expandable wallet action grid', async () => {
  const pages = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  const cards = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for (const page of pages) {
    assert.match(page, /WalletCardsView/);
    assert.match(page, /canAddMoney=/);
    assert.match(page, /canSendMoney=/);
    assert.match(page, /canWithdraw=/);
    assert.doesNotMatch(page, /onTransactions=/);
    assert.match(page, /id="mm-wallet-transactions" ref=\{walletTransactionsRef\}/);
  }
  assert.match(cards, /mm-wallet-action-grid/);
  assert.match(cards, /Add Money/);
  assert.match(cards, /Send/);
  assert.match(cards, /Withdraw/);
  assert.doesNotMatch(cards, /Transactions|onTransactions|History/);
  assert.match(cards, /aria-expanded=\{actionsExpanded\}/);
  const walletStyles = css.slice(css.lastIndexOf('/* MatMove Set 2 —'));
  assert.match(walletStyles, /grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /grid-template-columns: repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(walletStyles, /prefers-reduced-motion: reduce/);
});

test('Payout phone entry uses visible black text and customer surfaces use responsive glass interactions', async () => {
  const payout = await readFile(new URL('../src/components/PayoutPanel.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(payout, /text-black caret-black/);
  assert.match(css, /input\[type="tel"\][\s\S]*?color: #000/);
  assert.match(css, /mm-glass-tile/);
  assert.match(css, /mm-customer-dialog-in/);
});
