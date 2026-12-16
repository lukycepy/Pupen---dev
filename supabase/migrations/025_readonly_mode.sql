-- 025_readonly_mode.sql: nouzový režim jen pro čtení (SEC-040). CUST-001: výchozí vypnuto.
-- Veřejný klíč, čte ho proxy přes anon klíč. Idempotentní; bez BEGIN/COMMIT.

insert into public.site_settings (key, value, is_public)
values ('site.readonly', '{"enabled": false}'::jsonb, true)
on conflict (key) do nothing;
