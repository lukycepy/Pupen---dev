-- 004_ip_whitelist_fix.sql: oprava konfigurace stránky blokace IP whitelistu (HTTP 403).
-- Idempotentní. Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- proxy.ts čte sandbox_ip_block_page serverovým klientem (service role), takže nezávisí na RLS pro anon.
-- Klíč obsahuje e-mailové adresy, proto není veřejný (CUST-002). RLS z 002_auth_rbac.sql se nemění.
-- CUST-001: allow_ip_request je ve výchozím stavu vypnuté.

insert into public.site_settings (key, value, is_public)
values (
  'sandbox_ip_block_page',
  '{"allow_ip_request": false, "request_from_email": "noreply@pupen.org", "request_recipient_email": "cepelak@pupen.org"}'::jsonb,
  false
)
on conflict (key) do update
  -- Pravá strana vyhrává: už uložené hodnoty se nepřepisují, jen se doplní chybějící.
  set value = excluded.value || public.site_settings.value,
      is_public = false;
