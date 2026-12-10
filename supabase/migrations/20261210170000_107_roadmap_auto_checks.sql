-- =====================================================================
-- Roadmapa: automatická kontrola implementace
--   roadmap_items.auto_sync   – zapnutá automatická kontrola (scripts/sync-roadmap.mjs)
--   roadmap_items.auto_checks – { "files": ["app/..."], "tables": ["..."] }
--   + nové kategorie a položky z wishlistu, auto_checks u stávajících položek
-- Idempotentní (seed_key / slug; auto_checks stávajících položek se doplní jen když jsou prázdné).
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

ALTER TABLE public.roadmap_items ADD COLUMN IF NOT EXISTS auto_sync boolean NOT NULL DEFAULT true;
ALTER TABLE public.roadmap_items ADD COLUMN IF NOT EXISTS auto_checks jsonb NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO public.roadmap_categories (slug, title_cs, title_en, description_cs, description_en, changelog_area, sort_order) VALUES
  ('bezpecnost-gdpr', 'Bezpečnost, GDPR a Schránka důvěry', 'Security, GDPR & Trust Box',
   'Ochrana účtů, osobních údajů a důvěrných podnětů.', 'Protecting accounts, personal data and confidential reports.', 'security', 100),
  ('studentsky-servis', 'Studentský servis FAPPZ', 'FAPPZ student services',
   'Praktické informace pro každý den na kampusu.', 'Practical information for everyday campus life.', 'web', 110),
  ('velke-akce', 'Velké akce (Ples, Agroshow)', 'Big events (Ball, Agroshow)',
   'Nástroje pro největší akce spolku.', 'Tools for the association''s biggest events.', 'events', 120),
  ('pr-media-pristupnost', 'PR, média a přístupnost', 'PR, media & accessibility',
   'Sociální sítě, redakce a web pro každého.', 'Social media, editorial work and a web for everyone.', 'web', 130)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.roadmap_items (seed_key, category_id, title_cs, description_cs, title_en, description_en, status, progress, sort_order, auto_checks)
SELECT s.seed_key, c.id, s.title_cs, s.description_cs, s.title_en, s.description_en, 'planned', 0, 10 * (row_number() OVER ())::int, s.auto_checks::jsonb
FROM (VALUES
  ('merch-pos', 'eshop-ekonomika', 'Mobilní pokladna pro stánky', 'Prodej na akcích z telefonu, platba hotově i QR kódem, bez papírování.',
     'Mobile point of sale', 'Sell at event stalls from a phone, pay by cash or QR code, no paperwork.', 60,
     '{"files":["app/[lang]/admin/pos/page.tsx","app/api/admin/pos/route.ts"],"tables":["pos_sales"]}'),
  ('gift-vouchers', 'eshop-ekonomika', 'Dárkové poukazy', 'Poukaz na merch nebo vstupenku, který lze darovat a uplatnit kódem.',
     'Gift vouchers', 'A merch or ticket voucher that can be given as a gift and redeemed by code.', 45,
     '{"files":["lib/promo/vouchers.ts"],"tables":["gift_vouchers"]}'),

  ('rewards-catalog', 'komunita-gamifikace', 'Pupen body a katalog odměn', 'Nasbírané body lze vyměnit za merch, vstupenky nebo výhody od partnerů.',
     'Pupen points & rewards catalog', 'Redeem collected points for merch, tickets or partner perks.', 50,
     '{"files":["lib/gamification/points.ts","app/[lang]/clen/odmeny/page.tsx"],"tables":["point_ledger","rewards_catalog"]}'),
  ('kudos', 'komunita-gamifikace', 'Kudos – poděkování mezi členy', 'Člen může veřejně poděkovat jinému členovi za pomoc.',
     'Kudos between members', 'Members can publicly thank each other for help.', 55,
     '{"files":["app/api/member/kudos/route.ts"],"tables":["kudos"]}'),
  ('cv-confirmation', 'komunita-gamifikace', 'Potvrzení o praxi do CV', 'PDF potvrzení o odpracovaných hodinách a rolích v projektech spolku.',
     'Experience certificate for your CV', 'A PDF confirming hours worked and roles in association projects.', 60,
     '{"files":["lib/pdf/experience-certificate.ts","app/api/member/experience-certificate/route.ts"],"tables":[]}'),
  ('skill-matrix', 'komunita-gamifikace', 'Skill Matrix – přehled dovedností', 'Kdo z členů co umí, aby šlo rychle obsadit tým.',
     'Skill matrix', 'Who among the members can do what, to staff teams quickly.', 50,
     '{"files":["app/[lang]/admin/dashboard/components/SkillMatrixTab.tsx"],"tables":["member_skills"]}'),
  ('pupen-wiki', 'komunita-gamifikace', 'Pupen Wiki – interní znalostní báze', 'Návody, postupy a zápisy pro členy na jednom místě.',
     'Pupen Wiki – internal knowledge base', 'How-tos, procedures and notes for members in one place.', 70,
     '{"files":["app/[lang]/clen/wiki/page.tsx"],"tables":["wiki_pages"]}'),

  ('trustbox-student-sla', 'bezpecnost-gdpr', 'Studentský e-mail a 48h lhůta ve Schránce důvěry', 'Ověření e-mailu `*.czu.cz` a hlídání odpovědi do 48 hodin.',
     'Student email check & 48h SLA in the Trust Box', 'Verification of `*.czu.cz` emails and tracking of a reply within 48 hours.', 40,
     '{"files":["lib/trustbox/sla.ts","app/api/cron/trustbox-sla/route.ts"],"tables":["trust_box_verifications","trust_box_threads"]}'),
  ('hibp-passwords', 'bezpecnost-gdpr', 'Kontrola uniklých hesel', 'Při registraci a změně hesla se ověří, že není v databázi uniklých hesel (HIBP).',
     'Compromised password check', 'On sign-up and password change we verify the password is not in a breach database (HIBP).', 40,
     '{"files":["lib/security/pwned-passwords.ts"],"tables":[]}'),
  ('consent-log-gdpr', 'bezpecnost-gdpr', 'Záznam souhlasů a 30denní GDPR hlídač', 'Evidence udělených souhlasů a upozornění na blížící se lhůty pro vyřízení žádostí.',
     'Consent log & 30-day GDPR watchdog', 'A record of given consents and alerts for approaching deadlines on data requests.', 50,
     '{"files":["lib/security/consent-log.ts","app/api/cron/gdpr-deadlines/route.ts"],"tables":["consent_log","gdpr_requests"]}'),

  ('mhd-departures', 'studentsky-servis', 'Živé odjezdy MHD (107 a 147)', 'Nejbližší odjezdy autobusů od kampusu přímo na webu.',
     'Live public transport departures', 'Next bus departures from campus right on the site.', 60,
     '{"files":["app/api/transit/departures/route.ts","app/[lang]/doprava/page.tsx"],"tables":[]}'),
  ('canteen-menu', 'studentsky-servis', 'Denní menu menzy a bufetů ČZU', 'Co se dnes vaří, přehledně a bez hledání na více webech.',
     'Daily canteen & buffet menu', 'Today''s menu at a glance without checking several sites.', 60,
     '{"files":["app/api/menu/route.ts","app/[lang]/menza/page.tsx"],"tables":["canteen_menu_cache"]}'),
  ('map-layers', 'studentsky-servis', 'Vrstvy na mapě kampusu', 'AED, klidové zóny, mikrovlnky, pítka a výdejní boxy přepínatelné na mapě.',
     'Campus map layers', 'AED, quiet zones, microwaves, water fountains and parcel lockers as map layers.', 60,
     '{"files":["app/[lang]/mapa/page.tsx","app/[lang]/admin/dashboard/components/MapTab.tsx"],"tables":["campus_map_categories","campus_map_points"]}'),
  ('apps-hub', 'studentsky-servis', 'Apps Hub a vylepšená Pupen Linka', 'Rozcestník studentských aplikací a pohodlnější Pupen Linka.',
     'Apps Hub & improved Pupen Linka', 'A hub of student apps and a more convenient Pupen Linka.', 40,
     '{"files":["app/[lang]/apps/page.tsx","lib/apps-linka/storage.ts"],"tables":[]}'),
  ('peer-tutoring', 'studentsky-servis', 'Doučování mezi studenty', 'Nabídka a poptávka doučování předmětů, propojená s přehledem předmětů.',
     'Peer tutoring', 'Offer and request tutoring for subjects, linked to the subject overview.', 40,
     '{"files":["app/[lang]/doucovani/page.tsx"],"tables":["tutoring_offers"]}'),
  ('highschool-section', 'studentsky-servis', 'Sekce pro středoškoláky a uchazeče', 'Informace o studiu na FAPPZ, dny otevřených dveří a rady od studentů.',
     'Section for prospective students', 'Information on studying at FAPPZ, open days and advice from students.', 40,
     '{"files":["app/[lang]/uchazeci/page.tsx"],"tables":[]}'),

  ('ball-seating', 'velke-akce', 'Zasedací pořádek na ples', 'Výběr míst u stolů při koupi vstupenky a plánek pro organizátory.',
     'Ball seating plan', 'Choose a table seat when buying a ticket, plus a floor plan for organisers.', 50,
     '{"files":["lib/events/seating.ts"],"tables":["event_seats"]}'),
  ('digital-raffle', 'velke-akce', 'Digitální tombola a šatní lístek', 'Losování a odkládání věcí bez papírových lístků.',
     'Digital raffle & cloakroom ticket', 'Raffle draws and cloakroom without paper tickets.', 50,
     '{"files":["lib/events/raffle.ts"],"tables":["event_raffle_tickets","event_cloakroom_tickets"]}'),
  ('live-schedule', 'velke-akce', 'Živý harmonogram a fotostěna', 'Aktuální program akce a fotky od návštěvníků na obrazovce.',
     'Live schedule & photo wall', 'The current event programme and visitor photos on a big screen.', 40,
     '{"files":["app/[lang]/harmonogram/page.tsx","app/[lang]/akce/[id]/live/page.tsx"],"tables":["event_photos"]}'),
  ('audience-questions', 'velke-akce', 'Dotazy z publika (Slido)', 'Návštěvníci posílají otázky a hlasují pro ty nejzajímavější.',
     'Audience questions', 'Attendees send questions and upvote the best ones.', 40,
     '{"files":["app/api/events/questions/route.ts"],"tables":["event_questions"]}'),

  ('link-in-bio', 'pr-media-pristupnost', 'Stránka /ig (Link in Bio)', 'Jedna stránka s odkazy na aktuální akce a novinky pro Instagram.',
     'Link in Bio page /ig', 'A single page with links to current events and news for Instagram.', 70,
     '{"files":["app/[lang]/ig/page.tsx"],"tables":[]}'),
  ('editorial-calendar', 'pr-media-pristupnost', 'Redakční kalendář', 'Plán příspěvků na sítě a web s přiřazením autora.',
     'Editorial calendar', 'A plan of social and web posts with an assigned author.', 50,
     '{"files":["app/[lang]/admin/dashboard/components/EditorialCalendarTab.tsx"],"tables":["editorial_items"]}'),
  ('accessibility-panel', 'pr-media-pristupnost', 'Přístupnostní panel', 'Písmo OpenDyslexic, velikost textu a předčítání (TTS).',
     'Accessibility panel', 'OpenDyslexic font, text size and text-to-speech.', 50,
     '{"files":["app/[lang]/components/AccessibilityPanel.tsx","public/fonts/OpenDyslexic-Regular.woff2"],"tables":[]}'),
  ('not-found-game', 'pr-media-pristupnost', 'Interaktivní 404 mini-hra', 'Chybová stránka, na které si můžete zahrát.',
     'Interactive 404 mini-game', 'An error page you can actually play on.', 70,
     '{"files":["app/[lang]/not-found.tsx","app/[lang]/components/NotFoundGame.tsx"],"tables":[]}')
) AS s(seed_key, cat_slug, title_cs, description_cs, title_en, description_en, ord, auto_checks)
JOIN public.roadmap_categories c ON c.slug = s.cat_slug
ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING;

-- ---------------------------------------------------------------------
-- auto_checks stávajících položek (jen když ještě nejsou vyplněné)
-- ---------------------------------------------------------------------
UPDATE public.roadmap_items r SET auto_checks = v.chk::jsonb
FROM (VALUES
  ('merch-eshop', '{"files":["app/[lang]/merch/page.tsx"],"tables":["merch_items","merch_orders"]}'),
  ('card-payments', '{"files":["app/api/payments/card/route.ts"],"tables":[]}'),
  ('event-budget', '{"files":["lib/events/expenses.ts","app/[lang]/admin/dashboard/components/EventEconomicsPanel.tsx"],"tables":["event_expenses"]}'),
  ('discount-coupons', '{"files":["lib/promo/rules.ts","app/[lang]/admin/dashboard/components/PromoRulesTab.tsx"],"tables":["promo_coupons"]}'),
  ('unified-invoicing', '{"files":["lib/billing/unified.ts","app/[lang]/admin/dashboard/components/BillingTab.tsx"],"tables":["billing_invoices"]}'),
  ('points-leaderboard', '{"files":["lib/gamification/leaderboard.ts"],"tables":["point_ledger"]}'),
  ('volunteer-badges', '{"files":["app/[lang]/admin/dashboard/components/BadgesTab.tsx"],"tables":["gamification_badges","user_badges"]}'),
  ('semester-challenges', '{"files":["lib/gamification/challenges.ts"],"tables":["semester_challenges"]}'),
  ('freshman-mentoring', '{"files":["app/[lang]/clen/patron/page.tsx"],"tables":["freshman_mentors"]}'),
  ('projects-module', '{"files":["lib/projects/index.ts","app/[lang]/admin/dashboard/components/ProjectsTab.tsx"],"tables":["projects","project_members"]}'),
  ('shifts-exchange', '{"files":["lib/shifts/index.ts","app/[lang]/admin/dashboard/components/ShiftsTab.tsx"],"tables":["event_shifts","event_shift_swaps"]}'),
  ('staff-checkin', '{"files":["lib/shifts/staff.ts","app/[lang]/admin/dashboard/components/CheckInScanner.tsx"],"tables":["event_staff","rsvp_checkins"]}'),
  ('shift-reminders', '{"files":["app/api/cron/shift-reminders/route.ts"],"tables":[]}'),
  ('attendance-stats', '{"files":["lib/events/attendance-stats.ts"],"tables":[]}'),
  ('web-push', '{"files":["public/sw.js","lib/push/send.ts"],"tables":["push_subscriptions"]}'),
  ('offline-tickets', '{"files":["public/sw.js","public/manifest.json","app/[lang]/offline/page.tsx"],"tables":[]}'),
  ('wallet-passes', '{"files":["lib/tickets/wallet/apple.ts","lib/tickets/wallet/google.ts","app/[lang]/admin/dashboard/components/WalletStatusPanel.tsx"],"tables":[]}'),
  ('shared-inbox', '{"files":["app/[lang]/admin/dashboard/components/SharedInboxTab.tsx"],"tables":["inbox_messages"]}'),
  ('newsletter-ab', '{"files":["lib/newsletter/ab-test.ts"],"tables":[]}'),
  ('freshman-guide', '{"files":["app/[lang]/pruvodce/page.tsx","app/[lang]/admin/dashboard/components/GuideTab.tsx"],"tables":["freshman_guide"]}'),
  ('career-portal', '{"files":["app/[lang]/kariera/page.tsx","app/[lang]/admin/dashboard/components/JobsTab.tsx"],"tables":["jobs"]}'),
  ('annual-report', '{"files":["lib/reports/annual-report.ts"],"tables":[]}'),
  ('e-signatures', '{"files":["lib/documents/signatures.ts"],"tables":["document_signatures"]}'),
  ('ai-assistant', '{"files":["lib/ai/pilot.ts","app/api/ai/draft/route.ts"],"tables":[]}'),
  ('receipt-ocr', '{"files":["app/api/ocr/route.ts"],"tables":["budget_receipts"]}'),
  ('e2e-tests', '{"files":["Ostatní/tests/smoke.spec.ts","Ostatní/tests/tickets.spec.ts","Ostatní/tests/trustbox.spec.ts"],"tables":[]}'),
  ('status-history', '{"files":["app/[lang]/status/page.tsx"],"tables":["uptime_checks"]}')
) AS v(seed_key, chk)
WHERE r.seed_key = v.seed_key AND r.auto_checks = '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
COMMIT;
