-- 010_ip_access_requests.sql: žádosti o přístup ze stránky blokace IP whitelistu (CUST-003).
-- Idempotentní. Bez vlastního BEGIN/COMMIT (transakci řídí migrate.js).
-- (Číslo 010: 008 = ip_whitelist_schedule, 009 = voting_pause_delete.)
--
-- Žádosti zapisuje jen server (service role) z POST /api/public/ip-request, čtou je správci s oprávněním
-- `settings` a schvalují přes /api/admin/ip-requests. Veřejnost k tabulce nemá žádný přístup.

create table if not exists public.ip_access_requests (
  id                 uuid primary key default gen_random_uuid(),
  ip_address         text not null check (length(ip_address) between 2 and 64),
  requester_name     text not null check (length(requester_name) between 1 and 100),
  requester_contact  text not null default '' check (length(requester_contact) <= 120),
  reason             text check (reason is null or length(reason) <= 500),
  status             text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  resolved_by        uuid references public.profiles (id) on delete set null,
  resolved_at        timestamptz,
  created_at         timestamptz not null default now()
);

-- Pro jednu IP existuje nejvýš jedna čekající žádost (opakovaná žádost ji jen aktualizuje).
create unique index if not exists ip_access_requests_one_pending_per_ip
  on public.ip_access_requests (ip_address) where status = 'pending';
create index if not exists ip_access_requests_status_idx
  on public.ip_access_requests (status, created_at desc);

alter table public.ip_access_requests enable row level security;
revoke all on public.ip_access_requests from anon, authenticated;
grant select on public.ip_access_requests to authenticated;

drop policy if exists ip_access_requests_select_admin on public.ip_access_requests;
create policy ip_access_requests_select_admin on public.ip_access_requests
  for select to authenticated
  using (public.has_module_permission('settings', 'view'));
