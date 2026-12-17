# Přepnutí pupen.org z v2 na `v3-clean`

Stručný postup pro ostrou doménu. Vychází z `Ostatní/scripts/ops/deploy-from-git.sh`, `Ostatní/docs/ops/deploy-z-gitu-a-auto-restart.md` a šablony `Ostatní/deploy/nginx-pupen-apps.conf.template`.

| | Sandbox | Produkce |
|---|---|---|
| PM2 proces | `pupen-sandbox` | `pupen-app` |
| Port | 3001 | 3000 (nginx `proxy_pass http://127.0.0.1:3000`) |
| Migrace | `npm run db:migrate` / `:staging` | `npm run db:migrate:prod` (`DATABASE_URL_PROD`) |

## ⚠️ Než začneš

- **v2 a v3 nemůžou běžet nad stejnou databází současně.** Migrace `002_auth_rbac.sql` převádí `profiles.is_admin` / `is_superadmin` na `role` a staré sloupce maže. Po migraci produkční DB přestane v2 fungovat. Přepnutí proto dělej v jednom servisním okně a bez návratu na v2 bez obnovy DB.
- Ověř, že `v3-clean` prošlo v sandboxu: `npx tsc --noEmit`, `npm run lint`, `npm run test:e2e`, ruční kontrola Light/Dark a CZ/EN.
- Všechny moduly začínají jako `hidden` (CUST-001). Po přepnutí bude veřejně vidět jen homepage, přihlášení a zásady. Moduly se zapínají v Admin → Nastavení & moduly.
- Rozhodni, co s obsahem v2 (články, akce, uživatelé). Migrace v3 zachovávají `profiles` a `auth.users`. Obsah v2 ve tvaru tabulek v3 neexistuje a v2 (`archive/v2-2026-12-14`) slouží jen jako reference. Pokud se má obsah převést, je to samostatný skript a samostatný krok.

## 1. Záloha (povinné)

```bash
npm run backup:db          # pg_dump produkce
npm run backup:storage     # buckety Supabase Storage
npm run backup:verify      # kontrola, že záloha jde načíst
```

Ověř obnovu nanečisto (`npm run restore:db` obnovuje do staging). Bez ověřené zálohy nepokračuj.

## 2. Kontrola prostředí produkce

V `.env.production.local` (necommitovat):

- `NEXT_PUBLIC_SITE_URL=https://pupen.org`, `SITE_URL=https://pupen.org`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` produkčního projektu
- `DATABASE_URL_PROD` pro migrace
- `CRON_SECRET` (nová náhodná hodnota, jiná než v sandboxu)
- `TRUSTBOX_ENCRYPTION_KEY` (aspoň 32 náhodných znaků, např. `openssl rand -base64 48`). Šifruje obsah Schránky důvěry. **Po prvním podnětu se nesmí změnit ani ztratit**, jinak jsou podněty nečitelné. Ulož ho i mimo server (trezor hesel výboru).
- `POLLS_SECRET` (volitelné, doporučené: `openssl rand -hex 32`). Klíč pro anonymní otisky hlasujících v Anketách; po spuštění anket ho neměň.
- `EMAIL_FROM`, `EMAIL_REPLY_TO` (+ `SMTP_*`, pokud se neposílá přímo na MX)
- **Sandbox vypnout:** `NEXT_PUBLIC_SANDBOX` a `PUPEN_SANDBOX` nenastavovat nebo nastavit `false`, `SANDBOX_IP_WHITELIST_ENABLED=false`. IP whitelist (CUST-003) patří jen do sandboxu.
- Placené služby (CUST-005) nechat prázdné: `PAYMENT_GATEWAY_*`, `APPLE_WALLET_*`.
- Volitelné: `GOOGLE_WALLET_*` (tlačítka do Peněženky), `S3_*` (záloha vystavených PDF).
- Platba kartou a Zásilkovna (volitelné, s poplatky): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (webhook `/api/payments/webhook`), `PACKETA_API_KEY`, `PACKETA_API_PASSWORD`; potom zapnout v E-shop → Nastavení. Nejdřív vyzkoušet s testovacími klíči.
- AI nad fotkami a zvukem (volitelné): `PI_VISION_MODEL`, `PI_EMBED_MODEL` (běží v Ollamě), `PI_STT_BASE_URL`, `PI_IMAGE_BASE_URL`. Modely je potřeba stáhnout; na 8 GB bez GPU ověř paměť a rychlost.
- Pupen Inteligence (volitelné): `PI_LLM_BASE_URL=http://127.0.0.1:11434/v1`, `PI_LLM_MODEL=qwen2.5:3b` (lokální Ollama). Bez toho veřejný pomocník vrací jen úryvky ze zdrojů. Na procesoru trvá krátká odpověď desítky sekund.

```bash
npm run env:check
```

## 3. Servisní okno a přepnutí kódu

```bash
cd <adresář produkce>                # adresář, ze kterého běží pm2 proces pupen-app
git status                           # musí být čisté
git fetch --prune origin
git checkout v3-clean
git pull --ff-only origin v3-clean
```

Volitelně zapni v nginx servisní stránku (blok `maintenance` v šabloně), aby uživatelé nepsali do DB během migrace.

## 4. Migrace databáze

```bash
npm run db:migrate:prod        # 001 … 054 (idempotentní, kontrola checksumu, transakci řídí migrate.js)
npm run db:drift-check:prod    # schéma odpovídá migracím
npm run db:rls-check:prod      # všechny tabulky mají zapnuté RLS (SEC-005)
```

Migrace vytvoří i buckety Storage (`public-assets`, `public-documents`, `member-documents`, `calendar-sources`, `trustbox-attachments`, `partner-contracts`).

## 5. Build, restart, kontrola

```bash
./Ostatní/scripts/ops/deploy-from-git.sh --skip-install   # build + pm2 restart pupen-app + health check
# nebo celé: ./Ostatní/scripts/ops/deploy-from-git.sh      (npm ci, build, restart, health)
curl -fsS https://pupen.org/api/health                     # očekávej "ok"
```

`degraded` znamená, že chybí env proměnná. 503 znamená, že je nedostupná DB.

## 6. Po přepnutí

1. Superadmin: pokud po převodu rolí žádný není, `npm run admin:create-superadmin`.
2. Admin → Nastavení & moduly: zapni moduly, které mají být vidět (`public` / `members`). Před zapnutím Schránky důvěry jmenuj v Admin → Schránka důvěry 1–2 řešitele (jen superadmin).
3. Crony (hlavička `Authorization: Bearer $CRON_SECRET`, metoda POST):

   | Endpoint | Interval |
   |---|---|
   | `/api/cron/voting` | 5 min |
   | `/api/cron/events-notifications` | 15 min |
   | `/api/cron/events-retention` | denně |
   | `/api/cron/content-retention` | denně |
   | `/api/cron/audit-retention` | denně |
   | `/api/cron/trustbox` | každou hodinu |
   | `/api/cron/tasks` | denně ráno (např. 7:00) |
   | `/api/cron/partners` | denně ráno (např. 7:10) |
   | `/api/cron/inventory` | každou hodinu |
   | `/api/cron/finance` | každých 15–30 minut s FIO/IMAP napojením, jinak denně |
   | `/api/cron/shop` | každou hodinu |
   | `/api/cron/office` | denně (např. 7:00) |
   | `/api/cron/newsletter` | každých 5 minut |
   | `/api/cron/analytics` | denně (např. 3:00) |
   | `/api/cron/automation` | každých 5 minut |
   | `/api/cron/community` | denně (např. 8:00) |
   | `/api/cron/integrations` | každých 5 minut |
   | `/api/cron/admin-tools` | denně (např. 8:30) |
   | `/api/cron/calendar-notify` | denně (např. 17:00) |
   | `/api/cron/czu-contacts` | denně v noci (jen se zapnutým importem kontaktů ČZU) |

   Finance, volitelné proměnné: `FIO_API_TOKEN` + `FIO_ACCOUNT_ID` (id účtu v modulu) a `FIN_IMAP_HOST`, `FIN_IMAP_PORT`, `FIN_IMAP_USER`, `FIN_IMAP_PASS`, `FIN_IMAP_SENDER`, `FIN_IMAP_ACCOUNT_ID`. Pro jeden účet zapni jen jeden automatický zdroj (Fio, nebo e-maily) a nekombinuj ho s ručním importem stejného období, jinak vzniknou dvojité pohyby.

4. Vypni servisní stránku v nginx a projdi `/cs`, `/en`, `/cs/prihlaseni`, `/sitemap.xml`, `/feed.xml`.
5. Google Search Console: odešli novou `sitemap.xml`. Staré URL z v2, které v3 nemá, vrací vlastní 404.

## Návrat zpět (rollback)

Kód: `git checkout archive/v2-2026-12-14 && npm ci && npm run build && pm2 restart pupen-app --update-env`.
Databáze: **v2 nad migrovanou DB nefunguje**, takže je nutná obnova produkční DB ze zálohy z kroku 1. `restore:db` míří na staging, pro produkci se obnova dělá ručně (`pg_restore` do produkční DB) podle `Ostatní/docs/ops/incident-playbook-monitoring.md`. Data zapsaná mezi přepnutím a návratem se ztratí.
