# Go-live checklist (pupen.org)

Stav k 18. 12. 2026. Odškrtávej při přechodu ze sandboxu na ostrou doménu.

## 1. Prostředí a tajemství
- [ ] `.env` produkce z jiného zdroje než sandbox (jiné klíče Supabase, `CRON_SECRET`, `POLLS_SECRET`, `SECURITY_LOG_SECRET`, `WALLET_AUTH_SECRET`).
- [ ] `NEXT_PUBLIC_SITE_URL=https://pupen.org` (podpisy, wallet, sitemap, OG, CSRF).
- [ ] Šifrovací klíče uložené mimo server: `TRUSTBOX_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY`, `BACKUP_KEY`.
- [ ] Žádný `PUPEN_SANDBOX` / `NEXT_PUBLIC_IS_SANDBOX` (jinak se zapne noindex a blokace IP).
- [ ] `MAIL_SINK_HOST` a `MAIL_SANDBOX_REDIRECT` nenastavené na produkci.

## 2. Databáze
- [ ] Zálohy 3-2-1 (`npm run backup:run` v cronu), indikátor v Admin → Integrace je zelený.
- [ ] Migrace aplikovány (`npm run db:migrate:prod`, jen na pokyn správce), kontrola RLS `npm run db:rls-check`.

## 3. Bezpečnost
- [ ] `CSP_ENFORCE=1` po týdnu bez hlášení v Report-Only.
- [ ] 2FA pro adminy zapnuté, účty adminů zkontrolovány (Revize oprávnění).
- [ ] Google OAuth: redirect URI na produkční doménu, tajný klíč vyměněn.
- [ ] Nginx: HTTPS, HSTS, cesty `/.env`, `/.git`, `/docs` vrací 404 (aplikace to vynucuje také).

## 4. Moduly a funkce (výchozí vypnuto)
- [ ] Viditelnost modulů v Admin → Nastavení nastavena vědomě (`hidden` / `members` / `public`).
- [ ] Přihlašovací metody, registrace na akce, e-shop (`shop.config.open`), platby, AI: zapnout jednotlivě.
- [ ] Režim údržby otestován (admin projde, veřejnost 503).

## 5. Cron (Bearer `CRON_SECRET`, vše POST)
- [ ] audit-retention, content-retention, events-retention, events-notifications (15 min), voting (5 min), trustbox (hodinově), inventory (hodinově), finance, shop, newsletter, automation (5 min), integrations (5 min), member-lifecycle (denně, nejdřív `?dry_run=1`), wallet (5 min), community, admin-tools, calendar-notify.

## 6. Integrace
- [ ] SMTP/Mailcow, Fio/IMAP, VAPID (push), Turnstile, Stripe (jen po schválení), Zásilkovna.
- [ ] Apple Wallet: Pass Type ID certifikát (kontrola expirace v Integracích), Google Wallet issuer + service account.
- [ ] `status.pupen.org`: DNS, Nginx, `NEXT_PUBLIC_STATUS_URL` (viz `docs/status-pupen-org.md`).

## 7. Obsah a právní věci
- [ ] Texty stránek, kontakty, zásady ochrany osobních údajů, registr zpracování.
- [ ] Patička: doplnit IČO a spisovou značku spolku (nejsou v kódu).

## 8. Po nasazení
- [ ] `SMOKE_BASE_URL=https://pupen.org npm run smoke` (bez `X-Force-IP-Check`: `SMOKE_FORCE_IP=0`).
- [ ] Prohlédnout /cs a /en, přihlášení, objednávku v e-shopu, vstupenku, Wallet kartu.
