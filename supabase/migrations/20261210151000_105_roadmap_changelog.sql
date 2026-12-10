-- =====================================================================
-- Vlna 4B: interaktivní roadmapa propojená s changelogem
--
--   roadmap_categories   – tematické okruhy (CZ/EN), pořadí, výchozí oblast changelogu
--   roadmap_items        – plánované funkce: stav planned/in_progress/testing/done, procento 0–100,
--                          pořadí, vazba na výsledný záznam changelogu
--   changelog_entries    – dynamické záznamy changelogu (sloučené s data/changelog.json v lib/changelog)
--   roadmap_complete_item() – atomické „Dokončit a přesunout do changelogu“ (vlastní finální text)
--   trigger roadmap_items_done – pojistka: KAŽDÉ přepnutí na done (i přímým UPDATE) vytvoří
--                          publikovaný záznam changelogu, pokud položka ještě žádný nemá
--   RBAC modul `roadmap` (can_view_roadmap / can_edit_roadmap)
--   seed: aktuální seznam zbývajících plánovaných funkcí (ON CONFLICT DO NOTHING – úpravy z adminu se nepřepíší)
--
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210151000_105_roadmap_changelog.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_roadmap boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_roadmap boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Tabulky
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roadmap_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  slug text NOT NULL,
  title_cs text NOT NULL,
  title_en text NOT NULL DEFAULT '',
  description_cs text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  changelog_area text NOT NULL DEFAULT 'web',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  CONSTRAINT roadmap_categories_slug_uniq UNIQUE (slug),
  CONSTRAINT roadmap_categories_slug_chk CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  CONSTRAINT roadmap_categories_title_chk CHECK (length(btrim(title_cs)) BETWEEN 1 AND 120),
  CONSTRAINT roadmap_categories_area_chk CHECK (changelog_area IN ('web', 'events', 'tickets', 'membership', 'finance', 'newsletter', 'trustbox', 'email', 'security', 'admin', 'system'))
);

CREATE TABLE IF NOT EXISTS public.changelog_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Prague')::date,
  version text,
  type text NOT NULL DEFAULT 'added',
  area text NOT NULL DEFAULT 'web',
  access text NOT NULL DEFAULT 'public',
  text_cs text NOT NULL,
  text_en text NOT NULL DEFAULT '',
  href text,
  is_published boolean NOT NULL DEFAULT true,
  published_at timestamptz DEFAULT now(),
  roadmap_item_id uuid,
  created_by_email text,
  CONSTRAINT changelog_entries_version_chk CHECK (version IS NULL OR version ~ '^v\d+\.\d+\.\d+$'),
  CONSTRAINT changelog_entries_type_chk CHECK (type IN ('added', 'changed', 'fixed', 'removed')),
  CONSTRAINT changelog_entries_area_chk CHECK (area IN ('web', 'events', 'tickets', 'membership', 'finance', 'newsletter', 'trustbox', 'email', 'security', 'admin', 'system')),
  CONSTRAINT changelog_entries_access_chk CHECK (access IN ('public', 'member', 'admin')),
  CONSTRAINT changelog_entries_text_chk CHECK (length(btrim(text_cs)) BETWEEN 1 AND 500),
  CONSTRAINT changelog_entries_href_chk CHECK (href IS NULL OR (href LIKE '/%' AND href NOT LIKE '//%' AND length(href) <= 200))
);
CREATE INDEX IF NOT EXISTS changelog_entries_pub_idx ON public.changelog_entries (is_published, entry_date DESC);

CREATE TABLE IF NOT EXISTS public.roadmap_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  category_id uuid NOT NULL REFERENCES public.roadmap_categories(id) ON DELETE RESTRICT,
  title_cs text NOT NULL,
  title_en text NOT NULL DEFAULT '',
  description_cs text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'planned',
  progress integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  is_public boolean NOT NULL DEFAULT true,
  changelog_entry_id uuid REFERENCES public.changelog_entries(id) ON DELETE SET NULL,
  completed_at timestamptz,
  seed_key text,
  created_by_email text,
  CONSTRAINT roadmap_items_status_chk CHECK (status IN ('planned', 'in_progress', 'testing', 'done')),
  CONSTRAINT roadmap_items_progress_chk CHECK (progress BETWEEN 0 AND 100),
  CONSTRAINT roadmap_items_title_chk CHECK (length(btrim(title_cs)) BETWEEN 1 AND 160)
);
CREATE UNIQUE INDEX IF NOT EXISTS roadmap_items_seed_uidx ON public.roadmap_items (seed_key) WHERE seed_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS roadmap_items_cat_idx ON public.roadmap_items (category_id, status, sort_order);

-- Vazba záznam → položka (odložená kontrola: trigger zakládá záznam ještě před vložením položky)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'changelog_entries_roadmap_item_fk') THEN
    ALTER TABLE public.changelog_entries
      ADD CONSTRAINT changelog_entries_roadmap_item_fk FOREIGN KEY (roadmap_item_id)
      REFERENCES public.roadmap_items(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- Dokončení → changelog
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.roadmap_items_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_area text;
  v_entry uuid;
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'done' THEN
    NEW.progress := 100;
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done' THEN
      NEW.completed_at := coalesce(NEW.completed_at, now());
      IF NEW.changelog_entry_id IS NULL THEN
        SELECT changelog_area INTO v_area FROM public.roadmap_categories WHERE id = NEW.category_id;
        INSERT INTO public.changelog_entries (type, area, access, text_cs, text_en, is_published, published_at, roadmap_item_id, created_by_email)
        VALUES (
          'added',
          coalesce(v_area, 'web'),
          'public',
          left(NEW.title_cs || CASE WHEN btrim(NEW.description_cs) <> '' THEN ': ' || NEW.description_cs ELSE '' END, 500),
          left(coalesce(nullif(NEW.title_en, ''), NEW.title_cs) || CASE WHEN btrim(NEW.description_en) <> '' THEN ': ' || NEW.description_en ELSE '' END, 500),
          true,
          now(),
          NEW.id,
          NEW.created_by_email
        )
        RETURNING id INTO v_entry;
        NEW.changelog_entry_id := v_entry;
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'done' THEN
    -- Znovuotevřená položka: záznam v changelogu zůstává (správce ho může skrýt), jen se zruší datum dokončení.
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS roadmap_items_done ON public.roadmap_items;
CREATE TRIGGER roadmap_items_done
  BEFORE INSERT OR UPDATE ON public.roadmap_items
  FOR EACH ROW EXECUTE FUNCTION public.roadmap_items_before_write();

CREATE OR REPLACE FUNCTION public.roadmap_complete_item(
  p_item_id uuid,
  p_text_cs text,
  p_text_en text DEFAULT NULL,
  p_type text DEFAULT 'added',
  p_area text DEFAULT NULL,
  p_access text DEFAULT 'public',
  p_href text DEFAULT NULL,
  p_version text DEFAULT NULL,
  p_actor_email text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  it public.roadmap_items%ROWTYPE;
  v_area text;
  v_entry uuid;
BEGIN
  SELECT * INTO it FROM public.roadmap_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROADMAP_ITEM_NOT_FOUND'; END IF;
  IF it.status = 'done' THEN RAISE EXCEPTION 'ROADMAP_ITEM_ALREADY_DONE'; END IF;
  IF coalesce(btrim(p_text_cs), '') = '' THEN RAISE EXCEPTION 'ROADMAP_TEXT_REQUIRED'; END IF;

  SELECT changelog_area INTO v_area FROM public.roadmap_categories WHERE id = it.category_id;

  INSERT INTO public.changelog_entries (version, type, area, access, text_cs, text_en, href, is_published, published_at, roadmap_item_id, created_by_email)
  VALUES (
    nullif(btrim(coalesce(p_version, '')), ''),
    coalesce(nullif(p_type, ''), 'added'),
    coalesce(nullif(p_area, ''), v_area, 'web'),
    coalesce(nullif(p_access, ''), 'public'),
    left(btrim(p_text_cs), 500),
    left(coalesce(nullif(btrim(coalesce(p_text_en, '')), ''), btrim(p_text_cs)), 500),
    nullif(btrim(coalesce(p_href, '')), ''),
    true,
    now(),
    it.id,
    p_actor_email
  )
  RETURNING id INTO v_entry;

  UPDATE public.roadmap_items
     SET status = 'done', progress = 100, changelog_entry_id = v_entry, completed_at = now()
   WHERE id = it.id;

  RETURN v_entry;
END;
$$;

REVOKE ALL ON FUNCTION public.roadmap_complete_item(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.roadmap_complete_item(uuid, text, text, text, text, text, text, text, text) TO service_role;

-- ---------------------------------------------------------------------
-- RLS: veřejné čtení publikovaného obsahu, zápisy jen přes API (service role)
-- ---------------------------------------------------------------------
ALTER TABLE public.roadmap_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.changelog_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.roadmap_categories, public.roadmap_items, public.changelog_entries FROM anon, authenticated;
GRANT SELECT ON public.roadmap_categories, public.roadmap_items, public.changelog_entries TO anon, authenticated;
GRANT ALL ON public.roadmap_categories, public.roadmap_items, public.changelog_entries TO service_role;

DROP POLICY IF EXISTS roadmap_categories_public_read ON public.roadmap_categories;
CREATE POLICY roadmap_categories_public_read ON public.roadmap_categories
  FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_permission('can_view_roadmap'));

DROP POLICY IF EXISTS roadmap_items_public_read ON public.roadmap_items;
CREATE POLICY roadmap_items_public_read ON public.roadmap_items
  FOR SELECT TO anon, authenticated
  USING (is_public OR public.has_permission('can_view_roadmap'));

DROP POLICY IF EXISTS changelog_entries_public_read ON public.changelog_entries;
CREATE POLICY changelog_entries_public_read ON public.changelog_entries
  FOR SELECT TO anon, authenticated
  USING (is_published OR public.has_permission('can_view_roadmap'));

COMMENT ON TABLE public.roadmap_items IS 'Veřejná roadmapa (/roadmap). Stav done = zmizí z roadmapy a vznikne záznam v changelog_entries. Správa: Pupen Control → Roadmapa.';
COMMENT ON TABLE public.changelog_entries IS 'Dynamické záznamy changelogu, slučované s data/changelog.json (lib/changelog).';

-- ---------------------------------------------------------------------
-- Seed: kategorie
-- ---------------------------------------------------------------------
INSERT INTO public.roadmap_categories (slug, title_cs, title_en, description_cs, description_en, changelog_area, sort_order) VALUES
  ('eshop-ekonomika', 'E-shop merche a ekonomika akcí', 'Merch shop & event economics',
   'Nákup merche, platby a přehled o penězích kolem akcí.', 'Buying merch, payments and the money side of events.', 'finance', 10),
  ('komunita-gamifikace', 'Gamifikace a členská komunita', 'Gamification & member community',
   'Odměny za aktivitu a víc důvodů zapojit se.', 'Rewards for being active and more reasons to get involved.', 'membership', 20),
  ('akce-dobrovolnici', 'Akce a dobrovolníci', 'Events & volunteers',
   'Organizace akcí, směny a týmy dobrovolníků.', 'Running events, shifts and volunteer teams.', 'events', 30),
  ('notifikace-mobil', 'Notifikace a mobil', 'Notifications & mobile',
   'Upozornění do telefonu a vstupenky vždy po ruce.', 'Phone notifications and tickets always at hand.', 'web', 40),
  ('komunikace', 'Komunikace a e-maily', 'Communication & emails',
   'Pošta spolku a newsletter.', 'Association mail and the newsletter.', 'email', 50),
  ('studenti', 'Studentské nástroje', 'Student tools',
   'Průvodce pro prváky a kariérní příležitosti.', 'Freshman guide and career opportunities.', 'web', 60),
  ('sprava-spolku', 'Správa spolku a transparentnost', 'Association management & transparency',
   'Dokumenty, podpisy a výroční zprávy.', 'Documents, signatures and annual reports.', 'admin', 70),
  ('automatizace', 'Chytrá automatizace', 'Smart automation',
   'Méně ruční práce díky automatizaci.', 'Less manual work thanks to automation.', 'system', 80),
  ('spolehlivost', 'Spolehlivost a bezpečnost', 'Reliability & security',
   'Aby web fungoval vždy, když ho potřebujete.', 'Keeping the site up whenever you need it.', 'security', 90)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------
-- Seed: položky (seed_key = idempotence; status done se při seedu nepoužívá)
-- ---------------------------------------------------------------------
INSERT INTO public.roadmap_items (seed_key, category_id, title_cs, description_cs, title_en, description_en, status, progress, sort_order)
SELECT s.seed_key, c.id, s.title_cs, s.description_cs, s.title_en, s.description_en, s.status, s.progress, s.sort_order
FROM (VALUES
  ('merch-eshop', 'eshop-ekonomika', 'E-shop s merchem spolku', 'Objednávka triček, mikin a doplňků online s vyzvednutím na akci.',
     'Association merch shop', 'Order T-shirts, hoodies and accessories online and pick them up at an event.', 'planned', 0, 10),
  ('card-payments', 'eshop-ekonomika', 'Platba kartou online', 'Vstupenky a merch půjde zaplatit kartou, nejen převodem přes QR kód.',
     'Online card payments', 'Pay for tickets and merch by card, not only by QR bank transfer.', 'planned', 0, 20),
  ('event-budget', 'eshop-ekonomika', 'Rozpočet a vyúčtování akce', 'Plánované a skutečné náklady i příjmy každé akce na jednom místě.',
     'Event budget & settlement', 'Planned vs. actual costs and income of each event in one place.', 'planned', 10, 30),
  ('discount-coupons', 'eshop-ekonomika', 'Slevové kupóny', 'Jednorázové i hromadné slevové kódy na vstupenky a merch.',
     'Discount coupons', 'Single-use and bulk discount codes for tickets and merch.', 'in_progress', 25, 40),
  ('unified-invoicing', 'eshop-ekonomika', 'Sjednocená fakturace', 'Jeden modul fakturace místo dvou souběžných, včetně starších žádostí o fakturu.',
     'Unified invoicing', 'One invoicing module instead of two parallel ones, including older invoice requests.', 'in_progress', 40, 50),

  ('points-leaderboard', 'komunita-gamifikace', 'Body za aktivitu a žebříček', 'Body za účast na akcích, směny a projekty se semestrálním žebříčkem.',
     'Activity points & leaderboard', 'Points for attending events, shifts and projects with a semester leaderboard.', 'planned', 0, 10),
  ('volunteer-badges', 'komunita-gamifikace', 'Odznaky za dobrovolnictví', 'Automatické odznaky za odpracované směny a dokončené projekty.',
     'Volunteer badges', 'Automatic badges for completed shifts and finished projects.', 'planned', 0, 20),
  ('semester-challenges', 'komunita-gamifikace', 'Semestrální výzvy', 'Společné cíle pro členy (třeba 5 akcí za semestr) s odměnou na konci.',
     'Semester challenges', 'Shared goals for members (e.g. 5 events per semester) with a reward at the end.', 'planned', 0, 30),
  ('freshman-mentoring', 'komunita-gamifikace', 'Patroni pro prváky', 'Nový člen dostane zkušeného patrona, se kterým se domluví přímo v členské sekci.',
     'Freshman mentors', 'New members get an experienced mentor to talk to right in the member area.', 'planned', 0, 40),

  ('projects-module', 'akce-dobrovolnici', 'Projekty spolku', 'Projekty s vlastním týmem, žádostmi o zapojení a vazbou na akce.',
     'Association projects', 'Projects with their own team, join requests and links to events.', 'testing', 90, 10),
  ('shifts-exchange', 'akce-dobrovolnici', 'Směny a burza směn', 'Přihlašování na dobrovolnické směny u akcí a předání směny jinému členovi.',
     'Shifts & shift exchange', 'Sign up for volunteer shifts at events and hand a shift over to another member.', 'testing', 90, 20),
  ('staff-checkin', 'akce-dobrovolnici', 'Odbavení vstupenek pro organizátory', 'Organizátoři a dobrovolníci odbaví QR vstupenky své akce bez plných admin práv.',
     'Ticket check-in for organisers', 'Organisers and volunteers check in QR tickets for their event without full admin rights.', 'testing', 85, 30),
  ('shift-reminders', 'akce-dobrovolnici', 'Připomínky směn', 'E-mail den před směnou a upozornění, když se v burze uvolní směna.',
     'Shift reminders', 'An email the day before your shift and a heads-up when a shift opens up in the exchange.', 'planned', 0, 40),
  ('attendance-stats', 'akce-dobrovolnici', 'Statistiky účasti', 'Přehled účasti, neomluvených absencí a návratnosti návštěvníků.',
     'Attendance statistics', 'Overview of attendance, no-shows and returning visitors.', 'planned', 0, 50),

  ('web-push', 'notifikace-mobil', 'Push notifikace', 'Upozornění na nové akce, zprávy a změny směn přímo do telefonu.',
     'Push notifications', 'Alerts about new events, messages and shift changes straight to your phone.', 'planned', 0, 10),
  ('offline-tickets', 'notifikace-mobil', 'Vstupenky i bez signálu', 'Vstupenka a členská karta půjdou otevřít i bez připojení k internetu.',
     'Offline tickets', 'Open your ticket and member card even without an internet connection.', 'in_progress', 40, 20),
  ('wallet-passes', 'notifikace-mobil', 'Apple a Google Wallet', 'Vstupenky do mobilní peněženky – zbývá dokončit certifikáty.',
     'Apple & Google Wallet', 'Tickets in your phone wallet – certificates still need finishing.', 'in_progress', 60, 30),

  ('shared-inbox', 'komunikace', 'Sdílená schránka spolku', 'Příchozí e-maily spolku na jednom místě s přiřazením řešiteli.',
     'Shared association inbox', 'Incoming association emails in one place, assigned to whoever handles them.', 'in_progress', 20, 10),
  ('newsletter-ab', 'komunikace', 'A/B test předmětu newsletteru', 'Dva předměty se vyzkouší na části odběratelů a zbytku odejde ten úspěšnější.',
     'Newsletter subject A/B test', 'Two subject lines are tried on a sample and the better one goes to everyone else.', 'planned', 0, 20),

  ('freshman-guide', 'studenti', 'Průvodce prváka z administrace', 'Celý obsah průvodce půjde upravovat v adminu včetně překladu.',
     'Freshman guide editable in admin', 'The whole guide will be editable in the admin, translation included.', 'in_progress', 50, 10),
  ('career-portal', 'studenti', 'Kariérní nabídky', 'Brigády, stáže a nabídky partnerů s filtrem podle oboru.',
     'Career offers', 'Part-time jobs, internships and partner offers filtered by field of study.', 'in_progress', 50, 20),

  ('annual-report', 'sprava-spolku', 'Výroční zpráva na jedno kliknutí', 'Podklady pro výroční zprávu (akce, členové, finance) vygenerované automaticky.',
     'One-click annual report', 'Annual report data (events, members, finances) generated automatically.', 'planned', 0, 10),
  ('e-signatures', 'sprava-spolku', 'Elektronické podpisy dokumentů', 'Zápisy a smlouvy podepíše výbor přímo v portálu.',
     'Electronic document signing', 'The board signs minutes and contracts directly in the portal.', 'planned', 0, 20),

  ('ai-assistant', 'automatizace', 'Asistent pro psaní textů', 'Návrhy pozvánek a příspěvků s pomocí jazykového modelu.',
     'Writing assistant', 'Drafts of invitations and posts with the help of a language model.', 'planned', 10, 10),
  ('receipt-ocr', 'automatizace', 'Čtení účtenek', 'Částka a datum se z fotky účtenky samy doplní do rozpočtu.',
     'Receipt scanning', 'Amount and date are filled into the budget straight from a receipt photo.', 'in_progress', 50, 20),

  ('e2e-tests', 'spolehlivost', 'Automatické testy klíčových funkcí', 'Registrace na akce, vstupenky, platby a schránka důvěry se otestují před každým nasazením.',
     'Automated tests of key features', 'Event registration, tickets, payments and the trust box are tested before every release.', 'in_progress', 30, 10),
  ('status-history', 'spolehlivost', 'Historie dostupnosti', 'Stránka stavu webu s historií výpadků a plánovaných odstávek.',
     'Uptime history', 'Status page with a history of outages and planned maintenance.', 'planned', 0, 20)
) AS s(seed_key, cat_slug, title_cs, description_cs, title_en, description_en, status, progress, sort_order)
JOIN public.roadmap_categories c ON c.slug = s.cat_slug
ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING;

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
