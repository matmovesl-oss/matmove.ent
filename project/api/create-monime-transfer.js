export const config = { maxDuration: 60 };

import { merchantPaymentAction, reconcileMerchantPayments } from '../server/merchant-payments.js';
import { purchaseTransfer } from '../server/travel-event-payments.js';
import { resolveCustomerRole } from '../shared/customer-access.js';
import { processTransactionEmailOutbox } from '../server/transaction-email.js';
import {
  protectedWallet,
  verifiedAccount,
  assertAllowed,
  monime,
  HttpError,
} from '../server/wallet-security.js';

export async function transferHandler(req, res) {
  const {
    db,
    user,
    accountId,
    currency,
    minor,
    idempotencyKey,
    wallets,
  } = req.matmove;

  const target = String(req.body.target || '').trim().toLowerCase();

  if (target === 'travel' || target === 'event') {
    return purchaseTransfer(req, res);
  }

  const recipientId = String(req.body.recipientAccountId || '').trim();

  if (!/^fac-[A-Za-z0-9_-]+$/.test(recipientId)) {
    throw new HttpError(400, 'Enter a valid recipient account ID.');
  }

  if (recipientId === accountId) {
    throw new HttpError(400, 'Choose a different recipient account.');
  }

  const match = await db
    .from('wallets')
    .select('id,user_id,currency,monime_account_id,metadata')
    .or(`monime_account_id.eq.${recipientId},metadata->>monime_account_id.eq.${recipientId}`);

  if (match.error) throw new HttpError(503, 'Unable to verify recipient.');
  if (match.data?.length !== 1) {
    throw new HttpError(400, 'Recipient MatMove wallet was not found.');
  }

  const recipient = match.data[0];
  if (recipient.currency !== currency) {
    throw new HttpError(409, 'Transfers must use matching currencies: USD to USD or SLE to SLE.', 'CURRENCY_MISMATCH');
  }

  // Recipient authorization needs only role, KYC and freeze state—not the full profile.
  const [profileResult, walletsResult, rolesResult] = await Promise.all([
    db.from('profiles').select('id,role,kyc_status,is_wallet_frozen').eq('id', recipient.user_id).single(),
    db.from('wallets').select('is_frozen').eq('user_id', recipient.user_id),
    db.from('user_roles').select('role').eq('profile_id', recipient.user_id),
  ]);

  if (profileResult.error || walletsResult.error || rolesResult.error) {
    throw new HttpError(503, 'Unable to verify recipient permissions.');
  }

  const recipientRole = resolveCustomerRole(profileResult.data, rolesResult.data || []);
  if (!recipientRole) throw new HttpError(403, 'Recipient is not an eligible MatMove customer.');
  assertAllowed({ ...profileResult.data, role: recipientRole }, walletsResult.data || [], 'transfer');
  const recipientAccount = await verifiedAccount(db, recipient);
  if (recipientAccount?.id !== recipientId || recipientAccount?.currency !== currency) {
    throw new HttpError(409, 'Recipient account verification did not match this transfer.');
  }
  const sourceWallet = (wallets || []).find(item => item.currency === currency);
  if (!sourceWallet || sourceWallet.user_id !== user.id) {
    throw new HttpError(409, 'Your source wallet could not be verified.');
  }

  const transferPayload = {
    user_id: user.id,
    recipient_user_id: recipient.user_id,
    wallet_id: sourceWallet.id,
    recipient_wallet_id: recipient.id,
    source_financial_account_id: accountId,
    destination_financial_account_id: recipientId,
    amount_minor: minor,
    currency,
    idempotency_key: idempotencyKey,
    status: 'initiated'
  };
  let { data: localTransfer, error: localTransferError } = await db
    .from('matmove_wallet_transfers')
    .insert(transferPayload)
    .select('id,reference_code,status,provider_transfer_id')
    .single();

  if (localTransferError?.code === '23505') {
    const prior = await db.from('matmove_wallet_transfers').select('*')
      .eq('idempotency_key', idempotencyKey).maybeSingle();
    if (prior.error || !prior.data) throw new HttpError(503, 'Could not safely recover this transfer request.');
    const saved = prior.data;
    const sameRequest =
      saved.user_id === user.id &&
      saved.recipient_user_id === recipient.user_id &&
      saved.wallet_id === sourceWallet.id &&
      saved.recipient_wallet_id === recipient.id &&
      saved.source_financial_account_id === accountId &&
      saved.destination_financial_account_id === recipientId &&
      Number(saved.amount_minor) === minor &&
      saved.currency === currency;
    if (!sameRequest) throw new HttpError(409, 'This request key was already used for a different transfer.');
    if (saved.status === 'completed') {
      return res.status(200).json({
        success: true, status: 'completed', referenceCode: saved.reference_code,
        data: { id: saved.provider_transfer_id, status: 'completed', amount: { currency, value: minor },
          sourceFinancialAccount: { id: accountId }, destinationFinancialAccount: { id: recipientId } }
      });
    }
    if (saved.status === 'failed') {
      return res.status(400).json({ success: false, status: 'failed', referenceCode: saved.reference_code });
    }
    if (saved.status !== 'initiated' || saved.provider_transfer_id) {
      return res.status(202).json({
        success: false, pending: true, status: saved.status,
        referenceCode: saved.reference_code,
        error: 'This transfer is already recorded and is awaiting final provider confirmation. Do not submit another transfer.'
      });
    }
    localTransfer = saved;
  } else if (localTransferError || !localTransfer) {
    throw new HttpError(503, 'Your transfer could not be safely recorded. No provider transfer was started.');
  }

  const rawResponse = await monime('internal-transfers', {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      amount: {
        currency,
        value: minor,
      },
      sourceFinancialAccount: {
        id: accountId,
      },
      destinationFinancialAccount: {
        id: recipientId,
      },
      description: 'MatMove account transfer',
      metadata: {
        userId: user.id,
        recipientUserId: recipient.user_id,
        matmoveWalletTransferId: localTransfer.id,
      },
    }),
  });

  const transfer = rawResponse?.result || rawResponse;
  const status = String(transfer?.status || '').toLowerCase();
  const receiptMatches =
    typeof transfer?.id === 'string' &&
    transfer.id.length > 0 &&
    transfer.amount?.currency === currency &&
    transfer.amount?.value === minor &&
    transfer.sourceFinancialAccount?.id === accountId &&
    transfer.destinationFinancialAccount?.id === recipientId;

  if (!receiptMatches) {
    const providerId = typeof transfer?.id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(transfer.id)
      ? transfer.id
      : null;
    const { error: reviewSaveError } = await db.from('matmove_wallet_transfers').update({
      status: 'review_required',
      provider_transfer_id: providerId,
      provider_status: status || null,
      error_code: 'provider_receipt_mismatch',
      updated_at: new Date().toISOString()
    }).eq('id', localTransfer.id);
    if (reviewSaveError) {
      throw new HttpError(503, 'The provider receipt requires review, but MatMove could not save the review record. Do not submit another transfer.');
    }
    return res.status(202).json({
      success: false,
      pending: true,
      status: 'review_required',
      referenceCode: localTransfer.reference_code,
      error: 'The provider receipt could not be matched to this transfer. Do not submit another transfer.',
    });
  }

  if (status === 'failed') {
    const { error } = await db.from('matmove_wallet_transfers').update({
      status: 'failed',
      provider_transfer_id: transfer.id,
      provider_status: 'failed',
      error_code: 'provider_failed',
      failed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }).eq('id', localTransfer.id);
    if (error) throw new HttpError(503, 'Monime reported a failed transfer, but MatMove could not record that result. Do not submit another transfer.');
    return res.status(400).json({
      success: false,
      status: 'failed',
      referenceCode: localTransfer.reference_code,
      data: transfer,
    });
  }

  if (status === 'pending' || status === 'processing') {
    const { error } = await db.from('matmove_wallet_transfers').update({
      status,
      provider_transfer_id: transfer.id,
      provider_status: status,
      updated_at: new Date().toISOString()
    }).eq('id', localTransfer.id);
    if (error) throw new HttpError(503, 'Transfer is pending with Monime, but MatMove could not record the status. Do not submit another transfer.');
    return res.status(202).json({
      success: false,
      pending: true,
      status,
      referenceCode: localTransfer.reference_code,
      data: transfer,
    });
  }

  if (status !== 'completed') {
    await db.from('matmove_wallet_transfers').update({
      status: 'review_required',
      provider_transfer_id: transfer.id,
      provider_status: status || null,
      error_code: 'provider_status_unconfirmed',
      updated_at: new Date().toISOString()
    }).eq('id', localTransfer.id);
    return res.status(202).json({
      success: false,
      pending: true,
      status: 'review_required',
      referenceCode: localTransfer.reference_code,
      error: 'The provider has not confirmed a final transfer status.',
    });
  }

  const completedAt = new Date().toISOString();
  const { error: saveError } = await db.from('matmove_wallet_transfers').update({
    status: 'completed',
    provider_transfer_id: transfer.id,
    provider_status: 'completed',
    error_code: null,
    completed_at: completedAt,
    updated_at: completedAt
  }).eq('id', localTransfer.id);
  if (saveError) {
    return res.status(202).json({
      success: false, pending: true, status: 'review_required',
      referenceCode: localTransfer.reference_code,
      error: 'Monime confirmed the transfer, but MatMove could not record the final result. Do not submit another transfer.'
    });
  }

  return res.status(200).json({
    success: true,
    status: 'completed',
    referenceCode: localTransfer.reference_code,
    data: transfer,
  });
}

const transfers = protectedWallet('transfer', transferHandler);
const merchantPayments = protectedWallet('read', merchantPaymentAction);

export default async function handler(req, res) {
  if (req.query?.action === 'merchant_reconcile') return reconcileMerchantPayments(req, res);
  const result = String(req.body?.action || '').startsWith('merchant_')
    ? await merchantPayments(req, res)
    : await transfers(req, res);
  if (req.matmove?.db) {
    try { await processTransactionEmailOutbox({ db: req.matmove.db, limit: 2 }); }
    catch { console.error('MatMove transaction email flush deferred', { source: 'wallet_operation' }); }
  }
  return result;
}
