-- Životní cyklus účtu: naplánované smazání s ochrannou lhůtou a archivace.
alter table public.profiles add column if not exists scheduled_deletion_at timestamptz;
alter table public.profiles add column if not exists deletion_scheduled_by uuid references auth.users (id) on delete set null;
alter table public.profiles add column if not exists deletion_reason text;
alter table public.profiles add column if not exists archived_at timestamptz;
create index if not exists profiles_scheduled_deletion_idx on public.profiles (scheduled_deletion_at) where scheduled_deletion_at is not null;
create index if not exists profiles_archived_idx on public.profiles (archived_at) where archived_at is not null;

-- Přihlášení v ochranné lhůtě smazání automaticky zruší (a zapíše do auditu).
create or replace function public.cancel_deletion_on_sign_in()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cleared uuid;
begin
  update public.profiles set scheduled_deletion_at = null, deletion_scheduled_by = null, deletion_reason = null
  where id = new.id and scheduled_deletion_at is not null
  returning id into cleared;
  if cleared is not null then
    insert into public.admin_audit_logs (actor_type, actor_id, action, target_type, target_id, details)
    values ('system', new.id, 'member.deletion_cancelled_by_login', 'profile', new.id::text, '{}'::jsonb);
  end if;
  return new;
end;
$$;

drop trigger if exists cancel_deletion_on_sign_in on auth.users;
create trigger cancel_deletion_on_sign_in
  after update of last_sign_in_at on auth.users
  for each row
  when (new.last_sign_in_at is distinct from old.last_sign_in_at)
  execute function public.cancel_deletion_on_sign_in();
