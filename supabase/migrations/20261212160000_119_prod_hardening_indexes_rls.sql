-- Předprodukční hardening: výkonnostní indexy, FK indexy, RLS a odebrání zbytečných práv anon/authenticated.
-- Idempotentní: tabulky, které v dané DB (ještě) neexistují, se přeskočí.

DO $$
DECLARE
  t text;
  r record;
  idx_name text;
BEGIN
  -- 1) Kompozitní indexy pro nejčastější dotazy -------------------------------------------------
  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    -- zvoneček: seznam + počet nepřečtených + „označit vše“ (user_id, is_read) seřazené podle data
    EXECUTE 'CREATE INDEX IF NOT EXISTS user_notifications_user_read_created_idx ON public.user_notifications (user_id, is_read, created_at DESC)';
  END IF;

  IF to_regclass('public.academic_schedule') IS NOT NULL THEN
    -- veřejný harmonogram: is_active = true ORDER BY start_date; filtrování rozsahu podle data a scope
    EXECUTE 'CREATE INDEX IF NOT EXISTS academic_schedule_start_scope_idx ON public.academic_schedule (start_date, scope)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS academic_schedule_active_start_idx ON public.academic_schedule (start_date) WHERE is_active';
  END IF;

  IF to_regclass('public.inventory_loans') IS NOT NULL THEN
    -- automatické přepnutí na overdue (status = borrowed AND date_to < dnes) a přehledy po splatnosti
    EXECUTE 'CREATE INDEX IF NOT EXISTS inventory_loans_status_due_idx ON public.inventory_loans (status, date_to)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS inventory_loans_date_from_idx ON public.inventory_loans (date_from DESC)';
  END IF;

  IF to_regclass('public.event_checklists') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS event_checklists_open_due_idx ON public.event_checklists (due_date) WHERE NOT done';
  END IF;

  IF to_regclass('public.event_wall_photos') IS NOT NULL THEN
    -- moderace fotostěny napříč akcemi
    EXECUTE 'CREATE INDEX IF NOT EXISTS event_wall_photos_status_created_idx ON public.event_wall_photos (status, created_at DESC)';
  END IF;

  IF to_regclass('public.canteen_menu_cache') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'canteen_menu_cache' AND column_name = 'venue_id') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS canteen_menu_cache_venue_date_idx ON public.canteen_menu_cache (venue_id, menu_date)';
  END IF;

  IF to_regclass('public.archive_documents') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS archive_documents_year_title_idx ON public.archive_documents (year DESC, title)';
  END IF;

  -- 2) Chybějící indexy na cizích klíčích nových tabulek (pokrývá event_id, item_id, venue_id, user_id …) ---
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, cl.relname AS tname, a.attname AS col
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND n.nspname = 'public'
      AND array_length(c.conkey, 1) = 1
      AND cl.relname IN (
        'canteen_venues', 'canteen_menu_cache', 'canteen_sync_state', 'canteen_sync_runs', 'ig_links',
        'event_schedule_items', 'event_raffle_prizes', 'event_sponsors', 'event_wall_photos',
        'inventory_items', 'inventory_loans', 'archive_documents', 'event_checklist_templates', 'event_checklists',
        'user_notifications', 'academic_schedule'
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
      )
  LOOP
    idx_name := left(r.tname || '_' || r.col || '_fk_idx', 63);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %s (%I)', idx_name, r.tbl, r.col);
  END LOOP;

  -- 3) RLS zapnuté na všech nových tabulkách + žádný TRUNCATE/TRIGGER/REFERENCES pro klientské role ---------
  FOREACH t IN ARRAY ARRAY[
    'canteen_venues', 'canteen_menu_cache', 'canteen_sync_state', 'canteen_sync_runs', 'ig_links',
    'event_schedule_items', 'event_raffle_prizes', 'event_sponsors', 'event_wall_photos',
    'inventory_items', 'inventory_loans', 'archive_documents', 'event_checklist_templates', 'event_checklists',
    'user_notifications', 'academic_schedule'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;

  -- Interní provozní tabulky čte/zapisuje jen server (service role) → anon nemá mít žádná práva.
  FOREACH t IN ARRAY ARRAY[
    'canteen_sync_state', 'canteen_sync_runs', 'inventory_items', 'inventory_loans',
    'event_checklist_templates', 'event_checklists', 'archive_documents'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
  END LOOP;

  -- Notifikace: klient smí jen číst a označovat jako přečtené (vlastní řádky řeší RLS); vkládá jen server.
  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.user_notifications FROM anon';
    EXECUTE 'REVOKE INSERT, DELETE ON public.user_notifications FROM authenticated';
  END IF;

  -- 4) Veřejné INSERT politiky s WITH CHECK (true) obcházely rate-limit API (zápis jde jen přes service role).
  IF to_regclass('public.lost_found_claims') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS lost_found_claims_public_insert ON public.lost_found_claims';
  END IF;
  IF to_regclass('public.membership_applications_v2') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS membership_applications_v2_public_insert ON public.membership_applications_v2';
  END IF;
END
$$;
