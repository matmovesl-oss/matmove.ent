-- Allow Admin-recorded eFootball players to enter before they have a MatMove wallet.
alter table public.matmove_sports_applications alter column user_id drop not null;
alter table public.matmove_sports_applications alter column wallet_id drop not null;
alter table public.matmove_sports_players alter column user_id drop not null;
alter table public.matmove_sports_players alter column wallet_id drop not null;

alter table public.matmove_sports_applications
  drop constraint if exists matmove_sports_applications_wallet_link_pair_check;
alter table public.matmove_sports_applications
  add constraint matmove_sports_applications_wallet_link_pair_check
  check ((user_id is null and wallet_id is null) or (user_id is not null and wallet_id is not null));

alter table public.matmove_sports_players
  drop constraint if exists matmove_sports_players_wallet_link_pair_check;
alter table public.matmove_sports_players
  add constraint matmove_sports_players_wallet_link_pair_check
  check ((user_id is null and wallet_id is null) or (user_id is not null and wallet_id is not null));

alter table public.matmove_sports_players
  add column if not exists identity_verified_at timestamptz,
  add column if not exists identity_verified_by uuid references auth.users(id);

create unique index if not exists matmove_sports_applications_active_efootball_id_uidx
  on public.matmove_sports_applications (competition_id, lower(btrim(efootball_user_id)))
  where status not in ('rejected','withdrawn');

create unique index if not exists matmove_sports_players_active_efootball_id_uidx
  on public.matmove_sports_players (competition_id, lower(btrim(efootball_user_id)))
  where status not in ('rejected','withdrawn');

CREATE OR REPLACE FUNCTION public.matmove_sports_application_admin_action(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_competition_id uuid := nullif(p_payload->>'competition_id', '')::uuid;
  v_application_id uuid := nullif(p_payload->>'application_id', '')::uuid;
  v_application public.matmove_sports_applications%rowtype;
  v_wallet_id uuid;
  v_user_id uuid;
  v_wallet_matches integer;
  v_kyc text;
  v_profile_frozen boolean;
  v_wallet_frozen boolean;
  v_deletion_requested_at timestamptz;
  v_deleted_at timestamptz;
  v_banned_until timestamptz;
  v_approved_count integer;
  v_player_id uuid;
  v_legal_name text := btrim(coalesce(p_payload->>'legal_name', ''));
  v_phone text := btrim(coalesce(p_payload->>'phone', ''));
  v_whatsapp text := btrim(coalesce(p_payload->>'whatsapp_phone', ''));
  v_email text := lower(btrim(coalesce(p_payload->>'email', '')));
  v_efootball_id text := btrim(coalesce(p_payload->>'efootball_user_id', ''));
  v_team_name text := btrim(coalesce(p_payload->>'team_name', ''));
  v_wallet_lookup text := lower(regexp_replace(btrim(coalesce(p_payload->>'wallet_lookup', '')), '[[:space:]]+', '', 'g'));
  v_note text := left(btrim(coalesce(p_payload->>'note', '')), 500);
  v_result jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_can('sports') then
    raise exception 'FORBIDDEN: Sports administrator permission required.';
  end if;

  if p_action not in ('manual_submit', 'approve', 'reject', 'request_info') then
    raise exception 'INVALID: Unsupported Gala application action.';
  end if;

  if p_action = 'manual_submit' then
    if char_length(v_legal_name) not between 2 and 120
       or char_length(v_phone) not between 7 and 30
       or char_length(v_whatsapp) not between 7 and 30
       or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       or char_length(v_efootball_id) not between 2 and 100
       or char_length(v_team_name) not between 2 and 100
       or (v_wallet_lookup <> '' and char_length(v_wallet_lookup) not between 4 and 200)
       or p_payload->>'terms_accepted' is distinct from 'true'
       or p_payload->>'rules_accepted' is distinct from 'true' then
      raise exception 'INVALID: Complete every required detail and confirm that the player accepted both documents.';
    end if;

    if v_wallet_lookup <> '' then
    -- Accept either the player's SLE or USD MatMove wallet ID, including the FAC account ID shown in the Customer app.
    -- Resolve the account first, then always link the SLE wallet because Gala prizes are paid in SLE.
    select count(*) into v_wallet_matches
    from public.wallets w
    where lower(w.id::text) = v_wallet_lookup
       or lower(coalesce(w.monime_account_id, '')) = v_wallet_lookup;

    if v_wallet_matches = 0 then
      raise exception 'WALLET_NOT_FOUND: No MatMove wallet matches that ID. Copy the Wallet ID from the player''s MatMove app and try again.';
    elsif v_wallet_matches > 1 then
      raise exception 'WALLET_AMBIGUOUS: This Wallet ID matches more than one account and needs further verification.';
    end if;

    select w.user_id into v_user_id
    from public.wallets w
    where lower(w.id::text) = v_wallet_lookup
       or lower(coalesce(w.monime_account_id, '')) = v_wallet_lookup
    limit 1;

    select w.id, coalesce(w.is_frozen, false),
           coalesce(p.is_wallet_frozen, false), p.kyc_status,
           p.account_deletion_requested_at, u.deleted_at, u.banned_until
    into v_wallet_id, v_wallet_frozen, v_profile_frozen,
         v_kyc, v_deletion_requested_at, v_deleted_at, v_banned_until
    from public.wallets w
    join public.profiles p on p.id = w.user_id
    join auth.users u on u.id = p.id
    where w.user_id = v_user_id
      and w.currency = 'SLE'
    order by w.created_at asc
    limit 1;

    if not found then
      raise exception 'SLE_WALLET_REQUIRED: This MatMove account does not have an SLE wallet yet. The player must create or activate an SLE wallet before joining this SLE-prize competition.';
    end if;

    if v_user_id is null or v_deleted_at is not null
       or (v_banned_until is not null and v_banned_until > now())
       or v_deletion_requested_at is not null then
      raise exception 'ACCOUNT_INACTIVE: The wallet must belong to an active MatMove account.';
    end if;
    if lower(coalesce(v_kyc, 'pending')) <> 'approved' then
      raise exception 'KYC_REQUIRED: The MatMove account KYC must be approved.';
    end if;
    if v_wallet_frozen or v_profile_frozen then
      raise exception 'WALLET_FROZEN: The MatMove SLE wallet must be active and not frozen.';
    end if;

    end if;

    if not exists (
      select 1 from public.matmove_sports_competitions c
      where c.id = v_competition_id
        and c.status = 'registration'
        and c.registration_opens_at <= now()
        and (c.registration_closes_at is null or c.registration_closes_at > now())
    ) then
      raise exception 'REGISTRATION_CLOSED: This competition is not accepting applications.';
    end if;

    if exists (
      select 1 from public.matmove_sports_players p
      where p.competition_id = v_competition_id
        and p.user_id = v_user_id
        and p.status not in ('rejected', 'withdrawn')
    ) then
      raise exception 'ALREADY_REGISTERED: This MatMove account is already on the player roster.';
    end if;

    if exists (
      select 1 from public.matmove_sports_applications a
      where a.competition_id = v_competition_id
        and lower(btrim(a.efootball_user_id)) = lower(btrim(v_efootball_id))
        and a.status not in ('rejected', 'withdrawn')
        and a.id <> coalesce(v_application_id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) or exists (
      select 1 from public.matmove_sports_players p
      where p.competition_id = v_competition_id
        and lower(btrim(p.efootball_user_id)) = lower(btrim(v_efootball_id))
        and p.status not in ('rejected', 'withdrawn')
    ) then
      raise exception 'ALREADY_REGISTERED: This eFootball ID is already registered in this competition.';
    end if;

    insert into public.matmove_sports_applications(
      competition_id, user_id, wallet_id, legal_name, country, phone,
      whatsapp_phone, email, efootball_user_id, team_name,
      terms_accepted, rules_accepted, source, status, created_by
    ) values (
      v_competition_id, v_user_id, v_wallet_id, v_legal_name, 'Sierra Leone',
      v_phone, v_whatsapp, v_email, v_efootball_id, v_team_name,
      true, true, 'admin_manual', 'submitted', auth.uid()
    )
    returning id, jsonb_build_object('reference_code', reference_code) into v_application_id, v_result;

    v_result := jsonb_build_object(
      'application_id', v_application_id,
      'reference_code', v_result->>'reference_code',
      'status', 'submitted',
      'source', 'admin_manual'
    );

  else
    perform 1
    from public.matmove_sports_competitions
    where id = v_competition_id
    for update;

    select * into v_application
    from public.matmove_sports_applications
    where id = v_application_id
      and competition_id = v_competition_id
    for update;

    if not found then
      raise exception 'NOT_FOUND: Gala application was not found.';
    end if;

    if exists (
      select 1 from public.matmove_sports_matches
      where competition_id = v_competition_id
    ) or not exists (
      select 1 from public.matmove_sports_competitions
      where id = v_competition_id
        and status in ('draft', 'registration')
    ) then
      raise exception 'LOCKED: Application review is closed because the tournament bracket has started.';
    end if;

    if p_action = 'approve' then
      if v_application.status not in ('submitted', 'needs_info') then
        raise exception 'INVALID: Only submitted applications can be approved.';
      end if;

      if v_application.user_id is not null then
      select w.id, w.user_id, coalesce(w.is_frozen, false),
             coalesce(p.is_wallet_frozen, false), p.kyc_status,
             p.account_deletion_requested_at, u.deleted_at, u.banned_until
      into v_wallet_id, v_user_id, v_wallet_frozen, v_profile_frozen,
           v_kyc, v_deletion_requested_at, v_deleted_at, v_banned_until
      from public.wallets w
      join public.profiles p on p.id = w.user_id
      join auth.users u on u.id = p.id
      where w.id = v_application.wallet_id
        and w.currency = 'SLE'
      for update of w;

      if v_user_id is distinct from v_application.user_id
         or v_deleted_at is not null
         or (v_banned_until is not null and v_banned_until > now())
         or v_deletion_requested_at is not null then
        raise exception 'ACCOUNT_INACTIVE: The linked MatMove account is no longer active.';
      end if;
      if lower(coalesce(v_kyc, 'pending')) <> 'approved' then
        raise exception 'KYC_REQUIRED: MatMove KYC must still be approved at the time of approval.';
      end if;
      if v_wallet_frozen or v_profile_frozen then
        raise exception 'WALLET_FROZEN: The linked MatMove SLE wallet is frozen.';
      end if;

      end if;

      select count(*) into v_approved_count
      from public.matmove_sports_players p
      where p.competition_id = v_competition_id
        and p.status = 'approved'
        and (v_application.user_id is null or p.user_id <> v_application.user_id);

      if v_approved_count >= 16 then
        raise exception 'CAPACITY_REACHED: All 16 Gala player places have been approved.';
      end if;

      if exists (
        select 1 from public.matmove_sports_players p
        where p.competition_id = v_competition_id
          and lower(btrim(p.efootball_user_id)) = lower(btrim(v_application.efootball_user_id))
          and p.status not in ('rejected', 'withdrawn')
      ) then
        raise exception 'ALREADY_REGISTERED: This eFootball ID is already on the player roster.';
      end if;

      insert into public.matmove_sports_players(
        competition_id, user_id, wallet_id, efootball_user_id,
        whatsapp_phone, status, created_by, identity_verified_at, identity_verified_by
      ) values (
        v_competition_id, v_application.user_id, v_application.wallet_id,
        v_application.efootball_user_id, v_application.whatsapp_phone,
        'approved', auth.uid(),
        null,
        null
      )
      on conflict (competition_id, user_id) do update
      set wallet_id = excluded.wallet_id,
          efootball_user_id = excluded.efootball_user_id,
          whatsapp_phone = excluded.whatsapp_phone,
          status = 'approved',
          identity_verified_at = coalesce(excluded.identity_verified_at, public.matmove_sports_players.identity_verified_at),
          identity_verified_by = coalesce(excluded.identity_verified_by, public.matmove_sports_players.identity_verified_by),
          admin_note = null,
          updated_at = now()
      returning id into v_player_id;

      update public.matmove_sports_applications
      set status = 'approved',
          player_id = v_player_id,
          admin_note = null,
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          updated_at = now()
      where id = v_application_id;

      v_result := jsonb_build_object(
        'application_id', v_application_id,
        'player_id', v_player_id,
        'status', 'approved'
      );

    elsif p_action = 'reject' then
      if v_application.status not in ('submitted', 'needs_info') then
        raise exception 'INVALID: Only pending applications can be rejected.';
      end if;
      update public.matmove_sports_applications
      set status = 'rejected',
          admin_note = coalesce(nullif(v_note, ''), 'Application not approved. Contact MatMove for assistance.'),
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          updated_at = now()
      where id = v_application_id;
      v_result := jsonb_build_object('application_id', v_application_id, 'status', 'rejected');

    elsif p_action = 'request_info' then
      if v_application.status not in ('submitted', 'needs_info') then
        raise exception 'INVALID: Only pending applications can be returned for more information.';
      end if;
      update public.matmove_sports_applications
      set status = 'needs_info',
          admin_note = coalesce(nullif(v_note, ''), 'Please update the requested information and resubmit your application.'),
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          updated_at = now()
      where id = v_application_id;
      v_result := jsonb_build_object('application_id', v_application_id, 'status', 'needs_info');
    end if;
  end if;

  insert into public.admin_audit_logs(admin_id, action, resource_type, resource_id, metadata, reason)
  values (
    auth.uid(),
    'SPORTS_GALA_' || upper(p_action),
    'sports_application',
    coalesce(v_application_id, null),
    jsonb_build_object('action', p_action, 'result', v_result, 'competition_id', v_competition_id),
    nullif(v_note, '')
  );

  return v_result;
end;
$function$;


CREATE OR REPLACE FUNCTION public.matmove_sports_admin_action(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_comp uuid;
  v_player uuid;
  v_user uuid;
  v_wallet uuid;
  v_kyc text;
  v_frozen boolean;
  v_wallet_matches integer;
  v_wallet_lookup text;
  v_existing_user uuid;
  v_existing_wallet uuid;
  v_identity_verified_at timestamptz;
  v_identity_verified_by uuid;
  v_profile_frozen boolean;
  v_deletion_requested_at timestamptz;
  v_account_deleted_at timestamptz;
  v_banned_until timestamptz;
  v_group text;
  v_seed integer;
  v_players uuid[];
  v_qf uuid[];
  v_sf uuid[];
  v_group_final uuid;
  v_group_final_a uuid;
  v_group_final_b uuid;
  v_grand uuid;
  v_p1 uuid;
  v_p2 uuid;
  v_match public.matmove_sports_matches%rowtype;
  v_score1 integer;
  v_score2 integer;
  v_penalty1 integer;
  v_penalty2 integer;
  v_winner uuid;
  v_result jsonb := '{}'::jsonb;
  v_room_key text;
  v_status text;
  i integer;
begin
  if auth.uid() is null or not public.matmove_admin_can('sports') then
    raise exception 'FORBIDDEN: Sports administrator permission required.';
  end if;

  if p_action not in ('create_competition','update_competition','add_player','approve_player','reject_player','assign_player','generate_bracket','record_result','confirm_result','dispute_result','save_room','save_prize','link_player_wallet') then
    raise exception 'INVALID: Unsupported Sports action.';
  end if;

  if p_payload ? 'competition_id' then v_comp := nullif(p_payload->>'competition_id','')::uuid; end if;

  if p_action='create_competition' then
    insert into public.matmove_sports_competitions(
      name,game_name,capacity,status,entry_fee_minor,prize_minor,registration_closes_at,starts_at,created_by
    ) values (
      trim(p_payload->>'name'),
      coalesce(nullif(trim(p_payload->>'game_name'),''),'eFootball Mobile'),
      16,
      coalesce(nullif(p_payload->>'status',''),'draft'),
      case when coalesce(p_payload->>'entry_fee_minor','') ~ '^[0-9]+$' then (p_payload->>'entry_fee_minor')::bigint else null end,
      case when coalesce(p_payload->>'prize_minor','') ~ '^[0-9]+$' then (p_payload->>'prize_minor')::bigint else null end,
      nullif(p_payload->>'registration_closes_at','')::timestamptz,
      nullif(p_payload->>'starts_at','')::timestamptz,
      auth.uid()
    ) returning id into v_comp;
    v_result:=jsonb_build_object('competition_id',v_comp);

  elsif p_action='update_competition' then
    update public.matmove_sports_competitions set
      name=coalesce(nullif(trim(p_payload->>'name'),''),name),
      game_name=coalesce(nullif(trim(p_payload->>'game_name'),''),game_name),
      status=coalesce(nullif(p_payload->>'status',''),status),
      entry_fee_minor=case when p_payload ? 'entry_fee_minor' then nullif(p_payload->>'entry_fee_minor','')::bigint else entry_fee_minor end,
      prize_minor=case when p_payload ? 'prize_minor' then nullif(p_payload->>'prize_minor','')::bigint else prize_minor end,
      registration_closes_at=case when p_payload ? 'registration_closes_at' then nullif(p_payload->>'registration_closes_at','')::timestamptz else registration_closes_at end,
      starts_at=case when p_payload ? 'starts_at' then nullif(p_payload->>'starts_at','')::timestamptz else starts_at end,
      updated_at=now()
    where id=v_comp;
    if not found then raise exception 'NOT_FOUND: Competition not found.'; end if;
    v_result:=jsonb_build_object('competition_id',v_comp);

  elsif p_action='add_player' then
    select w.id,w.user_id,coalesce(pr.kyc_status,'pending'),
      (coalesce(w.is_frozen,false) or coalesce(pr.is_wallet_frozen,false))
    into v_wallet,v_user,v_kyc,v_frozen
    from public.wallets w join public.profiles pr on pr.id=w.user_id
    where w.currency='SLE'
      and (w.id::text=trim(p_payload->>'wallet_lookup') or w.monime_account_id=trim(p_payload->>'wallet_lookup'))
    order by w.created_at asc limit 1;
    if not found then raise exception 'NOT_FOUND: MatMove Wallet ID was not found.'; end if;
    if v_comp is null or not exists(select 1 from public.matmove_sports_competitions c where c.id=v_comp and c.status in ('draft','registration')) then
      raise exception 'INVALID: Choose a competition that is still accepting registrations.';
    end if;
    if exists(select 1 from public.matmove_sports_players where competition_id=v_comp and user_id=v_user) then
      raise exception 'CONFLICT: This MatMove account is already registered in this competition.';
    end if;
    insert into public.matmove_sports_players(competition_id,user_id,wallet_id,efootball_user_id,whatsapp_phone,group_key,seed,status,created_by)
    values(v_comp,v_user,v_wallet,trim(p_payload->>'efootball_user_id'),trim(p_payload->>'whatsapp_phone'),
      case when p_payload->>'group_key' in ('A','B') then p_payload->>'group_key' else null end,
      case when coalesce(p_payload->>'seed','') ~ '^[1-8]$' then (p_payload->>'seed')::integer else null end,
      'pending_review',auth.uid()) returning id into v_player;
    v_result:=jsonb_build_object('player_id',v_player,'user_id',v_user,'kyc_status',v_kyc,'wallet_frozen',v_frozen);

  elsif p_action='approve_player' then
    v_player:=nullif(p_payload->>'player_id','')::uuid;
    select sp.user_id,sp.wallet_id into v_user,v_wallet from public.matmove_sports_players sp where sp.id=v_player and sp.competition_id=v_comp for update;
    if not found then raise exception 'NOT_FOUND: Player registration not found.'; end if;
    if not exists(select 1 from public.matmove_sports_competitions where id=v_comp and status in ('draft','registration')) or exists(select 1 from public.matmove_sports_matches where competition_id=v_comp) then
      raise exception 'LOCKED: Player approval is closed because the tournament bracket has started.';
    end if;
    select coalesce(pr.kyc_status,'pending'),(coalesce(pr.is_wallet_frozen,false) or coalesce(w.is_frozen,false))
      into v_kyc,v_frozen from public.profiles pr join public.wallets w on w.id=v_wallet where pr.id=v_user;
    if lower(v_kyc)<>'approved' then raise exception 'INELIGIBLE: MatMove KYC must already be approved.'; end if;
    if v_frozen then raise exception 'INELIGIBLE: This MatMove wallet is frozen.'; end if;
    update public.matmove_sports_players set status='approved',updated_at=now() where id=v_player;
    v_result:=jsonb_build_object('player_id',v_player,'status','approved');

  elsif p_action='link_player_wallet' then
    v_player:=nullif(p_payload->>'player_id','')::uuid;
    v_wallet_lookup:=lower(regexp_replace(btrim(coalesce(p_payload->>'wallet_lookup','')),'[[:space:]]+','','g'));
    if v_comp is null or v_player is null then
      raise exception 'INVALID: Select a competition and player before linking a wallet.';
    end if;
    if char_length(v_wallet_lookup) not between 4 and 200 then
      raise exception 'INVALID: Enter a valid SLE or USD MatMove Wallet ID.';
    end if;
    if p_payload->>'identity_verified' is distinct from 'true' then
      raise exception 'IDENTITY_CHECK_REQUIRED: Confirm that you checked this player against the MatMove account and identity documents.';
    end if;

    select count(*) into v_wallet_matches
    from public.wallets w
    where lower(w.id::text)=v_wallet_lookup
       or lower(coalesce(w.monime_account_id,''))=v_wallet_lookup;
    if v_wallet_matches=0 then
      raise exception 'WALLET_NOT_FOUND: No MatMove wallet matches that ID. Use the Wallet ID shown in the player''s MatMove app.';
    elsif v_wallet_matches>1 then
      raise exception 'WALLET_AMBIGUOUS: This Wallet ID matches more than one account and needs further verification.';
    end if;

    select w.user_id into v_user
    from public.wallets w
    where lower(w.id::text)=v_wallet_lookup
       or lower(coalesce(w.monime_account_id,''))=v_wallet_lookup
    limit 1;

    select w.id,w.user_id,coalesce(pr.kyc_status,'pending'),
      (coalesce(w.is_frozen,false) or coalesce(pr.is_wallet_frozen,false)),
      pr.account_deletion_requested_at,u.deleted_at,u.banned_until
    into v_wallet,v_user,v_kyc,v_frozen,v_deletion_requested_at,v_account_deleted_at,v_banned_until
    from public.wallets w
    join public.profiles pr on pr.id=w.user_id
    join auth.users u on u.id=w.user_id
    where w.user_id=v_user and w.currency='SLE'
    order by w.created_at asc
    limit 1
    for update of w;

    if not found then
      raise exception 'SLE_WALLET_REQUIRED: This MatMove account must have an SLE wallet before it can be verified for a cash prize.';
    end if;
    if v_account_deleted_at is not null or (v_banned_until is not null and v_banned_until>now()) or v_deletion_requested_at is not null then
      raise exception 'ACCOUNT_INACTIVE: The linked MatMove account is not active.';
    end if;
    if lower(coalesce(v_kyc,'pending'))<>'approved' then
      raise exception 'KYC_REQUIRED: MatMove KYC must be approved before this player can be verified.';
    end if;
    if v_frozen then
      raise exception 'WALLET_FROZEN: The MatMove SLE wallet must be active and not frozen.';
    end if;

    select sp.user_id,sp.wallet_id,sp.status into v_existing_user,v_existing_wallet,v_status
    from public.matmove_sports_players sp
    where sp.id=v_player and sp.competition_id=v_comp
    for update;
    if not found then
      raise exception 'NOT_FOUND: Player registration not found.';
    end if;
    if v_status<>'approved' then
      raise exception 'PLAYER_NOT_APPROVED: Only an approved roster player can be linked and identity-verified.';
    end if;
    if v_existing_user is not null and v_existing_user is distinct from v_user then
      raise exception 'PLAYER_ALREADY_LINKED: This player is already linked to a different MatMove account. Contact an administrator to correct the record.';
    end if;
    if exists(
      select 1 from public.matmove_sports_players sp
      where sp.competition_id=v_comp and sp.user_id=v_user and sp.id<>v_player
        and sp.status not in ('rejected','withdrawn')
    ) or exists(
      select 1 from public.matmove_sports_players sp
      where sp.competition_id=v_comp and sp.wallet_id=v_wallet and sp.id<>v_player
        and sp.status not in ('rejected','withdrawn')
    ) then
      raise exception 'ALREADY_REGISTERED: This MatMove account is already linked to another player in this competition.';
    end if;

    update public.matmove_sports_players
    set user_id=v_user,wallet_id=v_wallet,identity_verified_at=now(),identity_verified_by=auth.uid(),updated_at=now()
    where id=v_player and competition_id=v_comp;

    update public.matmove_sports_applications
    set user_id=v_user,wallet_id=v_wallet,updated_at=now()
    where player_id=v_player and competition_id=v_comp;

    v_result:=jsonb_build_object('player_id',v_player,'wallet_linked',true,'identity_verified',true,'status','verified');

  elsif p_action='reject_player' then
    v_player:=nullif(p_payload->>'player_id','')::uuid;
    if not exists(select 1 from public.matmove_sports_competitions where id=v_comp and status in ('draft','registration')) or exists(select 1 from public.matmove_sports_matches where competition_id=v_comp) then
      raise exception 'LOCKED: Player registrations are locked because the tournament bracket has started.';
    end if;
    update public.matmove_sports_players set status='rejected',admin_note=left(coalesce(p_payload->>'note',''),500),updated_at=now()
    where id=v_player and competition_id=v_comp;
    if not found then raise exception 'NOT_FOUND: Player registration not found.'; end if;
    v_result:=jsonb_build_object('player_id',v_player,'status','rejected');

  elsif p_action='assign_player' then
    v_player:=nullif(p_payload->>'player_id','')::uuid;
    if not exists(select 1 from public.matmove_sports_competitions where id=v_comp and status in ('draft','registration')) or exists(select 1 from public.matmove_sports_matches where competition_id=v_comp) then
      raise exception 'LOCKED: Group assignments are locked because the tournament bracket has started.';
    end if;
    v_group:=p_payload->>'group_key';
    if v_group not in ('A','B') then raise exception 'INVALID: Select Group A or Group B.'; end if;
    if coalesce(p_payload->>'seed','') !~ '^[1-8]$' then raise exception 'INVALID: Select a seed from 1 to 8.'; end if;
    v_seed:=(p_payload->>'seed')::integer;
    if exists(select 1 from public.matmove_sports_players where competition_id=v_comp and status='approved' and group_key=v_group and seed=v_seed and id<>v_player) then
      raise exception 'CONFLICT: That seed is already assigned in this group.';
    end if;
    update public.matmove_sports_players set group_key=v_group,seed=v_seed,updated_at=now()
    where id=v_player and competition_id=v_comp and status='approved';
    if not found then raise exception 'NOT_FOUND: Approved player registration not found.'; end if;
    v_result:=jsonb_build_object('player_id',v_player,'group_key',v_group,'seed',v_seed);

  elsif p_action='generate_bracket' then
    if v_comp is null then raise exception 'INVALID: Select a competition.'; end if;
    if exists(select 1 from public.matmove_sports_matches where competition_id=v_comp) then raise exception 'CONFLICT: A bracket already exists for this competition.'; end if;
    for v_group in select unnest(array['A','B']) loop
      select array_agg(id order by seed,created_at,id) into v_players
      from public.matmove_sports_players where competition_id=v_comp and status='approved' and group_key=v_group;
      if coalesce(array_length(v_players,1),0)<>8 then
        raise exception 'INVALID: Each group must have exactly eight approved players assigned before generating the bracket.';
      end if;
      if exists(select 1 from public.matmove_sports_players where competition_id=v_comp and status='approved' and group_key=v_group and seed is null) then
        raise exception 'INVALID: Assign seeds 1 to 8 in both groups before generating the bracket.';
      end if;
      v_qf:=array[]::uuid[]; v_sf:=array[]::uuid[];
      for i in 1..4 loop
        if i=1 then v_p1:=v_players[1];v_p2:=v_players[8];
        elsif i=2 then v_p1:=v_players[4];v_p2:=v_players[5];
        elsif i=3 then v_p1:=v_players[2];v_p2:=v_players[7];
        else v_p1:=v_players[3];v_p2:=v_players[6]; end if;
        insert into public.matmove_sports_matches(competition_id,group_key,stage,match_number,player1_id,player2_id,status)
        values(v_comp,v_group,'quarter_final',i,v_p1,v_p2,'scheduled') returning id into v_match.id;
        v_qf:=array_append(v_qf,v_match.id);
      end loop;
      insert into public.matmove_sports_matches(competition_id,group_key,stage,match_number,status)
      values(v_comp,v_group,'semi_final',1,'waiting') returning id into v_match.id;
      v_sf:=array_append(v_sf,v_match.id);
      insert into public.matmove_sports_matches(competition_id,group_key,stage,match_number,status)
      values(v_comp,v_group,'semi_final',2,'waiting') returning id into v_match.id;
      v_sf:=array_append(v_sf,v_match.id);
      insert into public.matmove_sports_matches(competition_id,group_key,stage,match_number,status)
      values(v_comp,v_group,'group_final',1,'waiting') returning id into v_group_final;
      update public.matmove_sports_matches set next_match_id=v_sf[1],next_slot='player1' where id=v_qf[1];
      update public.matmove_sports_matches set next_match_id=v_sf[1],next_slot='player2' where id=v_qf[2];
      update public.matmove_sports_matches set next_match_id=v_sf[2],next_slot='player1' where id=v_qf[3];
      update public.matmove_sports_matches set next_match_id=v_sf[2],next_slot='player2' where id=v_qf[4];
      update public.matmove_sports_matches set next_match_id=v_group_final,next_slot='player1' where id=v_sf[1];
      update public.matmove_sports_matches set next_match_id=v_group_final,next_slot='player2' where id=v_sf[2];
      if v_group='A' then
        v_group_final_a:=v_group_final;
      else
        v_group_final_b:=v_group_final;
      end if;
    end loop;
    insert into public.matmove_sports_matches(competition_id,stage,match_number,status)
    values(v_comp,'grand_final',1,'waiting') returning id into v_grand;
    if v_group_final_a is null or v_group_final_b is null then
      raise exception 'INVALID: Both group finals must be created before the grand final.';
    end if;
    update public.matmove_sports_matches set next_match_id=v_grand,next_slot='player1' where id=v_group_final_a;
    update public.matmove_sports_matches set next_match_id=v_grand,next_slot='player2' where id=v_group_final_b;
    update public.matmove_sports_competitions set status='in_progress',updated_at=now() where id=v_comp;
    v_result:=jsonb_build_object('competition_id',v_comp,'matches_created',15,'status','in_progress');

  elsif p_action='record_result' then
    v_match.id:=nullif(p_payload->>'match_id','')::uuid;
    if coalesce(p_payload->>'score1','') !~ '^[0-9]{1,2}$' or coalesce(p_payload->>'score2','') !~ '^[0-9]{1,2}$' then
      raise exception 'INVALID: Enter a valid score for both players.';
    end if;
    v_score1:=(p_payload->>'score1')::integer; v_score2:=(p_payload->>'score2')::integer;
    v_penalty1:=case when coalesce(p_payload->>'penalty_score1','') ~ '^[0-9]{1,2}$' then (p_payload->>'penalty_score1')::integer else null end;
    v_penalty2:=case when coalesce(p_payload->>'penalty_score2','') ~ '^[0-9]{1,2}$' then (p_payload->>'penalty_score2')::integer else null end;
    update public.matmove_sports_matches set score1=v_score1,score2=v_score2,penalty_score1=v_penalty1,penalty_score2=v_penalty2,
      screenshot_path=nullif(p_payload->>'screenshot_path',''),result_note=left(coalesce(p_payload->>'result_note',''),500),
      status='awaiting_confirmation',submitted_by=auth.uid(),played_at=coalesce(nullif(p_payload->>'played_at','')::timestamptz,now()),updated_at=now()
    where id=v_match.id and competition_id=v_comp and player1_id is not null and player2_id is not null and status in ('scheduled','awaiting_confirmation','disputed');
    if not found then raise exception 'INVALID: This match is not ready for a result.'; end if;
    v_result:=jsonb_build_object('match_id',v_match.id,'status','awaiting_confirmation');

  elsif p_action='confirm_result' then
    v_match.id:=nullif(p_payload->>'match_id','')::uuid;
    select * into v_match from public.matmove_sports_matches where id=v_match.id and competition_id=v_comp for update;
    if not found or v_match.status<>'awaiting_confirmation' then raise exception 'INVALID: A submitted result is required before confirmation.'; end if;
    if v_match.score1=v_match.score2 then
      if v_match.penalty_score1 is null or v_match.penalty_score2 is null or v_match.penalty_score1=v_match.penalty_score2 then
        raise exception 'INVALID: A tied match needs a confirmed penalty shootout score before a winner can advance.';
      end if;
      v_winner:=case when v_match.penalty_score1>v_match.penalty_score2 then v_match.player1_id else v_match.player2_id end;
    else
      v_winner:=case when v_match.score1>v_match.score2 then v_match.player1_id else v_match.player2_id end;
    end if;
    if v_match.stage='grand_final' then
      select sp.user_id,sp.wallet_id,sp.identity_verified_at,sp.identity_verified_by
      into v_user,v_wallet,v_identity_verified_at,v_identity_verified_by
      from public.matmove_sports_players sp
      where sp.id=v_winner and sp.competition_id=v_comp;

      if not found or v_user is null or v_wallet is null or v_identity_verified_at is null or v_identity_verified_by is null then
        raise exception 'WINNER_VERIFICATION_REQUIRED: The Grand Final winner cannot be announced yet. Link the winner''s MatMove Wallet ID and complete the Admin identity check in Sports > Players.';
      end if;

      select coalesce(pr.kyc_status,'pending'),
        (coalesce(w.is_frozen,false) or coalesce(pr.is_wallet_frozen,false)),
        pr.account_deletion_requested_at,u.deleted_at,u.banned_until
      into v_kyc,v_frozen,v_deletion_requested_at,v_account_deleted_at,v_banned_until
      from public.wallets w
      join public.profiles pr on pr.id=w.user_id
      join auth.users u on u.id=w.user_id
      where w.id=v_wallet and w.user_id=v_user and w.currency='SLE';

      if not found then
        raise exception 'WINNER_VERIFICATION_REQUIRED: The winner needs an active MatMove SLE wallet before the champion can be announced.';
      end if;
      if lower(coalesce(v_kyc,'pending'))<>'approved' then
        raise exception 'WINNER_VERIFICATION_REQUIRED: The winner''s MatMove KYC must be approved before the champion can be announced.';
      end if;
      if v_frozen or v_account_deleted_at is not null
         or (v_banned_until is not null and v_banned_until>now())
         or v_deletion_requested_at is not null then
        raise exception 'WINNER_VERIFICATION_REQUIRED: The winner''s MatMove account and SLE wallet must be active and not frozen.';
      end if;
    end if;
    update public.matmove_sports_matches set winner_player_id=v_winner,status='confirmed',confirmed_by=auth.uid(),confirmed_at=now(),updated_at=now()
    where id=v_match.id;
    if v_match.next_match_id is not null then
      if v_match.next_slot='player1' then
        update public.matmove_sports_matches set player1_id=v_winner,status=case when player2_id is not null then 'scheduled' else 'waiting' end,updated_at=now() where id=v_match.next_match_id;
      else
        update public.matmove_sports_matches set player2_id=v_winner,status=case when player1_id is not null then 'scheduled' else 'waiting' end,updated_at=now() where id=v_match.next_match_id;
      end if;
    end if;
    if v_match.stage='group_final' then
      update public.matmove_sports_competitions set
        group_a_champion_player_id=case when v_match.group_key='A' then v_winner else group_a_champion_player_id end,
        group_b_champion_player_id=case when v_match.group_key='B' then v_winner else group_b_champion_player_id end,
        updated_at=now() where id=v_comp;
    elsif v_match.stage='grand_final' then
      update public.matmove_sports_competitions set winner_player_id=v_winner,status='completed',ends_at=now(),updated_at=now() where id=v_comp;
    end if;
    v_result:=jsonb_build_object('match_id',v_match.id,'winner_player_id',v_winner,'status','confirmed');

  elsif p_action='dispute_result' then
    v_match.id:=nullif(p_payload->>'match_id','')::uuid;
    update public.matmove_sports_matches set status='disputed',result_note=left(coalesce(p_payload->>'result_note','Result disputed by administrator'),500),updated_at=now()
    where id=v_match.id and competition_id=v_comp and status='awaiting_confirmation';
    if not found then raise exception 'INVALID: Only a submitted result can be disputed.'; end if;
    v_result:=jsonb_build_object('match_id',v_match.id,'status','disputed');

  elsif p_action='save_room' then
    v_group:=nullif(p_payload->>'group_key','');
    if v_group not in ('A','B','FINAL') then raise exception 'INVALID: Choose Group A, Group B or Grand Final.'; end if;
    v_room_key:=v_group||':'||coalesce(nullif(p_payload->>'stage',''),'quarter_final');
    if coalesce(p_payload->>'stage','') not in ('quarter_final','semi_final','group_final','grand_final') then raise exception 'INVALID: Select a valid tournament stage.'; end if;
    if v_group='FINAL' and p_payload->>'stage'<>'grand_final' then raise exception 'INVALID: Grand Final room must use the grand final stage.'; end if;
    insert into public.matmove_sports_rooms(competition_id,room_key,group_key,stage,game_tournament_id,room_code,invitation_url,scheduled_at,status,notes,created_by)
    values(v_comp,v_room_key,case when v_group in ('A','B') then v_group else null end,p_payload->>'stage',
      trim(p_payload->>'game_tournament_id'),nullif(trim(p_payload->>'room_code'),''),nullif(trim(p_payload->>'invitation_url'),''),
      nullif(p_payload->>'scheduled_at','')::timestamptz,coalesce(nullif(p_payload->>'status',''),'ready'),left(coalesce(p_payload->>'notes',''),500),auth.uid())
    on conflict(competition_id,room_key) do update set game_tournament_id=excluded.game_tournament_id,room_code=excluded.room_code,
      invitation_url=excluded.invitation_url,scheduled_at=excluded.scheduled_at,status=excluded.status,notes=excluded.notes,updated_at=now();
    v_result:=jsonb_build_object('room_key',v_room_key);

  elsif p_action='save_prize' then
    v_player:=nullif(p_payload->>'player_id','')::uuid;
    if coalesce(p_payload->>'amount_minor','') !~ '^[0-9]+$' or (p_payload->>'amount_minor')::bigint<=0 then
      raise exception 'INVALID: Enter a prize amount greater than zero.';
    end if;
    v_status:=coalesce(nullif(p_payload->>'status',''),'pending');
    if v_status not in ('pending','processing','paid','failed') then raise exception 'INVALID: Invalid prize payment status.'; end if;
    if not exists(select 1 from public.matmove_sports_players where id=v_player and competition_id=v_comp) then raise exception 'NOT_FOUND: Prize recipient is not registered in this competition.'; end if;
    if not exists(select 1 from public.matmove_sports_competitions where id=v_comp and winner_player_id=v_player) then
      raise exception 'INVALID: Only the overall champion can receive the cash prize in this 16-player pilot.';
    end if;
    if v_status='paid' then
      select sp.user_id,sp.wallet_id,sp.identity_verified_at,sp.identity_verified_by
      into v_user,v_wallet,v_identity_verified_at,v_identity_verified_by
      from public.matmove_sports_players sp
      where sp.id=v_player and sp.competition_id=v_comp;
      if not found or v_user is null or v_wallet is null or v_identity_verified_at is null or v_identity_verified_by is null then
        raise exception 'PRIZE_VERIFICATION_REQUIRED: The winner must be linked and identity-verified before a prize can be marked paid.';
      end if;
      select coalesce(pr.kyc_status,'pending'),
        (coalesce(w.is_frozen,false) or coalesce(pr.is_wallet_frozen,false)),
        pr.account_deletion_requested_at,u.deleted_at,u.banned_until
      into v_kyc,v_frozen,v_deletion_requested_at,v_account_deleted_at,v_banned_until
      from public.wallets w
      join public.profiles pr on pr.id=w.user_id
      join auth.users u on u.id=w.user_id
      where w.id=v_wallet and w.user_id=v_user and w.currency='SLE';
      if not found or lower(coalesce(v_kyc,'pending'))<>'approved'
         or v_frozen or v_account_deleted_at is not null
         or (v_banned_until is not null and v_banned_until>now())
         or v_deletion_requested_at is not null then
        raise exception 'PRIZE_VERIFICATION_REQUIRED: The winner must have approved KYC and an active, unfrozen MatMove SLE wallet before payout.';
      end if;
    end if;
    if v_status='paid' and length(trim(coalesce(p_payload->>'transaction_reference','')))=0 then raise exception 'INVALID: A provider transaction reference is required before marking a prize paid.'; end if;
    insert into public.matmove_sports_prizes(competition_id,player_id,amount_minor,status,transaction_reference,payment_note,paid_at,recorded_by)
    values(v_comp,v_player,(p_payload->>'amount_minor')::bigint,v_status,nullif(trim(p_payload->>'transaction_reference'),''),left(coalesce(p_payload->>'payment_note',''),500),case when v_status='paid' then now() else null end,auth.uid())
    on conflict(competition_id,player_id) do update set amount_minor=excluded.amount_minor,status=excluded.status,
      transaction_reference=excluded.transaction_reference,payment_note=excluded.payment_note,
      paid_at=case when excluded.status='paid' then coalesce(public.matmove_sports_prizes.paid_at,now()) else null end,updated_at=now();
    v_result:=jsonb_build_object('player_id',v_player,'status',v_status);
  end if;

  insert into public.admin_audit_logs(admin_id,action,resource_type,resource_id,metadata,reason)
  values(auth.uid(),'SPORTS_'||upper(p_action),'sports',v_comp,jsonb_build_object('action',p_action,'result',v_result),nullif(left(coalesce(p_payload->>'reason',''),500),''));

  return v_result;
end;
$function$;


CREATE OR REPLACE FUNCTION public.matmove_sports_applications_admin_snapshot(p_competition_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_can('sports') then
    raise exception 'FORBIDDEN: Sports administrator permission required.';
  end if;

  select jsonb_build_object(
    'applications', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'reference_code', a.reference_code,
          'competition_id', a.competition_id,
          'user_id', a.user_id,
          'wallet_id', a.wallet_id,
          'wallet_lookup', coalesce(
            w.monime_account_id,
            (select wu.monime_account_id from public.wallets wu where wu.user_id = a.user_id and wu.currency = 'USD' order by wu.created_at limit 1),
            w.id::text
          ),
          'legal_name', a.legal_name,
          'country', a.country,
          'phone', a.phone,
          'whatsapp_phone', a.whatsapp_phone,
          'email', a.email,
          'efootball_user_id', a.efootball_user_id,
          'team_name', a.team_name,
          'terms_accepted', a.terms_accepted,
          'rules_accepted', a.rules_accepted,
          'terms_version', a.terms_version,
          'rules_version', a.rules_version,
          'accepted_at', a.accepted_at,
          'source', a.source,
          'status', a.status,
          'admin_note', a.admin_note,
          'player_id', a.player_id,
          'created_at', a.created_at,
          'reviewed_at', a.reviewed_at,
          'competition_name', c.name,
          'kyc_status', case when a.user_id is null then 'not_linked' else coalesce(p.kyc_status, 'pending') end,
          'account_active', (a.user_id is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now()) and p.account_deletion_requested_at is null),
          'wallet_frozen', (coalesce(w.is_frozen, false) or coalesce(p.is_wallet_frozen, false))
        ) order by a.created_at desc
      )
      from public.matmove_sports_applications a
      join public.matmove_sports_competitions c on c.id = a.competition_id
      left join public.profiles p on p.id = a.user_id
      left join auth.users u on u.id = a.user_id
      left join public.wallets w on w.id = a.wallet_id
      where p_competition_id is null or a.competition_id = p_competition_id
    ), '[]'::jsonb),
    'stats', (
      select jsonb_build_object(
        'total', count(*),
        'submitted', count(*) filter (where status = 'submitted'),
        'needs_info', count(*) filter (where status = 'needs_info'),
        'approved', count(*) filter (where status = 'approved'),
        'rejected', count(*) filter (where status = 'rejected')
      )
      from public.matmove_sports_applications a
      where p_competition_id is null or a.competition_id = p_competition_id
    )
  ) into v_result;

  return v_result;
end;
$function$;


CREATE OR REPLACE FUNCTION public.matmove_sports_admin_snapshot(p_competition_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_can('sports') then
    raise exception 'FORBIDDEN: Sports administrator permission required.';
  end if;

  select jsonb_build_object(
    'competitions',coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'player_count',(select count(*) from public.matmove_sports_players p where p.competition_id=c.id),
        'approved_count',(select count(*) from public.matmove_sports_players p where p.competition_id=c.id and p.status='approved'),
        'match_count',(select count(*) from public.matmove_sports_matches m where m.competition_id=c.id),
        'completed_match_count',(select count(*) from public.matmove_sports_matches m where m.competition_id=c.id and m.status='confirmed')
      ) order by c.created_at desc)
      from public.matmove_sports_competitions c
      where p_competition_id is null or c.id=p_competition_id
    ),'[]'::jsonb),
    'players',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',sp.id,'competition_id',sp.competition_id,'user_id',sp.user_id,'wallet_id',sp.wallet_id,
        'efootball_user_id',sp.efootball_user_id,'whatsapp_phone',sp.whatsapp_phone,'group_key',sp.group_key,
        'seed',sp.seed,'status',sp.status,'admin_note',sp.admin_note,'created_at',sp.created_at,
        'full_name',coalesce(nullif(pr.full_name,''),nullif(concat_ws(' ',pr.first_name,pr.last_name),''),nullif(pr.email,''),a.legal_name,'MatMove player'),
        'phone',coalesce(pr.phone_number,pr.phone,a.phone),
        'kyc_status',case when sp.user_id is null then 'not_linked' else coalesce(pr.kyc_status,'pending') end,
        'wallet_frozen',(coalesce(w.is_frozen,false) or coalesce(pr.is_wallet_frozen,false)),
        'account_active',(u.id is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and pr.account_deletion_requested_at is null),
        'wallet_lookup',coalesce(w.monime_account_id,(select wu.monime_account_id from public.wallets wu where wu.user_id=sp.user_id and wu.currency='USD' order by wu.created_at limit 1),w.id::text),
        'identity_verified_at',sp.identity_verified_at
      ) order by sp.created_at)
      from public.matmove_sports_players sp
      left join public.profiles pr on pr.id=sp.user_id
      left join public.wallets w on w.id=sp.wallet_id
      left join auth.users u on u.id=sp.user_id
      left join public.matmove_sports_applications a on a.player_id=sp.id
      where p_competition_id is null or sp.competition_id=p_competition_id
    ),'[]'::jsonb),
    'rooms',coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.matmove_sports_rooms r
      where p_competition_id is null or r.competition_id=p_competition_id
    ),'[]'::jsonb),
    'matches',coalesce((
      select jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'player1_name',(select coalesce(nullif(pr.full_name,''),nullif(concat_ws(' ',pr.first_name,pr.last_name),''),a.legal_name,'Player') from public.matmove_sports_players x left join public.profiles pr on pr.id=x.user_id left join public.matmove_sports_applications a on a.player_id=x.id where x.id=m.player1_id),
        'player2_name',(select coalesce(nullif(pr.full_name,''),nullif(concat_ws(' ',pr.first_name,pr.last_name),''),a.legal_name,'Player') from public.matmove_sports_players x left join public.profiles pr on pr.id=x.user_id left join public.matmove_sports_applications a on a.player_id=x.id where x.id=m.player2_id),
        'winner_name',(select coalesce(nullif(pr.full_name,''),nullif(concat_ws(' ',pr.first_name,pr.last_name),''),a.legal_name,'Player') from public.matmove_sports_players x left join public.profiles pr on pr.id=x.user_id left join public.matmove_sports_applications a on a.player_id=x.id where x.id=m.winner_player_id)
      ) order by case m.group_key when 'A' then 1 when 'B' then 2 else 3 end,m.stage,m.match_number)
      from public.matmove_sports_matches m
      where p_competition_id is null or m.competition_id=p_competition_id
    ),'[]'::jsonb),
    'prizes',coalesce((
      select jsonb_agg(to_jsonb(z) || jsonb_build_object(
        'player_name',(select coalesce(nullif(pr.full_name,''),concat_ws(' ',pr.first_name,pr.last_name),'Player') from public.matmove_sports_players x join public.profiles pr on pr.id=x.user_id where x.id=z.player_id),
        'wallet_id',(select coalesce(w.monime_account_id,(select wu.monime_account_id from public.wallets wu where wu.user_id=x.user_id and wu.currency='USD' order by wu.created_at limit 1),w.id::text) from public.matmove_sports_players x left join public.wallets w on w.id=x.wallet_id where x.id=z.player_id)
      ) order by z.created_at desc)
      from public.matmove_sports_prizes z
      where p_competition_id is null or z.competition_id=p_competition_id
    ),'[]'::jsonb),
    'stats',(
      select jsonb_build_object(
        'players',(select count(*) from public.matmove_sports_players p where p_competition_id is null or p.competition_id=p_competition_id),
        'approved_players',(select count(*) from public.matmove_sports_players p where p.status='approved' and (p_competition_id is null or p.competition_id=p_competition_id)),
        'pending_players',(select count(*) from public.matmove_sports_players p where p.status='pending_review' and (p_competition_id is null or p.competition_id=p_competition_id)),
        'matches',(select count(*) from public.matmove_sports_matches m where p_competition_id is null or m.competition_id=p_competition_id),
        'matches_completed',(select count(*) from public.matmove_sports_matches m where m.status='confirmed' and (p_competition_id is null or m.competition_id=p_competition_id)),
        'goals',(select coalesce(sum(score1+score2),0) from public.matmove_sports_matches m where m.status='confirmed' and (p_competition_id is null or m.competition_id=p_competition_id)),
        'prizes_paid_minor',(select coalesce(sum(amount_minor),0) from public.matmove_sports_prizes z where z.status='paid' and (p_competition_id is null or z.competition_id=p_competition_id))
      )
    )
  ) into v_result;
  return v_result;
end;
$function$;

