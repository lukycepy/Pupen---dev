-- Zámky záznamů při úpravě v administraci (heartbeat + expirace).
create table if not exists public.edit_locks (
  resource   text not null check (resource in ('news', 'events')),
  record_id  uuid not null,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (resource, record_id)
);
create index if not exists edit_locks_expires_idx on public.edit_locks (expires_at);
alter table public.edit_locks enable row level security;
revoke all on public.edit_locks from anon, authenticated;
