-- Zámky proti souběžnému běhu cron jobů: job smí běžet, jen když předchozí zámek vypršel nebo byl uvolněn.
create table if not exists public.cron_locks (
  job          text primary key check (length(job) between 1 and 60),
  locked_until timestamptz not null
);
alter table public.cron_locks enable row level security;
revoke all on public.cron_locks from anon, authenticated;

create or replace function public.try_cron_lock(p_job text, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  got text;
begin
  insert into public.cron_locks (job, locked_until) values (p_job, now() + make_interval(secs => p_seconds))
  on conflict (job) do update set locked_until = excluded.locked_until where public.cron_locks.locked_until < now()
  returning job into got;
  return got is not null;
end;
$$;
revoke all on function public.try_cron_lock(text, integer) from public, anon, authenticated;
