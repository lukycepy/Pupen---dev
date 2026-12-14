-- 003_ip_whitelist_page.sql: nastavitelná stránka blokace IP whitelistu sandboxu (HTTP 403).
-- Idempotentní. Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- CUST-001: vlastní obsah je vypnutý, obrázek a tlačítka prázdné, zobrazení IP vypnuté.
-- is_public = true: obsah čte proxy s anon klíčem a je určený právě zablokovaným (anonymním) návštěvníkům.
-- Zápis do site_settings smí jen service role (viz 002_auth_rbac.sql).

insert into public.site_settings (key, value, is_public)
values (
  'sandbox_ip_block_page',
  jsonb_build_object(
    'enabled_custom_content', false,
    'badge_cs', '',
    'badge_en', '',
    'title_cs', '',
    'title_en', '',
    'message_cs', 'Vaše IP není v seznamu povolených, kontaktujte prosím správce webu',
    'message_en', 'Your IP address is not on the allow list, please contact the site administrator',
    'image_url', null,
    'image_alt_cs', '',
    'image_alt_en', '',
    'show_client_ip', false,
    'buttons', '[]'::jsonb
  ),
  true
)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Storage: veřejný bucket public-assets (jen čtení).
-- Zápisové politiky pro anon/authenticated záměrně nejsou: nahrává jen server (service role)
-- přes /api/admin/settings/whitelist-image po kontrole oprávnění.
-- Podmínka: na čistém Postgresu bez Supabase Storage se krok přeskočí.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('public-assets', 'public-assets', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end
$$;
