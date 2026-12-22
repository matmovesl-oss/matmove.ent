import { createClient } from '@supabase/supabase-js';
import { assertMonimeEnvironment } from './wallet-security.js';
import { ManualReviewError, reconcileWalletTopupCheckoutSession } from './monime-checkout-wallet-topup.js';
import { reconcileRide } from './ride-payments.js';
import { reconcileCashRide } from './cash-ride-payments.js';
import { reconcileMerchantPayment } from './merchant-payments.js';
import { reconcileWithdrawal } from './payout-payments.js';
import { reconcileSpinRound } from './spin-payments.js';
import { reconcileArcadeRound } from './arcade-payments.js';
import { runReferralLeg } from './referral-payments.js';
import { reconcileLoadingBonanzaReward, reconcileLoadingBonanzaBatch } from './loading-bonanza-payments.js';
import { reconcileReceivePaymentEvent, processReceiveSmsOutbox } from './receive-money.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ATTEMPTS = 12;

function client() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase worker configuration missing.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function getProviderObject(id, resource = 'internal-transfers') {
  const token = process.env.MONIME_API_KEY;
  const space = process.env.MONIME_SPACE_ID;
  if (!token || !space) throw new Error('Monime worker configuration missing.');

  const response = await fetch(`https://api.monime.io/v1/${resource}/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Monime-Space-Id': space,
      'Monime-Version': 'caph.2025-08-23',
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.result) throw new Error(`Monime transfer lookup failed (HTTP ${response.status}).`);
  return body.result;
}

async function getTransfer(id) {
  return getProviderObject(id, 'internal-transfers');
}

export function classifyMonimeTransfer(event, transfer) {
  const metadata = transfer?.metadata || {};
  if (event?.object_type === 'internal_transfer' && ['internal_transfer.completed', 'internal_transfer.failed'].includes(event?.event_type)) {
    const candidates = [
      ['walletTransfer', metadata.matmoveWalletTransferId],
      ['purchase', metadata.matmovePurchasePaymentId],
      ['ride', metadata.bookingId],
      ['merchant', metadata.merchantPaymentId],
      ['withdrawal', metadata.matmoveWithdrawalId],
      ['spin', metadata.matmoveSpinRoundId],
      ['arcade', metadata.matmoveArcadeRoundId],
      ['referral', metadata.matmoveReferralRewardId],
      ['loadingBonanza', metadata.matmoveLoadingBonanzaRewardId],
      ['loadingBonanzaFunding', metadata.matmoveLoadingBonanzaFundingId]
    ].filter(([, id]) => typeof id === 'string' && UUID.test(id));
    return candidates.length === 1 ? { kind: candidates[0][0], id: candidates[0][1], resource: 'internal-transfers' } : null;
  }
  if (
    event?.object_type === 'payout' &&
    ['payout.completed', 'payout.failed'].includes(event?.event_type) &&
    typeof metadata.matmoveWithdrawalId === 'string' &&
    UUID.test(metadata.matmoveWithdrawalId)
  ) {
    return { kind: 'withdrawal', id: metadata.matmoveWithdrawalId, resource: 'payouts' };
  }
  return null;
}

export function resolveRideLedgerFamily(digitalLeg, cashLeg) {
  if (Boolean(digitalLeg) === Boolean(cashLeg)) return null;
  return digitalLeg ? 'digital' : 'cash';
}

async function readLinkedLeg(db, table, parentColumn, parentId, providerId, providerColumn = 'provider_id', statusColumn = 'status') {
  const { data, error } = await db.from(table).select(statusColumn)
    .eq(parentColumn, parentId).eq(providerColumn, providerId).maybeSingle();
  if (error) throw new Error('Could not verify the linked MatMove transfer leg.');
  return data ? { status: data[statusColumn] } : null;
}


async function reconcileLoadingBonanzaFunding(db, fundingId) {
  const { data: funding, error } = await db.from('matmove_loading_bonanza_fundings')
    .select('*').eq('id', fundingId).maybeSingle();
  if (error || !funding || !funding.provider_id || !funding.actor_id) {
    throw new Error('The linked referral treasury funding record is unavailable.');
  }
  const receipt = await getTransfer(funding.provider_id);
  const { data: saved, error: saveError } = await db.rpc('matmove_loading_bonanza_funding_record', {
    p_actor: funding.actor_id, p_request: funding.id, p_receipt: receipt
  });
  if (saveError || saved?.id !== funding.id || !['processing','completed','failed','review_required'].includes(saved.state)) {
    throw new ManualReviewError('The referral treasury funding receipt could not be confirmed.');
  }
  if (saved.state === 'completed') {
    await reconcileLoadingBonanzaBatch(db, { limit: 3 });
    return 'processed';
  }
  if (saved.state === 'failed') return 'processed';
  if (saved.state === 'review_required') throw new ManualReviewError('The referral treasury funding receipt needs manual review.');
  return 'pending';
}

async function reconcileWalletTransfer(db, transferId, transfer) {
  const { data: saved, error } = await db.from('matmove_wallet_transfers')
    .select('*').eq('id', transferId).maybeSingle();
  if (error) throw new Error('Could not read the MatMove wallet transfer record.');
  if (!saved) throw new ManualReviewError('The MatMove wallet transfer record was not found; manual review required.');

  // The API creates the local attempt before contacting Monime. If the API
  // loses its response, a signed webhook may safely attach the provider ID after
  // the metadata, amount, currency and both financial accounts all match.
  if (saved.provider_transfer_id && saved.provider_transfer_id !== transfer.id) {
    throw new ManualReviewError('Monime transfer ID does not match the MatMove wallet transfer record; manual review required.');
  }

  const matches =
    transfer.metadata?.matmoveWalletTransferId === saved.id &&
    transfer.metadata?.userId === saved.user_id &&
    transfer.metadata?.recipientUserId === saved.recipient_user_id &&
    transfer.amount?.currency === saved.currency &&
    transfer.amount?.value === Number(saved.amount_minor) &&
    transfer.sourceFinancialAccount?.id === saved.source_financial_account_id &&
    transfer.destinationFinancialAccount?.id === saved.destination_financial_account_id;
  if (!matches) {
    throw new ManualReviewError('Monime transfer details do not match the MatMove wallet transfer record; manual review required.');
  }

  const status = String(transfer.status || '').toLowerCase();
  const now = new Date().toISOString();
  if (status === 'pending' || status === 'processing') {
    if (saved.status === 'completed' || saved.status === 'failed') {
      throw new ManualReviewError('Monime pending status conflicts with a final MatMove wallet transfer; manual review required.');
    }
    const { error: updateError } = await db.from('matmove_wallet_transfers')
      .update({ status, provider_transfer_id: transfer.id, provider_status: status, updated_at: now })
      .eq('id', saved.id);
    if (updateError) throw new Error('Could not record the pending MatMove wallet transfer status.');
    return 'pending';
  }

  if (status === 'failed') {
    if (saved.status === 'completed') {
      throw new ManualReviewError('Monime reports a failed transfer for an already completed MatMove transfer; manual review required.');
    }
    const { error: updateError } = await db.from('matmove_wallet_transfers')
      .update({
        status: 'failed',
        provider_transfer_id: transfer.id,
        provider_status: 'failed',
        error_code: 'provider_failed',
        failed_at: saved.failed_at || now,
        updated_at: now
      })
      .eq('id', saved.id);
    if (updateError) throw new Error('Could not record the failed MatMove wallet transfer.');
    return 'processed';
  }

  if (status !== 'completed') {
    throw new ManualReviewError('Monime has not confirmed a final wallet transfer status; manual review required.');
  }
  if (saved.status === 'failed') {
    throw new ManualReviewError('Monime reports a completed transfer for an already failed MatMove transfer; manual review required.');
  }

  const { error: updateError } = await db.from('matmove_wallet_transfers')
    .update({
      status: 'completed',
      provider_transfer_id: transfer.id,
      provider_status: 'completed',
      error_code: null,
      completed_at: saved.completed_at || now,
      updated_at: now
    })
    .eq('id', saved.id);
  if (updateError) throw new Error('Could not confirm the completed MatMove wallet transfer.');
  return 'processed';
}

async function processLinkedTransfer(db, event, transfer) {
  const target = classifyMonimeTransfer(event, transfer);
  if (!target || transfer?.id !== event.object_id) {
    throw new ManualReviewError('Monime event does not identify one supported MatMove ledger operation; manual review required.');
  }

  if (target.kind === 'walletTransfer') return reconcileWalletTransfer(db, target.id, transfer);
  if (target.kind === 'purchase') return processPurchaseTransfer(db, event, transfer);

  if (target.kind === 'ride') {
    // Digital and cash rides share bookingId metadata. Resolve the provider
    // transfer ID against both ledgers and require exactly one match.
    const [digitalLeg, cashLeg] = await Promise.all([
      readLinkedLeg(db, 'ride_payment_transfers', 'booking_id', target.id, transfer.id),
      readLinkedLeg(db, 'matmove_cash_ride_legs', 'booking_id', target.id, transfer.id, 'provider_transfer_id')
    ]);
    if (!digitalLeg && !cashLeg) {
      throw new Error('Provider transfer is not linked yet; retry reconciliation after the ledger records its provider ID.');
    }
    if (digitalLeg && cashLeg) {
      throw new ManualReviewError('Provider transfer is linked to multiple Ride or Cash Ride ledger legs; manual review required.');
    }
    const family = resolveRideLedgerFamily(digitalLeg, cashLeg);
    const leg = family === 'cash' ? cashLeg : digitalLeg;
    if (leg.status === 'review_required') {
      throw new ManualReviewError('The linked MatMove ride leg is under review; manual review required.');
    }
    if (leg.status === 'failed') return 'processed';
    const reconcile = family === 'cash' ? reconcileCashRide : reconcileRide;
    await reconcile(db, target.id);
    const confirmed = family === 'cash'
      ? await readLinkedLeg(db, 'matmove_cash_ride_legs', 'booking_id', target.id, transfer.id, 'provider_transfer_id')
      : await readLinkedLeg(db, 'ride_payment_transfers', 'booking_id', target.id, transfer.id);
    if (confirmed?.status === 'completed' || confirmed?.status === 'failed') return 'processed';
    if (confirmed?.status === 'pending' || confirmed?.status === 'processing') return 'pending';
    throw new ManualReviewError('MatMove ride ledger did not reach a recognized transfer state; manual review required.');
  }

  const routes = {
    merchant: { table: 'matmove_merchant_payment_legs', parent: 'payment_id', reconcile: reconcileMerchantPayment },
    withdrawal: { table: 'matmove_withdrawal_legs', parent: 'withdrawal_id', reconcile: reconcileWithdrawal },
    spin: { table: 'matmove_spin_legs', parent: 'round_id', reconcile: reconcileSpinRound },
    arcade: { table: 'matmove_arcade_legs', parent: 'round_id', reconcile: reconcileArcadeRound },
    referral: { table: 'matmove_referral_rewards', parent: 'id', reconcile: runReferralLeg, statusColumn: 'state' },
    loadingBonanza: { table: 'matmove_loading_bonanza_rewards', parent: 'id', reconcile: reconcileLoadingBonanzaReward, statusColumn: 'state' },
    loadingBonanzaFunding: { table: 'matmove_loading_bonanza_fundings', parent: 'id', reconcile: reconcileLoadingBonanzaFunding, statusColumn: 'state' }
  };
  const route = routes[target.kind];
  const linked = await readLinkedLeg(db, route.table, route.parent, target.id, transfer.id, 'provider_id', route.statusColumn || 'status');
  if (!linked) {
    throw new Error('Provider transfer is not linked yet; retry reconciliation after the ledger records its provider ID.');
  }
  if (linked.status === 'review_required') {
    throw new ManualReviewError('The linked MatMove ledger leg is under review; manual review required.');
  }
  if (linked.status === 'failed') return 'processed';

  await route.reconcile(db, target.id);
  const confirmed = await readLinkedLeg(db, route.table, route.parent, target.id, transfer.id, 'provider_id', route.statusColumn || 'status');
  if (confirmed?.status === 'completed' || confirmed?.status === 'failed') return 'processed';
  if (confirmed?.status === 'pending' || confirmed?.status === 'processing') return 'pending';
  throw new ManualReviewError('MatMove ledger did not reach a recognized transfer state; manual review required.');
}

async function processPurchaseTransfer(db, event, existingTransfer = null) {
  // The purchase worker is deliberately restricted to the completed internal
  // transfer event. A signed event of another kind must not enter fulfilment
  // merely because its object happens to reference an internal transfer.
  if (!['internal_transfer.completed', 'internal_transfer.failed'].includes(event.event_type)) {
    throw new ManualReviewError('Unsupported Monime event type for purchase fulfilment; manual review required.');
  }

  const payload = event.payload;
  const object = payload?.object;
  if (object?.type !== 'internal_transfer' || typeof object.id !== 'string') {
    throw new ManualReviewError('Unsupported Monime event object type; manual review required.');
  }

  const transfer = existingTransfer || await getTransfer(object.id);
  if (transfer.id !== object.id) throw new ManualReviewError('Monime returned a different transfer identifier; manual review required.');

  const paymentId = transfer.metadata?.matmovePurchasePaymentId;
  if (!UUID.test(String(paymentId || ''))) {
    throw new ManualReviewError('Internal transfer has no valid MatMove purchase-payment reference; manual review required.');
  }

  const { data: payment, error: paymentError } = await db
    .from('matmove_purchase_payments')
    .select('*')
    .eq('id', paymentId)
    .maybeSingle();

  if (paymentError || !payment) throw new Error('Referenced MatMove purchase payment was not found.');
  if (!['travel', 'event'].includes(payment.purchase_type)) {
    throw new ManualReviewError('Referenced record is not a travel or event purchase; manual review required.');
  }

  const matches =
    transfer.amount?.currency === payment.currency &&
    transfer.amount?.value === Number(payment.amount_minor) &&
    transfer.sourceFinancialAccount?.id === payment.source_account_id &&
    transfer.destinationFinancialAccount?.id === payment.destination_account_id &&
    (!payment.provider_transfer_id || payment.provider_transfer_id === transfer.id);

  if (!matches) throw new ManualReviewError('Monime transfer does not match the stored MatMove payment details; manual review required.');

  const status = String(transfer.status || '').toLowerCase();
  if (status === 'pending' || status === 'processing') {
    const { error } = await db.from('matmove_purchase_payments').update({
      state: 'processing',
      provider_status: status,
      provider_transfer_id: transfer.id,
      updated_at: new Date().toISOString()
    }).eq('id', payment.id);
    if (error) throw new Error('Could not record pending transfer status.');
    return 'pending';
  }

  if (status === 'failed') {
    if (payment.fulfilled_at) throw new ManualReviewError('Provider reports a failed transfer for an already fulfilled purchase; manual review required.');
    const { error } = await db.from('matmove_purchase_payments').update({
      state: 'failed',
      provider_status: 'failed',
      provider_transfer_id: transfer.id,
      failure_detail: transfer.failureDetail?.message || 'Monime reports that the transfer failed.',
      updated_at: new Date().toISOString()
    }).eq('id', payment.id);
    if (error) throw new Error('Could not record failed transfer status.');
    return 'processed';
  }

  if (status !== 'completed') throw new ManualReviewError('Monime transfer status is not final; manual review required.');

  const { error: updateError } = await db.from('matmove_purchase_payments').update({
    state: 'completed',
    provider_status: 'completed',
    provider_transfer_id: transfer.id,
    updated_at: new Date().toISOString()
  }).eq('id', payment.id);
  if (updateError) throw new Error('Could not record completed transfer status.');

  const { data: result, error: fulfilError } = await db.rpc('matmove_fulfill_purchase_payment', {
    p_payment_id: payment.id
  });
  if (fulfilError || result?.fulfilled !== true) throw new Error('Protected purchase fulfilment did not confirm success.');

  const { data: confirmed, error: confirmError } = await db
    .from('matmove_purchase_payments')
    .select('fulfilled_at')
    .eq('id', payment.id)
    .single();
  if (confirmError || !confirmed?.fulfilled_at) throw new Error('Purchase fulfilment timestamp was not confirmed.');
  return 'processed';
}

export async function processMonimeWebhookBatch({ db = client(), limit = 3, eventId = null } = {}) {
  // Validate Live/Test mode before claiming any durable inbox event.
  assertMonimeEnvironment();
  const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const batchLimit = Math.max(1, Math.min(25, limit));
  let pendingQuery = db.from('matmove_monime_webhook_events')
    .select('event_id,event_type,object_id,object_type,payload,attempts,status,updated_at,signature_verified,last_error')
    .eq('status', 'pending')
    .order('received_at', { ascending: true })
    .limit(batchLimit);
  let staleQuery = db.from('matmove_monime_webhook_events')
    .select('event_id,event_type,object_id,object_type,payload,attempts,status,updated_at,signature_verified,last_error')
    .eq('status', 'processing')
    .lt('updated_at', staleCutoff)
    .order('updated_at', { ascending: true })
    .limit(batchLimit);
  if (eventId !== null) {
    if (typeof eventId !== 'string' || !/^wke-[A-Za-z0-9_-]{1,120}$/.test(eventId)) {
      throw new Error('Invalid targeted Monime event identifier.');
    }
    pendingQuery = pendingQuery.eq('event_id', eventId);
    staleQuery = staleQuery.eq('event_id', eventId);
  }
  const [pendingResult, staleResult] = await Promise.all([
    pendingQuery,
    staleQuery
  ]);

  if (pendingResult.error || staleResult.error) throw new Error('Could not read Monime webhook inbox.');
  const pending = [...(pendingResult.data || []), ...(staleResult.data || [])]
    .sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime())
    .slice(0, batchLimit);

  let processed = 0;
  let retrying = 0;
  let failed = 0;

  for (const event of pending || []) {
    const now = new Date().toISOString();
    const currentAttempts = Math.max(1, Number(event.attempts || 1));
    const firstPendingAttempt = event.status === 'pending' && !event.last_error && currentAttempts === 1;
    const nextAttempt = firstPendingAttempt ? currentAttempts : currentAttempts + 1;
    let claimQuery = db
      .from('matmove_monime_webhook_events')
      .update({ status: 'processing', attempts: nextAttempt, updated_at: now, last_error: null })
      .eq('event_id', event.event_id)
      .eq('status', event.status);
    if (event.status === 'processing') claimQuery = claimQuery.lt('updated_at', staleCutoff);
    const { data: claimed, error: claimError } = await claimQuery
      .select('event_id')
      .maybeSingle();

    if (claimError) throw new Error('Could not claim a Monime webhook event.');
    if (!claimed) continue;

    try {
      if (event.signature_verified !== true) {
        throw new ManualReviewError('Webhook event was not verified at ingress; manual review required.');
      }
      if (
        !event.payload ||
        event.payload.event?.id !== event.event_id ||
        event.payload.event?.name !== event.event_type ||
        event.payload.object?.id !== event.object_id ||
        event.payload.object?.type !== event.object_type
      ) {
        throw new ManualReviewError('Stored webhook payload failed its event and object identity check; manual review required.');
      }
      const supportedEnvelope = (
        event.object_type === 'internal_transfer' &&
        ['internal_transfer.completed', 'internal_transfer.failed'].includes(event.event_type)
      ) || (
        event.object_type === 'payout' &&
        ['payout.completed', 'payout.failed'].includes(event.event_type)
      ) || (
        event.object_type === 'payment' &&
        event.event_type === 'payment.processing_completed'
      ) || (
        event.object_type === 'checkout_session' &&
        ['checkout_session.completed', 'checkout_session.cancelled', 'checkout_session.expired'].includes(event.event_type)
      );
      if (!supportedEnvelope) {
        throw new ManualReviewError('Unsupported Monime event type or object for MatMove ledger reconciliation; manual review required.');
      }
      const receiveEvent = event.object_type === 'payment' || event.object_type === 'checkout_session';
      const resource = event.object_type === 'payout'
        ? 'payouts'
        : event.object_type === 'payment'
          ? 'payments'
          : event.object_type === 'checkout_session'
            ? 'checkout-sessions'
            : 'internal-transfers';
      const providerObject = await getProviderObject(event.object_id, resource);
      if (providerObject.id !== event.object_id) throw new ManualReviewError('Monime returned a different provider object identifier; manual review required.');
      const hasReceiveMetadata = Boolean(
        providerObject?.metadata?.mmReceivePayId ||
        providerObject?.ownershipGraph?.owner?.metadata?.mmReceivePayId ||
        providerObject?.ownershipGraph?.owner?.owner?.metadata?.mmReceivePayId
      );
      const result = receiveEvent
        ? hasReceiveMetadata
          ? await reconcileReceivePaymentEvent(db, event, providerObject)
          : event.object_type === 'checkout_session'
            ? await reconcileWalletTopupCheckoutSession(db, providerObject)
            : (() => { throw new ManualReviewError('Monime payment event is not linked to a supported MatMove payment; manual review required.'); })()
        : await processLinkedTransfer(db, event, providerObject);
      if (result === 'pending') {
        const { error: queueError } = await db.from('matmove_monime_webhook_events')
          .update({ status: 'pending', updated_at: new Date().toISOString(), last_error: 'Monime transfer is not final yet.' })
          .eq('event_id', event.event_id);
        if (queueError) throw new Error('Could not return the pending Monime event to the queue.');
        retrying++;
      } else {
        const { error: queueError } = await db.from('matmove_monime_webhook_events')
          .update({ status: 'processed', processed_at: new Date().toISOString(), updated_at: new Date().toISOString(), last_error: null })
          .eq('event_id', event.event_id);
        if (queueError) throw new Error('Could not mark the Monime event as processed.');
        processed++;
      }
    } catch (error) {
      const manualReview = error instanceof ManualReviewError;
      const exhausted = manualReview || nextAttempt >= MAX_ATTEMPTS;
      const nextStatus = exhausted ? 'failed' : 'pending';
      const { error: queueError } = await db.from('matmove_monime_webhook_events')
        .update({
          status: nextStatus,
          updated_at: new Date().toISOString(),
          last_error: String(error?.message || 'Webhook processing failed.').slice(0, 1000)
        })
        .eq('event_id', event.event_id);
      if (queueError) throw new Error('Could not persist the Monime event retry state.');
      if (exhausted) failed++;
      else retrying++;
    }
  }

  // Run the SMS outbox even when there are no new webhook events. This lets
  // the scheduled reconciler drain receipts created by earlier confirmed payments.
  try {
    const sms = await processReceiveSmsOutbox({ db, limit: 3 });
    if (sms.failed > 0) console.error('MatMove receive SMS needs review', { failed: sms.failed });
  } catch {
    console.error('MatMove receive SMS processing deferred', { reason: 'outbox_unavailable' });
  }

  return { checked: (pending || []).length, processed, retrying, failed };
}
