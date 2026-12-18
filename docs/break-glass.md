# Break-glass: nouzové postupy

Všechny kroky dělá správce serveru po SSH. Nic se nespouští bez vědomí výboru; po zásahu zapsat do auditu (`docs/bezpecnost.md`).

## 1. Nejde se přihlásit přes Google (OAuth)
- E-mail + heslo funguje vždy. Metodu vypnout v DB: `update site_settings set value = jsonb_set(value, '{google,enabled}', 'false') where key = 'auth.methods';`
- Nesedí redirect URI: zkontrolovat v Google Cloud Console `https://<SUPABASE>/auth/v1/callback` a `SITE_URL` v `supabase/.env`; `docker compose restart auth`.

## 2. Nikdo se nedostane do administrace
- Zkontrolovat 2FA vynucení: `select value from site_settings where key = 'auth.admin_2fa_required';` → nouzově `false`.
- Obnovit roli superadmina: `update profiles set role = 'superadmin', is_active = true where email = 'sprava@…';`
- Zapnutý režim údržby blokuje jen veřejnost; admin a přihlášení fungují.

## 3. Web neodpovídá (Nginx / PM2)
- `pm2 status`, `pm2 logs pupen-sandbox --lines 100`, `pm2 restart pupen-sandbox`.
- `nginx -t && systemctl reload nginx`; chybná konfigurace: vrátit zálohu z `/var/lib/pupen/nginx-*.bak` nebo z `backup-config`.
- Web se nerozjede po buildu: `git log`, `git checkout <last-good-commit>` (`/var/lib/pupen/last-good-commit`), `npm run build`, `pm2 restart`.

## 4. Sandbox zablokoval vlastní IP (whitelist)
- `psql`: `insert into sandbox_ip_whitelist …` podle migrace 003 nebo dočasně vypnout v `site_settings` (`sandbox.ip_whitelist.enabled=false`).
- Přímý přístup z localhostu whitelist obchází.

## 5. Obnova databáze
- Snímek před migrací: `/var/lib/pupen/pre-migration.sql`; zálohy `npm run backup:run` (`docs/provoz-vps.md`, dešifrování `backup-encrypt.mjs --decrypt`).
- `restore-db.mjs` (viz skripty `Ostatní/scripts/ops`). Po obnově zkontrolovat `npm run smoke`.

## 6. Únik tajemství
- Vyměnit podle `docs/bezpecnost.md` („Výměna klíčů“), odvolat API klíče v Integracích, odhlásit všechny relace (Supabase → Auth).

## 7. Zálohy konfigurace
- `npm run backup:config` uloží šifrovanou kopii Nginx, PM2, crontabu a `.env`.
