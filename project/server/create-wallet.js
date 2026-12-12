import {
  monime,
  assertMonimeEnvironment,
  verifiedAccount,
  HttpError
} from './wallet-security.js';

export function monimeWalletMetadata(profile, currency) {
  const allowedRoles = new Set(['rider', 'driver', 'merchant']);
  const roles = [...new Set((Array.isArray(profile?.roles) ? profile.roles : [profile?.role])
    .map(role => String(role || '').toLowerCase())
    .filter(role => allowedRoles.has(role)))].sort();
  if (!roles.length) throw new HttpError(403, 'A verified MatMove customer role is required.');
  const userId = String(profile?.id || profile?.user_id || '').trim();
  if (!userId) throw new HttpError(403, 'A verified MatMove customer identity is required.');
  const normalizedCurrency = String(currency || '').toUpperCase();
  if (!['SLE', 'USD'].includes(normalizedCurrency)) throw new HttpError(400, 'Choose SLE or USD.');
  const rawUsername = String(profile?.username || profile?.user_name || '').trim().replace(/^@/, '');
  const metadata = {
    matmove_platform: 'matmove',
    matmove_user_id: userId,
    matmove_role: roles.join(','),
    matmove_currency: normalizedCurrency
  };
  // Do not invent a username or substitute an email address. Attach one only
  // when an authenticated username is actually present in profile metadata.
  if (rawUsername) metadata.matmove_username = rawUsername.slice(0, 64);
  return metadata;
}

export function monimeWalletDisplayName(profile, currency) {
  const roleLabels = { rider: 'Rider', driver: 'Driver', merchant: 'Merchant' };
  const roles = [...new Set((Array.isArray(profile?.roles) ? profile.roles : [profile?.role]).map(role => String(role || '').toLowerCase()).filter(role => roleLabels[role]))];
  if (!roles.length) throw new HttpError(403, 'A verified MatMove customer role is required.');
  const fullName = String(profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'MatMove User').trim().replace(/\s+/g, ' ');
  const rawUsername = String(profile?.username || profile?.user_name || '').trim().replace(/^@/, '');
  const username = rawUsername && rawUsername.toLowerCase() !== fullName.toLowerCase() ? '@' + rawUsername : '';
  const identity = [fullName, username].filter(Boolean).join(' · ');
  const suffix = ' · ' + roles.map(role => roleLabels[role]).join('/') + ' · ' + currency;
  return identity.slice(0, Math.max(1, 100 - suffix.length)).trim() + suffix;
}

async function labelExistingAccount(account, profile, currency) {
  const name = monimeWalletDisplayName(profile, currency);
  const metadata = {
    ...(account?.metadata && typeof account.metadata === 'object' && !Array.isArray(account.metadata) ? account.metadata : {}),
    ...monimeWalletMetadata(profile, currency)
  };
  const currentMetadata = account?.metadata && typeof account.metadata === 'object' && !Array.isArray(account.metadata)
    ? account.metadata
    : {};
  const metadataMatches = Object.entries(metadata).every(([key, value]) => currentMetadata[key] === value);
  if (account?.name === name && metadataMatches) return { account, pending: false };
  try {
    const updated = await monime(`financial-accounts/${encodeURIComponent(account.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, metadata })
    });
    if (!updated?.id || updated.id !== account.id || updated.currency !== currency || updated.name !== name) {
      return { account, pending: true };
    }
    const returnedMetadata = updated.metadata && typeof updated.metadata === 'object' ? updated.metadata : {};
    if (!Object.entries(metadata).every(([key, value]) => returnedMetadata[key] === value)) {
      return { account: updated, pending: true };
    }
    return { account: updated, pending: false };
  } catch {
    // Label/metadata sync must never block a valid wallet or any money operation.
    return { account, pending: true };
  }
}

export async function createWallet(
  req,
  res,
  currency
) {
  assertMonimeEnvironment();

  const {
    db,
    user,
    wallets
  } = req.matmove;

  let existing = wallets.find(
    wallet => wallet.currency === currency
  );

  // A profile can predate one of its currency wallet rows. Use the
  // service-role-only database helper so the wallet and its ledger account
  // are created together before linking a provider financial account.
  if (!existing) {
    const ensured = await db.rpc('ensure_matmove_wallets', {
      p_profile_id: user.id
    });

    if (ensured.error) {
      throw new HttpError(
        503,
        'Wallet records could not be prepared. Retry wallet setup.'
      );
    }

    const prepared = await db
      .from('wallets')
      .select('*')
      .eq('user_id', user.id)
      .eq('currency', currency)
      .single();

    if (prepared.error || !prepared.data) {
      throw new HttpError(
        503,
        'The wallet record could not be confirmed. Retry wallet setup.'
      );
    }

    existing = prepared.data;
  }

  if (
    existing?.monime_account_id ||
    existing?.metadata?.monime_account_id
  ) {
    const account = await verifiedAccount(db, existing);
    const labelled = await labelExistingAccount(account, req.matmove.profile, currency);

    return res.status(200).json({
      wallet: { ...existing, monime_account_id: labelled.account.id },
      accountLabelSyncPending: labelled.pending
    });
  }

  const reference =
    currency === 'USD'
      ? `usd_${user.id}`
      : user.id;

  let found = null;
  let after = null;

  const deadline = Date.now() + 20000;
  const cursors = new Set();

  for (let page = 0; page < 100; page++) {
    if (Date.now() >= deadline) {
      throw new HttpError(
        503,
        'Wallet setup check timed out. Retry this request.'
      );
    }

    const response = await fetch(
      `https://api.monime.io/v1/financial-accounts?limit=50${
        after
          ? `&after=${encodeURIComponent(after)}`
          : ''
      }`,
      {
        headers: {
          Authorization:
            `Bearer ${process.env.MONIME_API_KEY}`,

          'Monime-Space-Id':
            process.env.MONIME_SPACE_ID,

          'Monime-Version':
            'caph.2025-08-23'
        },

        signal: AbortSignal.timeout(
          Math.max(
            1,
            deadline - Date.now()
          )
        )
      }
    );

    const body = await response.json();

    if (
      !response.ok ||
      !Array.isArray(body.result)
    ) {
      throw new HttpError(
        502,
        'Unable to verify existing wallet setup.'
      );
    }

    const matches = body.result.filter(
      account => account.reference === reference
    );

    if (matches.length > 1) {
      throw new HttpError(
        409,
        'Wallet reference is duplicated. Contact support.'
      );
    }

    if (matches.length) {
      if (
        found &&
        found.id !== matches[0].id
      ) {
        throw new HttpError(
          409,
          'Wallet reference is duplicated. Contact support.'
        );
      }

      found = matches[0];
    }

    const next = body.pagination?.next;

    if (!next) break;

    if (
      cursors.has(next) ||
      page === 99
    ) {
      throw new HttpError(
        503,
        'Unable to finish checking existing accounts.'
      );
    }

    cursors.add(next);
    after = next;
  }

  const displayName = monimeWalletDisplayName(req.matmove.profile, currency);
  let account =
    found ||
    await monime(
      'financial-accounts',
      {
        method: 'POST',

        headers: {
          'Idempotency-Key':
            `wallet-${user.id}-${currency}`
        },

        body: JSON.stringify({
          name: displayName,
          currency,
          reference,
          metadata: monimeWalletMetadata(req.matmove.profile, currency)
        })
      }
    );

  if (found) {
    const labelled = await labelExistingAccount(account, req.matmove.profile, currency);
    account = labelled.account;
    req.matmove.accountLabelSyncPending = labelled.pending;
  }

  if (
    !account.id ||
    account.currency !== currency
  ) {
    throw new HttpError(
      409,
      'Provider returned the wrong wallet currency.'
    );
  }

  const conflict = await db
    .from('wallets')
    .select('id,user_id,currency')
    .or(
      `monime_account_id.eq.${account.id},` +
      `metadata->>monime_account_id.eq.${account.id}`
    );

  if (
    conflict.error ||
    conflict.data?.some(
      wallet =>
        wallet.user_id !== user.id ||
        wallet.currency !== currency
    )
  ) {
    throw new HttpError(
      409,
      'Provider account is already linked to another wallet.'
    );
  }

  let result;

  if (existing) {
    result = await db
      .from('wallets')
      .update({
        monime_account_id: account.id,

        metadata: {
          ...existing.metadata,
          monime_account_id: account.id
        }
      })
      .eq('id', existing.id)
      .select()
      .single();
  } else {
    result = await db
      .from('wallets')
      .upsert(
        {
          user_id: user.id,
          currency,
          balance: 0,
          monime_account_id: account.id,

          metadata: {
            monime_account_id: account.id
          },

          is_frozen: false
        },
        {
          onConflict: 'user_id,currency',
          ignoreDuplicates: true
        }
      )
      .select()
      .maybeSingle();

    if (
      !result.error &&
      !result.data
    ) {
      result = await db
        .from('wallets')
        .select('*')
        .eq('user_id', user.id)
        .eq('currency', currency)
        .single();
    }
  }

  if (result.error) {
    throw new HttpError(
      503,
      'The provider account exists, but its wallet link could not be saved. Retry this request; do not create another account.'
    );
  }

  return res.status(200).json({
    wallet: result.data,
    accountLabelSyncPending: req.matmove.accountLabelSyncPending === true
  });
}

export async function syncMonimeWalletLabels(context, { verify = verifiedAccount, label = labelExistingAccount } = {}) {
  const results = [];
  for (const wallet of context.wallets || []) {
    const currency = String(wallet?.currency || '').toUpperCase();
    if (!['SLE', 'USD'].includes(currency) || !(wallet.monime_account_id || wallet.metadata?.monime_account_id)) continue;
    try {
      const account = await verify(context.db, wallet);
      const labelled = await label(account, context.profile, currency);
      results.push({ currency, synced: !labelled.pending });
    } catch {
      results.push({ currency, synced: false });
    }
  }
  return { labelsUpdated: results.filter(item => item.synced).length, pending: results.filter(item => !item.synced).map(item => item.currency) };
}
