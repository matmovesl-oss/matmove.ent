import { HttpError, assertAllowed, verifiedAccount } from './wallet-security.js';
import { resolveCustomerRole } from '../shared/customer-access.js';

function normalizePhone(value) {
  let phone = String(value || '').trim().replace(/[\s().-]/g, '');
  if (/^0[0-9]{8}$/.test(phone)) phone = '+232' + phone.slice(1);
  else if (/^232[0-9]{8}$/.test(phone)) phone = '+' + phone;
  else if (/^[0-9]{8}$/.test(phone)) phone = '+232' + phone;
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) {
    throw new HttpError(400, 'Enter a valid international phone number with its country code.');
  }
  return phone;
}

function maskedPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length > 4 ? '•••• ' + digits.slice(-4) : '••••';
}

function displayName(profile) {
  return String(profile.full_name || [profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'MatMove user').trim();
}

async function customerProfile(db, profile) {
  const { data: roles, error } = await db.from('user_roles').select('role').eq('profile_id', profile.id);
  if (error) throw new HttpError(503, 'Recipient permissions could not be verified.');
  const role = resolveCustomerRole(profile, roles || []);
  if (!role) throw new HttpError(404, 'We could not verify a MatMove user with that detail and wallet currency.');
  return { ...profile, role, roles: (roles || []).map(row => row.role) };
}

async function uniquePhoneProfile(db, phone) {
  const [byPhone, byPhoneNumber] = await Promise.all([
    db.from('profiles').select('id,role,kyc_status,is_wallet_frozen,full_name,first_name,last_name,phone,phone_number').eq('phone', phone),
    db.from('profiles').select('id,role,kyc_status,is_wallet_frozen,full_name,first_name,last_name,phone,phone_number').eq('phone_number', phone)
  ]);
  if (byPhone.error || byPhoneNumber.error) throw new HttpError(503, 'Recipient lookup is temporarily unavailable.');
  const rows = [...(byPhone.data || []), ...(byPhoneNumber.data || [])];
  const unique = [...new Map(rows.map(row => [row.id, row])).values()];
  if (unique.length !== 1) throw new HttpError(404, 'We could not verify a MatMove user with that detail and wallet currency.');
  return customerProfile(db, unique[0]);
}

export async function lookupTransferRecipient(req, res) {
  const { db, user, profile: senderProfile, wallets: senderWallets } = req.matmove;
  const currency = String(req.body.currency || '').toUpperCase();
  if (!['SLE', 'USD'].includes(currency)) throw new HttpError(400, 'Choose SLE or USD.');
  assertAllowed(senderProfile, senderWallets, 'transfer');

  const sourceWallets = senderWallets.filter(wallet => wallet.currency === currency);
  if (sourceWallets.length !== 1) throw new HttpError(409, 'Your selected currency wallet is not available.');
  await verifiedAccount(db, sourceWallets[0]);

  let recipientProfile;
  let accountId = String(req.body.accountId || '').trim();
  if (/^fac-/i.test(accountId)) accountId = 'fac-' + accountId.slice(4);
  const phoneValue = String(req.body.phone || '').trim();

  if (accountId) {
    if (!/^fac-[A-Za-z0-9_-]+$/.test(accountId)) throw new HttpError(400, 'Enter a valid MatMove wallet ID.');
    const { data, error } = await db.from('wallets')
      .select('id,user_id,currency,monime_account_id,metadata,is_frozen')
      .or(`monime_account_id.eq.${accountId},metadata->>monime_account_id.eq.${accountId}`);
    if (error) throw new HttpError(503, 'Recipient lookup is temporarily unavailable.');
    if (!Array.isArray(data) || data.length !== 1) throw new HttpError(404, 'We could not verify a MatMove user with that detail and wallet currency.');
    const wallet = data[0];
    if (wallet.currency !== currency) throw new HttpError(409, `This recipient does not have a matching ${currency} wallet. Transfers must stay SLE-to-SLE or USD-to-USD.`);
    const { data: profile, error: profileError } = await db.from('profiles')
      .select('id,role,kyc_status,is_wallet_frozen,full_name,first_name,last_name,phone,phone_number')
      .eq('id', wallet.user_id).maybeSingle();
    if (profileError || !profile) throw new HttpError(404, 'We could not verify a MatMove user with that detail and wallet currency.');
    recipientProfile = await customerProfile(db, profile);
  } else {
    if (!phoneValue) throw new HttpError(400, 'Enter a phone number or MatMove wallet ID.');
    recipientProfile = await uniquePhoneProfile(db, normalizePhone(phoneValue));
  }

  if (recipientProfile.id === user.id) throw new HttpError(400, 'Choose a different MatMove recipient.');
  const { data: recipientWallets, error: walletError } = await db.from('wallets')
    .select('id,user_id,currency,monime_account_id,metadata,is_frozen')
    .eq('user_id', recipientProfile.id);
  if (walletError) throw new HttpError(503, 'Recipient wallet could not be verified.');
  const matching = (recipientWallets || []).filter(wallet => wallet.currency === currency);
  if (matching.length !== 1) throw new HttpError(409, `This MatMove user does not have one active ${currency} wallet. Transfers must stay SLE-to-SLE or USD-to-USD.`);
  assertAllowed(recipientProfile, recipientWallets || [], 'transfer');
  const verified = await verifiedAccount(db, matching[0]);

  return res.status(200).json({
    success: true,
    recipient: {
      name: displayName(recipientProfile),
      maskedPhone: maskedPhone(recipientProfile.phone || recipientProfile.phone_number),
      currency,
      accountId: verified.id,
      verified: true
    }
  });
}
