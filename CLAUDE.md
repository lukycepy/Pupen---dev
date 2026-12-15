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
- Modul 3 (Registrace na akce, vstupenky, check-in; migrace `006_event_registrations_tickets.sql`): patří pod modul `events` (žádný nový klíč v `module_settings`), registrace jsou u každé akce výchozí vypnuté (`events.registration_enabled = false`).
  - DB: `event_registrations` (RLS: přihlášený vidí jen své řádky, správce `events` vše, zápis jen service role), `register_for_event()` (zámek řádku akce `FOR UPDATE`, kapacita = `confirmed` + `pending_payment`, waitlist, unikátní VS a `ticket_token`), trigger `event_registrations_release_seat` + `promote_event_waitlist()` (uvolněné místo dostane první náhradník, `notify_promotion = true`; e-mail pošle `notifyPromotions()` v `lib/registrations-server.ts`), `event_registration_stats()` (jen počty pro veřejný detail), `anonymize_event_registrations()`.
  - Sdílené typy/funkce `lib/registrations.ts`, server (service role, e-maily přes Mailcow) `lib/registrations-server.ts`, SPAYD `lib/spayd.ts` (`buildPaymentSpayd`).
  - Veřejně: formulář na `/akce/[slug]` (`RegistrationPanel`, členská cena = přihlášený aktivní účet), `POST /api/public/events/[slug]/register` (Zod, honeypot `website`, rate limit IP/e-mail/celkový), `/[lang]/vstupenka/[token]` (QR vstupenka, SPAYD QR platba, noindex + no-referrer), `POST /api/public/tickets/[token]/cancel`. Tajný token vstupenky je vědomá výjimka z pravidla 7 (ven jdou jen bezpečná pole).
  - Admin: v editoru akce sekce Registrace a vstupenky + Účastníci (`tabs/EventRegistrations.tsx`), API `/api/admin/events/[id]/registrations` (+ `[registrationId]` PATCH: `mark_paid`, `mark_refunded`, `cancel`, `promote`, `undo_check_in`; `export` CSV s auditem), `/api/admin/events/[id]/check-in`. Čtečka `/[lang]/admin/check-in/[eventId]` (BarcodeDetector, záloha `jsqr`, vše lokálně).
  - Cron `POST /api/cron/events-retention` (Bearer `CRON_SECRET`, denně): anonymizace registrací po `registration_retention_days` (výchozí 90) od konce akce.
- Modul 4 (Členský portál a spolkové hlasování; migrace `007_members_voting.sql`): moduly `members` a `voting` (oba výchozí `hidden`). Sdílené typy `lib/members.ts`, `lib/voting.ts`, server (service role až po guardu) `lib/members-server.ts`, `lib/voting-server.ts`, `lib/voting-minutes.ts`, `lib/voting-projection.ts`.
  - DB: `profiles` rozšířené o `member_since`, `member_position`, `study_program`, `study_year`, `phone`, opt-in `directory_visible` / `directory_share_email` / `directory_share_phone` (výchozí false) a `member_card_token` (trigger: jen u člena). `auth_is_member()`, `member_directory()` (jen opt-in členové a sdílená pole), `member_documents` (PDF v privátním bucketu `member-documents`, stažení přes `/api/members/documents/[id]/download` s podepsaným odkazem 60 s).
  - Hlasování: `voting_sessions` (nejvýš jedna `active`, `projection_token` nečitelný pro authenticated), `voting_questions` (pending → open → closed, nejvýš jeden otevřený bod, po otevření zamčená pravidla), `voting_participation` (kdo hlasoval, unikátní) a `voting_ballots` (jak; u tajného bodu trigger vynutí `voter_user_id = null` a jednotný `created_at`, hlasy nikdo nečte napřímo). Hlas zapisuje jen `cast_vote()` s JWT člena (`getUserScopedSupabase` v `lib/auth.ts`), součty `voting_question_tally()` jen service role. Výsledky se ukazují až po uzavření bodu (členům, projekci i správci).
  - Stránky: `/clen` (průkaz s QR → `/clen/overeni/[token]`, moje vstupenky, dokumenty, profil, adresář; ne-člen vidí „čeká na potvrzení“), `/clen/hlasovani` (polling 3 s, `/api/voting/current`, `/api/voting/vote`), `/hlasovani/projekce/[token]` (16:9, bez přihlášení, `/api/public/voting/projection/[token]`, platí u draft/active a 24 h po uzavření).
  - Admin: záložka `members` (interní dokumenty + schůze, body, pult Otevřít/Uzavřít/Další, odkaz na projekci, export CSV `/api/admin/voting/sessions/[id]/export`, tisknutelný zápis `/[lang]/admin/hlasovani/[id]/zapis`), členství v Uživatelé & role přes `PATCH /api/admin/members/[id]` (oprávnění `members`/`edit`). Vše s auditem.
- Doplňky Modulů 1, 3 a 4 (migrace `012_audit_todo1_extensions.sql`, stav položek v `docs/v3-audit-checklist.md`):
  - Hlasování: `opens_at` / `closes_at` u bodu (VOT-007, cast_vote() po konci odmítne), `allow_vote_change` jen u veřejného bodu (VOT-026, výchozí false), potvrzení hlasu (VOT-027: cast_vote() vrací náhodný kód, v DB je jen SHA-256 v `voting_ballots.receipt_hash`, ověření `/api/voting/receipt` vrací jen ano/ne), `voting_sessions.remind_non_voters` (VOT-008, výchozí false). Cron `POST /api/cron/voting` (každých 5 min): auto-open, auto-close, upozornění nehlasujícím (`lib/voting-reminders.ts`).
  - Akce: `events.reminders_enabled` (výchozí false) a `payment_due_days` (null = vypnuto), `event_registrations.reminder_24h_sent_at` / `reminder_2h_sent_at`. Cron `POST /api/cron/events-notifications` (každých 15 min): připomínky 24 h / 2 h, storno nezaplacených + posun waitlistu, proběhlé akce → `finished`. Hromadná zpráva / oznámení o změně či zrušení `POST /api/admin/events/[id]/notify` (events/edit, 5/h, audit jen s počty).
  - GDPR: `site_settings.gdpr.self_service` (veřejný klíč, výchozí `{export:false, erase:false}`), `GET /api/me/export` (JSON), `POST /api/me/erase` (fráze `ERASE_CONFIRM_PHRASE` z `lib/legal.ts`, ne pro admin/superadmin) přes `anonymize_user_personal_data()` + `auth.admin.deleteUser`. UI je panel `MyDataPanel` na `/ochrana-osobnich-udaju`, přepínač v Admin → Nastavení.
  - Společné: `lib/cron.ts` (`cronAuthorized`, `recordCronRun` do `cron_runs`, `inBatches` pro dávkové e-maily).
- Modul Kalendář (migrace `013_calendar.sql`, klíč `calendar`, výchozí `hidden`): `calendar_entries` (celodenní jako `start_date`/`end_date`, jinak timestamptz; `audience` public / members / internal přes RLS; `dedupe_key` proti duplicitám), `calendar_imports` (historie, SHA-256, rollback), `calendar_apply_import()` (jen service role, nahrazení předchozí verze v jedné transakci), privátní bucket `calendar-sources`.
  - Sdílené `lib/calendar.ts` (Europe/Prague, filtry v URL, kolize, varování), parser bez AI `lib/calendar-parse.ts` (přirozený text, řádky harmonogramu, .ics), `lib/calendar-pdf.ts` (unpdf), čtení přes RLS `lib/calendar-server.ts`, import `lib/calendar-import-server.ts`.
  - Veřejně: `/kalendar` (měsíc/týden/seznam, akce z modulu Akce jako vrstva), `/kalendar/tisk`, `/api/calendar` (JSON), `/api/calendar/ics` (jen veřejné položky), `/api/calendar/sources/[importId]` (kontrola přes RLS, pak podepsaný odkaz 60 s). Widget „Tento týden“ na homepage, odkaz v postranním panelu `/clen`.
  - Admin: záložka `calendar` (`tabs/CalendarTab.tsx`, `tabs/CalendarImports.tsx`), API `/api/admin/calendar/entries` (+ `[id]`, `bulk`), `/api/admin/calendar/imports` (+ `preview`, `[id]/rollback`).
- `supabase/migrations/002_auth_rbac.sql`: `profiles.role` / `is_active` / `username` (staré `is_admin` / `is_superadmin` převedeny na roli a odstraněny), pojistka posledního superadmina, `admin_audit_logs` (`actor_type` user/system, `old_value` / `new_value`), `user_consents`, výchozí `site_settings`.

## Postup pro nový modul

1. Migrace `supabase/migrations/<timestamp>_<modul>.sql`: tabulky s RLS a řádek v `module_settings` s hodnotou `'hidden'`.
2. API pod `app/api/<modul>/` (veřejné) a `app/api/admin/<modul>/`. Admin endpointy chrání `requireModulePermission`.
3. UI pod `app/[lang]/<slug>/`, které respektuje `visibility` modulu. Texty jdou do obou slovníků. Komponentu zkontroluj ve světlém i tmavém režimu.
4. Playwright test v `Ostatní/tests/` (render, 401/403 bez tokenu, skrytý modul).
5. `npx tsc --noEmit` a `npm run lint` musí projít.

## Závazný produktový audit
- Kompletní seznam rozhodnutí (820 položek) je v `docs/pupen-kviz-audit.md` — před implementací jakéhokoliv modulu si ověř příslušná ID.
