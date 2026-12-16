-- 029_voting_extensions.sql: okruh hlasujících (VOT-006), pořadové hlasování (VOT-009), diskuze pod bodem
-- (VOT-025) a navázaný úkol / událost (VOT-029). Vše výchozí vypnuté. Idempotentní; bez BEGIN/COMMIT.

create table if not exists public.voting_group_members (
  group_key text not null check (group_key in ('committee', 'leadership', 'pr', 'production', 'it', 'finance', 'education')),
  user_id   uuid not null references auth.users (id) on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (group_key, user_id)
);

alter table public.voting_questions add column if not exists audience_group text
  check (audience_group is null or audience_group in ('committee', 'leadership', 'pr', 'production', 'it', 'finance', 'education'));
alter table public.voting_questions add column if not exists eligible_snapshot integer;
alter table public.voting_questions add column if not exists discussion_enabled boolean not null default false;
alter table public.voting_questions add column if not exists follow_up_task_id uuid references public.tasks (id) on delete set null;
alter table public.voting_questions add column if not exists follow_up_entry_id uuid references public.calendar_entries (id) on delete set null;

alter table public.voting_questions drop constraint if exists voting_questions_question_type_check;
alter table public.voting_questions add constraint voting_questions_question_type_check
  check (question_type in ('yes_no_abstain', 'single_choice', 'multiple_choice', 'ranked'));

-- Okruh se po otevření nemění a při otevření se zapíše počet oprávněných (kvórum se pak počítá z něj).
create or replace function public.voting_questions_audience_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status <> 'pending' and new.audience_group is distinct from old.audience_group then
    raise exception 'question_locked';
  end if;
  if old.status = 'pending' and new.status = 'open' then
    if new.audience_group is null then
      new.eligible_snapshot := null;
    else
      new.eligible_snapshot := (
        select count(*) from public.voting_group_members g
        join public.profiles p on p.id = g.user_id and p.is_active and p.is_member
        where g.group_key = new.audience_group
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists voting_questions_audience_guard on public.voting_questions;
create trigger voting_questions_audience_guard
  before update on public.voting_questions
  for each row execute function public.voting_questions_audience_guard();

create table if not exists public.voting_comments (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.voting_questions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  body        text not null check (length(btrim(body)) between 1 and 1000),
  created_at  timestamptz not null default now()
);
create index if not exists voting_comments_question_idx on public.voting_comments (question_id, created_at);

-- Obě tabulky bez politik: čte i zapisuje jen service role po guardu.
alter table public.voting_group_members enable row level security;
alter table public.voting_comments enable row level security;
revoke all on public.voting_group_members from anon, authenticated;
revoke all on public.voting_comments from anon, authenticated;

-- cast_vote: přidaný okruh hlasujících a pořadové hlasování, jinak beze změny oproti 012.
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

  -- VOT-006: bod jen pro vybraný okruh.
  if v_q.audience_group is not null and not exists (
    select 1 from public.voting_group_members g where g.group_key = v_q.audience_group and g.user_id = v_uid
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

-- U pořadového hlasování se vrací i anonymní pořadí (jen service role); vyřazovací kola počítá server.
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
    ), '{}'::jsonb),
    'rankings', (
      select jsonb_agg(b.selected_options order by b.selected_options::text)
      from public.voting_ballots b
      join public.voting_questions q on q.id = b.question_id and q.question_type = 'ranked'
      where b.question_id = p_question_id
    )
  );
$$;
