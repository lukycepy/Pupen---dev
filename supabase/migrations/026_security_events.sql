-- 026_security_events.sql: archivní log bezpečnostních událostí (SEC-028) a upozornění při opakovaných
-- neúspěšných přihlášeních (AUT-039). Neukládá se e-mail ani IP, jen HMAC otisky. Tabulka nemá politiky:
-- čte a zapisuje jen service role po guardu. Idempotentní; bez BEGIN/COMMIT.

create table if not exists public.security_events (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('login_failed', 'login_alert')),
  subject_hash text,
  ip_hash     text,
  created_at  timestamptz not null default now()
);

create index if not exists security_events_subject_idx on public.security_events (subject_hash, created_at desc);
create index if not exists security_events_created_idx on public.security_events (created_at desc);

alter table public.security_events enable row level security;
revoke all on public.security_events from anon, authenticated;
