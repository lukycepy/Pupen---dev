# Aktivní fronta úkolů

Počítadla autopilota (dashboard `/cs/autopilot/`) čtou jen řádky `- [DONE]`, `- [TODO-1]` a `- [TODO-2]` z tohoto souboru. Dokončený audit je v archivu `docs/v3-audit-checklist.md` a do čísel se nepočítá. Dokončené položky lze tlačítkem „Archivovat dokončené“ přesunout do `docs/archive/active-tasks-archive.md`.

## Post-audit vylepšení (2026-12)

- [DONE] **NEW-001** Oprava chyby „Přihlášení vypršelo“ ve formuláři Nový podnět. Příčina: modul měl viditelnost `members` a formulář posílal požadavek bez cookie, takže API vrátilo 401. Cookie se nyní posílá, 401 má srozumitelnou hlášku.
- [DONE] **NEW-002** Kontrola odesílání e-mailů ve Stavu služeb (SMTP). Stav je OK, když je nastaveno `SMTP_HOST` a `EMAIL_FROM`; šablona proměnných je v reportu a v manuálu.
- [DONE] **NEW-003** Výbor spolku: telefon (odkaz `tel:`) a volitelné sociální sítě s ikonou na `/o-spolku`, editace v Obsah & zprávy → O spolku.
- [DONE] **NEW-004** Přihláška do spolku: typ členství (řádné/externí), vlastnoruční podpis (plátno, PNG v privátním bucketu), jméno a příjmení zvlášť, souhlas se stanovami, v administraci náhled podpisu a PDF přihlášky. Ověřeno ostrým odesláním na sandbox (migrace 056).
- [DONE] **NEW-005** (Super)admin: úprava skutečného jména a telefonu člena (`PATCH /api/admin/members/[id]/identity`, jen admin a superadmin, audit), kontrola skutečného jména při registraci, přihlášce a v profilu a zobrazení bez pomlček (`lib/real-name.ts`).
- [DONE] **NEW-006** Avatary a nastavení profilu: nahrání a smazání fotky už existovalo, nově fotka v hlavičce a menu, karta Nastavení profilu (jméno, přezdívka, telefon, bio, sociální sítě, jazyk, e-mailová upozornění, migrace 057). Změna hesla byla už v profilu. Fotka se zatím nezobrazuje v administraci členů ani u podnětů.
- [DONE] **NEW-007** Kontrola stránek proti HTTP 500: 104 stránek (cs a en) a 146 API tras bez jediného 5xx, build a restart prošly, testy 870 passed. Opraveny testy skrytých modulů, které předpokládaly výchozí stav databáze.
- [DONE] **NEW-008** Podrobný PDF manuál na `public/cs/manual.pdf` (9 stran, dostupný na `/cs/manual.pdf`). E-mail s přílohou na cepelak@pupen.org přijal poštovní server `smtp.pupen.org` (250 queued, 17. 12. 2026); doručení do schránky nebylo ověřeno.

## Vylepšení hlavičky, podpisu, wallet a administrace (2026-12-17)

- [DONE] **NEW-009** Hlavička: místo ořezaného „Studentský spol...“ je krátký tvar „Pupen“, celý název čtou čtečky obrazovky a je v patičce.
- [DONE] **NEW-010** Oficiální název „Studentský spolek Pupen, z.s.“: jediná odchylka byla v podpisu („Pupen, z. s.“), opravena. Web, patička, metadata, DB nastavení i šablony dokumentů už měly správný tvar.
- [DONE] **NEW-011** HTML e-mailový podpis v novém dvousloupcovém vizuálu (logo a ikony Facebook, Instagram, Threads, svislá linka, jméno, funkce žlutě velkými písmeny, kontakty M/E/A, odkaz, žluté CTA). Ikony jsou v `public/img/social/`, odkaz na Threads je odhad (`@pupenfappz`).
- [DONE] **NEW-012** `/cs/pomocnik`: stránka vracela 404, protože Pupen Inteligence není zapnutá (`ai.config.enabled`). Nově ukáže srozumitelný text, že pomocník ještě není zapnutý; zapíná se v Admin → Pupen Inteligence.
- [DONE] **NEW-013** Wallet: Google Wallet je nastavený a klíč podepisuje. Apple Wallet má platné certifikáty (platí do 1. 2028), ale generování `.pkpass` v kódu chybělo. Doplněno (`lib/apple-wallet.ts`, členská karta a vstupenka, tlačítka). Pas nebyl otevřen v reálném iPhonu.
- [DONE] **NEW-014** Tabulka uživatelů: jméno bez duplicitního e-mailu s upozorněním „bez jména“, širší výběr role, tlačítka se zalamují a tabulka nemá horizontální posuvník. Skutečná jména se doplňují v Členové & hlasování → detail člena.
- [DONE] **NEW-015** Hromadné přidání uživatelů v Uživatelé & role: seznam „e-mail;Jméno Příjmení“, kontrola, výchozí role a členství (bez / řádný), pozvánka e-mailem s odkazem na nastavení hesla. Typ „externí“ zatím není.
- [DONE] **NEW-016** Stav integrací: `pupen-app` žádnou z hledaných proměnných nemá, nebylo co převzít. Přesný seznam proměnných k doplnění je v `docs/integrace-nastaveni.md`.
- [DONE] **NEW-017** Administrace: levé menu se posouvá samostatně (omezená výška) a obsah vpravo zůstává na místě.

## Google OAuth (2026-12-18)

- [DONE] **NEW-018** Přihlášení přes Google na sandboxu: v self-hosted Supabase (GoTrue) zapnutý provider Google, `ADDITIONAL_REDIRECT_URLS=https://sandbox.pupen.org/**`, kontejner `auth` znovu vytvořen. `/auth/v1/authorize?provider=google` vrací 302 na accounts.google.com. Klíče jsou jen v `.env` Supabase mimo git.
- [DONE] **NEW-019** `/cs/ochrana-osobnich-udaju` a `/en/ochrana-osobnich-udaju`: chyba 500 se na sandboxu nepodařilo reprodukovat (HTTP 200, bez error boundary a bez chyb v konzoli, ověřeno curlem i Playwrightem; v logu žádná chyba této routy). Kód stránky se nemění. `/en/privacy` neexistuje (404), anglická verze je na stejné cestě `/en/ochrana-osobnich-udaju`.
- [TODO-1] **NEW-020** Google přihlášení jen pro propojené účty: migrace `058` (trigger `block_oauth_signup` zruší vložení nového Google uživatele do `auth.users`, žádný osiřelý účet), callback mapuje chybu na `?error=google_not_linked` s hláškou, karta „Způsoby přihlášení“ v `/clen` → profil (`linkIdentity` / `unlinkIdentity`), `GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=true`. `DISABLE_SIGNUP` zůstává vypnuté (rozbilo by `/registrace`).

## Administrace, členové a provoz (2026-12-18)

- [TODO-1] **NEW-021** Admin: celý název „Studentský spolek Pupen, z.s.“ v hlavičce, kompaktní a logicky seskupené levé menu administrace, kontrola kompletního audit logu admin mutací, oprava formuláře Zastupování (selectbox KOMU, jména + e-mail, rozbitý pruh), Superadmin úprava členů včetně chráněných údajů, tabulka uživatelů bez přetékání akcí.
- [TODO-1] **NEW-022** Superadmin: naplánované smazání člena s 30denní ochrannou lhůtou, archivace, štítek „ke smazání“, zrušení, e-mail uživateli, automatické zrušení při přihlášení, cron po 365 dnech neaktivity (dry-run), finální anonymizace, vše v audit logu.
- [TODO-1] **NEW-023** Párování plateb (Fio / bankovní e-maily) a přehled členského příspěvku v `/clen` se SPAYD QR.
- [TODO-1] **NEW-024** Stavová stránka v reálném čase (web/API, mail, e-shop, wallety) a příprava na `status.pupen.org` (hostname v proxy, minimální layout, ukázka Nginx/Cloudflare).
- [TODO-1] **NEW-025** Web Push podle zájmových kategorií členů, cílení oznámení o nových akcích.
- [TODO-1] **NEW-026** Zápisy z jednání výboru a valné hromady: šablona, viditelnost, úkoly do příště.
- [TODO-1] **NEW-027** Členská karta v Apple/Google Wallet se stavem příspěvku a funkcí („Řadový člen“) a automatickou aktualizací.
- [TODO-1] **NEW-028** Režim údržby jedním kliknutím v Nastavení (ověřit stávající `site.maintenance`, 503, výjimka admin).
- [TODO-1] **NEW-029** Kontrola záloh: stáří, velikost, ověření integrity, indikátor ve Stavu integrací.
- [TODO-1] **NEW-030** Koš (soft delete) pro aktuality, akce a produkty e-shopu, limity a potvrzení hromadných akcí.
- [TODO-1] **NEW-031** Edit lock: zámky záznamů při úpravě v administraci s heartbeat/expirací a převzetím superadminem.
- [TODO-1] **NEW-032** Hlavička: skrýt „Přihlásit se“ nepřihlášeným (navbar i mobilní menu), výrazné CTA „Přidej se“ na `/prihlaska`, přihlašovací stránka `noindex, nofollow`.
