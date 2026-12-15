-- 012_audit_todo1_extensions.sql: doplnění Modulů 1, 3 a 4 podle docs/v3-audit-checklist.md (TODO-1).
-- Idempotentní. Bez vlastního BEGIN/COMMIT (transakci řídí migrate.js).
--
-- Obsah:
--   * Hlasování (Modul 4):
--       - VOT-007: časové okno bodu (opens_at / closes_at), po closes_at cast_vote() hlas odmítne; otevření a uzavření
--         v čase dělá cron /api/cron/voting (AUT-032).
--       - VOT-026: změna hlasu do uzavření bodu, jen u veřejného (jmenovitého) hlasování a jen se zapnutým
--         allow_vote_change (CUST-001: výchozí false; u tajného bodu ho zakazuje check).
--       - VOT-027: potvrzení o započtení hlasu (receipt). cast_vote() vygeneruje náhodný kód, vrátí ho jen hlasujícímu
--         a u hlasu uloží pouze jeho SHA-256. Ověření voting_verify_receipt() řekne jen „započteno ano/ne“, nikdy volbu
--         (ochrana proti kupčení s hlasy). Hash náhodného kódu s člověkem nijak nesouvisí, tajnost se nemění.
--       - VOT-008 / AUT-031: upozornění členům, kteří ještě nehlasovali, 24 h před closes_at. Zapíná se u schůze
--         (remind_non_voters, výchozí false); reminder_sent_at brání opakovanému odeslání.
--   * Akce (Modul 3):
--       - EVT-030 / AUT-005: připomínky 24 h a 2 h před akcí (events.reminders_enabled, výchozí false).
--       - EVT-017 / AUT-009: automatické zrušení nezaplacené registrace po payment_due_days dnech (null = vypnuto).
--       - AUT-007: proběhlá akce se po skončení přepne na 'finished' (registrace se tím zavřou) – dělá cron.
--   * GDPR (Modul 1):
--       - SEC-014: anonymize_user_personal_data() pro samoobslužné „Právo být zapomenut“ (účetní údaje registrací zůstávají).
--       - site_settings 'gdpr.self_service' (export / výmaz), výchozí vypnuto (CUST-001).
--   * Pomocná tabulka cron_runs (AUT-036 základ): poslední běh automatizací, jen service role.

-- ---------------------------------------------------------------------------
-- voting_sessions / voting_questions: nové sloupce
-- ---------------------------------------------------------------------------
alter table public.voting_sessions add column if not exists remind_non_voters boolean not null default false;
grant select (remind_non_voters) on public.voting_sessions to authenticated;

alter table public.voting_questions add column if not exists opens_at timestamptz;
alter table public.voting_questions add column if not exists closes_at timestamptz;
alter table public.voting_questions add column if not exists allow_vote_change boolean not null default false;
alter table public.voting_questions add column if not exists reminder_sent_at timestamptz;

alter table public.voting_questions drop constraint if exists voting_questions_window_check;
alter table public.voting_questions
  add constraint voting_questions_window_check check (opens_at is null or closes_at is null or closes_at > opens_at);
alter table public.voting_questions drop constraint if exists voting_questions_vote_change_check;
alter table public.voting_questions
  add constraint voting_questions_vote_change_check check (not (allow_vote_change and is_secret));

-- Zámek pravidel po otevření bodu platí i pro allow_vote_change (změna pravidel během hlasování by byla nefér).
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
    or new.allow_vote_change is distinct from old.allow_vote_change
  ) then
    raise exception 'question_locked';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- voting_ballots: hash potvrzení (VOT-027)
-- ---------------------------------------------------------------------------
alter table public.voting_ballots add column if not exists receipt_hash text;
alter table public.voting_ballots drop constraint if exists voting_ballots_receipt_hash_check;
alter table public.voting_ballots
  add constraint voting_ballots_receipt_hash_check check (receipt_hash is null or receipt_hash ~ '^[0-9a-f]{64}$');
create unique index if not exists voting_ballots_receipt_hash_key on public.voting_ballots (receipt_hash) where receipt_hash is not null;

-- ---------------------------------------------------------------------------
-- cast_vote(): časové okno, změna hlasu, potvrzení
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
  v_changed boolean := false;
  v_receipt text;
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
  select s.status into v_session_status from public.voting_sessions s where s.id = v_q.session_id;
  if v_session_status = 'paused' then
    raise exception 'session_paused';
  end if;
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
    -- VOT-026: změna hlasu jen u veřejného bodu s povolenou změnou (u tajného by nešlo najít původní hlas).
    if v_q.is_secret or not v_q.allow_vote_change then
      raise exception 'already_voted';
    end if;
    delete from public.voting_ballots b where b.question_id = p_question_id and b.voter_user_id = v_uid;
    update public.voting_participation set voted_at = now() where question_id = p_question_id and user_id = v_uid;
    v_changed := true;
  end if;

  -- VOT-027: náhodný kód (2× UUID = 244 bitů entropie). Uloží se jen jeho SHA-256, kód dostane jen hlasující.
  v_receipt := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.voting_ballots (question_id, selected_options, voter_user_id, receipt_hash)
  values (
    p_question_id,
    v_sel,
    case when v_q.is_secret then null else v_uid end,
    encode(sha256(convert_to(v_receipt, 'UTF8')), 'hex')
  );

  return jsonb_build_object('ok', true, 'receipt', v_receipt, 'changed', v_changed);
end;
$$;

revoke all on function public.cast_vote(uuid, jsonb) from public;
grant execute on function public.cast_vote(uuid, jsonb) to authenticated;

-- Ověření potvrzení (VOT-027): jen počet shod, nikdy obsah hlasu. Smí člen (a správce modulu).
create or replace function public.voting_verify_receipt(p_question_id uuid, p_receipt text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;
  if not ((public.module_readable('voting') and public.auth_is_member()) or public.has_module_permission('voting', 'view')) then
    raise exception 'not_member';
  end if;
  if p_receipt is null or p_receipt !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  return exists (
    select 1 from public.voting_ballots b
    where b.question_id = p_question_id
      and b.receipt_hash = encode(sha256(convert_to(p_receipt, 'UTF8')), 'hex')
  );
end;
$$;

revoke all on function public.voting_verify_receipt(uuid, text) from public, anon;
grant execute on function public.voting_verify_receipt(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- events / event_registrations: připomínky a splatnost
-- ---------------------------------------------------------------------------
alter table public.events add column if not exists reminders_enabled boolean not null default false;
alter table public.events add column if not exists payment_due_days integer;
alter table public.events drop constraint if exists events_payment_due_days_check;
alter table public.events
  add constraint events_payment_due_days_check check (payment_due_days is null or payment_due_days between 1 and 60);

alter table public.event_registrations add column if not exists reminder_24h_sent_at timestamptz;
alter table public.event_registrations add column if not exists reminder_2h_sent_at timestamptz;
create index if not exists event_registrations_unpaid_idx
  on public.event_registrations (event_id, created_at) where status = 'pending_payment' and payment_status = 'unpaid';

-- ---------------------------------------------------------------------------
-- SEC-014: anonymizace osobních údajů jednoho uživatele (před smazáním účtu)
-- ---------------------------------------------------------------------------
create or replace function public.anonymize_user_personal_data(p_user_id uuid, p_email text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_regs integer;
  v_proposals integer;
begin
  -- Registrace: osobní údaje pryč, částka, VS a stav platby zůstávají kvůli účetnictví.
  update public.event_registrations r
  set full_name = 'Anonymizovaný účastník',
      email = 'anonymized@local',
      phone = null,
      custom_answers = '{}'::jsonb,
      user_id = null,
      notify_promotion = false,
      ticket_token = public.new_ticket_token(),
      anonymized_at = now()
  where r.anonymized_at is null
    and (r.user_id = p_user_id or (p_email is not null and length(p_email) >= 3 and lower(r.email) = lower(p_email)));
  get diagnostics v_regs = row_count;

  -- Nevyřízené návrhy bodů se smažou; vyřízené zůstanou bez autora (on delete cascade by smazal i schválené).
  delete from public.voting_member_proposals where proposed_by = p_user_id and status = 'pending';
  get diagnostics v_proposals = row_count;

  -- Jmenovité hlasy a účast: vazba na člověka se zruší, výsledky hlasování zůstanou beze změny.
  update public.voting_ballots set voter_user_id = null where voter_user_id = p_user_id;
  update public.voting_participation set user_id = null where user_id = p_user_id;
  update public.voting_questions set proposed_by = null where proposed_by = p_user_id;

  return jsonb_build_object('registrations', v_regs, 'proposals_deleted', v_proposals);
end;
$$;

revoke all on function public.anonymize_user_personal_data(uuid, text) from public, anon, authenticated;
grant execute on function public.anonymize_user_personal_data(uuid, text) to service_role;

-- voting_member_proposals.proposed_by je NOT NULL + on delete cascade: schválené návrhy by smazání účtu odstranilo
-- i se záznamem o tom, odkud bod přišel. Povolíme null a změníme FK na set null.
alter table public.voting_member_proposals alter column proposed_by drop not null;
do $$
declare
  v_con text;
begin
  select c.conname into v_con
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.conrelid = 'public.voting_member_proposals'::regclass and c.contype = 'f' and a.attname = 'proposed_by' and c.confdeltype = 'c';
  if v_con is not null then
    execute format('alter table public.voting_member_proposals drop constraint %I', v_con);
    alter table public.voting_member_proposals
      add constraint voting_member_proposals_proposed_by_fkey foreign key (proposed_by) references public.profiles (id) on delete set null;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- site_settings: samoobsluha GDPR (výchozí vypnuto, veřejný klíč kvůli stránce Ochrana osobních údajů)
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value, is_public)
values ('gdpr.self_service', '{"export": false, "erase": false}'::jsonb, true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- cron_runs: poslední běh automatizací (jen service role)
-- ---------------------------------------------------------------------------
create table if not exists public.cron_runs (
  job          text primary key check (job ~ '^[a-z][a-z0-9_-]{1,63}$'),
  last_run_at  timestamptz not null default now(),
  ok           boolean not null default true,
  result       jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object')
);

alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from anon, authenticated;
