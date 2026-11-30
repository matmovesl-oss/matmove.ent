-- Admin-managed edits for Sports player registration details.
-- Keep these fields scoped to the Sports application; never rewrite the global
-- MatMove profile record from this workflow.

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
  v_current_legal_name text;
  v_current_efootball_user_id text;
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

  SELECT sp.competition_id, sp.efootball_user_id,
         (sp.identity_verified_at IS NOT NULL AND sp.identity_verified_by IS NOT NULL)
    INTO v_competition_id, v_current_efootball_user_id, v_identity_was_verified
  FROM public.matmove_sports_players sp
  WHERE sp.id = p_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Sports player was not found.';
  END IF;

  SELECT a.id, a.legal_name
    INTO v_application_id, v_current_legal_name
  FROM public.matmove_sports_applications a
  WHERE a.player_id = p_player_id
    AND a.competition_id = v_competition_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND: This player has no linked Sports application details to update.';
  END IF;

  v_identity_changed :=
    (v_current_legal_name IS DISTINCT FROM v_legal_name)
    OR (v_current_efootball_user_id IS DISTINCT FROM v_efootball_user_id);

  IF v_current_legal_name IS DISTINCT FROM v_legal_name THEN
    v_changed_fields := array_append(v_changed_fields, 'legal_name');
  END IF;
  IF v_phone IS DISTINCT FROM (SELECT a.phone FROM public.matmove_sports_applications a WHERE a.id = v_application_id) THEN
    v_changed_fields := array_append(v_changed_fields, 'phone');
  END IF;
  IF v_whatsapp_phone IS DISTINCT FROM (SELECT a.whatsapp_phone FROM public.matmove_sports_applications a WHERE a.id = v_application_id) THEN
    v_changed_fields := array_append(v_changed_fields, 'whatsapp_phone');
  END IF;
  IF v_email IS DISTINCT FROM (SELECT a.email FROM public.matmove_sports_applications a WHERE a.id = v_application_id) THEN
    v_changed_fields := array_append(v_changed_fields, 'email');
  END IF;
  IF v_current_efootball_user_id IS DISTINCT FROM v_efootball_user_id THEN
    v_changed_fields := array_append(v_changed_fields, 'efootball_user_id');
  END IF;
  IF v_team_name IS DISTINCT FROM (SELECT a.team_name FROM public.matmove_sports_applications a WHERE a.id = v_application_id) THEN
    v_changed_fields := array_append(v_changed_fields, 'team_name');
  END IF;

  UPDATE public.matmove_sports_applications
  SET legal_name = v_legal_name,
      phone = v_phone,
      whatsapp_phone = v_whatsapp_phone,
      email = v_email,
      efootball_user_id = v_efootball_user_id,
      team_name = v_team_name,
      updated_at = now()
  WHERE id = v_application_id;

  UPDATE public.matmove_sports_players
  SET efootball_user_id = v_efootball_user_id,
      whatsapp_phone = v_whatsapp_phone,
      identity_verified_at = CASE WHEN v_identity_changed THEN NULL ELSE identity_verified_at END,
      identity_verified_by = CASE WHEN v_identity_changed THEN NULL ELSE identity_verified_by END,
      updated_at = now()
  WHERE id = p_player_id;

  INSERT INTO public.admin_audit_logs(
    admin_id, action, resource_type, resource_id, metadata, reason
  )
  VALUES (
    auth.uid(),
    'SPORTS_UPDATE_PLAYER_DETAILS',
    'sports_player',
    p_player_id,
    jsonb_build_object(
      'application_id', v_application_id,
      'changed_fields', to_jsonb(v_changed_fields),
      'identity_verification_reset', (v_identity_changed AND v_identity_was_verified)
    ),
    'Sports administrator updated player registration details'
  );

  RETURN jsonb_build_object(
    'player_id', p_player_id,
    'application_id', v_application_id,
    'saved', true,
    'identity_verification_reset', (v_identity_changed AND v_identity_was_verified),
    'identity_recheck_required', v_identity_changed
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.matmove_sports_update_player_details(uuid, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.matmove_sports_update_player_details(uuid, text, text, text, text, text, text)
  TO authenticated;
