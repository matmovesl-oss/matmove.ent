import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261125183616_matmove_sports_tournament_management_v1.sql', import.meta.url), 'utf8');
const prizePatch = readFileSync(new URL('../supabase/migrations/20261125185208_matmove_sports_overall_winner_prize_only.sql', import.meta.url), 'utf8');
const rosterLockPatch = readFileSync(new URL('../supabase/migrations/20261125185310_matmove_sports_lock_roster_after_bracket.sql', import.meta.url), 'utf8');

test('16-player Sports bracket creates both group finals and links each champion to the grand final', () => {
  assert.match(migration, /matches_created',15/);
  assert.match(migration, /v_group_final_a/);
  assert.match(migration, /v_group_final_b/);
  assert.match(migration, /next_slot='player1' where id=v_group_final_a/);
  assert.match(migration, /next_slot='player2' where id=v_group_final_b/);
});

test('Sports results require confirmation before a winner advances and only confirmed scores feed reports', () => {
  assert.match(migration, /status='awaiting_confirmation'/);
  assert.match(migration, /status='confirmed'/);
  assert.match(migration, /winner_player_id=v_winner/);
  assert.match(migration, /status='completed',ends_at=now()/);
  assert.match(migration, /m.status='confirmed'/);
});

test('the 16-player cash prize can only be recorded for the overall champion', () => {
  assert.match(prizePatch, /Only the overall champion can receive the cash prize/);
});

test('player approvals, rejections and group seeding lock after bracket generation', () => {
  assert.match(rosterLockPatch, /Player approval is closed because the tournament bracket has started/);
  assert.match(rosterLockPatch, /Player registrations are locked because the tournament bracket has started/);
  assert.match(rosterLockPatch, /Group assignments are locked because the tournament bracket has started/);
});


test('Admin eFootball manual registration accepts normalized SLE or USD wallet IDs but stores the SLE prize wallet', () => {
  const fix = readFileSync(new URL('../supabase/migrations/20261130110222_matmove_efootball_admin_wallet_lookup_v2.sql', import.meta.url), 'utf8');
  assert.match(fix, /lower\(regexp_replace\(btrim\(coalesce\(p_payload->>'wallet_lookup'/);
  assert.match(fix, /lower\(coalesce\(w\.monime_account_id/);
  assert.match(fix, /where w\.user_id = v_user_id\s+and w\.currency = 'SLE'/);
  assert.match(fix, /SLE_WALLET_REQUIRED/);
  assert.match(fix, /KYC_REQUIRED/);
  assert.match(fix, /WALLET_FROZEN/);
});


const optionalWalletMigration = readFileSync(new URL('../supabase/migrations/20261130122000_matmove_efootball_optional_wallet_verification_v1.sql', import.meta.url), 'utf8');

test('Admin can submit and approve a player without a MatMove wallet link', () => {
  assert.match(optionalWalletMigration, /alter column user_id drop not null/);
  assert.match(optionalWalletMigration, /alter column wallet_id drop not null/);
  assert.match(optionalWalletMigration, /v_wallet_lookup <> ''/);
  assert.match(optionalWalletMigration, /        null,\s+null\s+\)\s+on conflict \(competition_id, user_id\)/);
  assert.match(optionalWalletMigration, /left join public\.wallets w on w\.id = a\.wallet_id/);
});

test('wallet presence and application approval do not silently count as identity verification', () => {
  assert.doesNotMatch(optionalWalletMigration, /set status='approved',identity_verified_at=now\(\)/);
  assert.match(optionalWalletMigration, /identity_verified_at is null or v_identity_verified_by is null/);
});

test('unlinked eFootball players remain visible in roster and match snapshots', () => {
  assert.match(optionalWalletMigration, /left join public\.profiles pr on pr\.id=sp\.user_id/);
  assert.match(optionalWalletMigration, /a\.legal_name,'MatMove player'/);
  assert.match(optionalWalletMigration, /left join public\.matmove_sports_applications a on a\.player_id=x\.id/);
});

test('Admin wallet linking requires an explicit identity check and a verified active SLE account', () => {
  assert.match(optionalWalletMigration, /p_action='link_player_wallet'/);
  assert.match(optionalWalletMigration, /IDENTITY_CHECK_REQUIRED/);
  assert.match(optionalWalletMigration, /KYC_REQUIRED: MatMove KYC must be approved/);
  assert.match(optionalWalletMigration, /SLE_WALLET_REQUIRED/);
  assert.match(optionalWalletMigration, /identity_verified_at=now\(\),identity_verified_by=auth\.uid\(\)/);
});

test('Grand Final confirmation cannot announce an unlinked or unverified champion', () => {
  assert.match(optionalWalletMigration, /v_match\.stage='grand_final'/);
  assert.match(optionalWalletMigration, /WINNER_VERIFICATION_REQUIRED/);
  assert.match(optionalWalletMigration, /identity_verified_at is null/);
  assert.match(optionalWalletMigration, /lower\(coalesce\(v_kyc,'pending'\)\)<>'approved'/);
});

test('prize payments recheck winner identity, KYC, account activity and wallet status', () => {
  assert.match(optionalWalletMigration, /PRIZE_VERIFICATION_REQUIRED/);
  assert.match(optionalWalletMigration, /if v_status='paid' then/);
  assert.match(optionalWalletMigration, /v_frozen or v_account_deleted_at is not null/);
});

test('optional wallet references must be both null or both linked and active eFootball IDs stay unique', () => {
  assert.match(optionalWalletMigration, /matmove_sports_applications_wallet_link_pair_check/);
  assert.match(optionalWalletMigration, /matmove_sports_players_wallet_link_pair_check/);
  assert.match(optionalWalletMigration, /matmove_sports_applications_active_efootball_id_uidx/);
  assert.match(optionalWalletMigration, /matmove_sports_players_active_efootball_id_uidx/);
});
