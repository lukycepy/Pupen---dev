-- Převod vstupenky jednorázovým odkazem (platí 48 h, držitel ho může zrušit). Kód je tajný, v DB jen jako SHA-256.
create table if not exists public.ticket_transfers (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.event_registrations(id) on delete cascade,
  code_hash       text not null unique,
  status          text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now()
);
create index if not exists ticket_transfers_registration_idx on public.ticket_transfers (registration_id, status);
alter table public.ticket_transfers enable row level security;
revoke all on public.ticket_transfers from anon, authenticated;
