# Bezpečnost a provoz

## Obnova po havárii (SEC-025)
1. Nový VPS s Ubuntu LTS: `apt install nodejs npm nginx certbot rclone postgresql-client`, `npm i -g pm2`, firewall jen 22/80/443.
2. Kód: `git clone` repozitáře, větev podle produkce, `npm ci`.
3. Tajemství: `.env` ze správce hesel (klíče `BACKUP_KEY`, `FIELD_ENCRYPTION_KEY`, `TRUSTBOX_ENCRYPTION_KEY` bez zálohy nejdou obnovit).
4. Zálohy: `rclone copy $BACKUP_RCLONE_REMOTE ./obnova`, pak `node Ostatní/scripts/ops/backup-encrypt.mjs --decrypt soubor.enc soubor`.
5. DB: nový projekt Supabase, `pg_restore` do něj; Storage nahrát zpět z dešifrované zálohy; upravit URL a klíče v `.env`.
6. `npm run db:migrate`, `npm run build`, `pm2 start`, crony podle `deploy-v3-production.md`.
7. Nginx + `certbot`, DNS na nové IP, ověřit `/api/health` a přihlášení.

Obnovu zkoušejte aspoň jednou ročně (`npm run restore:db` do staging).

## Zálohy 3-2-1 (SEC-026/027)
Databáze Supabase (1), místní kopie na VPS (2), šifrovaná kopie přes rclone jinam než Contabo (3). Bez `BACKUP_RCLONE_REMOTE` třetí kopie neexistuje.

## Kontrolní seznam před spuštěním modulu (OWASP Top 10, SEC-039)
- [ ] Přístup: každý admin endpoint volá `requireModulePermission`; anonym dostane 401/404; cizí záznam nejde číst změnou ID.
- [ ] Kryptografie: tokeny z `randomBytes`, citlivá pole šifrovaná, nic tajného v URL logovaných serverem.
- [ ] Injekce: vstupy přes Zod, žádné skládání SQL, HTML se uživatelům nevykresluje.
- [ ] Návrh: nový modul je `hidden`, automatické e-maily vypnuté.
- [ ] Konfigurace: RLS na všech tabulkách (`npm run db:rls-check`).
- [ ] Závislosti: workflow Security bez nálezů.
- [ ] Autentizace: 2FA správců, limit pokusů.
- [ ] Integrita: migrace se neupravují (checksum).
- [ ] Logování: zápisy v auditu, chyby v Analytice.
- [ ] SSRF: server nestahuje adresy od uživatelů (výjimka: hlídání stránek jen `*.czu.cz`).

## Zpracovatelé osobních údajů (SEC-054)
Účely zpracování se vedou v administraci (registr zpracování). Zpracovatelé: Supabase (databáze, soubory), Contabo (VPS, pošta), Cloudflare (DNS, proxy), Vercel a Sentry jen pokud jsou zapnuté. Smlouvy o zpracování uložit k účtům spolku. AI služby se nepoužívají.

## Výměna klíčů při odchodu správce (SEC-055)
Supabase (service role, anon, heslo DB, přístup do projektu), `CRON_SECRET`, SMTP a Mailcow API, Cloudflare, GitHub, SSH klíče na VPS, `VAPID_*`, rclone. Šifrovací klíče (`*_ENCRYPTION_KEY`, `BACKUP_KEY`) měnit jen s přešifrováním dat. Po výměně zkontrolovat audit log a účty s rolí admin/superadmin.

## Architektura (SEC-042 až 046)
- Moduly jsou oddělené složkami, migracemi a přepínačem viditelnosti; vypnutí modulu nevyžaduje nasazení.
- Vše zůstává v jedné aplikaci Next.js: samostatné služby by pro velikost spolku přidaly jen provoz.
- Aplikace volá databázi přes Supabase REST API, spojení tedy sdružuje Supabase; přímé připojení mají jen migrace a skripty.
- Úlohy na pozadí běží přes cron a fronty v databázi (newsletter, opakování e-mailů, automatizace).

## Platby (SEC-053)
Web nepřijímá ani neukládá čísla karet. Platí se převodem (QR), hotově nebo v bance.

## Sandbox (SEC-031 až 033)
`check-secrets-separation.mjs` (žádné sdílené klíče), `anonymize-sandbox.mjs` (po kopii dat), `MAIL_SINK_HOST` (všechny maily do Mailpitu).
