# Supabase migration history

**Audit and reconciliation:** 2026-12-13  
**Project:** MatMove.Ent Production Supabase project

## Current Production baseline

The live Supabase migration history contains **189 applied versions**. The latest recorded version is `20261212205259` (`matmove_kyc_draft_private_id_sanitization_v1`).

The earlier 2026-11-22 recovery restored 124 applied versions. Since then, the Customer repository's tracked migration directory drifted again: before this reconciliation it contained 163 SQL files, 159 exact version/name matches, 26 applied migrations absent by name, four applied versions whose source filenames used different timestamp prefixes, and four tracked files with obsolete timestamp prefixes.

## Recovery source and verification

The 26 missing SQL files below were recovered from the parallel `matmovesl-oss/matmove-admin` repository's `project/supabase/migrations` history. These are historical source files, not newly designed migrations. All 26 restored Git blob IDs were verified to be byte-for-byte identical to their source-repository blob IDs.

For the 13 timestamp aliases, the restored path uses the version recorded in Production while the SQL bytes are copied unchanged from the original Admin-repository file. The five already-tracked filename aliases at the end of this document are path-only renames: their existing blob contents are preserved.

| Production version and canonical filename | Original source filename in `matmove-admin` | Source history |
|---|---|---|
| `20261126171003_matmove_android_app_releases_storage_v1.sql` | `20261126171003_matmove_android_app_releases_storage_v1.sql` | Admin main |
| `20261126171345_matmove_android_app_release_owner_rls_v1.sql` | `20261126171345_matmove_android_app_release_owner_rls_v1.sql` | Admin main |
| `20261126171920_matmove_android_app_release_private_owner_rls_v1.sql` | `20261126171920_matmove_android_app_release_private_owner_rls_v1.sql` | Admin main |
| `20261127222009_allow_octet_stream_mime_for_android_apk.sql` | `20261127222009_allow_octet_stream_mime_for_android_apk.sql` | Admin PR #62 |
| `20261128102709_matmove_admin_session_registry_v1.sql` | `20261128100000_matmove_admin_session_registry_v1.sql` | `feat/admin-session-security-20261128` |
| `20261128102958_matmove_admin_totp_proof_for_sessions_v1.sql` | `20261128101000_matmove_admin_totp_proof_for_sessions_v1.sql` | `feat/admin-session-security-20261128` |
| `20261128113502_matmove_admin_session_enforcement_v2.sql` | `20261128104500_matmove_admin_session_enforcement_v2.sql` | Admin PR #64 |
| `20261128164815_matmove_admin_dashboard_trends_v1.sql` | `20261128170000_matmove_admin_dashboard_trends_v1.sql` | Admin PR #67 |
| `20261128165056_matmove_fleet_management_foundation_v1.sql` | `20261128140000_matmove_fleet_management_foundation_v1.sql` | Admin PR #67 |
| `20261128165551_matmove_admin_realtime_publication_v1.sql` | `20261128171000_matmove_admin_realtime_publication_v1.sql` | Admin PR #67 |
| `20261128165935_matmove_driver_presence_realtime_v1.sql` | `20261128172000_matmove_driver_presence_realtime_v1.sql` | Admin PR #67 |
| `20261128170553_matmove_admin_dashboard_cash_fee_trends_v1.sql` | `20261128173000_matmove_admin_dashboard_cash_fee_trends_v1.sql` | Admin PR #67 |
| `20261129192145_matmove_admin_password_only_sessions_v1.sql` | `20261129190000_matmove_admin_password_only_sessions_v1.sql` | Admin PR #71 |
| `20261130141524_matmove_admin_kyc_deletion_payroll_permissions_v1.sql` | `20261130141524_matmove_admin_kyc_deletion_payroll_permissions_v1.sql` | Admin PR #75 |
| `20261130141941_matmove_admin_kyc_queue_pagination_v1.sql` | `20261130141941_matmove_admin_kyc_queue_pagination_v1.sql` | Admin PR #75 |
| `20261130142146_matmove_admin_kyc_queue_submissions_only_v1.sql` | `20261130142146_matmove_admin_kyc_queue_submissions_only_v1.sql` | Admin PR #75 |
| `20261130143622_matmove_admin_kyc_submitted_pending_filter_v1.sql` | `20261130143622_matmove_admin_kyc_submitted_pending_filter_v1.sql` | Admin PR #75 |
| `20261130190005_matmove_admin_report_insights_v1.sql` | `20261130190005_matmove_admin_report_insights_v1.sql` | Admin PR #78 |
| `20261130190430_matmove_admin_report_insights_metric_permission_fix_v1.sql` | `20261130190430_matmove_admin_report_insights_metric_permission_fix_v1.sql` | Admin PR #78 |
| `20261202141208_matmove_sports_competition_delete_player_edit_v1.sql` | `20261202141208_matmove_sports_competition_delete_player_edit_v1.sql` | Admin PR #80 |
| `20261202165907_matmove_event_homepage_visibility_v1.sql` | `20261202165907_matmove_event_homepage_visibility_v1.sql` | Admin PR #81 |
| `20261202170027_matmove_event_homepage_visibility_republish_fix_v1.sql` | `20261202170400_matmove_event_homepage_republish_fix_v1.sql` | Admin PR #81 |
| `20261202170144_matmove_event_homepage_artwork_upload_permission_v1.sql` | `20261202171000_matmove_event_homepage_artwork_permission_v1.sql` | Admin PR #81 |
| `20261203065308_20261203070000_matmove_sports_homepage_visibility_v1.sql` | `20261203070000_matmove_sports_homepage_visibility_v1.sql` | Admin PR #82 |
| `20261203182419_matmove_admin_commerce_travel_exports_v1.sql` | `20261203182000_matmove_admin_commerce_travel_exports_v1.sql` | Admin PR #89 |
| `20261204133902_matmove_admin_orders_permission_v1.sql` | `20261204133902_matmove_admin_orders_permission_v1.sql` | Admin PR #96 |

The Sports homepage visibility row intentionally preserves the doubled timestamp in the recorded migration name: Production records version `20261203065308` with name `20261203070000_matmove_sports_homepage_visibility_v1`.

## Five existing filename aliases normalized (four timestamp aliases plus one name alias)

These files already existed in the Customer repository. Their SQL contents were retained unchanged and the filenames were aligned to the applied Production versions:

| Applied Production version | Previous tracked filename |
|---|---|
| `20261125151604_matmove_native_push_webhook_v1.sql` | `20261125151000_matmove_native_push_webhook_v1.sql` |
| `20261207211532_matmove_driver_dispatch_rls_lockdown_v1.sql` | `20261207204000_matmove_driver_dispatch_rls_lockdown_v1.sql` |
| `20261208072712_matmove_landing_install_cards_admin_v1.sql` | `20261208100000_matmove_landing_install_cards_admin_v1.sql` |
| `20261208072715_matmove_customer_app_lock_preferences_v1.sql` | `20261208113000_matmove_customer_app_lock_preferences_v1.sql` |
| `20261126133518_matmove_efootball_gala_review_after_close_fix_v1.sql` | `20261126133518_matmove_efootball_gala_review_after_close_v1.sql` |

The eFootball row is a name-only mismatch: its 14-digit version was already correct, but the tracked filename omitted the final `fix` token present in Production's migration name. The SQL blob is preserved unchanged.

## Automated migration-manifest guard

`project/supabase/migration-manifest.json` records the read-only Production version/name snapshot captured on 2026-12-13. The manifest's `applied_count` is the number applied at capture time. Future repository migrations must also be added to the manifest; entries not yet applied at the capture point should set `applied_at_capture: false` until they are confirmed in Production.

The `check:supabase-migrations` test runs in the release CI job. It rejects malformed SQL filenames, duplicate 14-digit versions, duplicate manifest versions, missing or untracked migration files, and any filename/version/name mismatch with the committed manifest. It does not connect to Supabase or change a database.

## Safety and operating rules

- This reconciliation restores historical source files and normalizes filenames only. It does **not** execute SQL, alter the Production schema, or insert/update/delete rows in Supabase migration history.
- Do not reset, repair, replay, or reapply the 189 already-applied Production migrations.
- Do not run `supabase db push` as part of this source-recovery change.
- Any future schema change must be a separate, newly reviewed migration with its own tests and explicit approval.
- Before closing the recovery issue, verify that all 189 versions in the committed manifest match the read-only Production list exactly. Any additional repository migrations must have versions newer than the manifest snapshot and remain unapplied until separately approved; refresh the manifest after those migrations are applied to Production.
