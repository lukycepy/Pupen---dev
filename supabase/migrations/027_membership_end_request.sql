-- 027_membership_end_request.sql: žádost člena o ukončení členství z portálu (MEM-035).
-- Žádost jen eviduje záměr; o ukončení rozhoduje správce (stav členství se nemění automaticky).
-- Idempotentní; bez BEGIN/COMMIT.

alter table public.profiles add column if not exists membership_end_requested_at timestamptz;
alter table public.profiles add column if not exists membership_end_reason text check (membership_end_reason is null or length(membership_end_reason) <= 1000);
