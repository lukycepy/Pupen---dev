-- 024_my_auth_sessions.sql: přehled vlastních přihlášení a odhlášení zařízení (ADM-036, SEC-012).
-- Funkce jsou SECURITY DEFINER, vidí a ruší jen sessions volajícího (auth.uid()), aktuální session nelze zrušit.
-- IP adresa se vrací jen zkrácená (poslední oktet / zbytek IPv6 skrytý). Idempotentní; bez BEGIN/COMMIT.

create or replace function public.my_auth_sessions()
returns table (id uuid, created_at timestamptz, updated_at timestamptz, user_agent text, ip_hint text, is_current boolean)
language sql
stable
security definer
set search_path = public, auth
as $$
  select s.id,
         s.created_at,
         s.updated_at,
         left(coalesce(s.user_agent, ''), 300),
         case
           when s.ip is null then null
           when family(s.ip) = 4 then regexp_replace(host(s.ip), '\.[0-9]+$', '.x')
           else regexp_replace(host(s.ip), '(:[0-9a-f]*){4}$', ':…')
         end,
         s.id::text = coalesce(auth.jwt() ->> 'session_id', '')
    from auth.sessions s
   where s.user_id = auth.uid()
     and (s.not_after is null or s.not_after > now())
   order by s.updated_at desc nulls last
   limit 50;
$$;

create or replace function public.revoke_my_auth_session(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  removed integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  if p_id::text = coalesce(auth.jwt() ->> 'session_id', '') then
    return false;
  end if;
  delete from auth.sessions where id = p_id and user_id = auth.uid();
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.my_auth_sessions() from public, anon;
revoke all on function public.revoke_my_auth_session(uuid) from public, anon;
grant execute on function public.my_auth_sessions() to authenticated;
grant execute on function public.revoke_my_auth_session(uuid) to authenticated;
