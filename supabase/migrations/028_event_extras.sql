-- 028_event_extras.sql: doplňky akcí (WEB-024 shrnutí a účast, EVT-044 dotazy pro hosta, EVT-046 potvrzení o
-- účasti, EVT-047 předání vstupenky). Vše výchozí vypnuté/prázdné (CUST-001). Idempotentní; bez BEGIN/COMMIT.

create table if not exists public.event_extras (
  event_id            uuid primary key references public.events (id) on delete cascade,
  recap_cs            text not null default '' check (length(recap_cs) <= 2000),
  recap_en            text not null default '' check (length(recap_en) <= 2000),
  attendees           integer check (attendees is null or (attendees >= 0 and attendees <= 100000)),
  questions_enabled   boolean not null default false,
  guest_name          text not null default '' check (length(guest_name) <= 160),
  certificate_enabled boolean not null default false,
  transfer_enabled    boolean not null default false,
  updated_at          timestamptz not null default now()
);

create table if not exists public.event_questions (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  question    text not null check (length(question) between 5 and 500),
  author_name text not null default '' check (length(author_name) <= 80),
  created_at  timestamptz not null default now()
);
create index if not exists event_questions_event_idx on public.event_questions (event_id, created_at);

alter table public.event_extras enable row level security;
alter table public.event_questions enable row level security;

-- Doplňky čte každý, kdo smí vidět samotnou akci (poddotaz běží pod RLS tabulky events). Zápis jen service role.
drop policy if exists event_extras_read on public.event_extras;
create policy event_extras_read on public.event_extras for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_extras.event_id));
revoke insert, update, delete on public.event_extras from anon, authenticated;
grant select on public.event_extras to anon, authenticated;

-- Dotazy nečte nikdo napřímo (jen service role po guardu v adminu).
revoke all on public.event_questions from anon, authenticated;
