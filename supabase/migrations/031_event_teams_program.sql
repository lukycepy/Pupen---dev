-- 031_event_teams_program.sql: týmové přihlášky (EVT-009), program akce po blocích a přihlášky na bloky
-- (EVT-022/023). Vše výchozí prázdné. Idempotentní; bez BEGIN/COMMIT.

alter table public.event_registrations add column if not exists team_name text check (team_name is null or length(team_name) between 2 and 60);
create unique index if not exists event_registrations_team_key
  on public.event_registrations (event_id, lower(team_name)) where team_name is not null and status <> 'cancelled';

create table if not exists public.event_blocks (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  title_cs    text not null check (length(btrim(title_cs)) between 1 and 200),
  title_en    text not null default '' check (length(title_en) <= 200),
  location    text not null default '' check (length(location) <= 200),
  signup      boolean not null default false,
  capacity    integer check (capacity is null or (capacity > 0 and capacity <= 100000)),
  check (ends_at > starts_at)
);
create index if not exists event_blocks_event_idx on public.event_blocks (event_id, starts_at);

create table if not exists public.event_block_signups (
  block_id        uuid not null references public.event_blocks (id) on delete cascade,
  registration_id uuid not null references public.event_registrations (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (block_id, registration_id)
);
create index if not exists event_block_signups_registration_idx on public.event_block_signups (registration_id);

alter table public.event_blocks enable row level security;
alter table public.event_block_signups enable row level security;

-- Program čte každý, kdo smí vidět akci; přihlášky na bloky jen service role.
drop policy if exists event_blocks_read on public.event_blocks;
create policy event_blocks_read on public.event_blocks for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_blocks.event_id));
revoke insert, update, delete on public.event_blocks from anon, authenticated;
grant select on public.event_blocks to anon, authenticated;
revoke all on public.event_block_signups from anon, authenticated;

-- Atomické přihlášení / odhlášení bloku: kapacita v místech, bez časových překryvů.
create or replace function public.set_block_signup(p_registration uuid, p_block uuid, p_join boolean)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  r public.event_registrations%rowtype;
  b public.event_blocks%rowtype;
  v_taken integer;
begin
  select * into r from public.event_registrations where id = p_registration;
  if not found or r.status not in ('confirmed', 'pending_payment') then
    return 'not_allowed';
  end if;
  select * into b from public.event_blocks where id = p_block and event_id = r.event_id for update;
  if not found or not b.signup then
    return 'not_found';
  end if;
  if now() >= b.starts_at then
    return 'started';
  end if;
  if not p_join then
    delete from public.event_block_signups where block_id = b.id and registration_id = r.id;
    return 'ok';
  end if;
  if exists (select 1 from public.event_block_signups where block_id = b.id and registration_id = r.id) then
    return 'ok';
  end if;
  -- Zámek registrace brání souběžnému přihlášení dvou překrývajících se bloků.
  perform 1 from public.event_registrations where id = r.id for update;
  if exists (
    select 1 from public.event_block_signups s join public.event_blocks o on o.id = s.block_id
    where s.registration_id = r.id and o.starts_at < b.ends_at and o.ends_at > b.starts_at
  ) then
    return 'overlap';
  end if;
  select coalesce(sum(x.seats), 0) into v_taken
  from public.event_block_signups s join public.event_registrations x on x.id = s.registration_id and x.status in ('confirmed', 'pending_payment')
  where s.block_id = b.id;
  if b.capacity is not null and v_taken + r.seats > b.capacity then
    return 'full';
  end if;
  insert into public.event_block_signups (block_id, registration_id) values (b.id, r.id);
  return 'ok';
end;
$$;

revoke all on function public.set_block_signup(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_block_signup(uuid, uuid, boolean) to service_role;
