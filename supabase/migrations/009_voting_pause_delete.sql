-- 009_voting_pause_delete.sql: Modul 4 - přerušení a obnovení schůze (status 'paused') a trvalé smazání schůze.
-- Idempotentní: lze spustit opakovaně. Bez vlastního BEGIN/COMMIT (transakci řídí migrate.js).
-- (Číslo 009: 008 je obsazená migrací 008_ip_whitelist_schedule.sql.)
--
-- Obsah:
--   * voting_sessions.status: nově 'draft' | 'active' | 'paused' | 'closed' | 'archived'.
--   * voting_sessions.pause_reason: volitelný důvod přerušení (viditelný členům i na projekci).
--   * Unikátní index: najednou běží nebo je přerušena nejvýš jedna schůze (active + paused).
--   * cast_vote(): v přerušené schůzi se nehlasuje (výjimka 'session_paused').
--   * Smazání schůze kaskádově smaže body, účast i hlasy (FK ON DELETE CASCADE z 007, ověřeno níže).

-- ---------------------------------------------------------------------------
-- Stav 'paused' + důvod přerušení
-- ---------------------------------------------------------------------------
alter table public.voting_sessions drop constraint if exists voting_sessions_status_check;
alter table public.voting_sessions
  add constraint voting_sessions_status_check check (status in ('draft', 'active', 'paused', 'closed', 'archived'));

alter table public.voting_sessions add column if not exists pause_reason text;
alter table public.voting_sessions drop constraint if exists voting_sessions_pause_reason_check;
alter table public.voting_sessions
  add constraint voting_sessions_pause_reason_check check (pause_reason is null or length(pause_reason) <= 200);

-- Členové čtou jen vyjmenované sloupce (projection_token mezi nimi není), důvod přerušení přidáváme.
grant select (pause_reason) on public.voting_sessions to authenticated;

-- Najednou běží nebo je přerušena nejvýš jedna schůze.
drop index if exists public.voting_sessions_single_active;
create unique index if not exists voting_sessions_single_running
  on public.voting_sessions ((true)) where status in ('active', 'paused');

-- Důvod přerušení platí jen v přerušené schůzi; uzavření nastaví closed_at, návrat do 'active' ho smaže.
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
    if new.status <> 'paused' then
      new.pause_reason := null;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- cast_vote(): odmítne hlas v přerušené schůzi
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
-- Pojistka kaskády (007 ji už má): smazání schůze smaže body, účast i hlasy.
-- Pokud by FK kaskádu neměl, doplní se; jinak se nic nemění.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname, a.attname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f'
      and c.confdeltype <> 'c'
      and (
        (c.conrelid = 'public.voting_questions'::regclass and c.confrelid = 'public.voting_sessions'::regclass)
        or (c.conrelid = 'public.voting_participation'::regclass and c.confrelid = 'public.voting_questions'::regclass)
        or (c.conrelid = 'public.voting_ballots'::regclass and c.confrelid = 'public.voting_questions'::regclass)
      )
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references %s (id) on delete cascade',
      r.tbl, r.conname, r.attname,
      case when r.tbl = 'public.voting_questions'::regclass then 'public.voting_sessions' else 'public.voting_questions' end
    );
  end loop;
end
$$;
