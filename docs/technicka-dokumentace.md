# Technická dokumentace

Podrobnosti po modulech jsou v `CLAUDE.md`, mapa rout v `docs/repo-map.md`, nasazení a crony v `docs/deploy-v3-production.md`.

## Architektura
- Next.js (App Router), React, TypeScript strict; jazyky `cs` a `en` (`dictionaries/`).
- Supabase: Postgres s RLS, Auth, Storage. Service role (`getServerSupabase`) jen po guardu nebo u výslovně popsaných výjimek.
- `proxy.ts`: jazyk, údržba, režim jen pro čtení, IP whitelist sandboxu.
- Každý modul má řádek v `module_settings` (`hidden` / `admin_only` / `members` / `public`).

## Proměnné prostředí
Seznam s popisem je v `.env.example`. Bez volitelných klíčů (SMTP, Mailcow, IMAP, VAPID, Fio, Sentry) je daná funkce vypnutá a zbytek běží.

VAPID klíče pro push:

```bash
node -e "const {generateKeyPairSync}=require('crypto');const j=generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY='+Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]).toString('base64url'));console.log('VAPID_PRIVATE_KEY='+j.d)"
```

## Databázové schéma
Zdrojem pravdy jsou migrace `supabase/migrations/NNN_*.sql` v pořadí čísel. Aplikované se neupravují (kontroluje se checksum).

## Ověření před nasazením
```bash
npx tsc --noEmit
npm run lint
npm run test:e2e
```
Zátěž registrace: `node Ostatní/scripts/load-register.mjs <URL> <slug>` (nikdy proti produkci).

## Měření a soukromí
Modul `analytics` ukládá jen denní součty (cesta, UTM, Web Vitals) bez cookies a identifikátorů; respektuje DNT a GPC.
Cesty s tokeny, `/admin` a `/clen` se neměří. Push zprávy nesmí obsahovat osobní údaje, poslední zprávu lze číst bez přihlášení.
