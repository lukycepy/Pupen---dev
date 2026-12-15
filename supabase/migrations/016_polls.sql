-- 016_polls.sql: Modul Veřejné ankety (VOT-010 rychlé ankety, VOT-011 ochrana proti vícenásobnému hlasování,
-- VOT-028 anketa spokojenosti, VOT-033 fotosoutěž, VOT-039 export grafu, CAL-023 vítězný termín → kalendář).
-- Idempotentní; bez vlastního BEGIN/COMMIT (transakci řídí migrate.js).
--
-- Tajnost hlasu: poll_voters (kdo už hlasoval, jen HMAC klíč) a poll_votes (pro co) nejsou propojené.
-- Hlas zapisuje jen cast_poll_vote() se service role (server po kontrole viditelnosti a rate limitu).

insert into public.module_settings (module_key, visibility)
values ('polls', 'hidden')
on conflict (module_key) do nothing;

create table if not exists public.polls (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title_cs            text not null check (length(trim(title_cs)) between 1 and 200),
  title_en            text not null default '' check (length(title_en) <= 200),
  description_cs      text not null default '' check (length(description_cs) <= 4000),
  description_en      text not null default '' check (length(description_en) <= 4000),
  -- choice = text, date = výběr termínu, photo = fotosoutěž, scale = spokojenost 1–5
  kind                text not null default 'choice' check (kind in ('choice', 'date', 'photo', 'scale')),
  audience            text not null default 'public' check (audience in ('public', 'members')),
  -- device = anonymně (cookie zařízení + limit na IP), account = jeden hlas na přihlášený účet
  vote_mode           text not null default 'device' check (vote_mode in ('device', 'account')),
  multiple            boolean not null default false,
  max_choices         integer not null default 1 check (max_choices between 1 and 20),
  results_visibility  text not null default 'after_vote' check (results_visibility in ('always', 'after_vote', 'after_close', 'hidden')),
  status              text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  opens_at            timestamptz,
  closes_at           timestamptz,
  calendar_entry_id   uuid,
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at),
  check (kind <> 'scale' or multiple = false)
);

create index if not exists polls_status_idx on public.polls (status, created_at desc);

drop trigger if exists polls_set_updated_at on public.polls;
create trigger polls_set_updated_at
  before update on public.polls
  for each row execute function public.set_updated_at();

create table if not exists public.poll_options (
  id         uuid primary key default gen_random_uuid(),
  poll_id    uuid not null references public.polls (id) on delete cascade,
  label_cs   text not null check (length(trim(label_cs)) between 1 and 200),
  label_en   text not null default '' check (length(label_en) <= 200),
  image_url  text check (image_url is null or image_url ~ '^https://'),
  starts_at  timestamptz,
  ends_at    timestamptz,
  position   integer not null default 0,
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create index if not exists poll_options_poll_idx on public.poll_options (poll_id, position);

create table if not exists public.poll_voters (
  poll_id    uuid not null references public.polls (id) on delete cascade,
  voter_key  text not null check (voter_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default date_trunc('hour', now()),
  primary key (poll_id, voter_key)
);

create table if not exists public.poll_votes (
  id         uuid primary key default gen_random_uuid(),
  poll_id    uuid not null references public.polls (id) on delete cascade,
  option_id  uuid not null references public.poll_options (id) on delete cascade,
  created_at timestamptz not null default date_trunc('hour', now())
);

create index if not exists poll_votes_poll_idx on public.poll_votes (poll_id, option_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_voters enable row level security;
alter table public.poll_votes enable row level security;

revoke all on public.polls, public.poll_options, public.poll_voters, public.poll_votes from anon, authenticated;
grant select on public.polls, public.poll_options to anon, authenticated;

create or replace function public.poll_readable(p_status text, p_audience text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_module_permission('polls', 'view')
    or (
      p_status in ('open', 'closed')
      and public.module_readable('polls')
      and (p_audience = 'public' or public.auth_profile_role() is not null)
    );
$$;

revoke all on function public.poll_readable(text, text) from public;
grant execute on function public.poll_readable(text, text) to anon, authenticated, service_role;

drop policy if exists polls_select on public.polls;
create policy polls_select on public.polls
  for select to anon, authenticated
  using (public.poll_readable(status, audience));

drop policy if exists poll_options_select on public.poll_options;
create policy poll_options_select on public.poll_options
  for select to anon, authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id and public.poll_readable(p.status, p.audience)));

-- poll_voters a poll_votes: žádné policies, čte jen service role.

-- ---------------------------------------------------------------------------
-- cast_poll_vote: atomický zápis hlasu (jen service role)
-- ---------------------------------------------------------------------------
create or replace function public.cast_poll_vote(p_poll_id uuid, p_voter_key text, p_option_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll public.polls%rowtype;
  v_count integer := coalesce(array_length(p_option_ids, 1), 0);
  v_valid integer;
begin
  select * into v_poll from public.polls where id = p_poll_id for share;
  if not found then
    raise exception 'poll_not_found' using errcode = 'P0001';
  end if;
  if v_poll.status <> 'open'
     or (v_poll.opens_at is not null and now() < v_poll.opens_at)
     or (v_poll.closes_at is not null and now() >= v_poll.closes_at) then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;
  if v_count < 1 or (not v_poll.multiple and v_count > 1) or (v_poll.multiple and v_count > v_poll.max_choices) then
    raise exception 'poll_invalid_choice' using errcode = 'P0001';
  end if;
  select count(distinct o.id) into v_valid from public.poll_options o where o.poll_id = p_poll_id and o.id = any (p_option_ids);
  if v_valid <> v_count then
    raise exception 'poll_invalid_choice' using errcode = 'P0001';
  end if;

  begin
    insert into public.poll_voters (poll_id, voter_key) values (p_poll_id, p_voter_key);
  exception when unique_violation then
    raise exception 'poll_already_voted' using errcode = 'P0001';
  end;

  insert into public.poll_votes (poll_id, option_id)
  select p_poll_id, unnest(p_option_ids);
end;
$$;

revoke all on function public.cast_poll_vote(uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.cast_poll_vote(uuid, text, uuid[]) to service_role;

-- Součty: počet hlasujících a hlasy podle možností (jen service role; server rozhoduje, komu je ukáže).
create or replace function public.poll_tally(p_poll_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'voters', (select count(*) from public.poll_voters v where v.poll_id = p_poll_id),
    'options', coalesce((
      select jsonb_object_agg(o.id, (select count(*) from public.poll_votes pv where pv.option_id = o.id))
      from public.poll_options o where o.poll_id = p_poll_id
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.poll_tally(uuid) from public, anon, authenticated;
grant execute on function public.poll_tally(uuid) to service_role;
