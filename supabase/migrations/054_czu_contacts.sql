-- VOT-014, INT-027, AUT-035: import veřejných kontaktů ČZU do Linky. Výchozí stav vypnuto.
alter table public.phone_contacts add column if not exists source text not null default 'csv';
alter table public.phone_contacts add column if not exists source_key text;
alter table public.phone_contacts add column if not exists czu_page text;
create unique index if not exists phone_contacts_source_key_idx on public.phone_contacts (source_key);

create table if not exists public.czu_contact_pages (
  letter       text primary key,
  hash         text,
  entries      integer not null default 0,
  fetched_at   timestamptz,
  locked_until timestamptz not null default 'epoch'
);
insert into public.czu_contact_pages (letter) values ('_') on conflict do nothing;

create table if not exists public.czu_contact_changes (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  added      integer not null default 0,
  changed    integer not null default 0,
  removed    integer not null default 0,
  suspicious integer not null default 0,
  names      jsonb not null default '[]'::jsonb
);

alter table public.czu_contact_pages enable row level security;
alter table public.czu_contact_changes enable row level security;
revoke all on public.czu_contact_pages from anon, authenticated;
revoke all on public.czu_contact_changes from anon, authenticated;

insert into public.site_settings (key, value, is_public)
values ('board.czu_import', '{"enabled": false}'::jsonb, false)
on conflict (key) do nothing;
