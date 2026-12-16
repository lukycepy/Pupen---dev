-- SEC-011: zašifrované číslo účtu je delší než čitelné.
alter table public.fin_reimbursements drop constraint if exists fin_reimbursements_account_number_check;
alter table public.fin_reimbursements add constraint fin_reimbursements_account_number_check check (length(account_number) between 4 and 200);

-- SEC-052: přehled pomalých dotazů. Kde rozšíření nejde zapnout, funkce vrací prázdný seznam.
do $$
begin
  create extension if not exists pg_stat_statements;
exception when others then
  raise notice 'pg_stat_statements nelze zapnout: %', sqlerrm;
end $$;

create or replace function public.slow_queries(p_limit integer default 10)
returns table (query text, calls bigint, mean_ms numeric)
language plpgsql security definer set search_path = public, extensions as $$
begin
  return query execute
    'select left(s.query, 200), s.calls, round(s.mean_exec_time::numeric, 1) from pg_stat_statements s where s.calls > 5 order by s.mean_exec_time desc limit $1'
    using least(greatest(p_limit, 1), 30);
exception when others then
  return;
end $$;

revoke all on function public.slow_queries(integer) from public, anon, authenticated;
grant execute on function public.slow_queries(integer) to service_role;
