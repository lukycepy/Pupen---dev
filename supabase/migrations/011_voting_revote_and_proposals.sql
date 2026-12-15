-- 011_voting_revote_and_proposals.sql: Modul 4 - doplnění bodů za jednání, členské návrhy bodů, zrušení a opakování hlasování.
-- Idempotentní. Bez vlastního BEGIN/COMMIT (transakci řídí migrate.js).
-- (Číslo 011: 008 = ip_whitelist_schedule, 009 = voting_pause_delete, 010 = ip_access_requests.)
--
-- CUST-001: schůze mají členské návrhy ve výchozím stavu vypnuté (allow_member_proposals = false).
-- CUST-002 / SEC-005: tajnost hlasování se nemění. Opakované kolo je nový bod se stejným zadáním a vlastními
-- hlasy (trigger voting_ballots_enforce_secrecy platí i pro něj); zrušený bod si hlasy ponechává pro audit.
-- cast_vote() se nemění: hlas projde jen když bod je 'open' a schůze 'active' (annulled, closed, pending
-- i paused schůze odmítne s question_not_open / session_paused).

-- ---------------------------------------------------------------------------
-- voting_sessions: členské návrhy (výchozí vypnuto)
-- ---------------------------------------------------------------------------
alter table public.voting_sessions add column if not exists allow_member_proposals boolean not null default false;
grant select (allow_member_proposals) on public.voting_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- voting_questions: stav 'annulled', kola a původ bodu
-- ---------------------------------------------------------------------------
alter table public.voting_questions drop constraint if exists voting_questions_status_check;
alter table public.voting_questions
  add constraint voting_questions_status_check check (status in ('pending', 'open', 'closed', 'annulled'));

alter table public.voting_questions add column if not exists round_number integer not null default 1;
alter table public.voting_questions drop constraint if exists voting_questions_round_number_check;
alter table public.voting_questions add constraint voting_questions_round_number_check check (round_number between 1 and 50);
alter table public.voting_questions add column if not exists parent_question_id uuid references public.voting_questions (id) on delete set null;
alter table public.voting_questions add column if not exists proposed_by uuid references public.profiles (id) on delete set null;
alter table public.voting_questions add column if not exists annulled_reason text;
alter table public.voting_questions drop constraint if exists voting_questions_annulled_reason_check;
alter table public.voting_questions add constraint voting_questions_annulled_reason_check check (annulled_reason is null or length(annulled_reason) <= 500);
alter table public.voting_questions add column if not exists annulled_at timestamptz;
alter table public.voting_questions add column if not exists annulled_by uuid references public.profiles (id) on delete set null;

-- Stavový automat: pending → open → closed; open/closed → annulled (konečný stav).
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
    elsif old.status in ('open', 'closed') and new.status = 'annulled' then
      new.annulled_at := coalesce(new.annulled_at, now());
      new.closed_at := coalesce(old.closed_at, now());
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

-- ---------------------------------------------------------------------------
-- voting_member_proposals: návrhy bodů od členů
-- ---------------------------------------------------------------------------
create table if not exists public.voting_member_proposals (
  id                    uuid primary key default gen_random_uuid(),
  session_id            uuid not null references public.voting_sessions (id) on delete cascade,
  proposed_by           uuid not null references public.profiles (id) on delete cascade,
  title_cs              text not null check (length(title_cs) between 1 and 300),
  title_en              text check (title_en is null or length(title_en) <= 300),
  description_cs        text check (description_cs is null or length(description_cs) <= 5000),
  description_en        text check (description_en is null or length(description_en) <= 5000),
  question_type         text not null default 'yes_no_abstain' check (question_type in ('yes_no_abstain', 'single_choice', 'multiple_choice')),
  options               jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 20),
  max_choices           integer not null default 1 check (max_choices between 1 and 20),
  is_secret             boolean not null default true,
  status                text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason      text check (rejection_reason is null or length(rejection_reason) <= 500),
  approved_question_id  uuid references public.voting_questions (id) on delete set null,
  reviewed_by           uuid references public.profiles (id) on delete set null,
  reviewed_at           timestamptz,
  created_at            timestamptz not null default now()
);

create index if not exists voting_member_proposals_session_idx on public.voting_member_proposals (session_id, status, created_at desc);
create index if not exists voting_member_proposals_user_idx on public.voting_member_proposals (proposed_by, session_id);

-- Smí člen do schůze podat návrh? (schůze má návrhy zapnuté a je v konceptu / běží / je přerušená.)
-- SECURITY DEFINER, protože člen koncept schůze přes RLS nevidí.
create or replace function public.voting_proposals_open(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.voting_sessions s
    where s.id = p_session_id and s.allow_member_proposals and s.status in ('draft', 'active', 'paused')
  );
$$;

revoke all on function public.voting_proposals_open(uuid) from public;
grant execute on function public.voting_proposals_open(uuid) to authenticated;

-- Nejvýš 5 nevyřízených návrhů na člena a schůzi (pojistka i pro přímý zápis).
create or replace function public.voting_member_proposals_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'pending' and (
    select count(*) from public.voting_member_proposals p
    where p.session_id = new.session_id and p.proposed_by = new.proposed_by and p.status = 'pending'
  ) >= 5 then
    raise exception 'too_many_proposals';
  end if;
  return new;
end;
$$;

drop trigger if exists voting_member_proposals_limit on public.voting_member_proposals;
create trigger voting_member_proposals_limit
  before insert on public.voting_member_proposals
  for each row execute function public.voting_member_proposals_limit();

alter table public.voting_member_proposals enable row level security;
revoke all on public.voting_member_proposals from anon, authenticated;
grant select on public.voting_member_proposals to authenticated;
grant insert (session_id, proposed_by, title_cs, title_en, description_cs, description_en, question_type, options, max_choices, is_secret)
  on public.voting_member_proposals to authenticated;

drop policy if exists voting_member_proposals_select on public.voting_member_proposals;
create policy voting_member_proposals_select on public.voting_member_proposals
  for select to authenticated
  using (proposed_by = auth.uid() or public.has_module_permission('voting', 'view'));

drop policy if exists voting_member_proposals_insert on public.voting_member_proposals;
create policy voting_member_proposals_insert on public.voting_member_proposals
  for insert to authenticated
  with check (
    proposed_by = auth.uid()
    and status = 'pending'
    and approved_question_id is null
    and public.module_readable('voting')
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.is_member)
    and public.voting_proposals_open(session_id)
  );

drop policy if exists voting_member_proposals_admin_update on public.voting_member_proposals;
create policy voting_member_proposals_admin_update on public.voting_member_proposals
  for update to authenticated
  using (public.has_module_permission('voting', 'edit'))
  with check (public.has_module_permission('voting', 'edit'));
grant update on public.voting_member_proposals to authenticated;
