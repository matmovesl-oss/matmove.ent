import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';

const OUTBOX = 'matmove_transaction_email_outbox';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const MAX_ATTEMPTS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_COPY = Object.freeze({
  wallet_topup: { title: 'Wallet load successful', action: 'Your MatMove wallet has been successfully loaded.' },
  wallet_transfer_sent: { title: 'Transfer sent successfully', action: 'Your MatMove wallet transfer was completed successfully.' },
  wallet_transfer_received: { title: 'You received a MatMove transfer', action: 'A transfer has been successfully credited to your MatMove wallet.' },
  received_payment: { title: 'Payment received successfully', action: 'A payment has been successfully received into your MatMove wallet.' },
  merchant_payment_sent: { title: 'Payment completed successfully', action: 'Your MatMove merchant payment has been completed successfully.' },
  merchant_payment_received: { title: 'Merchant payment received', action: 'A customer payment has been successfully processed for your MatMove business.' },
  wallet_withdrawal: { title: 'Withdrawal completed successfully', action: 'Your MatMove wallet withdrawal has been completed successfully.' },
  purchase: { title: 'Purchase completed successfully', action: 'Your MatMove purchase payment has been confirmed and fulfilled.' },
  ride_payment_sent: { title: 'Ride payment completed', action: 'Your digital ride payment has been successfully settled.' },
  ride_payment_received: { title: 'Ride earnings received', action: 'Your earnings from a MatMove digital ride have been successfully released.' },
});

function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Transaction email worker configuration is incomplete.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function formatAmount(amountMinor, currency) {
  const amount = Number(amountMinor);
  if (!Number.isSafeInteger(amount) || amount <= 0 || !['SLE', 'USD'].includes(currency)) {
    throw new Error('invalid_transaction_amount');
  }
  return `${currency} ${(amount / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function safeReference(value) {
  const reference = String(value || '').replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 80);
  return reference || 'Available in your MatMove transaction history';
}

export function buildTransactionEmail(row, user, now = new Date()) {
  const copy = EVENT_COPY[row?.event_type];
  if (!copy || !user?.email || !UUID.test(String(row?.recipient_user_id || ''))) {
    throw new Error('invalid_transaction_email_recipient_or_event');
  }

  const amount = formatAmount(row.amount_minor, row.currency);
  const reference = safeReference(row.reference);
  const timestamp = new Date(row.created_at || now.toISOString());
  const dateText = Number.isNaN(timestamp.getTime())
    ? now.toLocaleString('en-GB', { timeZone: 'Africa/Freetown' })
    : timestamp.toLocaleString('en-GB', { timeZone: 'Africa/Freetown' });

  const text = [
    `Hello${user.user_metadata?.first_name ? ` ${String(user.user_metadata.first_name).slice(0, 60)}` : ''},`,
    '',
    copy.action,
    '',
    `Amount: ${amount}`,
    'Status: Successful',
    `Reference: ${reference}`,
    `Date: ${dateText} (Freetown time)`,
    '',
    'This email is a confirmation of a transaction that MatMove has verified in its payment records.',
    'Pending, failed or unverified transactions do not generate success receipts.',
    '',
    'If you do not recognise this transaction, contact MatMove Support through the app.',
    '',
    'MatMove',
    'Movement Made Easy.',
    'https://matmove.space'
  ].join('\n');

  return {
    from: process.env.TRANSACTION_FROM_EMAIL || process.env.CAREERS_FROM_EMAIL || process.env.RESEND_FROM_EMAIL,
    to: [user.email],
    subject: `MatMove: ${copy.title}`,
    text
  };
}

async function updateOutbox(db, row, values) {
  const { error } = await db.from(OUTBOX)
    .update({ ...values, locked_at: null, updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('status', 'processing');
  if (error) throw new Error('Could not update MatMove transaction email outbox state.');
}

function retryDelayMinutes(attempts) {
  return [1, 2, 4, 8, 15, 30, 60, 60, 120][Math.min(Math.max(0, attempts - 1), 8)];
}

async function markRetryOrFailure(db, row, errorCode, { retryable = true, now = new Date() } = {}) {
  const exhausted = Number(row.attempts || 0) >= MAX_ATTEMPTS;
  if (!retryable || exhausted) {
    await updateOutbox(db, row, { status: 'failed', last_error_code: String(errorCode).slice(0, 80) });
    return 'failed';
  }

  const nextAttempt = new Date(now.getTime() + retryDelayMinutes(Number(row.attempts || 1)) * 60_000);
  await updateOutbox(db, row, {
    status: 'pending',
    next_attempt_at: nextAttempt.toISOString(),
    last_error_code: String(errorCode).slice(0, 80)
  });
  return 'retrying';
}

export async function processTransactionEmailOutbox({
  db = serviceClient(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  limit = 10,
  now = () => new Date()
} = {}) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const from = String(env.TRANSACTION_FROM_EMAIL || env.CAREERS_FROM_EMAIL || env.RESEND_FROM_EMAIL || '').trim();
  if (!apiKey || !from || typeof fetchImpl !== 'function') {
    throw new Error('Resend transaction email configuration is incomplete.');
  }

  const { data: claimed, error: claimError } = await db.rpc('matmove_transaction_email_claim', {
    p_limit: Math.max(1, Math.min(50, Number(limit) || 10))
  });
  if (claimError || !Array.isArray(claimed)) {
    throw new Error('Could not claim MatMove transaction email outbox records.');
  }

  const counts = { checked: claimed.length, sent: 0, skipped: 0, retrying: 0, failed: 0 };
  for (const row of claimed) {
    try {
      const userId = String(row.recipient_user_id || '');
      if (!UUID.test(userId)) {
        await updateOutbox(db, row, { status: 'skipped', last_error_code: 'invalid_recipient' });
        counts.skipped++;
        continue;
      }

      const authResult = await db.auth.admin.getUserById(userId);
      if (authResult.error) {
        const state = await markRetryOrFailure(db, row, 'auth_lookup_unavailable', { now: now() });
        counts[state]++;
        continue;
      }

      const recipient = authResult.data?.user;
      const confirmed = Boolean(recipient?.email_confirmed_at || recipient?.confirmed_at);
      if (!recipient?.email || !confirmed) {
        await updateOutbox(db, row, {
          status: 'skipped',
          last_error_code: recipient?.email ? 'email_not_verified' : 'email_unavailable'
        });
        counts.skipped++;
        continue;
      }

      let message;
      try {
        message = buildTransactionEmail(row, recipient, now());
      } catch {
        await updateOutbox(db, row, { status: 'failed', last_error_code: 'invalid_email_event' });
        counts.failed++;
        continue;
      }

      const response = await fetchImpl(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `matmove-transaction-${row.event_key}`
        },
        body: JSON.stringify({ ...message, from }),
        signal: AbortSignal.timeout(8000)
      });

      const result = response.ok ? await response.json().catch(() => null) : null;
      if (response.ok && typeof result?.id === 'string' && result.id.length > 0) {
        await updateOutbox(db, row, {
          status: 'sent',
          resend_email_id: result.id.slice(0, 160),
          sent_at: now().toISOString(),
          last_error_code: null
        });
        counts.sent++;
        continue;
      }

      const retryable = !response.ok
        ? response.status === 408 || response.status === 429 || response.status >= 500
        : true;
      const state = await markRetryOrFailure(
        db,
        row,
        response.ok ? 'resend_missing_message_id' : `resend_http_${response.status}`,
        { retryable, now: now() }
      );
      counts[state]++;
    } catch (error) {
      // Do not write provider response bodies or personal details to the outbox.
      try {
        const state = await markRetryOrFailure(db, row, 'resend_network_or_storage_error', { now: now() });
        counts[state]++;
      } catch {
        counts.retrying++;
        console.error('MatMove transaction email state update failed', { outboxId: row.id });
      }
    }
  }

  if (counts.checked > 0) {
    console.info('MatMove transaction email batch completed', counts);
  }
  return counts;
}

export async function reconcileTransactionEmailOutbox(
  req,
  res,
  { processBatch = processTransactionEmailOutbox } = {}
) {
  res.setHeader?.('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (typeof secret !== 'string' || secret.length < 32 || secret.length > 256) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const actual = Buffer.from(String(req.headers?.authorization || ''), 'utf8');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }
  try {
    const counts = await processBatch({ limit: 5 });
    const unavailable = counts.failed > 0 || counts.retrying > 0;
    return res.status(unavailable ? 503 : 200).json({ success: !unavailable, transactionEmails: counts });
  } catch {
    console.error('MatMove transaction email reconciliation failed', { failure: 'worker_unavailable' });
    return res.status(503).json({ error: 'Transaction email worker unavailable.' });
  }
}
