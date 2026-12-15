-- 008_ip_whitelist_schedule.sql: plánování a časování IP whitelistu sandboxu (CUST-003).
-- Idempotentní. Bez vlastního BEGIN/COMMIT: transakci obstarává migrate.js.
--
-- Konfigurace `sandbox.ip_whitelist` se rozšiřuje o `starts_at`, `ends_at` (ISO UTC, null = bez omezení)
-- a `ip_rules` [{ip, label?, expires_at?}]. Pole `ips` zůstává pro zpětnou kompatibilitu a API ho drží
-- synchronizované s aktuálně platnými adresami. Chybí-li `ip_rules`, použije se `ips` (stará data).
-- CUST-001: výchozí stav je vypnuto, existující řádek se nemění.

create or replace function public.check_sandbox_ip(p_ip text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cfg     jsonb;
  v_ip      inet;
  v_entry   text;
  v_rule    jsonb;
  v_start   timestamptz;
  v_end     timestamptz;
  v_exp     timestamptz;
begin
  select s.value into v_cfg from public.site_settings s where s.key = 'sandbox.ip_whitelist';
  if v_cfg is null or coalesce((v_cfg ->> 'enabled')::boolean, false) = false then
    return true;
  end if;

  -- Časové okno: mimo něj whitelist neblokuje. Neplatná hodnota se bere jako nenastavená.
  begin v_start := nullif(v_cfg ->> 'starts_at', '')::timestamptz; exception when others then v_start := null; end;
  begin v_end   := nullif(v_cfg ->> 'ends_at', '')::timestamptz;   exception when others then v_end := null; end;
  if v_start is not null and now() < v_start then return true; end if;
  if v_end   is not null and now() >= v_end   then return true; end if;

  begin
    v_ip := p_ip::inet;
  exception when others then
    return false;
  end;

  if jsonb_typeof(v_cfg -> 'ip_rules') = 'array' then
    for v_rule in select * from jsonb_array_elements(v_cfg -> 'ip_rules') loop
      begin
        v_entry := v_rule ->> 'ip';
        begin v_exp := nullif(v_rule ->> 'expires_at', '')::timestamptz; exception when others then v_exp := null; end;
        if v_exp is not null and now() >= v_exp then continue; end if;
        if v_ip <<= v_entry::cidr or v_ip = v_entry::inet then
          return true;
        end if;
      exception when others then
        null;
      end;
    end loop;
    return false;
  end if;

  for v_entry in select jsonb_array_elements_text(coalesce(v_cfg -> 'ips', '[]'::jsonb)) loop
    begin
      if v_ip <<= v_entry::cidr or v_ip = v_entry::inet then
        return true;
      end if;
    exception when others then
      null;
    end;
  end loop;

  return false;
end;
$$;

revoke all on function public.check_sandbox_ip(text) from public;
grant execute on function public.check_sandbox_ip(text) to anon, authenticated;
