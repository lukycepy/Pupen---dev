# Provoz VPS: co nastavit mimo kód webu

Postupy pro položky, které se nedají udělat v aplikaci. Před každou změnou na serveru si nech otevřenou druhou SSH relaci.

## Zálohy 3-2-1 (SEC-026)
Tři kopie, dvě média, jedna mimo VPS: živá databáze, dump na VPS (`BACKUP_DIR`), šifrovaná kopie jinde.
1. Nainstaluj klienta PostgreSQL stejné hlavní verze jako databáze (`pg_dump`, `pg_restore`) a `rclone`.
2. V prostředí nastav `BACKUP_DIR`, `BACKUP_KEY` (`openssl rand -hex 32`) a `BACKUP_RCLONE_REMOTE`. Klíč ulož i mimo server.
3. Denně z cronu `npm run backup:run`; po prvním běhu zkontroluj `backup-log.jsonl` (`"ok":true`) a soubory ve vzdáleném úložišti.

## Měsíční test obnovy (AUT-023)
1. Spusť prázdnou databázi v dočasném kontejneru (stejný obraz jako `supabase-db`) a její adresu dej do `DATABASE_URL_LOCAL`.
2. `npm run restore:db -- --env local --from <dump> --yes`
3. Porovnej počty řádků v `profiles`, `events` a `event_registrations` se zdrojem, zapiš `npm run restore:record` a kontejner smaž.
Zkus i dešifrování vzdálené kopie: `node Ostatní/scripts/ops/backup-encrypt.mjs --decrypt soubor.enc vystup`.

## Aktualizace (SEC-023)
- Ubuntu: `unattended-upgrades`.
- Docker: obrazy se samy neaktualizují; jednou měsíčně po záloze `docker compose pull && docker compose up -d` a kontrola `/api/health`.

## Firewall a SSH (SEC-024)
UFW povolí jen SSH, 80/443 (nejlépe jen z rozsahů Cloudflare) a porty pošty. SSH jen klíčem (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`) a nainstaluj `fail2ban`. Nejdřív ověř přihlášení klíčem v nové relaci.

## Interní rozhraní (SEC-010)
Supabase Studio a podobné služby neotvírej do internetu; dej je za Cloudflare Access (bezplatný tarif) nebo SSH tunel.

## Síť (SEC-048)
Služby v Dockeru publikuj na `127.0.0.1`, ven jdou jen přes Nginx. Kontejnery mezi sebou volej jménem služby, poštu přes vnitřní adresu Mailcow.

## Účty a hesla (SEC-036, SEC-037)
Doménu, VPS, Cloudflare, GitHub a Supabase mají mít přístupné aspoň dva lidé. Hesla a záchranné kódy patří do sdíleného správce (např. self-hosted Vaultwarden), jednou ročně revize.
