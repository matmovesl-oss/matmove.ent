
-- Add per-competition details to support roster records entered directly by Admin.
ALTER TABLE public.matmove_sports_players
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS team_name text;

-- Allow only Sports-authorised staff to remove evidence from the private Sports bucket.
DROP POLICY IF EXISTS matmove_sports_evidence_delete ON storage.objects;
CREATE POLICY matmove_sports_evidence_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'matmove-sports-evidence' AND public.matmove_admin_can('sports'));

-- Keep the Sports snapshot usable for both application-backed and direct roster records.
CREATE OR REPLACE FUNCTION public.matmove_sports_admin_snapshot(p_competition_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.matmove_admin_can('sports') THEN
    RAISE EXCEPTION 'FORBIDDEN: Sports administrator permission required.';
  END IF;

  SELECT jsonb_build_object(
    'competitions', COALESCE((
      SELECT jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'player_count', (SELECT count(*) FROM public.matmove_sports_players p WHERE p.competition_id = c.id),
        'approved_count', (SELECT count(*) FROM public.matmove_sports_players p WHERE p.competition_id = c.id AND p.status = 'approved'),
        'match_count', (SELECT count(*) FROM public.matmove_sports_matches m WHERE m.competition_id = c.id),
        'completed_match_count', (SELECT count(*) FROM public.matmove_sports_matches m WHERE m.competition_id = c.id AND m.status = 'confirmed')
      ) ORDER BY c.created_at DESC)
      FROM public.matmove_sports_competitions c
      WHERE p_competition_id IS NULL OR c.id = p_competition_id
    ), '[]'::jsonb),
    'players', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', sp.id,
        'competition_id', sp.competition_id,
        'user_id', sp.user_id,
        'wallet_id', sp.wallet_id,
        'efootball_user_id', sp.efootball_user_id,
        'whatsapp_phone', sp.whatsapp_phone,
        'group_key', sp.group_key,
        'seed', sp.seed,
        'status', sp.status,
        'admin_note', sp.admin_note,
        'created_at', sp.created_at,
        'legal_name', COALESCE(NULLIF(a.legal_name, ''), NULLIF(sp.legal_name, '')),
        'full_name', COALESCE(
          NULLIF(a.legal_name, ''),
          NULLIF(sp.legal_name, ''),
          NULLIF(pr.full_name, ''),
          NULLIF(concat_ws(' ', pr.first_name, pr.last_name), ''),
          NULLIF(pr.email, ''),
          'MatMove player'
        ),
        'phone', COALESCE(NULLIF(a.phone, ''), NULLIF(sp.phone, ''), pr.phone_number, pr.phone),
        'email', COALESCE(NULLIF(a.email, ''), NULLIF(sp.email, ''), NULLIF(pr.email, '')),
        'team_name', COALESCE(NULLIF(a.team_name, ''), NULLIF(sp.team_name, '')),
        'kyc_status', CASE WHEN sp.user_id IS NULL THEN 'not_linked' ELSE COALESCE(pr.kyc_status, 'pending') END,
        'wallet_frozen', (COALESCE(w.is_frozen, false) OR COALESCE(pr.is_wallet_frozen, false)),
        'account_active', (
          u.id IS NOT NULL
          AND u.deleted_at IS NULL
          AND (u.banned_until IS NULL OR u.banned_until <= now())
          AND pr.account_deletion_requested_at IS NULL
        ),
        'wallet_lookup', COALESCE(
          w.monime_account_id,
          (SELECT wu.monime_account_id FROM public.wallets wu WHERE wu.user_id = sp.user_id AND wu.currency = 'USD' ORDER BY wu.created_at LIMIT 1),
          w.id::text
        ),
        'identity_verified_at', sp.identity_verified_at
      ) ORDER BY sp.created_at)
      FROM public.matmove_sports_players sp
      LEFT JOIN public.profiles pr ON pr.id = sp.user_id
      LEFT JOIN public.wallets w ON w.id = sp.wallet_id
      LEFT JOIN public.matmove_sports_applications a ON a.player_id = sp.id
      LEFT JOIN auth.users u ON u.id = sp.user_id
      WHERE p_competition_id IS NULL OR sp.competition_id = p_competition_id
    ), '[]'::jsonb),
    'rooms', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC)
      FROM public.matmove_sports_rooms r
      WHERE p_competition_id IS NULL OR r.competition_id = p_competition_id
    ), '[]'::jsonb),
    'matches', COALESCE((
      SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'player1_name', (
          SELECT COALESCE(NULLIF(pr.full_name, ''), NULLIF(concat_ws(' ', pr.first_name, pr.last_name), ''), a.legal_name, 'Player')
          FROM public.matmove_sports_players x
          LEFT JOIN public.profiles pr ON pr.id = x.user_id
          LEFT JOIN public.matmove_sports_applications a ON a.player_id = x.id
          WHERE x.id = m.player1_id
        ),
        'player2_name', (
          SELECT COALESCE(NULLIF(pr.full_name, ''), NULLIF(concat_ws(' ', pr.first_name, pr.last_name), ''), a.legal_name, 'Player')
          FROM public.matmove_sports_players x
          LEFT JOIN public.profiles pr ON pr.id = x.user_id
          LEFT JOIN public.matmove_sports_applications a ON a.player_id = x.id
          WHERE x.id = m.player2_id
        ),
        'winner_name', (
          SELECT COALESCE(NULLIF(pr.full_name, ''), NULLIF(concat_ws(' ', pr.first_name, pr.last_name), ''), a.legal_name, 'Player')
          FROM public.matmove_sports_players x
          LEFT JOIN public.profiles pr ON pr.id = x.user_id
          LEFT JOIN public.matmove_sports_applications a ON a.player_id = x.id
          WHERE x.id = m.winner_player_id
        )
      ) ORDER BY CASE m.group_key WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END, m.stage, m.match_number)
      FROM public.matmove_sports_matches m
      WHERE p_competition_id IS NULL OR m.competition_id = p_competition_id
    ), '[]'::jsonb),
    'prizes', COALESCE((
      SELECT jsonb_agg(to_jsonb(z) || jsonb_build_object(
        'player_name', (
          SELECT COALESCE(NULLIF(pr.full_name, ''), concat_ws(' ', pr.first_name, pr.last_name), 'Player')
          FROM public.matmove_sports_players x
          JOIN public.profiles pr ON pr.id = x.user_id
          WHERE x.id = z.player_id
        ),
        'wallet_id', (
          SELECT COALESCE(
            w.monime_account_id,
            (SELECT wu.monime_account_id FROM public.wallets wu WHERE wu.user_id = x.user_id AND wu.currency = 'USD' ORDER BY wu.created_at LIMIT 1),
            w.id::text
          )
          FROM public.matmove_sports_players x
          LEFT JOIN public.wallets w ON w.id = x.wallet_id
          WHERE x.id = z.player_id
        )
      ) ORDER BY z.created_at DESC)
      FROM public.matmove_sports_prizes z
      WHERE p_competition_id IS NULL OR z.competition_id = p_competition_id
    ), '[]'::jsonb),
    'stats', (
      SELECT jsonb_build_object(
        'players', (SELECT count(*) FROM public.matmove_sports_players p WHERE p_competition_id IS NULL OR p.competition_id = p_competition_id),
        'approved_players', (SELECT count(*) FROM public.matmove_sports_players p WHERE p.status = 'approved' AND (p_competition_id IS NULL OR p.competition_id = p_competition_id)),
        'pending_players', (SELECT count(*) FROM public.matmove_sports_players p WHERE p.status = 'pending_review' AND (p_competition_id IS NULL OR p.competition_id = p_competition_id)),
        'matches', (SELECT count(*) FROM public.matmove_sports_matches m WHERE p_competition_id IS NULL OR m.competition_id = p_competition_id),
        'matches_completed', (SELECT count(*) FROM public.matmove_sports_matches m WHERE m.status = 'confirmed' AND (p_competition_id IS NULL OR m.competition_id = p_competition_id)),
        'goals', (SELECT COALESCE(sum(score1 + score2), 0) FROM public.matmove_sports_matches m WHERE m.status = 'confirmed' AND (p_competition_id IS NULL OR m.competition_id = p_competition_id)),
        'prizes_paid_minor', (SELECT COALESCE(sum(amount_minor), 0) FROM public.matmove_sports_prizes z WHERE z.status = 'paid' AND (p_competition_id IS NULL OR z.competition_id = p_competition_id))
      )
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

-- Permit editing either an application-backed player or a direct Admin roster entry.
CREATE OR REPLACE FUNCTION public.matmove_sports_update_player_details(
  p_player_id uuid,
  p_legal_name text,
  p_phone text,
  p_whatsapp_phone text,
  p_email text,
  p_efootball_user_id text,
  p_team_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_competition_id uuid;
  v_application_id uuid;
  v_has_application boolean := false;
  v_player_legal_name text;
  v_player_phone text;
  v_player_whatsapp_phone text;
  v_player_email text;
  v_player_efootball_user_id text;
  v_player_team_name text;
  v_current_legal_name text;
  v_current_phone text;
  v_current_whatsapp_phone text;
  v_current_email text;
  v_current_efootball_user_id text;
  v_current_team_name text;
  v_identity_was_verified boolean := false;
  v_identity_changed boolean := false;
  v_changed_fields text[] := ARRAY[]::text[];
  v_legal_name text := btrim(coalesce(p_legal_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_whatsapp_phone text := btrim(coalesce(p_whatsapp_phone, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_efootball_user_id text := btrim(coalesce(p_efootball_user_id, ''));
  v_team_name text := btrim(coalesce(p_team_name, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.matmove_admin_can('sports') THEN
    RAISE EXCEPTION 'FORBIDDEN: Sports administrator permission required.';
  END IF;

  IF p_player_id IS NULL THEN
    RAISE EXCEPTION 'INVALID: Select a player to update.';
  END IF;

  IF char_length(v_legal_name) NOT BETWEEN 2 AND 120
     OR char_length(v_phone) NOT BETWEEN 7 AND 30
     OR char_length(v_whatsapp_phone) NOT BETWEEN 7 AND 30
     OR v_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     OR char_length(v_efootball_user_id) NOT BETWEEN 2 AND 100
     OR char_length(v_team_name) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'INVALID: Check the player name, phone numbers, email, eFootball ID and team name.';
  END IF;

  SELECT sp.competition_id, sp.legal_name, sp.phone, sp.whatsapp_phone, sp.email,
         sp.efootball_user_id, sp.team_name,
         (sp.identity_verified_at IS NOT NULL AND sp.identity_verified_by IS NOT NULL)
    INTO v_competition_id, v_player_legal_name, v_player_phone, v_player_whatsapp_phone,
         v_player_email, v_player_efootball_user_id, v_player_team_name, v_identity_was_verified
  FROM public.matmove_sports_players sp
  WHERE sp.id = p_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Sports player was not found.';
  END IF;

  SELECT a.id, a.legal_name, a.phone, a.whatsapp_phone, a.email, a.efootball_user_id, a.team_name
    INTO v_application_id, v_current_legal_name, v_current_phone, v_current_whatsapp_phone,
         v_current_email, v_current_efootball_user_id, v_current_team_name
  FROM public.matmove_sports_applications a
  WHERE a.player_id = p_player_id
    AND a.competition_id = v_competition_id
  FOR UPDATE;

  v_has_application := FOUND;

  IF NOT v_has_application THEN
    v_current_legal_name := v_player_legal_name;
    v_current_phone := v_player_phone;
    v_current_whatsapp_phone := v_player_whatsapp_phone;
    v_current_email := v_player_email;
    v_current_efootball_user_id := v_player_efootball_user_id;
    v_current_team_name := v_player_team_name;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.matmove_sports_players other_player
    WHERE other_player.competition_id = v_competition_id
      AND other_player.id <> p_player_id
      AND lower(btrim(other_player.efootball_user_id)) = lower(v_efootball_user_id)
      AND other_player.status NOT IN ('rejected', 'withdrawn')
  ) OR EXISTS (
    SELECT 1
    FROM public.matmove_sports_applications other_application
    WHERE other_application.competition_id = v_competition_id
      AND other_application.player_id IS DISTINCT FROM p_player_id
      AND lower(btrim(other_application.efootball_user_id)) = lower(v_efootball_user_id)
      AND other_application.status NOT IN ('rejected', 'withdrawn')
  ) THEN
    RAISE EXCEPTION 'ALREADY_REGISTERED: This eFootball ID is already used by another player in this competition.';
  END IF;

  v_identity_changed :=
    (v_current_legal_name IS DISTINCT FROM v_legal_name)
    OR (v_current_efootball_user_id IS DISTINCT FROM v_efootball_user_id);

  IF v_current_legal_name IS DISTINCT FROM v_legal_name THEN
    v_changed_fields := array_append(v_changed_fields, 'legal_name');
  END IF;
  IF v_current_phone IS DISTINCT FROM v_phone THEN
    v_changed_fields := array_append(v_changed_fields, 'phone');
  END IF;
  IF v_current_whatsapp_phone IS DISTINCT FROM v_whatsapp_phone THEN
    v_changed_fields := array_append(v_changed_fields, 'whatsapp_phone');
  END IF;
  IF v_current_email IS DISTINCT FROM v_email THEN
    v_changed_fields := array_append(v_changed_fields, 'email');
  END IF;
  IF v_current_efootball_user_id IS DISTINCT FROM v_efootball_user_id THEN
    v_changed_fields := array_append(v_changed_fields, 'efootball_user_id');
  END IF;
  IF v_current_team_name IS DISTINCT FROM v_team_name THEN
    v_changed_fields := array_append(v_changed_fields, 'team_name');
  END IF;

  UPDATE public.matmove_sports_players
  SET legal_name = v_legal_name,
      phone = v_phone,
      whatsapp_phone = v_whatsapp_phone,
      email = v_email,
      efootball_user_id = v_efootball_user_id,
      team_name = v_team_name,
      identity_verified_at = CASE WHEN v_identity_changed THEN NULL ELSE identity_verified_at END,
      identity_verified_by = CASE WHEN v_identity_changed THEN NULL ELSE identity_verified_by END,
      updated_at = now()
  WHERE id = p_player_id;

  IF v_has_application THEN
    UPDATE public.matmove_sports_applications
    SET legal_name = v_legal_name,
        phone = v_phone,
        whatsapp_phone = v_whatsapp_phone,
        email = v_email,
        efootball_user_id = v_efootball_user_id,
        team_name = v_team_name,
        updated_at = now()
    WHERE id = v_application_id;
  END IF;

  INSERT INTO public.admin_audit_logs(admin_id, action, resource_type, resource_id, metadata, reason)
  VALUES (
    auth.uid(),
    'SPORTS_UPDATE_PLAYER_DETAILS',
    'sports_player',
    p_player_id,
    jsonb_build_object(
      'application_id', v_application_id,
      'has_application', v_has_application,
      'changed_fields', to_jsonb(v_changed_fields),
      'identity_verification_reset', (v_identity_changed AND v_identity_was_verified)
    ),
    'Sports administrator updated player registration details'
  );

  RETURN jsonb_build_object(
    'player_id', p_player_id,
    'application_id', v_application_id,
    'saved', true,
    'standalone_roster_entry', NOT v_has_application,
    'identity_verification_reset', (v_identity_changed AND v_identity_was_verified),
    'identity_recheck_required', v_identity_changed,
    'changed_fields', to_jsonb(v_changed_fields)
  );
END;
$function$;

-- Permanently remove only Sports records belonging to the selected competition.
-- A paid or in-flight prize payout blocks deletion to protect the financial audit trail.
CREATE OR REPLACE FUNCTION public.matmove_sports_delete_competition(
  p_competition_id uuid,
  p_expected_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_competition public.matmove_sports_competitions%ROWTYPE;
  v_players_deleted integer := 0;
  v_applications_deleted integer := 0;
  v_matches_deleted integer := 0;
  v_rooms_deleted integer := 0;
  v_prizes_deleted integer := 0;
  v_screenshot_paths text[] := ARRAY[]::text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.matmove_admin_can('sports') THEN
    RAISE EXCEPTION 'FORBIDDEN: Sports administrator permission required.';
  END IF;

  IF p_competition_id IS NULL OR btrim(coalesce(p_expected_name, '')) = '' THEN
    RAISE EXCEPTION 'INVALID: Select a competition and confirm its exact name.';
  END IF;

  SELECT *
    INTO v_competition
  FROM public.matmove_sports_competitions
  WHERE id = p_competition_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Competition not found.';
  END IF;

  IF v_competition.name IS DISTINCT FROM btrim(p_expected_name) THEN
    RAISE EXCEPTION 'STALE_SELECTION: The competition name changed. Refresh and confirm the selected competition again.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.matmove_sports_prizes z
    WHERE z.competition_id = p_competition_id
      AND (lower(z.status) <> 'pending' OR nullif(btrim(coalesce(z.transaction_reference, '')), '') IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_HISTORY_PROTECTED: This competition has a completed, failed or in-flight prize transaction. Keep the competition record so its financial history remains auditable.';
  END IF;

  SELECT count(*) INTO v_players_deleted
  FROM public.matmove_sports_players
  WHERE competition_id = p_competition_id;

  SELECT count(*) INTO v_applications_deleted
  FROM public.matmove_sports_applications
  WHERE competition_id = p_competition_id;

  SELECT count(*) INTO v_matches_deleted
  FROM public.matmove_sports_matches
  WHERE competition_id = p_competition_id;

  SELECT count(*) INTO v_rooms_deleted
  FROM public.matmove_sports_rooms
  WHERE competition_id = p_competition_id;

  SELECT count(*) INTO v_prizes_deleted
  FROM public.matmove_sports_prizes
  WHERE competition_id = p_competition_id;

  SELECT COALESCE(array_agg(DISTINCT screenshot_path) FILTER (WHERE screenshot_path IS NOT NULL AND btrim(screenshot_path) <> ''), ARRAY[]::text[])
    INTO v_screenshot_paths
  FROM public.matmove_sports_matches
  WHERE competition_id = p_competition_id;

  -- Break self-references before deleting bracket rows, then remove dependent rows in FK-safe order.
  UPDATE public.matmove_sports_matches
  SET next_match_id = NULL, updated_at = now()
  WHERE competition_id = p_competition_id
    AND next_match_id IS NOT NULL;

  DELETE FROM public.matmove_sports_prizes WHERE competition_id = p_competition_id;
  DELETE FROM public.matmove_sports_matches WHERE competition_id = p_competition_id;
  DELETE FROM public.matmove_sports_applications WHERE competition_id = p_competition_id;
  DELETE FROM public.matmove_sports_rooms WHERE competition_id = p_competition_id;
  DELETE FROM public.matmove_sports_players WHERE competition_id = p_competition_id;
  DELETE FROM public.matmove_sports_competitions WHERE id = p_competition_id;

  INSERT INTO public.admin_audit_logs(admin_id, action, resource_type, resource_id, metadata, reason)
  VALUES (
    auth.uid(),
    'SPORTS_DELETE_COMPETITION',
    'sports_competition',
    p_competition_id,
    jsonb_build_object(
      'competition_name', v_competition.name,
      'players_deleted', v_players_deleted,
      'applications_deleted', v_applications_deleted,
      'matches_deleted', v_matches_deleted,
      'rooms_deleted', v_rooms_deleted,
      'prizes_deleted', v_prizes_deleted,
      'evidence_files_to_remove', cardinality(v_screenshot_paths)
    ),
    'Sports administrator permanently deleted a competition and its linked Sports records'
  );

  RETURN jsonb_build_object(
    'competition_id', p_competition_id,
    'competition_name', v_competition.name,
    'players_deleted', v_players_deleted,
    'applications_deleted', v_applications_deleted,
    'matches_deleted', v_matches_deleted,
    'rooms_deleted', v_rooms_deleted,
    'prizes_deleted', v_prizes_deleted,
    'screenshot_paths', to_jsonb(v_screenshot_paths)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.matmove_sports_delete_competition(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.matmove_sports_delete_competition(uuid, text) TO authenticated;
