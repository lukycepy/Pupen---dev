# CLAUDE.md

Pupen v3 (pupen.org): Next.js 16 / React 19 + Supabase. Větev `v3-clean` je minimální **Design Shell**. Funkce se stavějí znovu od nuly, vždy po jednom modulu. Verze v2 je archivovaná ve větvi `archive/v2-2026-12-14`: slouží jako reference, nekopíruj z ní celé moduly naslepo. UI texty, komentáře a commit zprávy píšeme česky.

## Závazná pravidla

1. **Jeden modul najednou.** Modul se dokončí celý (migrace, API, UI, CZ/EN texty, testy) dřív, než začne další. Žádné placeholdery, žádné „Coming soon“, žádné polofunkční obrazovky ani odkazy na stránky, které neexistují.
2. **Oprávnění po modulech.** Každý admin API endpoint volá `requireModulePermission(req, '<module_key>', 'view' | 'edit')` z `lib/server-auth.ts`. Nikdy jen obecnou kontrolu „je admin“. Čtecí endpointy chtějí `'view'`, zapisující `'edit'`. Chyby guardu převeď na 401/403 přes `authErrorStatus()`.
3. **Feature flag, výchozí stav vypnuto (CUST-001).** Každý nový modul má řádek v `public.module_settings` s `visibility = 'hidden'` (vkládá ho migrace modulu přes `on conflict do nothing`). Veřejné UI i API modulu musí respektovat jeho `visibility` (`hidden` / `admin_only` / `members` / `public`).
4. **Light/Dark a CZ/EN u každé komponenty.** Každý barevný utility class má `dark:` protějšek. Každý text jde přes slovník (`dictionaries/cs.json` + `en.json`, stejné klíče, hlídá to `Ostatní/tests/i18n-parity.spec.ts`). Natvrdo psané texty v komponentách nepřidávej.
5. **Vizuální styl Pupenu je pevný.** Používej `app/globals.css`, zelenou `green-600`/`green-500`, černobílé 2px rámečky, zaoblení `rounded-xl`…`rounded-[2.5rem]`, fonty Inter/Montserrat a sdílené komponenty z `app/components/ui/`. Žádný nový design systém.
6. **Databáze jen přes migrace.** Každá změna schématu je nový soubor v `supabase/migrations/`. Migrace musí být idempotentní (`if not exists`, `create or replace`, `drop policy if exists`), mít zapnuté RLS a nesmí obsahovat vlastní `begin`/`commit` (transakci řídí `migrate.js`). Aplikované migrace se neupravují, protože se hlídá checksum.
7. **Service role až po guardu.** `getServerSupabase()` (`lib/supabase-server.ts`) obchází RLS, proto ho volej až po `requireUser` / `requireModulePermission`. V prohlížeči používej jen `lib/supabase-client.ts` (anon key).
8. **Build nesmí záviset na živé DB.** CI staví s placeholder env proměnnými. Stránky nesmí při renderu padat na chybějící tabulce. Prázdný nebo chybový stav ošetři.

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
- `proxy.ts`: jen přesměrování na locale podle cookie `NEXT_LOCALE`.
- `lib/get-dictionary.ts`, `lib/dictionary-types.ts`: i18n. Typ `Dictionary` se odvozuje z `cs.json`.
- `lib/server-auth.ts`: `requireUser`, `requireModulePermission`, `authErrorStatus`.
- `supabase/migrations/001_core.sql`: `profiles` (+ `module_permissions` jsonb), `module_settings`, `site_settings`, vše s RLS.

## Postup pro nový modul

1. Migrace `supabase/migrations/<timestamp>_<modul>.sql`: tabulky s RLS a řádek v `module_settings` s hodnotou `'hidden'`.
2. API pod `app/api/<modul>/` (veřejné) a `app/api/admin/<modul>/`. Admin endpointy chrání `requireModulePermission`.
3. UI pod `app/[lang]/<slug>/`, které respektuje `visibility` modulu. Texty jdou do obou slovníků. Komponentu zkontroluj ve světlém i tmavém režimu.
4. Playwright test v `Ostatní/tests/` (render, 401/403 bez tokenu, skrytý modul).
5. `npx tsc --noEmit` a `npm run lint` musí projít.
