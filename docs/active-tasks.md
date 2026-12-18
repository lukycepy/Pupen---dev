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
- [DONE] **NEW-020** Google přihlášení jen pro propojené účty: migrace `058` (trigger `block_oauth_signup` zruší vložení nového Google uživatele do `auth.users`, žádný osiřelý účet), callback mapuje chybu na `?error=google_not_linked` s hláškou, karta „Způsoby přihlášení“ v `/clen` → profil (`linkIdentity` / `unlinkIdentity`), `GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=true`. `DISABLE_SIGNUP` zůstává vypnuté (rozbilo by `/registrace`).

## Administrace, členové a provoz (2026-12-18)

- [DONE] **NEW-021** Admin: celý název „Studentský spolek Pupen, z.s.“ v hlavičce, kompaktní a logicky seskupené levé menu administrace, kontrola kompletního audit logu admin mutací, oprava formuláře Zastupování (selectbox KOMU, jména + e-mail, rozbitý pruh), Superadmin úprava členů včetně chráněných údajů, tabulka uživatelů bez přetékání akcí.
- [DONE] **NEW-022** Superadmin: naplánované smazání člena s 30denní ochrannou lhůtou, archivace, štítek „ke smazání“, zrušení, e-mail uživateli, automatické zrušení při přihlášení, cron po 365 dnech neaktivity (dry-run), finální anonymizace, vše v audit logu.
- [DONE] **NEW-023** Párování plateb (Fio / bankovní e-maily) a přehled členského příspěvku v `/clen` se SPAYD QR.
- [DONE] **NEW-024** Stavová stránka v reálném čase (web/API, mail, e-shop, wallety) a příprava na `status.pupen.org` (hostname v proxy, minimální layout, ukázka Nginx/Cloudflare).
- [DONE] **NEW-025** Web Push podle zájmových kategorií členů, cílení oznámení o nových akcích.
- [DONE] **NEW-026** Zápisy z jednání výboru a valné hromady: šablona, viditelnost, úkoly do příště.
- [DONE] **NEW-027** Členská karta v Apple/Google Wallet se stavem příspěvku a funkcí („Řadový člen“) a automatickou aktualizací.
- [DONE] **NEW-028** Režim údržby jedním kliknutím v Nastavení (ověřit stávající `site.maintenance`, 503, výjimka admin).
- [DONE] **NEW-029** Kontrola záloh: stáří, velikost, ověření integrity, indikátor ve Stavu integrací.
- [DONE] **NEW-030** Koš (soft delete) pro aktuality, akce a produkty e-shopu, limity a potvrzení hromadných akcí.
- [DONE] **NEW-031** Edit lock: zámky záznamů při úpravě v administraci s heartbeat/expirací a převzetím superadminem.
- [DONE] **NEW-032** Hlavička: skrýt „Přihlásit se“ nepřihlášeným (navbar i mobilní menu), výrazné CTA „Přidej se“ na `/prihlaska`, přihlašovací stránka `noindex, nofollow`.

## Předstartovní QA, bezpečnost, výkon, členská sekce, provoz (2026-12-18, NEW-033 až NEW-097)

- [DONE] **NEW-033** (A1) Crawl všech /cs a /en rout (menu, patička, sitemap): žádné 404/500
- [DONE] **NEW-034** (A2) Křížový test RBAC: member a anonym dostanou 401/403 na admin API, cizí profily, koš, exporty
- [DONE] **NEW-035** (A3) Test Google OAuth toku (odmítnutí nepropojeného, bez osiřelého záznamu)
- [DONE] **NEW-036** (A4) Responsivita 375/768 px: Navbar, tabulka uživatelů, /clen, e-shop
- [DONE] **NEW-037** (A5) Test HTML e-mailových šablon (podpis, upozornění o mazání, absolutní URL obrázků)
- [DONE] **NEW-038** (A6) Favicon, Open Graph a Twitter Card s oficiálním názvem
- [DONE] **NEW-039** (A7) Sandbox: X-Robots-Tag noindex a blokující robots.txt (vypnout na ostré doméně)
- [DONE] **NEW-040** (A8) Monitoring expirace Apple Wallet certifikátu ve Stavu integrací + alert 30 dní předem
- [DONE] **NEW-041** (A9) Export aktivních členů CSV/XLSX pro prezenční listinu
- [DONE] **NEW-042** (A10) Ztráty a nálezy a Návrhy pro spolek v /clen
- [DONE] **NEW-043** (B11) Rate limiting citlivých endpointů
- [DONE] **NEW-044** (B12) HTTP bezpečnostní hlavičky a CSP
- [DONE] **NEW-045** (B13) CSRF: kontrola Origin/Referer u mutačních API
- [DONE] **NEW-046** (B14) Sanitizace uživatelského HTML/Markdownu (XSS)
- [DONE] **NEW-047** (B15) Validace nahrávaných souborů (magic bytes, velikost, názvy)
- [DONE] **NEW-048** (B16) Secret scan repozitáře a .next/static
- [DONE] **NEW-049** (B17) Správa relací, odhlásit všude (člen i superadmin)
- [DONE] **NEW-050** (B18) 2FA/TOTP pro adminy, volitelné vynucení pro superadmina
- [DONE] **NEW-051** (B19) Zápis neúspěšných přihlášení do bezpečnostního přehledu
- [DONE] **NEW-052** (B20) Expirace a jednorázovost pozvánek a resetovacích tokenů
- [DONE] **NEW-053** (C21) Optimalizace obrázků (next/image, WebP/AVIF, lazy, sizes)
- [DONE] **NEW-054** (C22) Databázové indexy pro časté dotazy
- [DONE] **NEW-055** (C23) Serverové stránkování: audit log, uživatelé, objednávky, e-mailová fronta
- [DONE] **NEW-056** (C24) Graceful error handling externích API s timeoutem
- [DONE] **NEW-057** (C25) Healthcheck /api/health: DB, Auth, disk
- [DONE] **NEW-058** (C26) Cache-Control statických souborů
- [DONE] **NEW-059** (C27) Ochrana proti double-submit na formulářích
- [DONE] **NEW-060** (C28) Globální error.tsx/global-error.tsx s hlášením chyby a Sentry (volitelně)
- [DONE] **NEW-061** (C29) Rotace/úklid starých logů, exportů a uploadů
- [DONE] **NEW-062** (C30) Hydration warnings, časová pásma Europe/Prague
- [DONE] **NEW-063** (D31) Nástěnka novinek v horní části /clen
- [DONE] **NEW-064** (D32) Velký QR s osobním ID člena na obrazovce
- [DONE] **NEW-065** (D33) Historie účasti na akcích a body/odznaky
- [DONE] **NEW-066** (D34) PDF potvrzení o členství s ověřovacím kódem
- [DONE] **NEW-067** (D35) GDPR export vlastních údajů (JSON/PDF)
- [DONE] **NEW-068** (D36) Vlastní objednávky a vstupenky v /clen
- [DONE] **NEW-069** (D37) Filtr a vyhledávání akcí
- [DONE] **NEW-070** (D38) Sdílení akce a Přidat do kalendáře
- [DONE] **NEW-071** (D39) Soukromí profilu v adresáři
- [DONE] **NEW-072** (D40) Onboarding checklist pro nové členy (bez Discordu, ten je zakázaný)
- [DONE] **NEW-073** (E41) Globální vyhledávání v administraci Ctrl+K
- [DONE] **NEW-074** (E42) Rychlé záložky v seznamu uživatelů
- [DONE] **NEW-075** (E43) Kontrola duplicit přihlášek a účtů
- [DONE] **NEW-076** (E44) Upozornění na nízký sklad
- [DONE] **NEW-077** (E45) Členské slevy v e-shopu a POS
- [DONE] **NEW-078** (E46) Mobilní check-in režim s počítadlem
- [DONE] **NEW-079** (E47) Kalendář směn dobrovolníků u akcí
- [DONE] **NEW-080** (E48) Automatická archivace skončených akcí
- [DONE] **NEW-081** (E49) Fronta odeslaných e-mailů a Odeslat znovu
- [DONE] **NEW-082** (E50) Dry-run/redirect e-mailů na sandboxu
- [DONE] **NEW-083** (F51) Kontrast barev WCAG AA (žlutá)
- [DONE] **NEW-084** (F52) Ovládání klávesnicí a focus
- [DONE] **NEW-085** (F53) ARIA popisky a alt texty
- [DONE] **NEW-086** (F54) Kompletnost /en po nedávných úpravách
- [DONE] **NEW-087** (F55) Jednotný formát data a času Europe/Prague
- [DONE] **NEW-088** (F56) Jednotný formát cen (250 Kč s pevnou mezerou)
- [DONE] **NEW-089** (F57) Dynamická sitemap.xml jen veřejné stránky
- [DONE] **NEW-090** (F58) Stránka 404 s rychlými odkazy
- [DONE] **NEW-091** (F59) Verze a build info v patičce adminu
- [DONE] **NEW-092** (F60) Právní náležitosti v patičce
- [DONE] **NEW-093** (F61) Nginx blokuje /.env, /.git, /docs
- [DONE] **NEW-094** (F62) Aktualizace manual.pdf
- [DONE] **NEW-095** (F63) docs/go-live-checklist.md
- [DONE] **NEW-096** (F64) npm run smoke
- [DONE] **NEW-097** (F65) Závěrečný report
- [DONE] **NEW-098** (G66) QR generátor vstupenek: podepsaný token, QR v `/clen`, v e-mailu a hromadný export/testovací vstupenka v adminu (ověřit stávající `ticket_token` a `/vstupenka/[token]`)
- [DONE] **NEW-099** (G67) Čtečka QR pro odbavení u vstupu: ověření na backendu, POUŽITO s časem a jménem, alert „JIŽ ODBAVENO v HH:MM“, zvuk/vibrace, počítadlo X / Y (ověřit stávající `/admin/check-in/[eventId]`)
- [DONE] **NEW-100** Android aplikace „Pupen“ v samostatné složce `/opt/pupen-android` (Capacitor, `org.pupen.app`, 5 záložek, offline členská karta, README s postupem na podepsané APK); mimo repozitář webu.
- [DONE] **NEW-101** (H68) Předání vstupenky v `/clen` s jednorázovým odkazem (48 h), zneplatněním starého a novým QR, možností zrušit převod (ověřit stávající `/api/public/tickets/[token]/transfer`)
- [DONE] **NEW-102** (H69) Žádost o storno/refund vstupenky z profilu podle podmínek akce, stav `ČEKÁ NA REFUND`, upozornění adminům
- [DONE] **NEW-103** (H70) Admin přehled refundů: schválit a vrátit (částečně i hromadně při zrušení akce), zamítnout s důvodem
- [DONE] **NEW-104** (H71) Audit log a potvrzovací e-maily pro převody, storna a refundy obou stranám

## Provoz, finance, právo a komfort (2026-12-18, NEW-105 až NEW-133)

- [DONE] **NEW-105** (A1) Doručitelnost e-mailu: SPF, DKIM, DMARC, PTR, hlavičky From/Return-Path; seznam kroků v Cloudflare/Contabo
- [DONE] **NEW-106** (A2) Atomický odečet kapacity akce a skladu (row lock), zákaz prodeje do minusu
- [DONE] **NEW-107** (A3) Obchodní podmínky, storno/reklamace a ochrana údajů dohledatelné na webu a v e-mailech
- [DONE] **NEW-108** (A4) Kontrola disku a RAM VPS, indikátor ve Stavu integrací, alert nad 80 %
- [DONE] **NEW-109** (A5) docs/break-glass.md: nouzové postupy (OAuth, login, Nginx, PM2, obnova DB)
- [DONE] **NEW-110** (A6) Idempotence párování plateb (unikátní transaction_id, bez dvojího prodloužení)
- [DONE] **NEW-111** (A7) DST a časové zóny u všech cronů
- [DONE] **NEW-112** (A8) Zámky proti souběžnému běhu cron jobů
- [DONE] **NEW-113** (A9) Atomické uvolnění místa při refundu a nabídka náhradníkovi
- [DONE] **NEW-114** (A10) Záloha konfigurací serveru (Nginx, PM2, .env, crony)
- [DONE] **NEW-115** (A11) Validace českých formátů (telefon, IČO/DIČ, účet/IBAN, VS)
- [DONE] **NEW-116** (A12) Ochrana všech CSV/Excel exportů proti CSV injection
- [DONE] **NEW-117** (A13) Žádné natvrdo zapsané URL sandboxu, vše z proměnných prostředí
- [DONE] **NEW-118** (A14) Externí monitoring /api/health (UptimeRobot/BetterStack), postup
- [DONE] **NEW-119** (A15) Smazání člena anonymizuje, ale nemaže účetní doklady a zaplacené objednávky
- [DONE] **NEW-120** (B16) Stav Alumni (mimo 30denní mazání, bez práv výboru)
- [DONE] **NEW-121** (B17) Handover checklist pro nový výbor
- [DONE] **NEW-122** (B18) Tichý režim notifikací 22:00–8:00
- [DONE] **NEW-123** (B19) Veřejná stránka /cs/pro-partnery s logy a kontaktem
- [DONE] **NEW-124** (B20) Přepnutí jazyka CS/EN zůstane na stejné stránce
- [DONE] **NEW-125** (B21) Náhled a testovací e-mail u hromadných e-mailů a potvrzení
- [DONE] **NEW-126** (B22) Hromadné označení členů jako Alumni (limit, potvrzení, audit)
- [DONE] **NEW-127** (B23) Automatické logo/náhled partnera z URL
- [DONE] **NEW-128** (B24) Changelog novinek v administraci
- [DONE] **NEW-129** (B25) Neměnné ceny ve starých objednávkách (snapshot)
- [DONE] **NEW-130** (B26) Alergeny a speciální požadavky u akcí s jídlem, export
- [DONE] **NEW-131** (B27) Offline režim pokladny (lokální cache produktů)
- [DONE] **NEW-132** (B28) Klikací tel: a mailto: v administraci
- [DONE] **NEW-133** (B29) Kontrola unikátnosti slugů akcí, článků a produktů
- [DONE] **NEW-134** Finální audit sandboxu a Android aplikace, dva PDF dokumenty (`docs/pupen-rychly-prehled.pdf`, `docs/pupen-kompletni-prirucka.pdf`) a jejich odeslání e-mailem; dělá se až po dokončení všech ostatních položek. Odeslání mimo spolkovou doménu se musí před odesláním potvrdit.
- [DONE] **NEW-135** Google Wallet: opravit chybějící logo (veřejné PNG 660×660) a model „jeden QR“: členská karta při check-inu ověří i všechny platné vstupenky člena na akci, karta ukazuje nejbližší akci / počet vstupenek.
- [DONE] **NEW-136** Redesign a sjednocení Apple Wallet / Google Wallet / `.pkpass`: karta s logem, jménem, stavem, funkcí, QR, mřížkou 2×2 (stav, funkce, číslo člena, platnost do), volitelný banner, zadní strana (výhody, vstupenky, odkazy, kontakt, právní text); admin stránka „Wallet“ se živým náhledem a správou šablony (barvy, texty, odkazy, pole, banner), „Uložit & synchronizovat“ (PATCH GenericClass + fronta pro Apple), audit; ověření PassKit webservice endpointů (200/201/304/401) a validity `.pkpass` (YourWallet, PassAndroid); v `/cs/clen` 3 volby (Google Wallet, Apple Wallet, stáhnout `.pkpass`). Pozn.: Discord odkaz vynechat (zakázáno).
- [DONE] **NEW-137** Oprava generátoru e-mailového podpisu: rozbité ikonky Facebook/Instagram/Threads (veřejné PNG 200 `image/png`, 20×20, alt) a propisování pole TELEFON do náhledu i staženého HTML jako řádek `T:` s normalizovaným `tel:`; prázdný telefon = řádek se nezobrazí.
- [DONE] **NEW-138** Karta Android aplikace (.apk) na `/cs|en/aplikace`: tlačítko ke stažení jen když `public/downloads/pupen.apk` existuje (jinak „Brzy ke stažení“), popis, návod ve 3 krocích, oddělení od PWA, hlavičky `application/vnd.android.package-archive` + `attachment`.
