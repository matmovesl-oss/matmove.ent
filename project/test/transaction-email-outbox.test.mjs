import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildTransactionEmail,
  processTransactionEmailOutbox
} from '../server/transaction-email.js';
import { classifyMonimeTransfer } from '../server/monime-webhook-worker.js';

const senderId = '00000000-0000-4000-8000-000000000010';
const recipientId = '00000000-0000-4000-8000-000000000011';
const outboxRow = (overrides = {}) => ({
  id: '00000000-0000-4000-8000-000000000020',
  event_key: 'wallet-transfer-sent:00000000-0000-4000-8000-000000000030',
  event_type: 'wallet_transfer_sent',
  recipient_user_id: senderId,
  amount_minor: 12550,
  currency: 'SLE',
  reference: 'MM-1234567890ABCDEF',
  status: 'processing',
  attempts: 1,
  created_at: '2026-12-22T09:00:00.000Z',
  ...overrides
});

function fakeDatabase(rows, users) {
  const updates = [];
  return {
    updates,
    rpc: async (name, args) => {
      assert.equal(name, 'matmove_transaction_email_claim');
      assert.equal(args.p_limit, 10);
      return { data: rows, error: null };
    },
    auth: {
      admin: {
        getUserById: async id => ({
          data: { user: users[id] || null },
          error: null
        })
      }
    },
    from(table) {
      assert.equal(table, 'matmove_transaction_email_outbox');
      const query = {
        values: null,
        id: null,
        update(values) { this.values = values; return this; },
        eq(key, value) {
          if (key === 'id') this.id = value;
          return this;
        },
        then(resolve, reject) {
          updates.push({ id: this.id, values: this.values });
          return Promise.resolve({ error: null }).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

test('transaction receipt email is created from a confirmed successful event and uses a safe MatMove receipt body', () => {
  const row = outboxRow();
  const message = buildTransactionEmail(row, {
    id: senderId,
    email: 'customer@example.com',
    email_confirmed_at: '2026-12-22T08:00:00.000Z',
    user_metadata: { first_name: 'Ada' }
  }, new Date('2026-12-22T09:30:00.000Z'));

  assert.equal(message.to[0], 'customer@example.com');
  assert.match(message.subject, /transfer sent successfully/i);
  assert.match(message.text, /Status: Successful/);
  assert.match(message.text, /Amount: SLE 125\.50/);
  assert.match(message.text, /Reference: MM-1234567890ABCDEF/);
  assert.match(message.text, /Freetown time/);
  assert.doesNotMatch(message.text, /financial account|Monime account/i);
});

test('outbox sends only to confirmed email addresses and records Resend delivery IDs', async () => {
  const row = outboxRow();
  const skippedRow = outboxRow({
    id: '00000000-0000-4000-8000-000000000021',
    event_key: 'wallet-topup:00000000-0000-4000-8000-000000000031',
    event_type: 'wallet_topup',
    recipient_user_id: recipientId
  });
  const db = fakeDatabase([row, skippedRow], {
    [senderId]: {
      id: senderId,
      email: 'customer@example.com',
      email_confirmed_at: '2026-12-22T08:00:00.000Z'
    },
    [recipientId]: {
      id: recipientId,
      email: 'unverified@example.com',
      email_confirmed_at: null
    }
  });
  const requests = [];
  const counts = await processTransactionEmailOutbox({
    db,
    env: {
      RESEND_API_KEY: 're_test_only',
      TRANSACTION_FROM_EMAIL: 'MatMove <careers@mail.matmove.space>'
    },
    now: () => new Date('2026-12-22T09:30:00.000Z'),
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 're_123456' })
      };
    }
  });

  assert.deepEqual(counts, { checked: 2, sent: 1, skipped: 1, retrying: 0, failed: 0 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  assert.equal(requests[0].options.headers['Idempotency-Key'], `matmove-transaction-${row.event_key}`);
  const payload = JSON.parse(requests[0].options.body);
  assert.equal(payload.from, 'MatMove <careers@mail.matmove.space>');
  assert.deepEqual(payload.to, ['customer@example.com']);
  assert.match(payload.subject, /MatMove:/);
  assert.equal(db.updates.find(x => x.id === row.id)?.values.status, 'sent');
  assert.equal(db.updates.find(x => x.id === row.id)?.values.resend_email_id, 're_123456');
  assert.equal(db.updates.find(x => x.id === skippedRow.id)?.values.status, 'skipped');
  assert.equal(db.updates.find(x => x.id === skippedRow.id)?.values.last_error_code, 'email_not_verified');
});

test('temporary Resend failure is retained for retry instead of changing transaction status', async () => {
  const row = outboxRow();
  const db = fakeDatabase([row], {
    [senderId]: {
      id: senderId,
      email: 'customer@example.com',
      email_confirmed_at: '2026-12-22T08:00:00.000Z'
    }
  });
  const counts = await processTransactionEmailOutbox({
    db,
    env: { RESEND_API_KEY: 're_test_only', TRANSACTION_FROM_EMAIL: 'MatMove <careers@mail.matmove.space>' },
    now: () => new Date('2026-12-22T09:30:00.000Z'),
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) })
  });

  assert.deepEqual(counts, { checked: 1, sent: 0, skipped: 0, retrying: 1, failed: 0 });
  const update = db.updates.find(x => x.id === row.id)?.values;
  assert.equal(update.status, 'pending');
  assert.equal(update.last_error_code, 'resend_http_503');
  assert.ok(Date.parse(update.next_attempt_at) > Date.parse('2026-12-22T09:30:00.000Z'));
});

test('failed and pending financial results cannot enter the email outbox from database completion triggers', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261222110000_matmove_verified_transaction_email_outbox_v1.sql', import.meta.url), 'utf8');
  assert.match(migration, /new\.status = 'completed'[\s\S]{0,220}new\.transaction_type = 'wallet_topup'/);
  assert.match(migration, /new\.state = 'completed'[\s\S]{0,180}/);
  assert.match(migration, /old\.state is distinct from 'completed'/);
  assert.match(migration, /new\.status = 'completed'[\s\S]{0,180}/);
  assert.match(migration, /on conflict \(event_key\) do nothing/);
  assert.match(migration, /alter table public\.matmove_transaction_email_outbox enable row level security/);
  assert.match(migration, /revoke all on public\.matmove_transaction_email_outbox from public, anon, authenticated/);
  assert.match(migration, /matmove-transaction-email-worker-v1/);
});

test('peer transfer is durably recorded before Monime and reconciled by its exact metadata ID', async () => {
  const route = await readFile(new URL('../api/create-monime-transfer.js', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../server/monime-webhook-worker.js', import.meta.url), 'utf8');
  const apiRecord = route.indexOf("from('matmove_wallet_transfers')");
  const providerCall = route.indexOf("monime('internal-transfers'");
  assert.ok(apiRecord >= 0 && apiRecord < providerCall);
  assert.match(route, /matmoveWalletTransferId: localTransfer\.id/);
  assert.match(route, /receiptMatches/);
  assert.match(route, /status: 'completed'[\s\S]{0,250}completed_at/);
  assert.match(worker, /\['walletTransfer', metadata\.matmoveWalletTransferId\]/);
  assert.match(worker, /target\.kind === 'walletTransfer'/);
  assert.match(worker, /matmove_wallet_transfers/);
  assert.match(worker, /saved\.provider_transfer_id && saved\.provider_transfer_id !== transfer\.id/);
  assert.match(worker, /provider_transfer_id: transfer\.id/);

  const transfer = {
    id: 'itr_123',
    status: 'completed',
    metadata: { matmoveWalletTransferId: senderId },
    amount: { currency: 'SLE', value: 1000 },
    sourceFinancialAccount: { id: 'fac-source' },
    destinationFinancialAccount: { id: 'fac-destination' }
  };
  const event = { object_type: 'internal_transfer', event_type: 'internal_transfer.completed' };
  assert.deepEqual(classifyMonimeTransfer(event, transfer), {
    kind: 'walletTransfer', id: senderId, resource: 'internal-transfers'
  });
});
