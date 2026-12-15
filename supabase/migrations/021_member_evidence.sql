-- 021_member_evidence.sql: rozšířená evidence členů (Modul 4).
--   MEM-002 fakulta, MEM-005/043 stav členství + pozastavení, MEM-013 dovednosti, MEM-036 alergie/strava, MEM-037 tričko,
--   MEM-038 historie funkcí, MEM-051 poslední přihlášení, MEM-053 poznámka vedení, MEM-054 souhlasy (user_consents).
-- Vše je volitelné a bez výchozích hodnot (CUST-001/002). Idempotentní; bez BEGIN/COMMIT; RLS zapnuto.

alter table public.profiles add column if not exists faculty text check (faculty is null or length(faculty) <= 120);
alter table public.profiles add column if not exists dietary text check (dietary is null or length(dietary) <= 300);
alter table public.profiles add column if not exists tshirt_size text;
alter table public.profiles drop constraint if exists profiles_tshirt_size_check;
alter table public.profiles add constraint profiles_tshirt_size_check check (tshirt_size is null or tshirt_size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'));
alter table public.profiles add column if not exists skills text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_skills_limit;
alter table public.profiles add constraint profiles_skills_limit check (cardinality(skills) <= 20);
-- Stav členství (MEM-005). Null u dříve zadaných členů = odvozuje se z is_member. Hlasovací právo má jen is_member (viz API).
alter table public.profiles add column if not exists membership_status text;
alter table public.profiles drop constraint if exists profiles_membership_status_check;
alter table public.profiles add constraint profiles_membership_status_check check (membership_status is null or membership_status in ('applicant', 'member', 'paused', 'inactive', 'alumni', 'ended'));
alter table public.profiles add column if not exists paused_until date;
create index if not exists profiles_membership_status_idx on public.profiles (membership_status) where membership_status is not null;

-- Historie funkcí (MEM-038)
create table if not exists public.member_position_history (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  position    text not null check (length(btrim(position)) between 1 and 80),
  start_date  date not null,
  end_date    date,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists member_position_history_profile_idx on public.member_position_history (profile_id, start_date desc);

alter table public.member_position_history enable row level security;
revoke all on public.member_position_history from anon, authenticated;
grant select on public.member_position_history to authenticated;
drop policy if exists member_position_history_select on public.member_position_history;
create policy member_position_history_select on public.member_position_history
  for select to authenticated
  using (profile_id = auth.uid() or public.has_module_permission('members', 'view'));

-- Poznámka vedení k profilu (MEM-053): bez politik, čte a zapisuje jen service role po guardu (člen ji nikdy nevidí).
create table if not exists public.member_admin_notes (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  note        text not null default '' check (length(note) <= 4000),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table public.member_admin_notes enable row level security;
revoke all on public.member_admin_notes from anon, authenticated;

-- Poslední přihlášení členů (MEM-051): z auth.users, jen service role.
create or replace function public.member_last_sign_ins()
returns table (id uuid, last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = public, auth
as $$
  select u.id, u.last_sign_in_at from auth.users u join public.profiles p on p.id = u.id where p.is_member or p.membership_status is not null;
$$;
revoke all on function public.member_last_sign_ins() from public, anon, authenticated;
grant execute on function public.member_last_sign_ins() to service_role;
