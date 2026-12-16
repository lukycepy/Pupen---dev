-- 032: povinné 2FA pro administraci (SEC-008), registr účelů zpracování (SEC-012), fotka a bio člena (MEM-010),
-- plné moci při hlasování (VOT-023). Vše volitelné je výchozí vypnuté. Idempotentní; bez BEGIN/COMMIT.

-- ---- SEC-008 -------------------------------------------------------------
create or replace function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select s.value from public.site_settings s where s.key = 'auth.admin_2fa_required'), 'false'::jsonb) <> 'true'::jsonb
    or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;
revoke all on function public.mfa_satisfied() from public;
grant execute on function public.mfa_satisfied() to anon, authenticated, service_role;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.auth_profile_role() = 'superadmin', false) and public.mfa_satisfied();
$$;

create or replace function public.has_module_permission(p_module text, p_level text default 'view')
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mfa_satisfied() and coalesce((
    select case
      when p.role = 'superadmin' then true
      when p.role in ('admin', 'moderator') then
        case public.effective_module_permissions(p.id) ->> p_module
          when 'edit' then true
          when 'view' then p_level = 'view'
          else false
        end
      else false
    end
    from public.profiles p
    where p.id = auth.uid() and p.is_active
  ), false);
$$;

-- ---- SEC-012 -------------------------------------------------------------
create table if not exists public.processing_purposes (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name_cs         text not null check (length(name_cs) between 1 and 160),
  name_en         text not null default '' check (length(name_en) <= 160),
  legal_basis     text not null check (legal_basis in ('consent', 'contract', 'legal_obligation', 'vital_interest', 'public_task', 'legitimate_interest')),
  data_categories text not null default '' check (length(data_categories) <= 500),
  recipients      text not null default '' check (length(recipients) <= 500),
  retention       text not null default '' check (length(retention) <= 300),
  consent_type    text check (consent_type is null or consent_type ~ '^[a-z][a-z0-9_]*$'),
  is_public       boolean not null default false,
  version         integer not null default 1,
  updated_at      timestamptz not null default now()
);

create table if not exists public.processing_purpose_versions (
  key        text not null references public.processing_purposes (key) on delete cascade,
  version    integer not null,
  snapshot   jsonb not null,
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (key, version)
);

alter table public.processing_purposes enable row level security;
alter table public.processing_purpose_versions enable row level security;
revoke all on public.processing_purposes, public.processing_purpose_versions from anon, authenticated;
grant select on public.processing_purposes to anon, authenticated;
drop policy if exists processing_purposes_public on public.processing_purposes;
create policy processing_purposes_public on public.processing_purposes for select to anon, authenticated using (is_public);

insert into public.processing_purposes (key, name_cs, name_en, legal_basis, data_categories, retention, consent_type) values
  ('accounts', 'Uživatelské účty', 'User accounts', 'contract', 'jméno, e-mail, přihlašovací údaje', 'do zrušení účtu', null),
  ('members', 'Členská evidence', 'Membership records', 'contract', 'kontaktní a studijní údaje, členský stav', 'po dobu členství a zákonné lhůty', 'bylaws'),
  ('event_registrations', 'Registrace na akce', 'Event registrations', 'contract', 'jméno, e-mail, telefon, odpovědi', '90 dní po akci (anonymizace)', null),
  ('contact', 'Kontaktní formulář', 'Contact form', 'legitimate_interest', 'jméno, e-mail, text zprávy', '12 měsíců', null)
on conflict (key) do nothing;

-- ---- MEM-010 -------------------------------------------------------------
alter table public.profiles add column if not exists bio text check (bio is null or length(bio) <= 500);
alter table public.profiles add column if not exists avatar_path text check (avatar_path is null or length(avatar_path) <= 200);

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('member-avatars', 'member-avatars', false, 1048576, array['image/webp'])
    on conflict (id) do nothing;
  end if;
end
$$;

create or replace function public.member_directory()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when (public.module_readable('members') and public.auth_is_member()) or public.has_module_permission('members', 'view') then
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'full_name', coalesce(nullif(btrim(p.full_name), ''), p.username, ''),
          'member_position', p.member_position,
          'study_program', p.study_program,
          'study_year', p.study_year,
          'bio', p.bio,
          'avatar_path', p.avatar_path,
          'email', case when p.directory_share_email then p.email end,
          'phone', case when p.directory_share_phone then p.phone end
        ) order by lower(coalesce(p.full_name, p.username, '')))
        from public.profiles p
        where p.is_member and p.is_active and p.directory_visible
      ), '[]'::jsonb)
    else '[]'::jsonb
  end;
$$;

-- ---- VOT-023 -------------------------------------------------------------
alter table public.voting_sessions add column if not exists allow_proxies boolean not null default false;
grant select (allow_proxies) on public.voting_sessions to authenticated;

create table if not exists public.voting_proxies (
  session_id uuid not null references public.voting_sessions (id) on delete cascade,
  from_user  uuid not null references auth.users (id) on delete cascade,
  to_user    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, from_user),
  check (from_user <> to_user)
);
alter table public.voting_proxies enable row level security;
revoke all on public.voting_proxies from anon, authenticated;

-- cast_vote s plnou mocí: stará dvouparametrová verze se ruší, aby nevzniklo nejednoznačné přetížení.
drop function if exists public.cast_vote(uuid, jsonb);
create or replace function public.cast_vote(p_question_id uuid, p_selected_options jsonb, p_on_behalf uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_q public.voting_questions%rowtype;
  v_session_status text;
  v_sel jsonb;
  v_count integer;
  v_changed boolean := false;
  v_receipt text;
  v_voter uuid;
  v_proxies boolean;
begin
  if v_uid is null then
    raise exception 'unauthorized';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.is_active and p.is_member) then
    raise exception 'not_member';
  end if;
  if not public.module_readable('voting') then
    raise exception 'module_hidden';
  end if;

  -- FOR SHARE: souběžné hlasy se neblokují, ale uzavření bodu (UPDATE) počká na rozpracované hlasy.
  select * into v_q from public.voting_questions q where q.id = p_question_id for share;
  if not found then
    raise exception 'question_not_found';
  end if;
  if v_q.status <> 'open' then
    raise exception 'question_not_open';
  end if;
  -- VOT-007: po konci časového okna se nehlasuje, i když cron bod ještě neuzavřel.
  if v_q.closes_at is not null and now() >= v_q.closes_at then
    raise exception 'question_not_open';
  end if;
  select s.status, s.allow_proxies into v_session_status, v_proxies from public.voting_sessions s where s.id = v_q.session_id;
  if v_session_status = 'paused' then
    raise exception 'session_paused';
  end if;
  if v_session_status is distinct from 'active' then
    raise exception 'question_not_open';
  end if;

  -- VOT-023: plná moc. Zmocněnec hlasuje jménem zmocnitele; dokud moc platí, zmocnitel sám nehlasuje.
  v_voter := v_uid;
  if p_on_behalf is not null and p_on_behalf <> v_uid then
    if not v_proxies or not exists (
      select 1 from public.voting_proxies x
      join public.profiles p on p.id = x.from_user and p.is_active and p.is_member
      where x.session_id = v_q.session_id and x.from_user = p_on_behalf and x.to_user = v_uid
    ) then
      raise exception 'no_proxy';
    end if;
    v_voter := p_on_behalf;
  elsif v_proxies and exists (select 1 from public.voting_proxies x where x.session_id = v_q.session_id and x.from_user = v_uid) then
    raise exception 'proxy_granted';
  end if;

  -- VOT-006: bod jen pro vybraný okruh.
  if v_q.audience_group is not null and not exists (
    select 1 from public.voting_group_members g where g.group_key = v_q.audience_group and g.user_id = v_voter
  ) then
    raise exception 'not_eligible';
  end if;

  if p_selected_options is null or jsonb_typeof(p_selected_options) <> 'array' then
    raise exception 'invalid_selection';
  end if;
  if exists (select 1 from jsonb_array_elements(p_selected_options) e where jsonb_typeof(e) <> 'string') then
    raise exception 'invalid_selection';
  end if;
  select coalesce(jsonb_agg(distinct x.value order by x.value), '[]'::jsonb) into v_sel
  from jsonb_array_elements_text(p_selected_options) x;
  v_count := jsonb_array_length(v_sel);
  if v_count = 0 or v_count <> jsonb_array_length(p_selected_options) then
    raise exception 'invalid_selection';
  end if;

  -- „Zdržel se“ (VOT-040) je samostatná volba u všech typů otázek a nejde kombinovat s jinou.
  if v_sel <> '["abstain"]'::jsonb then
    if v_q.question_type = 'yes_no_abstain' then
      if v_count <> 1 or (v_sel ->> 0) not in ('yes', 'no') then
        raise exception 'invalid_selection';
      end if;
    else
      if exists (
        select 1 from jsonb_array_elements_text(v_sel) s(value)
        where not exists (select 1 from jsonb_array_elements(v_q.options) o where o ->> 'id' = s.value)
      ) then
        raise exception 'invalid_selection';
      end if;
      -- VOT-009: u pořadového hlasování je pořadí v poli pořadím preferencí.
      if v_q.question_type = 'ranked' then
        v_sel := p_selected_options;
      end if;
      if v_q.question_type = 'single_choice' and v_count <> 1 then
        raise exception 'invalid_selection';
      end if;
      if v_q.question_type = 'multiple_choice' and v_count > v_q.max_choices then
        raise exception 'invalid_selection';
      end if;
    end if;
  end if;

  insert into public.voting_participation (question_id, user_id)
  values (p_question_id, v_voter)
  on conflict (question_id, user_id) do nothing;
  if not found then
    -- VOT-026: změna hlasu jen u veřejného bodu s povolenou změnou (u tajného by nešlo najít původní hlas).
    if v_q.is_secret or not v_q.allow_vote_change then
      raise exception 'already_voted';
    end if;
    delete from public.voting_ballots b where b.question_id = p_question_id and b.voter_user_id = v_voter;
    update public.voting_participation set voted_at = now() where question_id = p_question_id and user_id = v_voter;
    v_changed := true;
  end if;

  -- VOT-027: náhodný kód (2× UUID = 244 bitů entropie). Uloží se jen jeho SHA-256, kód dostane jen hlasující.
  v_receipt := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.voting_ballots (question_id, selected_options, voter_user_id, receipt_hash)
  values (
    p_question_id,
    v_sel,
    case when v_q.is_secret then null else v_voter end,
    encode(sha256(convert_to(v_receipt, 'UTF8')), 'hex')
  );

  return jsonb_build_object('ok', true, 'receipt', v_receipt, 'changed', v_changed);
end;
$$;
revoke all on function public.cast_vote(uuid, jsonb, uuid) from public;
grant execute on function public.cast_vote(uuid, jsonb, uuid) to authenticated;
