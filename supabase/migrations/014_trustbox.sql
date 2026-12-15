-- 014_trustbox.sql: Modul Schránka důvěry (ADM-003, ADM-004, ADM-005, AUT-044, SEC-011, SEC-035, COM-046).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Anonymita (ADM-003):
--   * E-mail *.czu.cz se do DB nikdy nezapisuje: server na něj jen pošle přístupový kód a zapomene ho.
--   * Přístupový kód je v DB jen jako HMAC-SHA256 (klíč TRUSTBOX_ENCRYPTION_KEY je jen na aplikačním serveru).
--   * Žádná IP adresa, žádné user_id, žádný odkaz na účet. Časy podání jsou zaokrouhlené na hodinu.
--   * Text zpráv a přílohy jsou šifrované na aplikační úrovni AES-256-GCM (SEC-011), v DB je jen šifrový text.
-- Přístup (ADM-005): tabulky nemají žádné policies pro anon/authenticated, čte a zapisuje jen service role
-- po guardu requireModulePermission('trustbox') + členství v trustbox_handlers (nejvýš 2 pověřené osoby).

-- ---------------------------------------------------------------------------
-- Modul (CUST-001: výchozí 'hidden')
-- ---------------------------------------------------------------------------
insert into public.module_settings (module_key, visibility)
values ('trustbox', 'hidden')
on conflict (module_key) do nothing;

-- ---------------------------------------------------------------------------
-- trustbox_handlers: pověřené osoby (ombudsman / vedení), nejvýš 2
-- ---------------------------------------------------------------------------
create table if not exists public.trustbox_handlers (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  added_by    uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create or replace function public.trustbox_handlers_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select count(*) from public.trustbox_handlers) >= 2 then
    raise exception 'trustbox_handlers_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trustbox_handlers_limit on public.trustbox_handlers;
create trigger trustbox_handlers_limit
  before insert on public.trustbox_handlers
  for each row execute function public.trustbox_handlers_limit();

alter table public.trustbox_handlers enable row level security;
revoke all on public.trustbox_handlers from anon, authenticated;

-- ---------------------------------------------------------------------------
-- trustbox_reports
-- ---------------------------------------------------------------------------
create table if not exists public.trustbox_reports (
  id                uuid primary key default gen_random_uuid(),
  -- HMAC-SHA256(TRUSTBOX_ENCRYPTION_KEY, kód) v hex. Samotný kód se neukládá.
  code_hash         text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  status            text not null default 'unverified' check (status in ('unverified', 'new', 'in_progress', 'waiting', 'resolved')),
  category          text not null check (category in ('harassment', 'discrimination', 'study', 'organisation', 'safety', 'other')),
  -- Krátké neosobní označení pro řešitele (např. „Q7K2“), bez vazby na čas podání.
  label             text not null check (label ~ '^[A-Z0-9]{4,8}$'),
  created_at        timestamptz not null default date_trunc('hour', now()),
  verified_at       timestamptz,
  last_reporter_at  timestamptz,
  last_staff_at     timestamptz,
  reminded_at       timestamptz,
  resolved_at       timestamptz
);

create unique index if not exists trustbox_reports_code_hash_key on public.trustbox_reports (code_hash);
create index if not exists trustbox_reports_status_idx on public.trustbox_reports (status);

alter table public.trustbox_reports enable row level security;
revoke all on public.trustbox_reports from anon, authenticated;

-- ---------------------------------------------------------------------------
-- trustbox_messages: obousměrná komunikace (ADM-004) a výzva k dobrovolnému doplnění údajů (ADM-003)
-- ---------------------------------------------------------------------------
create table if not exists public.trustbox_messages (
  id           uuid primary key default gen_random_uuid(),
  report_id    uuid not null references public.trustbox_reports (id) on delete cascade,
  author       text not null check (author in ('reporter', 'staff')),
  kind         text not null default 'message' check (kind in ('message', 'info_request', 'info_response')),
  -- AES-256-GCM: 'v1:<iv>:<tag>:<ciphertext>' (base64url). Obsah se dešifruje jen v aplikaci.
  body_enc     text not null check (body_enc ~ '^v1:'),
  -- [{ path, mime, size }] šifrovaných obrázků v privátním bucketu trustbox-attachments (COM-046)
  attachments  jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 3),
  created_at   timestamptz not null default now()
);

create index if not exists trustbox_messages_report_idx on public.trustbox_messages (report_id, created_at);

alter table public.trustbox_messages enable row level security;
revoke all on public.trustbox_messages from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: privátní bucket se šifrovanými přílohami. Bez policies: jen service role.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('trustbox-attachments', 'trustbox-attachments', false, 8388608, array['application/octet-stream'])
    on conflict (id) do nothing;
  end if;
end;
$$;
