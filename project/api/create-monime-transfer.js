import { merchantPaymentAction, reconcileMerchantPayments } from '../server/merchant-payments.js';
import { purchaseTransfer } from '../server/travel-event-payments.js';
import { resolveCustomerRole } from '../shared/customer-access.js';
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
  await verifiedAccount(db, recipient);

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
    return res.status(202).json({
      success: false,
      pending: true,
      status: 'review_required',
      error: 'The provider receipt could not be matched to this transfer. Do not submit another transfer.',
    });
  }

  if (status === 'failed') {
    return res.status(400).json({
      success: false,
      status: 'failed',
      data: transfer,
    });
  }

  if (status === 'pending' || status === 'processing') {
    return res.status(202).json({
      success: false,
      pending: true,
      status,
      data: transfer,
    });
  }

  if (status !== 'completed') {
    return res.status(202).json({
      success: false,
      pending: true,
      status: 'review_required',
      error: 'The provider has not confirmed a final transfer status.',
    });
  }

  return res.status(200).json({
    success: true,
    status: 'completed',
    data: transfer,
  });
}

const transfers = protectedWallet('transfer', transferHandler);
const merchantPayments = protectedWallet('read', merchantPaymentAction);

export default function handler(req, res) {
  if (req.query?.action === 'merchant_reconcile') return reconcileMerchantPayments(req, res);
  return String(req.body?.action || '').startsWith('merchant_')
    ? merchantPayments(req, res)
    : transfers(req, res);
}
