-- Treat a real 'submitted' KYC profile state as Pending in Admin queue filters and counters.
CREATE OR REPLACE FUNCTION public.matmove_admin_kyc_queue_page(p_status text DEFAULT 'pending'::text, p_role text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.matmove_admin_any(ARRAY['kyc']::text[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: KYC review access is required.';
  END IF;

  IF p_status NOT IN ('all','pending','approved','rejected','resubmission_required')
     OR p_role NOT IN ('all','rider','driver','merchant')
     OR v_limit NOT BETWEEN 1 AND 100
     OR v_offset NOT BETWEEN 0 AND 100000 THEN
    RAISE EXCEPTION 'INVALID: KYC queue filters are invalid.';
  END IF;

  SELECT count(*)::integer
  INTO v_total
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT sub.*
    FROM public.kyc_submissions sub
    WHERE sub.profile_id=p.id
      AND sub.target_role::text=p.role::text
    ORDER BY sub.created_at DESC, sub.id DESC
    LIMIT 1
  ) s ON true
  WHERE p.role::text IN ('rider','driver','merchant')
    AND s.id IS NOT NULL
    AND (p_role='all' OR p.role::text=p_role)
    AND (p_status='all' OR case when p.kyc_status::text='submitted' then 'pending' else coalesce(p.kyc_status::text,'pending') end=p_status)
    AND (
      v_search=''
      OR concat_ws(' ',p.full_name,p.first_name,p.last_name,p.email,p.phone,p.phone_number) ILIKE '%'||v_search||'%'
    );

  SELECT coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  INTO v_status_counts
  FROM (
    SELECT case when p.kyc_status::text='submitted' then 'pending' else coalesce(p.kyc_status::text,'pending') end AS status, count(*)::integer AS total
    FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT sub.*
    FROM public.kyc_submissions sub
    WHERE sub.profile_id=p.id
      AND sub.target_role::text=p.role::text
    ORDER BY sub.created_at DESC, sub.id DESC
    LIMIT 1
  ) s ON true
    WHERE p.role::text IN ('rider','driver','merchant')
      AND s.id IS NOT NULL
      AND (p_role='all' OR p.role::text=p_role)
      AND (
        v_search=''
        OR concat_ws(' ',p.full_name,p.first_name,p.last_name,p.email,p.phone,p.phone_number) ILIKE '%'||v_search||'%'
      )
    GROUP BY case when p.kyc_status::text='submitted' then 'pending' else coalesce(p.kyc_status::text,'pending') end
  ) counts;

  SELECT coalesce(jsonb_agg(q.row_value ORDER BY q.sort_at DESC NULLS LAST, q.profile_id DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      jsonb_build_object(
        'id',p.id,
        'profile_id',p.id,
        'submission_id',s.id,
        'target_role',p.role,
        'status',case when p.kyc_status::text='submitted' then 'pending' else coalesce(p.kyc_status::text,'pending') end,
        'rejection_reason',coalesce(p.kyc_rejection_reason,s.rejection_reason),
        'submitted_at',s.submitted_at,
        'created_at',p.created_at,
        'profile',to_jsonb(p)-'passcode'
      ) AS row_value,
      coalesce(s.submitted_at,p.updated_at,p.created_at) AS sort_at,
      p.id AS profile_id
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT sub.*
      FROM public.kyc_submissions sub
      WHERE sub.profile_id=p.id
        AND sub.target_role::text=p.role::text
      ORDER BY sub.created_at DESC, sub.id DESC
      LIMIT 1
    ) s ON true
    WHERE p.role::text IN ('rider','driver','merchant')
      AND s.id IS NOT NULL
      AND (p_role='all' OR p.role::text=p_role)
      AND (p_status='all' OR case when p.kyc_status::text='submitted' then 'pending' else coalesce(p.kyc_status::text,'pending') end=p_status)
      AND (
        v_search=''
        OR concat_ws(' ',p.full_name,p.first_name,p.last_name,p.email,p.phone,p.phone_number) ILIKE '%'||v_search||'%'
      )
    ORDER BY coalesce(s.submitted_at,p.updated_at,p.created_at) DESC NULLS LAST, p.id DESC
    LIMIT v_limit OFFSET v_offset
  ) q;

  RETURN jsonb_build_object(
    'rows',v_rows,
    'total_count',v_total,
    'status_counts',v_status_counts,
    'has_more',(v_offset+jsonb_array_length(v_rows))<v_total
  );
END;
$function$
;
