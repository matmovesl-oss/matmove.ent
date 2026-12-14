-- Give Sports admins explicit control over whether a competition appears on the customer landing page.
-- New competitions are internal by default. Hiding a competition never deletes player, application or payment records.

ALTER TABLE public.matmove_sports_competitions
  ADD COLUMN IF NOT EXISTS publish_to_homepage boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.matmove_sports_competitions.publish_to_homepage IS
  'When true, a Registration or In Progress competition is included in the public MatMove landing-page feed. Independent of competition lifecycle and deletion.';

-- The original eFootball Gala card is removed from the customer landing page while its seven applications and roster are preserved.
UPDATE public.matmove_sports_competitions
SET publish_to_homepage = false,
    updated_at = now()
WHERE name = 'MatMove eFootball Gala — Season 1'
  AND game_name ILIKE '%efootball%';

CREATE OR REPLACE FUNCTION public.matmove_sports_public_registration_info()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_competitions jsonb := '[]'::jsonb;
  v_primary jsonb;
  v_registration_open boolean := false;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'game_name', c.game_name,
        'status', c.status,
        'capacity', c.capacity,
        'registration_opens_at', c.registration_opens_at,
        'registration_closes_at', c.registration_closes_at,
        'starts_at', c.starts_at,
        'ends_at', c.ends_at,
        'entry_fee_minor', c.entry_fee_minor,
        'prize_minor', c.prize_minor,
        'registration_open',
          c.status = 'registration'
          AND c.registration_opens_at <= now()
          AND (c.registration_closes_at IS NULL OR c.registration_closes_at > now()),
        'message',
          CASE
            WHEN c.status = 'in_progress' THEN 'This competition is in progress. Registration is closed.'
            WHEN c.registration_opens_at > now() THEN 'Registration has not opened yet.'
            WHEN c.registration_closes_at IS NOT NULL AND c.registration_closes_at <= now() THEN 'Registration is closed.'
            ELSE 'Registration is open.'
          END
      )
      ORDER BY
        CASE WHEN c.status = 'registration' THEN 0 ELSE 1 END,
        COALESCE(c.starts_at, c.registration_opens_at),
        c.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_competitions
  FROM (
    SELECT *
    FROM public.matmove_sports_competitions
    WHERE status IN ('registration', 'in_progress')
      AND publish_to_homepage IS TRUE
    ORDER BY
      CASE WHEN status = 'registration' THEN 0 ELSE 1 END,
      COALESCE(starts_at, registration_opens_at),
      created_at DESC
    LIMIT 20
  ) c;

  IF jsonb_array_length(v_competitions) = 0 THEN
    RETURN jsonb_build_object(
      'gala_name', NULL,
      'competition', NULL,
      'competitions', '[]'::jsonb,
      'registration_open', false,
      'message', 'There are no published sports competitions at the moment.'
    );
  END IF;

  v_primary := v_competitions -> 0;
  v_registration_open := COALESCE((v_primary ->> 'registration_open')::boolean, false);

  RETURN jsonb_build_object(
    'gala_name', v_primary ->> 'name',
    'competition', v_primary,
    'competitions', v_competitions,
    'registration_open', v_registration_open,
    'message', COALESCE(v_primary ->> 'message', 'Registration is currently closed.')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.matmove_sports_set_homepage_visibility(
  p_competition_id uuid,
  p_publish boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_name text;
  v_status text;
  v_previous boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.matmove_admin_can('sports') THEN
    RAISE EXCEPTION 'FORBIDDEN: Sports administrator permission required.';
  END IF;

  IF p_competition_id IS NULL OR p_publish IS NULL THEN
    RAISE EXCEPTION 'INVALID: Select a competition and choose its homepage visibility.';
  END IF;

  SELECT name, status, publish_to_homepage
    INTO v_name, v_status, v_previous
  FROM public.matmove_sports_competitions
  WHERE id = p_competition_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Competition not found.';
  END IF;

  IF p_publish IS TRUE AND v_status NOT IN ('registration', 'in_progress') THEN
    RAISE EXCEPTION 'NOT_PUBLISHABLE: Only Registration or In Progress competitions can be published.';
  END IF;

  UPDATE public.matmove_sports_competitions
  SET publish_to_homepage = p_publish,
      updated_at = now()
  WHERE id = p_competition_id;

  IF v_previous IS DISTINCT FROM p_publish THEN
    INSERT INTO public.admin_audit_logs(admin_id, action, resource_type, resource_id, metadata, reason)
    VALUES (
      auth.uid(),
      CASE WHEN p_publish THEN 'SPORTS_HOMEPAGE_PUBLISH' ELSE 'SPORTS_HOMEPAGE_UNPUBLISH' END,
      'sports_competition',
      p_competition_id,
      jsonb_build_object(
        'competition_name', v_name,
        'competition_status', v_status,
        'publish_to_homepage', p_publish
      ),
      CASE WHEN p_publish
        THEN 'Sports administrator published the competition on the customer landing page'
        ELSE 'Sports administrator removed the competition from the customer landing page without deleting competition records'
      END
    );
  END IF;

  RETURN jsonb_build_object(
    'competition_id', p_competition_id,
    'competition_name', v_name,
    'status', v_status,
    'publish_to_homepage', p_publish
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.matmove_sports_set_homepage_visibility(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.matmove_sports_set_homepage_visibility(uuid, boolean) TO authenticated;
