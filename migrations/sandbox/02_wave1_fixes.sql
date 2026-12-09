-- =====================================================================
-- Vlna 1 – opravy po testu na sandbox.pupen.org
-- Idempotentní: lze spustit opakovaně.
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < migrations/sandbox/02_wave1_fixes.sql
--
-- 1) Read-Only režim nově blokuje i přímé zápisy přes Supabase SDK (PostgREST) triggerem,
--    a to i pro superadmina (dříve ho RLS politika `read_only_block_*` pouštěla → šlo uložit banner).
-- 2) Plánované okno Read-Only režimu: jediná funkce `is_read_only_active()` + příznak `scheduled`.
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- Sloupce plánování (pro jistotu; v 01 už jsou)
-- ---------------------------------------------------------------------
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_mode boolean NOT NULL DEFAULT false;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_reason_cs text;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_reason_en text;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_enabled_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_enabled_by text;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_auto_enable_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_auto_disable_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_source text;

INSERT INTO public.site_public_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Efektivní stav: ruční zapnutí NEBO začátek plánovaného okna, dokud neuplyne automatické vypnutí
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_read_only_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT COALESCE((
    SELECT
      (c.read_only_mode OR (c.read_only_auto_enable_at IS NOT NULL AND now() >= c.read_only_auto_enable_at))
      AND (c.read_only_auto_disable_at IS NULL OR now() < c.read_only_auto_disable_at)
    FROM public.site_public_config c
    WHERE c.id = 1
  ), false);
$$;

REVOKE ALL ON FUNCTION public.is_read_only_active() FROM public;
GRANT EXECUTE ON FUNCTION public.is_read_only_active() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.security_read_only_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'active', public.is_read_only_active(),
        'manual', c.read_only_mode,
        'scheduled',
          NOT public.is_read_only_active()
          AND c.read_only_auto_enable_at IS NOT NULL
          AND c.read_only_auto_enable_at > now(),
        'reason_cs', c.read_only_reason_cs,
        'reason_en', c.read_only_reason_en,
        'enabled_at', c.read_only_enabled_at,
        'enabled_by', c.read_only_enabled_by,
        'auto_enable_at', c.read_only_auto_enable_at,
        'auto_disable_at', c.read_only_auto_disable_at,
        'source', c.read_only_source,
        'server_now', now()
      )
      FROM public.site_public_config c
      WHERE c.id = 1
    ),
    jsonb_build_object('active', false)
  );
$$;

GRANT EXECUTE ON FUNCTION public.security_read_only_status() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.security_is_read_only()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT public.is_read_only_active();
$$;

GRANT EXECUTE ON FUNCTION public.security_is_read_only() TO anon, authenticated, service_role;

-- RLS vrstva: klientské role (anon/authenticated) jsou v Read-Only režimu blokované VŽDY, i superadmin.
-- (Dřívější výjimka pro superadmina umožnila uložit banner z BannersTab.)
CREATE OR REPLACE FUNCTION public.security_read_only_blocks_write()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT public.is_read_only_active();
$$;

GRANT EXECUTE ON FUNCTION public.security_read_only_blocks_write() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Trigger vrstva (neobejitelná z PostgRESTu)
--   * anon / authenticated (podle current_user i JWT role) → při aktivním režimu VŽDY výjimka;
--     bypass přes GUC pro ně neplatí (custom GUC si může nastavit kdokoli).
--   * service_role (serverové API za guardem v proxy.ts) a postgres/supabase_admin (migrace, údržba)
--     → povoleno.
--   * jakákoli jiná role → povoleno jen s `SET LOCAL app.bypass_read_only = '1'`.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_read_only_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE
  jwt_role text := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  );
  is_client boolean;
BEGIN
  IF NOT public.is_read_only_active() THEN
    RETURN NULL; -- statement-level trigger: návratová hodnota se ignoruje
  END IF;

  is_client := current_user IN ('anon', 'authenticated') OR jwt_role IN ('anon', 'authenticated');

  IF NOT is_client THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin') OR jwt_role = 'service_role' THEN
      RETURN NULL;
    END IF;
    IF current_setting('app.bypass_read_only', true) IS NOT DISTINCT FROM '1' THEN
      RETURN NULL;
    END IF;
  END IF;

  RAISE EXCEPTION USING
    ERRCODE = 'P0001',
    -- Kód je na začátku zprávy (klient ho může rozpoznat), zbytek se rovnou zobrazí v toastu.
    MESSAGE = 'READ_ONLY_MODE_ACTIVE: Web je v krizovém režimu jen pro čtení – změny jsou dočasně vypnuté. / The site is in emergency read-only mode – changes are temporarily disabled.',
    DETAIL = format('Zablokováno: %s na tabulce %s.', TG_OP, TG_TABLE_NAME),
    HINT = 'Režim vypne superadmin v Pupen Control → GodMode.';
END;
$$;

CREATE OR REPLACE FUNCTION public.security_apply_read_only_triggers()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  t text;
  n integer := 0;
  protected text[] := ARRAY[
    'banners', 'events', 'posts', 'post_comments', 'post_reactions', 'rsvp', 'faqs', 'partners',
    'documents', 'gallery', 'gallery_albums', 'gallery_photos', 'polls', 'poll_options', 'poll_votes',
    'quizzes', 'scavenger_hunts', 'book_exchange', 'lost_found_items', 'lost_found_claims',
    'subject_reviews', 'student_blog', 'activity_archive', 'opening_hours', 'sos_contacts',
    'isic_discounts', 'sport_partners', 'dm_messages', 'dm_threads', 'site_page_contents',
    'campus_map_points', 'campus_map_categories', 'assets', 'budget', 'meetings',
    'governance_decisions', 'governance_policies', 'governance_policy_versions',
    'event_photos', 'event_feedback', 'team_members'
  ];
BEGIN
  FOREACH t IN ARRAY protected LOOP
    IF to_regclass(format('public.%I', t)) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_enforce_read_only_mode ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_enforce_read_only_mode BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_read_only_mode()',
      t
    );
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.security_apply_read_only_triggers() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_apply_read_only_triggers() TO service_role;

-- RLS politiky: tabulky potřebné pro přihlášení, vypnutí režimu, audit a frontu se nikdy neblokují.
CREATE OR REPLACE FUNCTION public.security_apply_read_only_policies()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  t record;
  x text;
  n integer := 0;
  excluded text[] := ARRAY[
    'schema_migrations',
    'site_public_config',
    'admin_logs',
    'user_security_logs',
    'audit_logs',
    'user_passkeys',
    'webauthn_challenges',
    'rate_limit_counters',
    'error_logs',
    'server_logs',
    'email_send_queue'
  ];
BEGIN
  -- Vyloučené tabulky: odstranit případné politiky z Vlny 1
  FOREACH x IN ARRAY excluded LOOP
    IF to_regclass(format('public.%I', x)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS read_only_block_insert ON public.%I', x);
      EXECUTE format('DROP POLICY IF EXISTS read_only_block_update ON public.%I', x);
      EXECUTE format('DROP POLICY IF EXISTS read_only_block_delete ON public.%I', x);
    END IF;
  END LOOP;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity
      AND NOT (c.relname = ANY (excluded))
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS read_only_block_insert ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS read_only_block_update ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS read_only_block_delete ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY read_only_block_insert ON public.%I AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (NOT public.security_read_only_blocks_write())',
      t.relname
    );
    EXECUTE format(
      'CREATE POLICY read_only_block_update ON public.%I AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (NOT public.security_read_only_blocks_write()) WITH CHECK (NOT public.security_read_only_blocks_write())',
      t.relname
    );
    EXECUTE format(
      'CREATE POLICY read_only_block_delete ON public.%I AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (NOT public.security_read_only_blocks_write())',
      t.relname
    );
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.security_apply_read_only_policies() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_apply_read_only_policies() TO service_role;

COMMIT;

SELECT public.security_apply_read_only_triggers() AS read_only_trigger_tables;
SELECT public.security_apply_read_only_policies() AS read_only_policy_tables;

NOTIFY pgrst, 'reload schema';
