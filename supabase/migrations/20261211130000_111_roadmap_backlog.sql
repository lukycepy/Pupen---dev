-- =====================================================================
-- Roadmapa: skrytý zásobník plánovaných funkcí (is_public = false)
--   + 2 nové kategorie, ~44 dalších položek (status planned, skryté, auto_checks)
--   + veřejná roadmapa se zmenší na ~25 aktivních položek, zbytek planned -> zásobník
-- Odkrývání zásobníku řeší scripts/sync-roadmap.mjs (ROADMAP_PUBLIC_LIMIT).
-- Idempotentní (seed_key / slug; přesun do zásobníku proběhne jen při prvním vložení).
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

INSERT INTO public.roadmap_categories (slug, title_cs, title_en, description_cs, description_en, changelog_area, sort_order) VALUES
  ('interni-provoz-archiv', 'Interní provoz a archiv', 'Internal operations & archive',
   'Zázemí spolku: archiv, předávání agend a každodenní provoz.', 'Association back-office: archive, handovers and day-to-day operations.', 'admin', 140),
  ('pokrocile-integrace', 'Pokročilé integrace', 'Advanced integrations',
   'Propojení Pupenu s dalšími službami a nástroji.', 'Connecting Pupen with other services and tools.', 'system', 150)
ON CONFLICT (slug) DO NOTHING;

DO $$
DECLARE
  v_first boolean := NOT EXISTS (SELECT 1 FROM public.roadmap_items WHERE seed_key = 'bl-ball-afterparty');
  v_pub_active int;
BEGIN
  INSERT INTO public.roadmap_items (seed_key, category_id, title_cs, description_cs, title_en, description_en, status, progress, sort_order, is_public, auto_checks)
  SELECT s.seed_key, c.id, s.title_cs, s.description_cs, s.title_en, s.description_en, 'planned', 0,
         1000 + 10 * (row_number() OVER ())::int, false, s.auto_checks::jsonb
  FROM (VALUES
    -- Velké akce / Ples
    ('bl-ball-afterparty','velke-akce','Prodej vstupenek na afterparty','Samostatný typ vstupenky na navazující party s vlastní kapacitou.','Afterparty ticket sales','A separate ticket type for the afterparty with its own capacity.','{"files":["lib/tickets/afterparty.ts"],"tables":[]}'),
    ('bl-ball-sponsors','velke-akce','Správa sponzorů akce','Přehled partnerů, jejich plnění, loga a faktur na jednom místě.','Event sponsor management','Partners, their deliverables, logos and invoices in one place.','{"files":["app/[lang]/admin/dashboard/components/SponsorsTab.tsx"],"tables":["event_sponsors"]}'),
    ('bl-ball-guestlist','velke-akce','Seznam hostů a VIP','Jmenný seznam hostů s rychlým odbavením na vstupu.','Guest list & VIP','A named guest list with fast check-in at the door.','{"files":["lib/events/guestlist.ts"],"tables":["event_guestlist"]}'),
    ('bl-ball-volunteer-plan','velke-akce','Plán služeb na ples','Hodinový plán rozdělení členů týmu na stanoviště.','Ball staffing plan','An hourly plan assigning team members to stations.','{"files":["lib/shifts/staffing-plan.ts"],"tables":[]}'),
    ('bl-ball-feedback','velke-akce','Zpětná vazba po akci','Krátký dotazník návštěvníkům po skončení akce a souhrn výsledků.','Post-event feedback','A short visitor survey after the event with a results summary.','{"files":["app/api/events/feedback/route.ts"],"tables":["event_feedback"]}'),
    ('bl-ball-tables','velke-akce','Rezervace stolů pro skupiny','Skupina si rezervuje celý stůl a spolusedící se připojí odkazem.','Group table booking','A group books a whole table and others join via a link.','{"files":["lib/events/table-booking.ts"],"tables":["event_table_bookings"]}'),
    -- PR a média
    ('bl-pr-press-kit','pr-media-pristupnost','Press kit ke stažení','Loga, fotky a základní informace o spolku pro média a partnery.','Downloadable press kit','Logos, photos and basic facts about the association for media and partners.','{"files":["app/[lang]/pro-media/page.tsx"],"tables":[]}'),
    ('bl-pr-gallery','pr-media-pristupnost','Veřejná fotogalerie akcí','Alba z akcí s moderací a odmítnutím zveřejnění na žádost.','Public event photo gallery','Event albums with moderation and takedown on request.','{"files":["app/[lang]/galerie/page.tsx"],"tables":["gallery_albums"]}'),
    ('bl-pr-social-scheduler','pr-media-pristupnost','Plánovač příspěvků na sítě','Příprava a časování příspěvků přímo z adminu.','Social post scheduler','Prepare and schedule posts straight from the admin.','{"files":["lib/social/scheduler.ts"],"tables":["social_posts"]}'),
    ('bl-pr-og-images','pr-media-pristupnost','Automatické náhledy pro sdílení','Každá akce a novinka dostane vlastní obrázek pro sociální sítě.','Automatic share previews','Every event and news post gets its own social share image.','{"files":["app/[lang]/akce/[id]/opengraph-image.tsx"],"tables":[]}'),
    ('bl-pr-newsletter-archive','pr-media-pristupnost','Veřejný archiv newsletterů','Starší čísla newsletteru ke čtení na webu.','Public newsletter archive','Past newsletter issues readable on the website.','{"files":["app/[lang]/newsletter/archiv/page.tsx"],"tables":[]}'),
    ('bl-pr-media-mentions','pr-media-pristupnost','Přehled zmínek v médiích','Sbírka článků a zmínek o spolku s odkazy.','Media mentions','A collection of articles and mentions of the association with links.','{"files":["app/[lang]/o-nas/media/page.tsx"],"tables":["media_mentions"]}'),
    -- Přístupnost a UX
    ('bl-ux-contrast','pr-media-pristupnost','Režim vysokého kontrastu','Přepínač s výrazným kontrastem pro slabozraké.','High-contrast mode','A switch with strong contrast for low-vision users.','{"files":["app/[lang]/components/ContrastToggle.tsx"],"tables":[]}'),
    ('bl-ux-reduced-motion','pr-media-pristupnost','Omezení animací','Respektování nastavení systému a vlastní vypínač animací.','Reduced motion','Respect the system setting plus a manual animation switch.','{"files":["lib/ui/reduced-motion.ts"],"tables":[]}'),
    ('bl-ux-keyboard-nav','pr-media-pristupnost','Ovládání klávesnicí a skip odkazy','Celý web a admin použitelný bez myši.','Keyboard navigation & skip links','The whole site and admin usable without a mouse.','{"files":["app/[lang]/components/SkipLink.tsx"],"tables":[]}'),
    ('bl-ux-global-search','pr-media-pristupnost','Globální vyhledávání','Jedno vyhledávací pole pro akce, stránky, wiki a dokumenty.','Global search','One search box for events, pages, wiki and documents.','{"files":["app/api/search/route.ts","app/[lang]/hledat/page.tsx"],"tables":[]}'),
    ('bl-ux-onboarding','pr-media-pristupnost','Uvítací průvodce pro nové členy','Krátký interaktivní návod po prvním přihlášení.','New member onboarding tour','A short interactive tour after the first login.','{"files":["app/[lang]/clen/components/OnboardingTour.tsx"],"tables":[]}'),
    ('bl-ux-dark-mode','pr-media-pristupnost','Tmavý režim webu','Celý veřejný web v tmavém vzhledu podle systému.','Dark mode for the website','The whole public site in a dark theme following the system.','{"files":["app/[lang]/components/ThemeToggle.tsx"],"tables":[]}'),
    -- Interní provoz a archiv
    ('bl-ops-archive','interni-provoz-archiv','Archiv akcí a dokumentů','Uzavřené akce s dokumenty, fotkami a vyúčtováním na jednom místě.','Event & document archive','Closed events with documents, photos and accounting in one place.','{"files":["app/[lang]/admin/dashboard/components/ArchiveTab.tsx"],"tables":["archive_items"]}'),
    ('bl-ops-handover','interni-provoz-archiv','Předávací protokol funkcí','Checklist pro předání agendy novému členovi výboru.','Role handover checklist','A checklist for handing over duties to a new board member.','{"files":["lib/ops/handover.ts"],"tables":["role_handovers"]}'),
    ('bl-ops-meeting-minutes','interni-provoz-archiv','Zápisy ze schůzí a úkoly','Zápis s úkoly, které se rovnou přiřadí členům.','Meeting minutes & tasks','Minutes with action items assigned straight to members.','{"files":["app/[lang]/admin/dashboard/components/MinutesTab.tsx"],"tables":["meeting_minutes","meeting_tasks"]}'),
    ('bl-ops-inventory','interni-provoz-archiv','Evidence majetku a půjčovna','Co spolek vlastní, kde to je a kdo si to půjčil.','Inventory & equipment loans','What the association owns, where it is and who borrowed it.','{"files":["app/[lang]/admin/dashboard/components/InventoryTab.tsx"],"tables":["inventory_items","inventory_loans"]}'),
    ('bl-ops-room-booking','interni-provoz-archiv','Rezervace místností a techniky','Kalendář obsazení klubovny a vybavení.','Room & gear booking','An availability calendar for the clubroom and equipment.','{"files":["lib/ops/bookings.ts"],"tables":["resource_bookings"]}'),
    ('bl-ops-contracts','interni-provoz-archiv','Evidence smluv a termínů','Smlouvy s partnery a upozornění na blížící se konec platnosti.','Contract register','Partner contracts with alerts before they expire.','{"files":["lib/ops/contracts.ts"],"tables":["contracts"]}'),
    ('bl-ops-backups','interni-provoz-archiv','Kontrola záloh v adminu','Přehled posledních záloh databáze a souborů s upozorněním při výpadku.','Backup health check','An overview of recent database and file backups with outage alerts.','{"files":["app/api/cron/backup-check/route.ts"],"tables":["backup_runs"]}'),
    ('bl-ops-audit-export','interni-provoz-archiv','Export auditního logu','Stažení akcí administrátorů do CSV pro kontrolu.','Audit log export','Download admin actions as CSV for review.','{"files":["app/api/admin/audit/export/route.ts"],"tables":[]}'),
    -- Pokročilé integrace
    ('bl-int-calendar-feed','pokrocile-integrace','Kalendář akcí (iCal feed)','Odběr akcí v Google, Apple nebo Outlook kalendáři.','Events calendar feed (iCal)','Subscribe to events in Google, Apple or Outlook calendar.','{"files":["app/api/calendar/ics/route.ts"],"tables":[]}'),
    ('bl-int-discord','pokrocile-integrace','Propojení s Discordem','Role na Discordu podle členství a oznámení o nových akcích.','Discord integration','Discord roles based on membership and new event announcements.','{"files":["lib/integrations/discord.ts"],"tables":["discord_links"]}'),
    ('bl-int-google-calendar','pokrocile-integrace','Synchronizace se sdíleným kalendářem','Obousměrná synchronizace interního kalendáře spolku.','Shared calendar sync','Two-way sync of the association''s internal calendar.','{"files":["lib/integrations/google-calendar.ts"],"tables":[]}'),
    ('bl-int-bank-matching','pokrocile-integrace','Párování plateb z banky','Automatické přiřazení příchozích plateb k členským příspěvkům a vstupenkám.','Bank payment matching','Automatically match incoming payments to dues and tickets.','{"files":["lib/billing/bank-matching.ts","app/api/cron/bank-sync/route.ts"],"tables":["bank_transactions"]}'),
    ('bl-int-accounting-export','pokrocile-integrace','Export do účetnictví','Podklady pro účetní ve formátu, který zvládne importovat.','Accounting export','Bookkeeping data in a format the accountant can import.','{"files":["lib/billing/accounting-export.ts"],"tables":[]}'),
    ('bl-int-webhooks','pokrocile-integrace','Odchozí webhooky','Události z Pupenu (nová registrace, platba) posílané do dalších systémů.','Outgoing webhooks','Pupen events (new sign-up, payment) sent to other systems.','{"files":["lib/integrations/webhooks.ts"],"tables":["webhook_endpoints"]}'),
    ('bl-int-public-api','pokrocile-integrace','Veřejné API s programem akcí','Čtecí API pro partnery a fakultní web.','Public events API','A read-only API for partners and the faculty website.','{"files":["app/api/public/events/route.ts"],"tables":[]}'),
    ('bl-int-sso','pokrocile-integrace','Přihlášení univerzitním účtem','Single sign-on přes školní identitu.','University account sign-in','Single sign-on through the university identity.','{"files":["lib/auth/university-sso.ts"],"tables":[]}'),
    -- Studentský život
    ('bl-stu-lost-found','studentsky-servis','Ztráty a nálezy','Nahlášení nalezených věcí na kampusu a jejich vyzvednutí.','Lost & found','Report found items on campus and arrange pickup.','{"files":["app/[lang]/ztraty-nalezy/page.tsx"],"tables":["lost_found_items"]}'),
    ('bl-stu-rideshare','studentsky-servis','Spolujízda na kampus','Nabídky a poptávky spolujízdy mezi studenty.','Campus ridesharing','Ride offers and requests between students.','{"files":["app/[lang]/spolujizda/page.tsx"],"tables":["rideshare_offers"]}'),
    ('bl-stu-notes-swap','studentsky-servis','Burza skript a poznámek','Výměna a prodej učebnic a studijních materiálů.','Notes & textbook swap','Exchange and sell textbooks and study materials.','{"files":["app/[lang]/burza/page.tsx"],"tables":["textbook_listings"]}'),
    ('bl-stu-dorm-guide','studentsky-servis','Průvodce kolejemi a bydlením','Tipy na koleje, podnájmy a praktické kontakty.','Housing & dorm guide','Tips on dorms, rentals and practical contacts.','{"files":["app/[lang]/bydleni/page.tsx"],"tables":[]}'),
    ('bl-stu-exam-calendar','studentsky-servis','Kalendář zkouškového','Osobní přehled termínů zápočtů a zkoušek s připomínkami.','Exam period calendar','A personal overview of exam dates with reminders.','{"files":["app/[lang]/zkouskove/page.tsx"],"tables":["exam_reminders"]}'),
    ('bl-stu-study-rooms','studentsky-servis','Studovny a volná místa','Přehled studoven a jejich aktuální obsazenosti.','Study rooms & free seats','An overview of study rooms and their current occupancy.','{"files":["app/[lang]/studovny/page.tsx"],"tables":["study_rooms"]}'),
    ('bl-stu-clubs','studentsky-servis','Katalog studentských spolků a kroužků','Kdo na fakultě co dělá a jak se přidat.','Student clubs directory','Who does what on the faculty and how to join.','{"files":["app/[lang]/spolky/page.tsx"],"tables":["student_clubs"]}'),
    ('bl-stu-discounts','studentsky-servis','Studentské slevy od partnerů','Katalog slev a výhod pro členy spolku.','Student partner discounts','A catalogue of discounts and perks for members.','{"files":["app/[lang]/slevy/page.tsx"],"tables":["partner_discounts"]}'),
    ('bl-stu-internships','studentsky-servis','Nabídky praxí a brigád','Krátkodobé nabídky od firem a pracovišť fakulty.','Internships & part-time jobs','Short-term offers from companies and faculty departments.','{"files":["app/[lang]/brigady/page.tsx"],"tables":["internship_offers"]}')
  ) AS s(seed_key, cat_slug, title_cs, description_cs, title_en, description_en, auto_checks)
  JOIN public.roadmap_categories c ON c.slug = s.cat_slug
  ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING;

  -- Veřejná roadmapa: rozpracované/testované zůstávají, planned jen do celkem ~25 (nejpřednější podle sort_order)
  IF v_first THEN
    SELECT count(*) INTO v_pub_active FROM public.roadmap_items
      WHERE is_public AND status IN ('in_progress', 'testing');
    UPDATE public.roadmap_items r SET is_public = false
    FROM (
      SELECT id, row_number() OVER (ORDER BY sort_order ASC, created_at ASC) AS rn
      FROM public.roadmap_items WHERE is_public AND status = 'planned'
    ) q
    WHERE r.id = q.id AND q.rn > GREATEST(25 - v_pub_active, 0);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
