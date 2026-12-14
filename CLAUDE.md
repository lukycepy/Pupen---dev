# CLAUDE.md

Pupen v3 (pupen.org): Next.js 16 / React 19 + Supabase. Větev `v3-clean` je minimální **Design Shell**. Funkce se stavějí znovu od nuly, vždy po jednom modulu. Verze v2 je archivovaná ve větvi `archive/v2-2026-12-14`: slouží jako reference, nekopíruj z ní celé moduly naslepo. UI texty, komentáře a commit zprávy píšeme česky.

## Závazná pravidla

1. **Jeden modul najednou.** Modul se dokončí celý (migrace, API, UI, CZ/EN texty, testy) dřív, než začne další. Žádné placeholdery, žádné „Coming soon“, žádné polofunkční obrazovky ani odkazy na stránky, které neexistují.
2. **Oprávnění po modulech.** Každý admin API endpoint volá `requireModulePermission(req, '<module_key>', 'view' | 'edit')` z `lib/server-auth.ts`. Nikdy jen obecnou kontrolu „je admin“. Čtecí endpointy chtějí `'view'`, zapisující `'edit'`. Chyby guardu převeď na 401/403 přes `authErrorStatus()`.
3. **Feature flag, výchozí stav vypnuto (CUST-001).** Každý nový modul má řádek v `public.module_settings` s `visibility = 'hidden'` (vkládá ho migrace modulu přes `on conflict do nothing`). Veřejné UI i API modulu musí respektovat jeho `visibility` (`hidden` / `admin_only` / `members` / `public`). Totéž platí pro každý volitelný přepínač v `site_settings` (přihlašovací metody, exporty, IP whitelist, 2FA…): výchozí hodnota je vypnuto (`enabled = false`). Jedinou výjimkou je základní přihlášení e-mailem a heslem.
4. **Light/Dark a CZ/EN u každé komponenty.** Každý barevný utility class má `dark:` protějšek. Každý text jde přes slovník (`dictionaries/cs.json` + `en.json`, stejné klíče, hlídá to `Ostatní/tests/i18n-parity.spec.ts`). Natvrdo psané texty v komponentách nepřidávej.
5. **Vizuální styl Pupenu je pevný.** Používej `app/globals.css`, zelenou `green-600`/`green-500`, černobílé 2px rámečky, zaoblení `rounded-xl`…`rounded-[2.5rem]`, fonty Inter/Montserrat a sdílené komponenty z `app/components/ui/`. Žádný nový design systém.
6. **Databáze jen přes migrace.** Každá změna schématu je nový soubor v `supabase/migrations/`. Migrace musí být idempotentní (`if not exists`, `create or replace`, `drop policy if exists`), mít zapnuté RLS a nesmí obsahovat vlastní `begin`/`commit` (transakci řídí `migrate.js`). Aplikované migrace se neupravují, protože se hlídá checksum.
7. **Service role až po guardu.** `getServerSupabase()` (`lib/supabase-server.ts`) obchází RLS, proto ho volej až po `requireUser` / `requireModulePermission`. V prohlížeči používej jen `lib/supabase-client.ts` (anon key).
8. **Build nesmí záviset na živé DB.** CI staví s placeholder env proměnnými. Stránky nesmí při renderu padat na chybějící tabulce. Prázdný nebo chybový stav ošetři.

## Zakázáno (❌ NE)

Tyto funkce se do projektu nepřidávají, ani jako vypnutý flag nebo příprava:

- **Přihlášení přes Discord** (žádný Discord OAuth provider ani tlačítko).
- **ČZU SSO** (žádné napojení na univerzitní jednotné přihlášení).
- **Impersonation (`ADM-011`)**: žádná role ani funkce „přihlásit se jako jiný uživatel“.

## Příkazy

```bash
npm run dev            # dev server :3000
npx tsc --noEmit       # typová kontrola (CI ji spouští první)
npm run lint           # eslint
npm run test:e2e       # build + Playwright (Ostatní/tests)
npm run db:migrate     # SQL migrace přes DATABASE_URL (:staging / :prod)
```

Bez výslovného pokynu nespouštěj `next build`, `git commit`/`push` ani restart serveru.

## Struktura shellu

- `app/layout.tsx`: fonty, `ThemeSync` (Light/Dark bez probliknutí, klíč `pupen_theme`), `Providers` (React Query, toasty, loading bar).
- `app/[lang]/layout.tsx`: slovník, `DictionaryProvider`, `Navbar`, `Footer`. Locale jsou jen `cs` a `en`, ostatní vrací 404.
- `app/[lang]/page.tsx`: statická homepage (hero, O nás, připravené sekce `#akce` a `#novinky`, CTA `#kontakt`). Až vznikne modul Akce nebo Novinky, nahradí prázdný stav a odkaz v Navbaru/Footeru se přesměruje na stránku modulu.
- `app/[lang]/not-found.tsx`, `error.tsx`, `app/global-error.tsx`: vlastní stránky 404 a 500.
- `app/api/health`: `ok` / `degraded` (chybí env) / 503 (DB nedostupná).
- `proxy.ts`: přesměrování na locale podle cookie `NEXT_LOCALE` a IP whitelist sandboxu (CUST-003, jen na sandbox nasazení a jen když je zapnutý v adminu; ověřuje DB funkce `check_sandbox_ip`).
- `lib/block-page.ts`: stránka blokace IP whitelistu (HTTP 403). Jeden renderer pro `proxy.ts` i náhled v Admin → Nastavení; obsah je v `site_settings.sandbox_ip_block_page` (neveřejný klíč; migrace `003`, `004`; vše volitelné je výchozí prázdné nebo vypnuté). `proxy.ts` a `/api/public/ip-request` ho čtou service role přes `lib/block-page-server.ts` bez přihlášeného uživatele (vědomá výjimka z pravidla 7): ven jde jen vykreslené HTML bez e-mailových adres. Bez `SMTP_HOST` se žádost doručí přímo na MX příjemce. Se zapnutým `allow_ip_request` proxy pustí i zablokovanou IP na `POST /api/public/ip-request` (e-mail správci, limit 2/h na IP). Obrázek nahrává `/api/admin/settings/whitelist-image` do veřejného bucketu `public-assets`.
- `lib/get-dictionary.ts`, `lib/dictionary-types.ts`: i18n. Typ `Dictionary` se odvozuje z `cs.json`.
- `lib/auth.ts`: `getSessionUser` (cookie `pupen-at`, serverové stránky), `requireUser`, `requireModulePermission(req, key, level = 'view')`, `authErrorStatus` / `authErrorResponse`, `logAdminAction` / `logSystemAction` (audit, citlivé klíče se maskují). `lib/server-auth.ts` je re-export pro starší importy.
- `lib/rbac.ts`: role `member` / `moderator` / `admin` / `superadmin`, `hasModulePermission` (superadmin vše; admin a moderator jen s klíčem v `module_permissions`). SQL protějšek je `public.has_module_permission()`, logika musí zůstat stejná.
- `lib/site-settings.ts`: klíče a tvary `site_settings` (název webu, kontakt, banner, `auth.methods`, export audit logu, IP whitelist sandboxu).
- Auth (Modul 1): `/[lang]/prihlaseni`, `/registrace`, `/obnova-hesla`, `/ochrana-osobnich-udaju`, `app/auth/callback` (PKCE kód se předá cílové stránce, výměnu dělá supabase-js), `AuthProvider` v `app/context/AuthContext.tsx`. Přihlašovací metody se zapínají v Admin → Nastavení; passkeys a povinné 2FA pro adminy jsou v DB jen jako vypnuté flagy a API je nedovolí zapnout, dokud nevznikne jejich modul.
- Admin Shell: `/[lang]/admin` se třemi záložkami (`dashboard`, `users`, `settings`) a API `/api/admin/overview`, `/api/admin/users`, `/api/admin/users/[id]`, `/api/admin/settings`. Cron `/api/cron/audit-retention` (Bearer `CRON_SECRET`) maže audit log starší 90 dní, s volitelným exportem JSON + CSV e-mailem.
- `supabase/migrations/001_core.sql`: `profiles` (+ `module_permissions` jsonb), `module_settings`, `site_settings`, vše s RLS.
- Modul 2 (Veřejné stránky, Aktuality, jádro Akcí; migrace `005_content_events_core.sql`): moduly `news`, `events`, `documents`, `faq`, `contact`, `clubroom`, `links`, `about` (vše výchozí `hidden`). Viditelnost hlídají SQL funkce `module_readable()` / `module_access()` (`members` = jakýkoli aktivní přihlášený účet), stránky volají `ensureModuleVisible()` z `lib/module-page.ts` (404, u `members` přesměrování na přihlášení). Veřejné čtení jde přes `lib/public-content.ts` (anon klíč + JWT z cookie, RLS; chyby DB = prázdný stav). Sdílené typy a konstanty jsou v `lib/content.ts`.
  - Stránky: `/aktuality` (+ `[slug]`), `/akce` (+ `[slug]`, `?token=` u tajných akcí přes RPC `get_private_event`), `/dokumenty`, `/faq`, `/klubovna`, `/o-spolku`, `/links`, `/kontakt`; `/feed.xml` (RSS), `/api/events/[slug]/ics`, `/api/site/modules` (Navbar/Footer/404 ukazují jen viditelné moduly), `app/sitemap.ts` (jen anonymně čitelný obsah).
  - Texty stránek jsou neveřejné klíče `site_settings` `content.*` a `contact.routing`, veřejně je čte jen RPC `get_module_content()`. Mapy: jen lokální karta a externí tlačítka (Mapy.cz, Google, OSM), žádný iframe.
  - `POST /api/contact` zapisuje service role bez přihlášeného uživatele (vědomá výjimka z pravidla 7 jako u `ip-request`): honeypot, rate limit, souhlas s čl. 13 GDPR, notifikace podle `contact.routing` (Mailcow/SMTP). Zprávy mají `expires_at` 12 měsíců.
  - Admin: záložky `news` (workflow draft → pending_review → published, schvaluje admin/superadmin, plánovaná publikace, kontrola kvality, koš), `events` (tajný odkaz, duplikace/série, QR s UTM, checklist, směny, poznámky po akci), `content` (dokumenty, FAQ, /links, zprávy, O spolku, podpora, klubovna, kontakty + směrování, urgentní banner `site.banner` přesunutý ze Nastavení). Upload `/api/admin/uploads`: obrázky JPEG/PNG/WebP do 5 MB, EXIF se odstraní přes `sharp`; PDF do 15 MB v bucketu `public-documents`.
  - Cron `/api/cron/content-retention` (POST, Bearer `CRON_SECRET`): maže prošlé kontaktní zprávy a koš starší 30 dní.
  - Zakázáno i zde: Discord (EVT-059), rezervace kluboven (INV-016), live indikátor klubovny (WEB-037). Registrace na akce a vstupenky patří do Modulu 3.
- `supabase/migrations/002_auth_rbac.sql`: `profiles.role` / `is_active` / `username` (staré `is_admin` / `is_superadmin` převedeny na roli a odstraněny), pojistka posledního superadmina, `admin_audit_logs` (`actor_type` user/system, `old_value` / `new_value`), `user_consents`, výchozí `site_settings`.

## Postup pro nový modul

1. Migrace `supabase/migrations/<timestamp>_<modul>.sql`: tabulky s RLS a řádek v `module_settings` s hodnotou `'hidden'`.
2. API pod `app/api/<modul>/` (veřejné) a `app/api/admin/<modul>/`. Admin endpointy chrání `requireModulePermission`.
3. UI pod `app/[lang]/<slug>/`, které respektuje `visibility` modulu. Texty jdou do obou slovníků. Komponentu zkontroluj ve světlém i tmavém režimu.
4. Playwright test v `Ostatní/tests/` (render, 401/403 bez tokenu, skrytý modul).
5. `npx tsc --noEmit` a `npm run lint` musí projít.

## Závazný produktový audit
- Kompletní seznam rozhodnutí (820 položek) je v `docs/pupen-kviz-audit.md` — před implementací jakéhokoliv modulu si ověř příslušná ID.
