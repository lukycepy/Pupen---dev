-- 023_maintenance_sandbox_banner.sql: režim údržby (ADM-017) a sandbox banner (ADM-055).
-- CUST-001: obojí výchozí vypnuto. Veřejné klíče (čte je proxy přes anon klíč). Idempotentní; bez BEGIN/COMMIT.

insert into public.site_settings (key, value, is_public)
values
  ('site.maintenance', '{"enabled": false, "message_cs": "", "message_en": ""}'::jsonb, true),
  ('sandbox.banner', '{"enabled": false}'::jsonb, true)
on conflict (key) do nothing;
