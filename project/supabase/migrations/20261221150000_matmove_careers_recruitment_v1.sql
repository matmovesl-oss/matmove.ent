-- MatMove public careers and private recruitment workflow.
-- Public users can read open vacancy descriptions and submit applications through
-- server-side endpoints. Candidate records and CV documents are never publicly readable.

begin;

create table if not exists public.matmove_career_vacancies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  location text not null default 'Freetown, Sierra Leone',
  employment_type text not null default 'Full-time',
  summary text not null check (length(btrim(summary)) between 10 and 400),
  description text not null check (length(btrim(description)) between 20 and 5000),
  responsibilities text[] not null default '{}',
  qualifications text[] not null default '{}',
  preferred_qualifications text[] not null default '{}',
  salary_note text not null default 'Compensation will be discussed with shortlisted candidates.',
  status text not null default 'draft' check (status in ('draft','open','closed')),
  published_at timestamptz,
  closing_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closing_at is null or published_at is null or closing_at > published_at)
);

create table if not exists public.matmove_career_applications (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique default (
    'MM-' || upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10))
  ),
  vacancy_id uuid not null references public.matmove_career_vacancies(id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  email text not null check (length(email) between 5 and 254),
  phone text not null check (length(btrim(phone)) between 5 and 40),
  country text not null check (length(btrim(country)) between 2 and 100),
  city text not null check (length(btrim(city)) between 2 and 100),
  years_experience integer not null check (years_experience between 0 and 60),
  education text not null check (length(btrim(education)) between 2 and 500),
  current_position text check (current_position is null or length(current_position) <= 160),
  motivation text not null check (length(btrim(motivation)) between 30 and 5000),
  linkedin_url text check (linkedin_url is null or length(linkedin_url) <= 500),
  portfolio_url text check (portfolio_url is null or length(portfolio_url) <= 500),
  cv_storage_path text not null unique,
  cv_file_name text not null check (length(btrim(cv_file_name)) between 1 and 180),
  cv_content_type text not null check (cv_content_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )),
  cv_size_bytes bigint not null check (cv_size_bytes between 1 and 10485760),
  consent_at timestamptz not null,
  status text not null default 'new' check (status in (
    'new','under_review','shortlisted','interview_scheduled',
    'interviewed','selected','rejected','withdrawn'
  )),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status_updated_by uuid references auth.users(id) on delete set null
);

create unique index if not exists matmove_career_application_one_per_role_email
  on public.matmove_career_applications (vacancy_id, lower(email));
create index if not exists matmove_career_applications_status_date_idx
  on public.matmove_career_applications (status, submitted_at desc);
create index if not exists matmove_career_applications_vacancy_date_idx
  on public.matmove_career_applications (vacancy_id, submitted_at desc);

create table if not exists public.matmove_career_application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.matmove_career_applications(id) on delete cascade,
  event_type text not null check (event_type in ('status_change','note','contact')),
  previous_status text,
  new_status text,
  contact_method text check (contact_method is null or contact_method in ('email','phone','whatsapp','meeting','other')),
  note text not null check (length(btrim(note)) between 1 and 3000),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists matmove_career_application_events_timeline_idx
  on public.matmove_career_application_events(application_id, created_at desc);

alter table public.matmove_career_vacancies enable row level security;
alter table public.matmove_career_applications enable row level security;
alter table public.matmove_career_application_events enable row level security;

drop policy if exists matmove_career_vacancies_public_open_read on public.matmove_career_vacancies;
create policy matmove_career_vacancies_public_open_read
  on public.matmove_career_vacancies
  for select to anon, authenticated
  using (status = 'open' and (closing_at is null or closing_at > now()));

revoke all on public.matmove_career_vacancies from public, anon, authenticated;
grant select on public.matmove_career_vacancies to anon, authenticated;
revoke all on public.matmove_career_applications from public, anon, authenticated;
revoke all on public.matmove_career_application_events from public, anon, authenticated;
grant all on public.matmove_career_vacancies to service_role;
grant all on public.matmove_career_applications to service_role;
grant all on public.matmove_career_application_events to service_role;

insert into public.matmove_career_vacancies
  (title, slug, location, employment_type, summary, description, responsibilities, qualifications, preferred_qualifications, status, published_at)
values
(
  'Product Lead',
  'product-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Lead the direction, quality and delivery of MatMove’s digital products and customer experiences.',
  'MatMove is looking for a Product Lead to shape how our mobility, delivery and business services evolve. You will turn customer and operational needs into a clear product direction, work closely with design and engineering, and help the team deliver reliable, useful experiences.',
  array[
    'Own the product vision, roadmap and prioritisation across MatMove services.',
    'Translate customer, driver and merchant feedback into well-defined product opportunities.',
    'Work with design and engineering to shape requirements, acceptance criteria and release plans.',
    'Use product data, user research and operational feedback to measure outcomes and improve quality.',
    'Coordinate stakeholders and keep delivery focused on the highest-value work.'
  ],
  array[
    'Demonstrated experience leading or managing digital products, projects or cross-functional delivery.',
    'Strong problem-solving, prioritisation, communication and stakeholder-management skills.',
    'Ability to write clear requirements and evaluate product outcomes.',
    'Comfort working with technology, customer experience and business operations teams.'
  ],
  array[
    'Experience with mobility, fintech, logistics, marketplaces or other multi-sided platforms.',
    'Familiarity with product analytics, agile delivery and user-centred design.'
  ],
  'open',
  now()
),
(
  'Marketing Lead',
  'marketing-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Build MatMove’s brand presence and lead practical campaigns that grow awareness, adoption and engagement.',
  'MatMove is looking for a Marketing Lead to make our brand clear, trusted and visible. You will develop marketing plans, coordinate campaigns and content, and help the business understand which activities bring in and retain customers, drivers and merchants.',
  array[
    'Develop and execute marketing plans that support MatMove’s business priorities.',
    'Manage brand messaging, campaign calendars and digital communication channels.',
    'Coordinate content, promotions, community engagement and field marketing activities.',
    'Work with internal teams and partners to deliver consistent customer-facing campaigns.',
    'Track campaign performance and recommend improvements based on results.'
  ],
  array[
    'Relevant experience in marketing, communications, brand management or campaign delivery.',
    'Strong writing, planning, coordination and presentation skills.',
    'Ability to organise multiple activities and assess campaign performance.',
    'Good understanding of digital channels and customer engagement.'
  ],
  array[
    'Experience marketing technology, mobility, consumer services or growing businesses.',
    'Practical experience with social media, partnerships, events or performance marketing.'
  ],
  'open',
  now()
),
(
  'Sales Lead',
  'sales-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Grow MatMove’s commercial relationships and lead business development across customers, merchants and partners.',
  'MatMove is looking for a Sales Lead to build strong commercial relationships and create repeatable ways to grow the business. You will identify opportunities, develop a sales pipeline, engage prospective partners and help turn interest into active, lasting relationships.',
  array[
    'Develop and deliver sales and business-development plans aligned with MatMove’s targets.',
    'Identify and engage prospective merchants, organisations and strategic partners.',
    'Build and maintain a pipeline, manage follow-ups and report on progress.',
    'Prepare proposals, presentations and commercial discussions with prospective partners.',
    'Work with operations and marketing to improve acquisition, activation and retention.'
  ],
  array[
    'Relevant experience in sales, business development, account management or partnerships.',
    'Confident communication, negotiation and relationship-building skills.',
    'Ability to plan activity, follow up consistently and work toward measurable targets.',
    'Strong organisation and customer-service orientation.'
  ],
  array[
    'Experience in technology, mobility, logistics, payments or merchant services.',
    'Existing experience developing business relationships in Sierra Leone.'
  ],
  'open',
  now()
)
on conflict (slug) do nothing;

-- Add the new least-privilege recruitment permission without changing existing assignments.
create or replace function public.matmove_staff_permissions_valid(p_permissions jsonb)
returns boolean
language sql
immutable
set search_path to 'pg_catalog', 'public'
as $function$
  select case
    when jsonb_typeof(p_permissions) is distinct from 'array' then false
    else
      jsonb_array_length(p_permissions) between 1 and 32
      and not exists (
        select 1
        from jsonb_array_elements(p_permissions) e
        where jsonb_typeof(e) <> 'string'
          or not (e #>> '{}' = any (array[
            'dashboard','dispatch','orders','concierge',
            'travel.overview','travel.manifest','travel.boarding','travel.payments',
            'events.overview','events.sales','events.checkin','pricing',
            'kyc','customers','account-deletions','customers.payroll_conversion',
            'financials','special','transactions','payouts',
            'games.overview','games.players','games.entries','games.winnings','games.settings','games.recovery',
            'sports','support','notifications','staff','logs','careers'
          ]::text[])
      )
      and (
        not exists (
          select 1 from jsonb_array_elements(p_permissions) e
          where e #>> '{}' = 'customers.payroll_conversion'
        )
        or exists (
          select 1 from jsonb_array_elements(p_permissions) e
          where e #>> '{}' = 'customers'
        )
      )
      and (
        select count(distinct e) from jsonb_array_elements(p_permissions) e
      ) = jsonb_array_length(p_permissions)
  end;
$function$;

create or replace function public.matmove_career_admin_update_status(
  p_actor_id uuid,
  p_application_id uuid,
  p_status text,
  p_note text default 'Application status updated.'
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  current_row public.matmove_career_applications%rowtype;
begin
  if p_status is null or p_status not in ('new','under_review','shortlisted','interview_scheduled','interviewed','selected','rejected','withdrawn')
     or p_note is null or length(btrim(p_note)) < 1 or length(p_note) > 3000 then
    raise exception 'INVALID: Provide a valid recruitment status and note.';
  end if;
  if not exists (
    select 1 from public.matmove_staff_access s
    where s.id = p_actor_id and s.is_active = true and s.removed_at is null
      and (s.is_owner = true or s.permissions ? 'careers')
  ) then
    raise exception 'FORBIDDEN: Careers & Recruitment permission is required.';
  end if;
  select * into current_row
  from public.matmove_career_applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'NOT_FOUND: Candidate application not found.';
  end if;
  if current_row.status = p_status then
    raise exception 'CONFLICT: This application already has that status.';
  end if;
  insert into public.matmove_career_application_events
    (application_id,event_type,previous_status,new_status,note,actor_id)
  values
    (p_application_id,'status_change',current_row.status,p_status,btrim(p_note),p_actor_id);
  update public.matmove_career_applications
  set status = p_status, updated_at = clock_timestamp(), status_updated_by = p_actor_id
  where id = p_application_id;
  return jsonb_build_object('success',true,'application_id',p_application_id,'status',p_status);
end;
$function$;

create or replace function public.matmove_career_admin_add_event(
  p_actor_id uuid,
  p_application_id uuid,
  p_event_type text,
  p_note text,
  p_contact_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  event_id uuid;
begin
  if p_event_type is null or p_event_type not in ('note','contact')
     or p_note is null or length(btrim(p_note)) < 1 or length(p_note) > 3000
     or (p_event_type = 'contact' and (p_contact_method is null or p_contact_method not in ('email','phone','whatsapp','meeting','other')))
     or (p_event_type = 'note' and p_contact_method is not null) then
    raise exception 'INVALID: Provide a valid recruitment note or contact record.';
  end if;
  if not exists (
    select 1 from public.matmove_staff_access s
    where s.id = p_actor_id and s.is_active = true and s.removed_at is null
      and (s.is_owner = true or s.permissions ? 'careers')
  ) then
    raise exception 'FORBIDDEN: Careers & Recruitment permission is required.';
  end if;
  if not exists (select 1 from public.matmove_career_applications where id = p_application_id) then
    raise exception 'NOT_FOUND: Candidate application not found.';
  end if;
  insert into public.matmove_career_application_events
    (application_id,event_type,note,contact_method,actor_id)
  values (p_application_id,p_event_type,btrim(p_note),p_contact_method,p_actor_id)
  returning id into event_id;
  return jsonb_build_object('success',true,'event_id',event_id);
end;
$function$;

revoke all on function public.matmove_career_admin_update_status(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.matmove_career_admin_add_event(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.matmove_career_admin_update_status(uuid,uuid,text,text) to service_role;
grant execute on function public.matmove_career_admin_add_event(uuid,uuid,text,text,text) to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'matmove-career-documents',
  'matmove-career-documents',
  false,
  10485760,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;


-- Public endpoints use a keyed digest of the caller address so raw IP addresses
-- are not retained. This table and its counter are service-role only.
create table if not exists public.matmove_career_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}
),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);
alter table public.matmove_career_rate_limits enable row level security;
revoke all on public.matmove_career_rate_limits from public, anon, authenticated;
grant all on public.matmove_career_rate_limits to service_role;

create or replace function public.matmove_career_consume_rate_limit(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  attempts integer;
begin
  if p_key_hash is null
     or length(p_key_hash) <> 64
     or translate(p_key_hash, '0123456789abcdef', '') <> ''
     or p_limit < 1 or p_limit > 100
     or p_window_seconds < 60 or p_window_seconds > 86400 then
    raise exception 'INVALID: Invalid rate-limit parameters.';
  end if;
  insert into public.matmove_career_rate_limits as current_rate(key_hash,window_started_at,request_count,updated_at)
  values(p_key_hash,clock_timestamp(),1,clock_timestamp())
  on conflict(key_hash) do update set
    window_started_at = case
      when current_rate.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds)
      then clock_timestamp()
      else current_rate.window_started_at
    end,
    request_count = case
      when current_rate.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds)
      then 1
      else current_rate.request_count + 1
    end,
    updated_at = clock_timestamp()
  returning request_count into attempts;
  return attempts <= p_limit;
end;
$function$;
revoke all on function public.matmove_career_consume_rate_limit(text,integer,integer) from public, anon, authenticated;
grant execute on function public.matmove_career_consume_rate_limit(text,integer,integer) to service_role;

notify pgrst, 'reload schema';
commit;

     or p_limit < 1 or p_limit > 100
     or p_window_seconds < 60 or p_window_seconds > 86400 then
    raise exception 'INVALID: Invalid rate-limit parameters.';
  end if;
  insert into public.matmove_career_rate_limits as current_rate(key_hash,window_started_at,request_count,updated_at)
  values(p_key_hash,clock_timestamp(),1,clock_timestamp())
  on conflict(key_hash) do update set
    window_started_at = case
      when current_rate.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds)
      then clock_timestamp()
      else current_rate.window_started_at
    end,
    request_count = case
      when current_rate.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds)
      then 1
      else current_rate.request_count + 1
    end,
    updated_at = clock_timestamp()
  returning request_count into attempts;
  return attempts <= p_limit;
end;
$function$;
revoke all on function public.matmove_career_consume_rate_limit(text,integer,integer) from public, anon, authenticated;
grant execute on function public.matmove_career_consume_rate_limit(text,integer,integer) to service_role;

notify pgrst, 'reload schema';
commit;
