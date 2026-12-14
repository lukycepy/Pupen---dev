# Audit stavu funkcí – Pupen web (větev `sandbox`)

Datum: 2026-12-10 · Výchozí commit: `349378f`

Audit vychází jen z kódu: routy v `app/`, API endpointy v `app/api/` (~260 route handlerů), SQL migrace v `supabase/migrations/` (127 souborů) + `migrations/sandbox/` (4 soubory), komponenty adminu (`app/[lang]/admin/dashboard/components/`, 58 záložek) a členské sekce (`app/[lang]/clen/`). Funkčnost proti živé DB ani v prohlížeči jsem neověřoval.

**Legenda**
- ✅ **Existuje.** UI + API/DB vrstva je v kódu a dává smysl.
- 🟡 **Částečně.** Kód existuje, ale chybí migrace, část toku nebo konfigurace, případně jde o provizorní řešení.
- ⬜ **Chybí.** V kódu jsem nenašel žádnou implementaci.

Rozdělení do 12 modulů je moje. V repozitáři žádné závazné členění na 12 modulů není, `lib/rbac/registry.ts` má 43 RBAC modulů v 6 kategoriích.

---

## 1. Veřejný web a CMS

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Lokalizace cs/en, přesměrování podle `NEXT_LOCALE` | ✅ | `proxy.ts`, `dictionaries/*`, test `i18n-parity.spec.ts` |
| Režimy webu (maintenance / onepage) | ✅ | `proxy.ts`, `/api/site-config`, `odstavka`, `info`, migrace `site_public_config`, `maintenance_window` |
| Editovatelné stránky z DB (bloky + HTML) | ✅ | `lib/site/*`, `SitePageBlocksEditor.tsx`, `site_page_contents(_blocks)`, `/api/site-page` |
| Oprávnění k editaci jednotlivých stránek | ✅ | `/api/admin/site-pages/permissions`, migrace `site_page_permissions` |
| Navigace a homepage widgety z adminu | ✅ | `SiteConfigTab.tsx`, migrace `home_widgets`, RBAC `site_nav` / `site_home` |
| Bannery | ✅ | `BannersTab.tsx`, `/api/banner/active` |
| FAQ (i18n) | ✅ | `faq`, `FAQTab.tsx`, tabulka `faqs` |
| Právní stránky (GDPR, cookies, ToS + tisk) | ✅ | `ochrana-soukromi`, `cookies`, `tos` (+`/print`), migrace `legal_pages_content` |
| Globální vyhledávání | ✅ | `search`, `/api/search` |
| SEO: sitemap, robots, OG náhledy, SEO audit | ✅ | `app/sitemap.ts`, `robots.ts`, `OgPreviewTab.tsx`, `/api/admin/seo-audit/run` |
| Kontrola rozbitých odkazů | ✅ | `BrokenLinksTab.tsx`, `/api/admin/broken-links/run` |
| PWA / offline stránka | 🟡 | `app/offline`, `sw.js`; web push notifikace nejsou |
| Stránka Daruj | 🟡 | jen statický obsah z CMS, chybí platební brána nebo QR platba |
| Roadmap, Status, Changelog | ✅ | `roadmap` (CMS), `status` (čte `/api/health`), `changelog` + `data/changelog.json` |
| `/roman` | 🟡 | samotný obrázek, nejspíš easter egg nebo pozůstatek, zvážit odstranění |

## 2. Akce, RSVP a vstupenky

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Výpis akcí + detail, kalendář (Po–Ne) | ✅ | `akce`, `akce/[id]`, `EventsTab.tsx`, `/api/events` |
| Akce jen pro členy | ✅ | migrace `events_member_only` |
| Registrace / zrušení RSVP | ✅ | `/api/rsvp/register`, `/api/rsvp/cancel`, `/api/rsvp/event-config` |
| Ceny a objednávky s VS | ✅ | migrace `event_registration_pricing`, `event_orders_and_vs` |
| Čekací listina + nabídky míst | ✅ | `waitlist/[token]`, `/api/rsvp/waitlist-offer`, `/api/cron/waitlist`, `/api/admin/waitlist/*` |
| Souhlas zákonného zástupce | ✅ | `souhlas/[token]`, `/api/rsvp/guardian-consent` |
| PDF vstupenka s QR | ✅ | `/api/rsvp/ticket-pdf`, `lib/tickets/pdf.ts`, `signing.ts` |
| Apple / Google Wallet | 🟡 | `lib/tickets/wallet/*`; bez certifikátů/klíčů vrací 503 `WALLET_NOT_CONFIGURED` (`WalletStatusPanel.tsx`) |
| QR odbavení, check-in, scan log, blacklist | ✅ | `admin/tickets/validate`, `CheckInScanner.tsx`, `/api/admin/tickets/*` |
| Připomínky akcí, iCal export | ✅ | `/api/cron/rsvp-reminders`, `/api/ical/events(/[id])`, `lib/tickets/calendarInvite.ts` |
| Zpětná vazba po akci | ✅ | `feedback/[id]`, `/api/cron/event-feedback`, `/api/admin/events/send-feedback` |
| Archiv proběhlých akcí | ✅ | `/api/admin/events/archive`, migrace `events_activity_archive` |
| Bojovky (scavenger hunts) | ✅ | `bojovka/[id]`, `HuntsTab.tsx` |
| Online platba kartou | ⬜ | žádná brána (Stripe, GoPay, Comgate…), platí se jen převodem s VS |

## 3. Členství a přihlášky

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Veřejná přihláška (v2, neměnná) | ✅ | `prihlaska`, `/api/membership-applications/submit`, migrace `membership_applications_v2*` |
| Admin schvalování, hromadné akce, dedupe/merge | ✅ | `ApplicationsTab.tsx`, `/api/admin/membership-applications/[id]/*` |
| Generování PDF / DOCX, podpis, autorizace předsedou | ✅ | `lib/membership-applications/pdf.ts`, `.../pdf/generate`, `.../chair-auth`, `.../signature` |
| Členská čísla | ✅ | `/api/member/assign-number`, migrace `member_numbers` |
| Expirace členství (cron) | ✅ | `/api/cron/membership-expiry`, migrace `membership_expiry` |
| Evidence členských příspěvků | ✅ | `/api/admin/membership/payments`, migrace `membership_payments` |
| Stav vlastní přihlášky v portálu | ✅ | `clen/prihlaska`, `/api/member/my-application(/pdf)` |
| Starší tabulka `member_applications` | 🟡 | používá se (UsersTab, GDPR export, upload), ale `CREATE TABLE` v migracích chybí, jsou tam jen zmínky |

## 4. Členský portál (`/clen`)

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Profil, avatar, adresa (RÚIAN našeptávač) | ✅ | `AvatarUploader.tsx`, `/api/upload/avatar`, `/api/address/*` |
| Digitální členská karta s QR | ✅ | `MemberCard.tsx` |
| Moje akce a vstupenky | ✅ | `MyEventsTab.tsx`, `TicketModal.tsx` |
| Odznaky (gamifikace) | ✅ | `/api/member/badges*`, `BadgesTab.tsx`, migrace `gamification_badges` |
| Adresář členů + mapa | ✅ | `MemberDirectoryMap.tsx`, migrace `profiles_member_directory_policy` |
| Přímé zprávy (DM), blokace, nahlášení | ✅ | `MemberMessagesTab.tsx`, `/api/dm/*`, `/api/cron/dm-reminders` |
| Ankety | ✅ | `MemberPollsTab.tsx`, `/api/polls/*` |
| Projekty | 🟡 | `ProjectsTab.tsx`, `/api/projects/*`; data se ukládají do `admin_logs` (`action='PROJECT'`), vlastní tabulka chybí |
| Výbor / stanovy a rozhodnutí | ✅ | `MemberBoardTab.tsx`, `MemberGovernanceTab.tsx` |
| Notifikace a e-mailové preference | ✅ | `NotificationsTab.tsx`, `/api/preferences/email` |
| Žádost o fakturu / refundaci | ✅ | `InvoiceRequestModal.tsx`, `RefundRequestModal.tsx` |
| Onboarding a pravidla | ✅ | `OnboardingCard.tsx`, `GuidelinesTab.tsx` |
| Bezpečnost účtu (passkeys, TOTP) | ✅ | `SecuritySettingsPanel.tsx` (viz modul 11) |

## 5. Fakturace, platby a finance

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Faktury: vystavení, stavy, PDF, dobropis, převod zálohy | ✅ | `BillingTab.tsx`, `/api/admin/billing/invoices/*`, migrace `billing_invoices*` |
| Napojení na Fio (webhook + stahování pohybů) | ✅ | `/api/webhooks/fio`, `/api/cron/bank-transactions`, `bank_transactions(_runs)` |
| Automatické párování plateb | ✅ | `/api/cron/bank-matching`, migrace `billing_invoice_matching` |
| Refundace + refund policy | ✅ | `RefundsTab.tsx`, `/api/refunds/request`, `/api/admin/refunds/*`, `/api/governance/refund-policy` |
| Promo pravidla / slevy na RSVP | ✅ | `PromoRulesTab.tsx`, `lib/promo`, `/api/admin/promo/*` |
| Starší faktury (`InvoicesTab`) | 🟡 | `/api/admin/invoices/*`, `/api/invoices/request` ukládají žádosti do `admin_logs` vedle nového billingu; tabulky `invoices`, `invoice_items`, `invoice_payments` mají migraci, ale kód je nepoužívá. Dvě paralelní implementace. |
| Rozpočet + OCR účtenek (Gemini) | 🟡 | `BudgetTab.tsx`, `/api/ocr`; funguje jen s API klíčem Google AI |
| Platební nastavení | ✅ | `PaymentSettingsTab.tsx`, tabulka `payment_settings` |
| Slevové kupóny (`discount_coupons`) | 🟡 | migrace existuje, kód tabulku nepoužívá |
| Online platební brána / QR platba | ⬜ | nenalezeno |

## 6. E-mail a newsletter

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| E-mailová fronta (claim/reclaim, retry, dead letter) | ✅ | `lib/email/*`, `QueueTab.tsx`, `/api/admin/queue/*`, `/api/cron/email-queue` |
| SMTP nastavení z DB (TLS CA) | ✅ | `EmailSettingsTab.tsx`, `email_settings*` |
| Šablony + přepisy, náhled, testovací odeslání | ✅ | `EmailTemplatesTab.tsx`, `/api/admin/email/*`, test `unit-email-templates.spec.ts` |
| Doručitelnost, bounce webhook | ✅ | `/api/admin/email/deliverability`, `/api/webhooks/email-bounce` |
| List-Unsubscribe / One-Click (RFC 8058) s HMAC | ✅ | `app/unsubscribe`, `/api/newsletter/unsubscribe` |
| Newsletter: odběr s double opt-in, kategorie, preference | ✅ | `/api/newsletter/*`, migrace `newsletter_doi`, `newsletter_categories` |
| Koncepty, A/B varianty, šablony, historie, metriky, tracking | ✅ | `NewsletterTab.tsx`, `/api/admin/newsletter/*`, `/api/newsletter/track` |
| Týdenní digest | ✅ | `AutomationTab.tsx`, `/api/cron/digest`, `/api/admin/digest-config` |
| Autodiscover pro poštovní klienty | ✅ | `app/autodiscover`, test `autodiscover.spec.ts` |
| Příjem pošty přes IMAP / inbox triage | 🟡 | nastavení IMAP a migrace `email_settings_imap`, `inbox_triage` existují, stahování pošty chybí |

## 7. Schránka důvěry (TrustBox)

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Anonymní podání, ověření, přístupový kód | ✅ | `schranka-duvery(/overit,/ticket)`, `/api/trustbox/*` |
| Přílohy (privátní bucket, signed URL) | ✅ | `/api/trustbox/attachments/*`, migrace `trust_box_storage_bucket` |
| Admin: vlákna, odpovědi, odkrytí identity, PDF export | ✅ | `TrustBoxTab.tsx`, `/api/admin/trustbox/threads/[id]/*` |
| Správci schránky, audit log, nastavení | ✅ | `/api/admin/trustbox/admins`, `audit`, `settings`, `requireTrustBoxAdmin` |
| Retence (automatické mazání) | ✅ | `/api/cron/trustbox-retention` |

## 8. Komunita a obsah

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Novinky (admin + veřejně) | ✅ | `novinky(/[id])`, `NewsTab.tsx` |
| Blog s návrhy od uživatelů a moderací | ✅ | `blog`, `/api/blog/submit`, `BlogTab.tsx`, `ModerationTab.tsx`, migrace `content_moderation_status` |
| Komentáře a reakce u příspěvků | ✅ | `/api/posts/[id]/comments`, `reactions`, `/api/admin/posts/comments` |
| Galerie (alba, fotky) | ✅ | `galerie`, `GalleryTab.tsx`, `gallery_albums/photos`; veřejná stránka má navíc fallback na `galleries` bez migrace |
| Archiv | ✅ | `archiv`, `ArchiveTab.tsx` (`activity_archive`); fallback `archive_entries` bez migrace |
| Burza učebnic | ✅ | `burza`, `/api/burza/submit`, `BooksTab.tsx` (`book_exchange`) |
| Recenze předmětů | ✅ | `predmety`, `ReviewsTab.tsx` (`subject_reviews`) |
| Kvízy | ✅ | `kvizy`, `QuizzesTab.tsx` |
| Zpětná vazba / hlášení obsahu | ✅ | `FeedbackTab.tsx`, `/api/feedback/submit`, `/api/reports/create` |
| Knihovna obsahu / média | ✅ | `ContentLibraryTab.tsx`, `/api/admin/upload` |
| AI asistent pro texty | 🟡 | `lib/ai/pilot.ts` jen skládá šablony a heuristiky, LLM nevolá |

## 9. Studentské nástroje

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| SOS kontakty + export | ✅ | `sos`, `SosTab.tsx`, `/api/sos(/export)` |
| Mapa areálu | ✅ | `mapa`, `MapTab.tsx` (`campus_map_*`) |
| Průvodce prváka | 🟡 | `pruvodce`, `GuideTab.tsx`; tabulka `freshman_guide` nemá migraci |
| Ztráty a nálezy (claim + PIN) | ✅ | `ztraty-a-nalezy(/[id])`, `/api/lost-found/*`, `LostFoundTab.tsx` |
| Otevírací doba | ✅ | `oteviraci-doba`, `OpeningHoursTab.tsx` |
| Harmonogram akademického roku | ✅ | `harmonogram`, `ScheduleTab.tsx` (`academic_schedule`) |
| ISIC slevy, partneři (sport/firmy) | ✅ | `slevy`, `partaci`, `partnerstvi`, `DiscountsTab.tsx`, `PartnersTab.tsx` |
| Kariéra / nabídky práce | 🟡 | `kariera`, `JobsTab.tsx`; tabulka `jobs` nemá migraci |
| První pomoc, bezpečnost | ✅ | statické stránky `prvni-pomoc`, `bezpecnost` |
| QR designer | ✅ | `QRTab.tsx`, `QrDesigner` |
| Souborové aplikace (Linka – kontakty) | ✅ | `/apps/*`, `lib/apps-linka/storage.ts`, `LinkaTab.tsx` |

## 10. Správa spolku (governance)

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Výbor / tým (CRUD, import) | ✅ | `vybor`, `BoardTab.tsx`, `/api/admin/team/*`, `/api/admin/board/set` |
| Rozhodnutí a předpisy s verzemi a publikací | ✅ | `GovernanceTab.tsx`, `/api/admin/governance/*`, `/api/governance/*` |
| Schůze (zápisy) | ✅ | `MeetingsTab.tsx` (`meetings`) |
| Dokumenty (přístupy, sdílení přes token) | ✅ | `DocumentsTab.tsx`, `/api/documents/*`, migrace `documents_access_and_share` |
| Výroční zprávy | ✅ | `vyrocni-zpravy` (čte `documents`) |
| Majetek / inventář | ✅ | `AssetsTab.tsx` (`assets`) |
| Elektronické hlasování výboru / per rollam | ⬜ | ankety existují, formální hlasování s kvórem ne |

## 11. Uživatelé, autentizace a bezpečnost

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Přihlášení, aliasy loginu, zapomenuté heslo | ✅ | `login`, `forgot`, `reset-password`, `/api/auth/*`, migrace `user_login_aliases` |
| Passkeys (WebAuthn) | ✅ | `/api/auth/passkeys/*` (`@simplewebauthn/server`) |
| TOTP / MFA | ✅ | `SecuritySettingsPanel.tsx`, `/api/auth/security/mfa-event` |
| RBAC: role, přiřazení, oprávnění view/edit | ✅ | `lib/rbac/registry.ts`, `RolesTab.tsx`, `/api/admin/roles/*` |
| Správa uživatelů (export, hromadné mazání, odhlášení relací, reset) | ✅ | `UsersTab.tsx`, `/api/admin/users/*` |
| Impersonace | ✅ | `/api/admin/impersonation`, `lib/impersonation-client.ts` |
| Bany IP/JWT | ✅ | `proxy.ts`, `/api/admin/security-bans`, test `security-bans.spec.ts` |
| Read-Only režim (plánovaný i nouzový) | ✅ | `/api/security/read-only(/emergency)`, `/api/admin/security/read-only` |
| Bezpečnostní log + notifikace e-mailem | ✅ | `/api/auth/security-log`, `lib/security/security-events.ts` |
| GDPR: export (JSON/PDF), smazání, anonymizace | ✅ | `/api/gdpr/*`, `/api/admin/users/[id]/anonymize` |
| Rate limiting (sdílený přes DB) | ✅ | `lib/rate-limit.ts` → RPC `rate_limit_check` (`rate_limit_counters`) |
| Bootstrap superadmina | ✅ | `/api/bootstrap/superadmin` |

## 12. Provoz, observabilita a admin infrastruktura

| Funkce | Stav | Kde / poznámka |
|---|---|---|
| Health check (ok / degraded / 503) | ✅ | `/api/health` |
| Sentry | ✅ | `instrumentation*.ts`, `sentry.*.config.ts` (vypnuto bez DSN) |
| Klientské chyby a Web Vitals | ✅ | `ErrorReporter.tsx`, `WebVitalsReporter.tsx`, `/api/log/error`, `ErrorLogsTab.tsx` |
| Admin audit log, logy, purge se zálohou | ✅ | `lib/admin-audit.ts`, `LogsTab.tsx`, `/api/admin/logs(/purge)` |
| Analytika (self-hosted) | 🟡 | `SelfHostedAnalytics.tsx`, `AnalyticsTab.tsx`; data jsou v `admin_logs`, vlastní tabulka ani agregace chybí |
| Webhooky (odchozí) | ✅ | `WebhooksTab.tsx`, `/api/admin/webhooks/*`, `lib/webhook.ts` |
| Cron endpointy (`CRON_SECRET`) | ✅ | `/api/cron/*` (12 endpointů), `lib/cron-auth.ts` (secret z env, jinak z `cron_config` přes RPC) |
| DB health, schema cache reload | ✅ | `DbHealthTab.tsx`, `/api/admin/db/health`, `/api/admin/schema-cache/*` |
| Feature flags | ✅ | `/api/admin/config/features`, migrace `feature_flags` |
| God mode (vyčištění cache) | ✅ | `GodModeTab.tsx`, `/api/admin/god/clear-cache` |
| Command palette v adminu | ✅ | `AdminCommandPalette.tsx` |
| Migrace + drift a RLS kontroly | ✅ | `Ostatní/scripts/db/*`, `npm run db:*` |
| Automatický changelog | ✅ | `lib/changelog`, `/api/changelog`, `data/changelog.json` |
| E2E testy | 🟡 | 10 specifikací (smoke, auth, i18n, bany, …); akce, RSVP, billing ani TrustBox testy nemají |
| Moderační log (`moderation_logs`) | 🟡 | migrace existuje, kód tabulku nepoužívá |

---

## Souhrnné nálezy

**Tabulky používané v kódu bez `CREATE TABLE` v migracích.** Na čisté DB chybí a stránky skončí chybou nebo prázdné:
`jobs`, `freshman_guide`, `member_applications`. Bez migrace jsou i `galleries` a `archive_entries`, ty se ale používají jen jako fallback.

**Tabulky z migrací, které kód nepoužívá.** Jsou to mrtvé nebo nedokončené funkce:
`invoices`, `invoice_items`, `invoice_payments`, `discount_coupons`, `moderation_logs`. Číselné řady faktur, `rate_limit_counters` a `cron_config` se používají nepřímo přes SQL funkce (RPC).

**Provizoria.** Projekty, analytika a žádosti o starší faktury ukládají data do `admin_logs`. Fakturace má dvě paralelní implementace (`InvoicesTab` a `BillingTab`).

**Chybí úplně.** Online platby (karta nebo QR platba), web push notifikace, formální hlasování výboru, příjem pošty přes IMAP a skutečné LLM v „AI asistentovi“.
