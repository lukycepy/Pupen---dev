# GAP audit – Pupen web (větev `sandbox`)

Datum: 2026-12-13 · Základ: commit `b4685e6` + necommitnuté úpravy z tohoto úklidu.

**Metodika a meze.** Audit vychází jen ze statického čtení kódu: `app/` (stránky a ~260 route handlerů v `app/api/`), `lib/` a 160 SQL migrací v `supabase/migrations/` (+ `migrations/sandbox/`). Nic jsem neověřoval proti živé databázi, v prohlížeči ani během `next build`. „Plně funkční“ tedy znamená, že UI, API a DB vrstva v kódu existují a navazují na sebe. Neznamená to, že byly v tomto kole ručně proklikané. Starší `AUDIT_STAVU.md` (10. 12.) je místy zastaralý. Tento dokument ho pro uvedené oblasti nahrazuje.

**Stavy**
- ✅ **Plně funkční a otestovatelné teď.** Kompletní tok UI → API → DB, bez externích závislostí, které by chyběly.
- 🟡 **Částečné / vyžaduje dopracování před zapnutím.** Kód existuje, ale chybí konfigurace, část toku nebo oprávnění, případně je modul ve výchozím stavu vypnutý.
- ⬜ **Zatím neimplementováno (do dalších fází).** V kódu není žádná implementace.

---

## 1. Web (veřejné stránky, CMS, navigace)

| Funkce | Stav | Doklad v kódu / poznámka |
|---|---|---|
| Lokalizace cs/en, přesměrování podle `NEXT_LOCALE` | ✅ | `proxy.ts`, `dictionaries/*`, test `i18n-parity.spec.ts` |
| Režimy webu `maintenance` / `onepage` | ✅ | `proxy.ts` → `/api/site-config`, stránky `odstavka`, `info` |
| CMS stránky (bloky + HTML) a oprávnění k jednotlivým stránkám | ✅ | `lib/site/*`, `site_page_contents(_blocks)`, `/api/admin/site-pages/*` |
| Viditelnost modulů (`module_settings`: public / members_only / hidden) | ✅ | `lib/site/modules.ts`, `applyModuleFlagsToPages` |
| Dropdown „Nástroje“ | ✅ | `Navbar.tsx` + `lib/site/pages-registry.ts`. V tomto kole se zúžil na 22 unikátních nástrojů. Podpora, roadmapa, changelog, první pomoc, bezpečnost, pro média, výroční zprávy a rozcestník `apps` se přesunuly do „Ostatní“, protože je už odkazuje patička. Zavírání klikem mimo, klávesou Esc i při změně stránky řeší `Popover` + `topLayer` |
| Globální vyhledávání, sitemap, robots, OG náhledy, kontrola rozbitých odkazů | ✅ | `/api/search`, `app/sitemap.ts`, `OgPreviewTab`, `BrokenLinksTab` |
| Daruj (QR platba SPD) | ✅ | `daruj/DonateQrWidget.tsx`, `/api/payments/qr`, `lib/payments/spd.ts`. Platby se zobrazí jen s vyplněným účtem v Platebním nastavení |
| Instagram rozcestník `/ig` | 🟡 | funguje, ale bez odkazů zadaných v PR modulu zobrazí jen prázdný stav |
| PWA | 🟡 | manifest + `sw.js` + offline stránka existují, web push neexistuje (žádná knihovna `web-push`) |
| Changelog | 🟡 | mimo sandbox je stránka záměrně vypnutá (`applyModuleFlagsToPages`) |

## 2. Akce

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Správa akcí, detail, akce jen pro členy | ✅ | `EventsTab`, `/api/events`, migrace `events_member_only` |
| RSVP, ceny, objednávky s VS, čekací listina, souhlas zákonného zástupce | ✅ | `/api/rsvp/*`, migrace 87–90, `/api/cron/waitlist` |
| PDF vstupenka s QR, odbavení / check-in, blacklist | ✅ | `lib/tickets/pdf.ts`, `/api/admin/tickets/*`, `TicketSecurityTab` |
| Připomínky, zpětná vazba po akci, archiv akcí | ✅ | cron `rsvp-reminders`, `event-feedback`, `events-maintenance` |
| Live režim akce (otázky, šatna, zasedací pořádek), ples | ✅ | `EventLiveTab`, `BallTab`, migrace 114 a 121 |
| Bojovky, kvízy, směny | ✅ | `HuntsTab`, `QuizzesTab`, `ShiftsTab`, cron `shift-reminders` |
| Pokročilý ticketing (storno, předání, týmy) | 🟡 | kód je v migraci 127, ale modul `ticketing_pro` má výchozí stav `hidden` |
| Apple / Google Wallet | 🟡 | `lib/tickets/wallet/*`. Bez certifikátů vrací 503 `WALLET_NOT_CONFIGURED`, modul `wallet` je ve výchozím stavu `hidden` |
| Online platba kartou | ⬜ | žádná platební brána (Stripe / GoPay / Comgate). Platí se jen převodem s VS nebo hotově |

## 3. Kalendář

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Kalendář akcí na webu, export iCal (všechny akce i jedna akce) | ✅ | `lib/calendar/ics.ts`, `events-feed.ts`, `/api/ical/events(/[id])` |
| Pozvánka do kalendáře u vstupenky | ✅ | `lib/tickets/calendarInvite.ts` |
| Akademický harmonogram, otevírací doba | ✅ | `ScheduleTab`, `OpeningHoursTab`, migrace 116–117 |
| Redakční kalendář (PR) | ✅ | `EditorialCalendarTab`, migrace 122 |
| Obousměrná synchronizace s Google / CalDAV | ⬜ | v kódu žádná integrace (jen jednosměrný ICS feed) |

## 4. Členové

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Přihláška v2 (neměnná), schvalování, PDF přihlášky | ✅ | `/api/membership-applications/*`, `ApplicationsTab`, migrace 81, 85, 91 |
| Členská čísla, expirace členství, platby příspěvků | ✅ | migrace 43–45, cron `membership-expiry`, `/api/admin/membership/payments` |
| Výzva k úhradě příspěvku (VS + QR) | ✅ | `membership_fee_requests` (migrace 101). Funguje jen s výší příspěvku > 0 v Platebním nastavení |
| Členský portál `/clen` (wiki, odměny, patron, přihláška) | ✅ | `app/[lang]/clen/*` |
| Zprávy / DM, připomínky nepřečtených | ✅ | `/api/dm`, cron `dm-reminders` |
| E2E šifrovaný chat | 🟡 | migrace 128, modul `e2e_chat` má výchozí stav `hidden` |
| Gamifikace (body, odznaky, odměny), skill matrix | ✅ | `GamificationTab`, `BadgesTab`, `SkillMatrixTab` (v adminu sloučené do hubu „Gamifikace & dovednosti“) |
| Patroni pro prváky, doučování, burza učebnic | ✅ | `MentoringTab`, `TutoringTab`, `BooksTab`, migrace 110 a 121 |

## 5. Dokumenty / PDF

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Dokumenty spolku s přístupy a sdílením | ✅ | `DocumentsTab`, `lib/documents/*`, migrace 21 a 47 |
| Spolkový archiv (`archive_docs`), archiv | ✅ | `ArchiveDocsTab`, `ArchiveTab` |
| Generované PDF: přihláška, vstupenka, faktura, protokol výpůjčky, potvrzení o praxi, dárkový poukaz, výsledek hlasování, GDPR export | ✅ | `pdf-lib` v `lib/pdf/*`, `lib/voting/pdf.ts`, `/api/gdpr/export-pdf` |
| Razítko a podpis do PDF | ✅ | `PdfBrandingTab`, `lib/pdf/stamp.ts`, privátní bucket |
| Elektronický podpis (kvalifikovaný / ověřitelný) | ⬜ | razítko je jen obrázek, kryptografický podpis PDF není |

## 6. Admin / RBAC

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Guardy `requireAdmin` / `requireSuperadmin` / `requireModulePermission` | ✅ | `lib/server-auth.ts`, vynucení 2FA (`aal2`) podle `require_admin_2fa` |
| Role (`app_roles`) + oprávnění `can_view_*` / `can_edit_*` | ✅ | `lib/rbac/registry.ts`, `RolesTab` |
| Menu Pupen Control | ✅ | `adminMenu.ts`. V tomto kole se sloučilo z 88 na 45 položek sidebaru. Každá z 87 záložek má vykreslovací větev v `page.tsx` (ověřeno skriptem) a staré `#hash` odkazy fungují |
| Impersonace, audit log, koš, command palette | ✅ | `app/api/admin/impersonation`, `lib/admin-audit.ts`, `TrashTab`, `AdminCommandPalette` |
| Granularita oprávnění na API | 🟡 | 138 souborů v `app/api/admin/**/route.ts` volá jen `requireAdmin`. U části z nich chybí kontrola modulu, takže **libovolný admin** může zapisovat. Příklady: `governance/decisions`, `governance/policies` (včetně publikace), `refund-policy/set`, `waitlist/config/set`. Před ostrým provozem je potřeba převést na `requireModulePermission` |
| Nesoulad oprávnění u Governance v UI | ✅ opraveno | render záložky kontroloval `can_view_meetings`, menu `can_view_governance`. Teď obojí kontroluje `governance` |
| RBAC klíče použité v menu | ✅ | všech 62 modulů, které kontroluje `adminMenu.ts`, existuje v `RBAC_MODULE_IDS` (ověřeno skriptem) |

## 7. Sklad (majetek, půjčovna, zásoby merche)

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Půjčovna vybavení: evidence, výpůjčky, schvalování, inventura, PDF protokol | ✅ | `InventoryTab`, `/api/admin/inventory(/protocol)`, `lib/pdf/loan-protocol.ts` |
| Starší evidence majetku (tabulka `assets`) | 🟡 | `AssetsTab` čte a zapisuje `assets` přímo z prohlížeče (RLS). Je to duplicitní evidence vedle půjčovny, v adminu teď jen jako podzáložka „Starší evidence majetku“. Doporučení: data převést do `inventory` a záložku zrušit |
| Skladové zásoby merche (varianty, vyprodáno) | ✅ | `MERCH_OUT_OF_STOCK` / `MERCH_VARIANT_UNAVAILABLE`, migrace 106 a 108 |
| Pohyby skladu / příjemky, napojení na účetnictví | ⬜ | žádná samostatná evidence skladových pohybů |

## 8. E-shop

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Veřejný obchod `/merch`, objednávky, potvrzovací e-maily, stavové e-maily | ✅ | `MerchShopClient.tsx`, `/api/merch/*`, `lib/merch/server.ts` |
| Kupóny, dárkové poukazy, POS prodej | ✅ | `/api/merch/coupon`, `/api/merch/voucher`, migrace 108 a 122 |
| Párování plateb objednávek podle VS | ✅ | `matchMerchOrders` přes `bank_transactions` |
| Obchodní podmínky e-shopu | ✅ | `obchodni-podminky` |
| Platba kartou, doprava / Zásilkovna | ⬜ | není |

## 9. Finance

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Rozpočet, výdaje akcí, ekonomika akce | ✅ | `BudgetTab`, `/api/admin/events/economics`, migrace 106 |
| Fakturace: vydané faktury + PDF + párování + export pro účetní | ✅ | `BillingTab`, `/api/admin/billing/*`, migrace 80–84 |
| Žádosti o fakturu ke vstupence | ✅ | `InvoicesTab` (log žádostí z `admin_logs`). V adminu je teď spolu s vydanými fakturami pod hubem „Faktury“ |
| **Platební nastavení (`#payment_settings`)** | ✅ opraveno | Záložka padala do Error Boundary, protože `dict.adminPaymentsWave4` neexistoval v žádném slovníku a `w.iban` při renderu hodilo `TypeError`. Teď existuje nový endpoint `GET/PUT /api/admin/payment-settings` (superadmin, service role, validace, audit log, invalidace cache). Fio token se do prohlížeče nikdy nevrací (jen `has_fio_token`), při chybě načtení se zobrazí výchozí hodnoty s možností zkusit znovu a texty mají fallback. Navíc se tím obchází RLS politika, která pustila jen `profiles.can_manage_admins` (ne superadminy přes role) |
| Bankovní pohyby: Fio API, import avíz přes IMAP, párování | 🟡 | `lib/bank-transactions/*`, `/api/webhooks/fio`, cron `bank-imap`, `bank-matching`. Potřebuje reálný Fio token nebo IMAP schránku a cron na VPS |
| Vratky (žádost, politika, schválení) | 🟡 | `RefundsTab`, `/api/refunds/request`. Politiku vratek ale může měnit libovolný admin (`refund-policy/set` bez kontroly modulu) |
| Podvojné účetnictví, DPH | ⬜ | jen export pro účetní, žádné účetní knihy |

## 10. Mailcow / PR (e-maily, newsletter, média)

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| SMTP z DB (fallback env), fronta s claim/reclaim, bounce, šablony a jejich přepisy | ✅ | `lib/email/*`, `email_send_queue`, cron `email-queue`, `EmailSettingsTab`, `EmailTemplatesTab`, `QueueTab` (v adminu teď hub „E-maily & automatizace“) |
| Newsletter: kategorie, DOI, A/B, statistiky, odhlášení s důvodem | ✅ | migrace 17, 34, 42, 57–62, 67, `/api/admin/newsletter/*` |
| Automatizace a digesty | ✅ | `AutomationTab`, cron `digest`, `notifications-digest` |
| Mailcow (vlastní MTA) | 🟡 | v kódu jen obecné SMTP/IMAP a jedna zmínka o hlavičkách rspamd v `imap-sync.ts`. Správa schránek ani aliasů přes Mailcow API **neexistuje** |
| PR: mediální zmínky, press kit, IG odkazy, redakční kalendář | ✅ | `PrTab`, `/api/admin/pr`, `lib/pr/media-mentions.ts`, stránka `pro-media` |
| Plánované publikování na sociální sítě | ⬜ | žádná integrace s Meta / IG API |

## 11. Hlasování

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Ankety (polls) | ✅ | `PollsTab`, migrace 48–49 |
| Formální hlasování: okna, plné moci, potvrzení (receipt hash), automatické uzavření, export / PDF | ✅ | `lib/voting/*`, `/api/voting/*`, migrace 102 a 127 |
| Schůze, usnesení a směrnice (governance) | 🟡 | `MeetingsTab` zapisuje přímo z prohlížeče (RLS), `GovernanceTab` přes API. API governance ale kontroluje jen `requireAdmin`, ne modul `governance` |
| Modul `hlasovani` | ✅ | výchozí stav `public`. Při `hidden` se záložky v adminu přesunou do „Provoz, finance & moduly“ s odznakem „Skryté“ |

## 12. AI

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| Pupen Inteligence (RAG nad obsahem webu) | 🟡 | `lib/ai/pi.ts`, `indexer.ts`, `pii-scrubber.ts`, `PiAdminPanel`. LLM je volitelný (`PI_LLM_MODEL` a base URL, Ollama / OpenAI-kompatibilní). Bez něj se vrátí strukturovaná odpověď z úryvků. Modul `ai_assistant` má výchozí stav `hidden` |
| AI asistent pro psaní textů v adminu | 🟡 | modul `ai` má výchozí stav `hidden`, kill switch AI-053 (`AI_MODULE_IDS`) |
| Moderace / klasifikace obsahu přes AI | ⬜ | moderace je ruční (`ModerationTab`) |

## 13. Bezpečnost / GDPR

| Funkce | Stav | Doklad / poznámka |
|---|---|---|
| IP / JWT bany v proxy, IP whitelist s plánem, režim jen pro čtení | ✅ | `proxy.ts` → `security_is_banned`, `lib/security/*`, migrace 79 a 124–125 |
| Vynucení 2FA pro adminy, kontrola uniklých hesel, bezpečnostní logy | ✅ | `admin-mfa.ts`, `pwned-passwords.ts`, `user_security_logs` |
| Rate limiting (sdílený v DB), CSP (report-only, `CSP_ENFORCE=1` pro vynucení) | 🟡 | `lib/rate-limit.ts`, `next.config.mjs`. CSP je ve výchozím stavu jen report-only |
| GDPR: export (JSON / PDF), výmaz / anonymizace, hlídání lhůt, souhlasy včetně souhlasu s focením | ✅ | `lib/gdpr/*`, `/api/gdpr/*`, cron `gdpr-deadlines`, migrace 123 a 130 |
| Retence auditu a schránky důvěry | ✅ | cron `audit-retention`, `trustbox-retention`, `trustbox-cleanup` |
| Schránka důvěry | 🟡 | Jsou dvě implementace. Bezpečná anonymní (šifrovaná, `/anonymni-schranka`, modul `schranka_anon`, výchozí stav `hidden`) a původní ověřovaný formulář (`/schranka-duvery`). V adminu jsou teď pod jednou položkou „Schránka důvěry“. Dropdown „Nástroje“ vede na anonymní schránku, jakmile je modul zapnutý. Původní formulář zůstává jen kvůli rozpracovaným hlášením. Před zrušením je potřeba vyřídit nebo zarchivovat staré vlákna a stránku přesměrovat |
| Sentry | 🟡 | nakonfigurovaný, bez DSN vypnutý |

---

## Co se v tomto kole změnilo (pro kontext auditu)

- `#payment_settings`: oprava pádu, nový serverový endpoint, token Fio se nevrací klientovi.
- `adminMenu.ts`: huby s podzáložkami (`ui/AdminSubTabs.tsx`). Sidebar má 45 položek místo 88. Záložky vypnutých modulů jsou v sekci „Provoz, finance & moduly“ s odznakem „Skryté“.
- Navbar „Nástroje“: 8 duplicit s patičkou odebráno, doplněny chybějící ikony a názvy (doprava, menza, doučování, uchazeči), lepší kontrast v mobilním menu. Zavřením popoveru se stránka už neposouvá (`preventScroll`).
- Placeholdery: fiktivní jména a `example.com` v UI nahrazené věcnými texty. Testovací fixtury v `api/cron/smoke` a `api/admin/applications/status-email/test-admin` záměrně zůstaly na `example.com`, aby se nic neodeslalo reálné osobě.

## Doporučené další kroky (podle priority)

1. Převést API routy, které volají jen `requireAdmin`, na `requireModulePermission` (governance, refund-policy, waitlist config, newsletter, …).
2. Rozhodnout o ukončení původní schránky důvěry a o migraci tabulky `assets` do `inventory`.
3. Zapnout `CSP_ENFORCE=1` po vyhodnocení reportů.
4. Ručně projít všech 87 záložek adminu v prohlížeči jako superadmin i jako omezený admin (tento audit to nedělal).
