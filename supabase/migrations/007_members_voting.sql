-- 007_members_voting.sql: Modul 4 (Členský portál /clen a spolkové hlasování s 16:9 projekcí).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Obsah:
--   * module_settings: members, voting. Obojí 'hidden' (CUST-001).
--   * profiles: členská evidence (MEM-002/008/011/012). Sdílení v adresáři je opt-in, výchozí false (CUST-001/002).
--   * member_documents: interní zápisy, směrnice, rozpočet (PDF v privátním bucketu member-documents).
--   * voting_sessions, voting_questions, voting_participation, voting_ballots (VOT-001/002/003/004/012/040).
--   * Tajné hlasování (VOT-001, CUST-002): kdo hlasoval je ve voting_participation, jak hlasoval je ve
--     voting_ballots bez vazby na uživatele. U tajného hlasu je voter_user_id vždy null a created_at se
--     sjednotí na čas otevření bodu, takže hlas nejde spárovat ani podle času. Vynucuje to trigger.
--   * cast_vote(): jediný způsob, jak hlas zapsat (SECURITY DEFINER, auth.uid()).
--   * Všechny tabulky mají RLS (SEC-005). Zápis kromě cast_vote() jen service role (server po guardu).

-- ---------------------------------------------------------------------------
-- Moduly (CUST-001: výchozí stav 'hidden', existující nastavení se nemění)
-- ---------------------------------------------------------------------------
insert into public.module_settings (module_key, visibility)
values
  ('members', 'hidden'),
  ('voting', 'hidden')
on conflict (module_key) do nothing;

-- ---------------------------------------------------------------------------
-- profiles: členská evidence
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists is_member boolean not null default false;
alter table public.profiles add column if not exists member_since date;
alter table public.profiles add column if not exists member_position text check (member_position is null or length(member_position) <= 80);
alter table public.profiles add column if not exists study_program text check (study_program is null or length(study_program) <= 120);
alter table public.profiles add column if not exists study_year integer check (study_year is null or study_year between 1 and 10);
alter table public.profiles add column if not exists phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{6,30}$');
alter table public.profiles add column if not exists directory_visible boolean not null default false;
alter table public.profiles add column if not exists directory_share_email boolean not null default false;
alter table public.profiles add column if not exists directory_share_phone boolean not null default false;
-- Token digitální členské kartičky (MEM-008): existuje jen u aktivního člena, odebráním členství zaniká.
alter table public.profiles add column if not exists member_card_token text check (member_card_token is null or member_card_token ~ '^[A-Za-z0-9_-]{32,80}$');

create unique index if not exists profiles_member_card_token_key on public.profiles (member_card_token) where member_card_token is not null;
create index if not exists profiles_members_idx on public.profiles (is_member) where is_member;

create or replace function public.profiles_member_card()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_member then
    if new.member_card_token is null then
      new.member_card_token := public.new_ticket_token();
    end if;
  else
    new.member_card_token := null;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_member_card on public.profiles;
create trigger profiles_member_card
  before insert or update of is_member, member_card_token on public.profiles
  for each row execute function public.profiles_member_card();

-- Doplnění tokenu stávajícím členům (trigger ho vygeneruje).
update public.profiles set member_card_token = null where is_member and member_card_token is null;

-- Je aktuální uživatel aktivní člen spolku s hlasovacím právem?
create or replace function public.auth_is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.is_member from public.profiles p where p.id = auth.uid() and p.is_active), false);
$$;

revoke all on function public.auth_is_member() from public;
grant execute on function public.auth_is_member() to authenticated;

-- Interní adresář členů (MEM-011/012): jen členové, kteří si viditelnost sami zapnuli, a jen sdílená pole.
-- Vidí ho jen aktivní člen (nebo správce modulu members) a jen při viditelném modulu.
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
          'email', case when p.directory_share_email then p.email end,
          'phone', case when p.directory_share_phone then p.phone end
        ) order by lower(coalesce(p.full_name, p.username, '')))
        from public.profiles p
        where p.is_member and p.is_active and p.directory_visible
      ), '[]'::jsonb)
    else '[]'::jsonb
  end;
$$;

revoke all on function public.member_directory() from public;
grant execute on function public.member_directory() to authenticated;

-- ---------------------------------------------------------------------------
-- member_documents: interní dokumenty pro členy
-- ---------------------------------------------------------------------------
create table if not exists public.member_documents (
  id            uuid primary key default gen_random_uuid(),
  title_cs      text not null check (length(title_cs) between 1 and 200),
  title_en      text not null default '' check (length(title_en) <= 200),
  category      text not null default 'other' check (category in ('minutes', 'bylaws', 'finance', 'other')),
  -- Cesta v privátním bucketu member-documents (ne veřejná URL). Ke stažení jen přes podepsaný odkaz.
  file_url      text not null check (file_url ~ '^[0-9]{4}/[0-9a-f-]{36}\.pdf$'),
  meeting_date  date,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists member_documents_list_idx on public.member_documents (category, meeting_date desc nulls last, created_at desc);

drop trigger if exists member_documents_set_updated_at on public.member_documents;
create trigger member_documents_set_updated_at
  before update on public.member_documents
  for each row execute function public.set_updated_at();

alter table public.member_documents enable row level security;
revoke all on public.member_documents from anon, authenticated;
grant select on public.member_documents to authenticated;

drop policy if exists member_documents_select_members on public.member_documents;
create policy member_documents_select_members on public.member_documents
  for select to authenticated
  using ((public.module_readable('members') and public.auth_is_member()) or public.has_module_permission('members', 'view'));

-- Privátní bucket: žádné politiky pro anon/authenticated, číst i zapisovat smí jen service role.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('member-documents', 'member-documents', false, 15728640, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- voting_sessions: schůze / hlasovací bloky
-- ---------------------------------------------------------------------------
create table if not exists public.voting_sessions (
  id                uuid primary key default gen_random_uuid(),
  title_cs          text not null check (length(title_cs) between 1 and 200),
  title_en          text not null default '' check (length(title_en) <= 200),
  description_cs    text not null default '' check (length(description_cs) <= 5000),
  description_en    text not null default '' check (length(description_en) <= 5000),
  starts_at         timestamptz,
  status            text not null default 'draft' check (status in ('draft', 'active', 'closed', 'archived')),
  quorum_required   integer not null default 0 check (quorum_required between 0 and 100000),
  -- Tajný odkaz na 16:9 projekci. Nikdy se nevrací členům; platí jen u schůze draft/active a 24 h po uzavření.
  projection_token  text unique not null default public.new_ticket_token() check (projection_token ~ '^[A-Za-z0-9_-]{32,80}$'),
  closed_at         timestamptz,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Najednou běží nejvýš jedna schůze (členové i projekce vždy vědí, kde se hlasuje).
create unique index if not exists voting_sessions_single_active on public.voting_sessions (status) where status = 'active';
create index if not exists voting_sessions_list_idx on public.voting_sessions (created_at desc);

drop trigger if exists voting_sessions_set_updated_at on public.voting_sessions;
create trigger voting_sessions_set_updated_at
  before update on public.voting_sessions
  for each row execute function public.set_updated_at();

create or replace function public.voting_sessions_status_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'closed' then
      new.closed_at := now();
    elsif new.status = 'active' then
      new.closed_at := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists voting_sessions_status_change on public.voting_sessions;
create trigger voting_sessions_status_change
  before update of status on public.voting_sessions
  for each row execute function public.voting_sessions_status_change();

alter table public.voting_sessions enable row level security;
revoke all on public.voting_sessions from anon, authenticated;
-- Token projekce není mezi sloupci, které smí číst přihlášení uživatelé.
grant select (id, title_cs, title_en, description_cs, description_en, starts_at, status, quorum_required, closed_at, created_at, updated_at)
  on public.voting_sessions to authenticated;

drop policy if exists voting_sessions_select on public.voting_sessions;
create policy voting_sessions_select on public.voting_sessions
  for select to authenticated
  using (
    (status <> 'draft' and public.module_readable('voting') and public.auth_is_member())
    or public.has_module_permission('voting', 'view')
  );

-- ---------------------------------------------------------------------------
-- voting_questions: body k hlasování
-- ---------------------------------------------------------------------------
create table if not exists public.voting_questions (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.voting_sessions (id) on delete cascade,
  sort_order      integer not null default 0,
  title_cs        text not null check (length(title_cs) between 1 and 300),
  title_en        text not null default '' check (length(title_en) <= 300),
  description_cs  text not null default '' check (length(description_cs) <= 5000),
  description_en  text not null default '' check (length(description_en) <= 5000),
  question_type   text not null default 'yes_no_abstain' check (question_type in ('yes_no_abstain', 'single_choice', 'multiple_choice')),
  -- [{ id, label_cs, label_en }]; u yes_no_abstain prázdné (možnosti jsou pevné: yes / no / abstain).
  options         jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 20),
  max_choices     integer not null default 1 check (max_choices between 1 and 20),
  -- VOT-001: hlasování je ve výchozím stavu tajné.
  is_secret       boolean not null default true,
  status          text not null default 'pending' check (status in ('pending', 'open', 'closed')),
  opened_at       timestamptz,
  closed_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists voting_questions_session_idx on public.voting_questions (session_id, sort_order, created_at);
-- V jedné schůzi je otevřený nejvýš jeden bod.
create unique index if not exists voting_questions_single_open on public.voting_questions (session_id) where status = 'open';

drop trigger if exists voting_questions_set_updated_at on public.voting_questions;
create trigger voting_questions_set_updated_at
  before update on public.voting_questions
  for each row execute function public.set_updated_at();

-- Stavový automat pending → open → closed a zámek pravidel hlasování po otevření bodu
-- (po prvním hlasu už nejde změnit tajnost, typ ani možnosti).
create or replace function public.voting_questions_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    if old.status = 'pending' and new.status = 'open' then
      new.opened_at := now();
    elsif old.status = 'open' and new.status = 'closed' then
      new.closed_at := now();
    else
      raise exception 'invalid_transition';
    end if;
  end if;
  if old.status <> 'pending' and (
    new.is_secret is distinct from old.is_secret
    or new.question_type is distinct from old.question_type
    or new.options is distinct from old.options
    or new.max_choices is distinct from old.max_choices
    or new.session_id is distinct from old.session_id
  ) then
    raise exception 'question_locked';
  end if;
  return new;
end;
$$;

drop trigger if exists voting_questions_guard on public.voting_questions;
create trigger voting_questions_guard
  before update on public.voting_questions
  for each row execute function public.voting_questions_guard();

alter table public.voting_questions enable row level security;
revoke all on public.voting_questions from anon, authenticated;
grant select on public.voting_questions to authenticated;

drop policy if exists voting_questions_select on public.voting_questions;
create policy voting_questions_select on public.voting_questions
  for select to authenticated
  using (
    public.has_module_permission('voting', 'view')
    or (public.module_readable('voting') and public.auth_is_member()
      and exists (select 1 from public.voting_sessions s where s.id = session_id and s.status <> 'draft'))
  );

-- ---------------------------------------------------------------------------
-- voting_participation: KDO hlasoval (ochrana proti vícenásobnému hlasování)
-- ---------------------------------------------------------------------------
create table if not exists public.voting_participation (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.voting_questions (id) on delete cascade,
  user_id      uuid references public.profiles (id) on delete set null,
  voted_at     timestamptz not null default now(),
  constraint voting_participation_once unique (question_id, user_id)
);

create index if not exists voting_participation_user_idx on public.voting_participation (user_id) where user_id is not null;

alter table public.voting_participation enable row level security;
revoke all on public.voting_participation from anon, authenticated;
grant select on public.voting_participation to authenticated;

drop policy if exists voting_participation_select on public.voting_participation;
create policy voting_participation_select on public.voting_participation
  for select to authenticated
  using ((user_id is not null and user_id = auth.uid()) or public.has_module_permission('voting', 'view'));

-- ---------------------------------------------------------------------------
-- voting_ballots: JAK se hlasovalo (u tajného hlasování bez vazby na člověka)
-- ---------------------------------------------------------------------------
create table if not exists public.voting_ballots (
  id                uuid primary key default gen_random_uuid(),
  question_id       uuid not null references public.voting_questions (id) on delete cascade,
  selected_options  jsonb not null check (jsonb_typeof(selected_options) = 'array' and jsonb_array_length(selected_options) between 1 and 20),
  -- Vyplněno jen u veřejného (jmenovitého) hlasování (VOT-003). U tajného striktně null.
  voter_user_id     uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now()
);

create index if not exists voting_ballots_question_idx on public.voting_ballots (question_id);

create or replace function public.voting_ballots_enforce_secrecy()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_secret boolean;
  v_opened timestamptz;
begin
  if tg_op = 'UPDATE' then
    raise exception 'ballot_immutable';
  end if;
  select q.is_secret, q.opened_at into v_secret, v_opened from public.voting_questions q where q.id = new.question_id;
  if v_secret is null then
    raise exception 'question_not_found';
  end if;
  if v_secret then
    new.voter_user_id := null;
    -- Stejný čas u všech hlasů bodu: z časové značky nejde dovodit, který hlas patří ke kterému záznamu účasti.
    new.created_at := coalesce(v_opened, date_trunc('day', now()));
  end if;
  return new;
end;
$$;

drop trigger if exists voting_ballots_enforce_secrecy on public.voting_ballots;
create trigger voting_ballots_enforce_secrecy
  before insert or update on public.voting_ballots
  for each row execute function public.voting_ballots_enforce_secrecy();

-- Hlasy nikdo nečte napřímo: výsledky jdou jen přes voting_question_tally() na serveru.
alter table public.voting_ballots enable row level security;
revoke all on public.voting_ballots from anon, authenticated;

-- ---------------------------------------------------------------------------
-- cast_vote(): odevzdání hlasu
-- ---------------------------------------------------------------------------
create or replace function public.cast_vote(p_question_id uuid, p_selected_options jsonb)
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
  select s.status into v_session_status from public.voting_sessions s where s.id = v_q.session_id;
  if v_session_status is distinct from 'active' then
    raise exception 'question_not_open';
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
      if v_q.question_type = 'single_choice' and v_count <> 1 then
        raise exception 'invalid_selection';
      end if;
      if v_q.question_type = 'multiple_choice' and v_count > v_q.max_choices then
        raise exception 'invalid_selection';
      end if;
    end if;
  end if;

  insert into public.voting_participation (question_id, user_id)
  values (p_question_id, v_uid)
  on conflict (question_id, user_id) do nothing;
  if not found then
    raise exception 'already_voted';
  end if;

  insert into public.voting_ballots (question_id, selected_options, voter_user_id)
  values (p_question_id, v_sel, case when v_q.is_secret then null else v_uid end);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.cast_vote(uuid, jsonb) from public;
grant execute on function public.cast_vote(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- voting_question_tally(): součty hlasů (jen server; kdy výsledky ukázat, rozhoduje API)
-- ---------------------------------------------------------------------------
create or replace function public.voting_question_tally(p_question_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'participants', (select count(*) from public.voting_participation p where p.question_id = p_question_id),
    'ballots', (select count(*) from public.voting_ballots b where b.question_id = p_question_id),
    'counts', coalesce((
      select jsonb_object_agg(t.option_id, t.n)
      from (
        select o.value as option_id, count(*) as n
        from public.voting_ballots b
        cross join lateral jsonb_array_elements_text(b.selected_options) o(value)
        where b.question_id = p_question_id
        group by o.value
      ) t
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.voting_question_tally(uuid) from public, anon, authenticated;
grant execute on function public.voting_question_tally(uuid) to service_role;
