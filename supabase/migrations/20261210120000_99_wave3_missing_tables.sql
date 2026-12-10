-- =====================================================================
-- Vlna 3 / 1: tabulky, které kód používá, ale v migracích chyběly
--   jobs                 – JobsTab (admin), /[lang]/kariera
--   freshman_guide       – GuideTab (admin), /[lang]/pruvodce, /api/search
--   member_applications  – starší (legacy) přihlášky; GDPR export (/api/gdpr/export)
--
-- Idempotentní: CREATE TABLE IF NOT EXISTS + ADD COLUMN IF NOT EXISTS, politiky
-- DROP/CREATE. Na DB, kde tabulky už existují (vytvořené ručně), jen doplní
-- chybějící sloupce, indexy a RLS – stávající data zůstávají.
--
-- Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210120000_99_wave3_missing_tables.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- jobs (pracovní nabídky / brigády)
-- JobsTab: title, company, description, link, is_active, expires_at, created_at
-- /kariera: title_en, description_en
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  title_en text,
  company text,
  description text,
  description_en text,
  link text,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz
);

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS title_en text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS company text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS description_en text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS link text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE INDEX IF NOT EXISTS jobs_active_created_idx ON public.jobs (is_active, created_at DESC);

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jobs_public_read ON public.jobs;
CREATE POLICY jobs_public_read ON public.jobs
  FOR SELECT TO anon, authenticated
  USING (is_active = true AND (expires_at IS NULL OR expires_at > now()));

DROP POLICY IF EXISTS jobs_admin_read ON public.jobs;
CREATE POLICY jobs_admin_read ON public.jobs
  FOR SELECT TO authenticated
  USING (public.has_permission('can_view_jobs'));

DROP POLICY IF EXISTS jobs_admin_insert ON public.jobs;
CREATE POLICY jobs_admin_insert ON public.jobs
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('can_edit_jobs'));

DROP POLICY IF EXISTS jobs_admin_update ON public.jobs;
CREATE POLICY jobs_admin_update ON public.jobs
  FOR UPDATE TO authenticated
  USING (public.has_permission('can_edit_jobs'))
  WITH CHECK (public.has_permission('can_edit_jobs'));

DROP POLICY IF EXISTS jobs_admin_delete ON public.jobs;
CREATE POLICY jobs_admin_delete ON public.jobs
  FOR DELETE TO authenticated
  USING (public.has_permission('can_edit_jobs'));

GRANT SELECT ON public.jobs TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jobs TO authenticated;
GRANT ALL ON public.jobs TO service_role;

-- ---------------------------------------------------------------------
-- freshman_guide (průvodce prváka)
-- GuideTab: title, title_en, content, content_en, category, order_index
-- /pruvodce: sort_order, excerpt, category; /api/search: slug, excerpt, sort_order
-- order_index (admin) a sort_order (web) drží trigger synchronizované.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.freshman_guide (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  slug text,
  title text NOT NULL,
  title_en text,
  excerpt text,
  content text,
  content_en text,
  category text NOT NULL DEFAULT 'Obecné',
  order_index integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0
);

ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS title_en text;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS excerpt text;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS content_en text;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'Obecné';
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;
ALTER TABLE public.freshman_guide ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS freshman_guide_order_idx ON public.freshman_guide (order_index, created_at);
CREATE INDEX IF NOT EXISTS freshman_guide_sort_idx ON public.freshman_guide (sort_order, created_at);

CREATE OR REPLACE FUNCTION public.freshman_guide_sync_order()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sort_order = 0 AND NEW.order_index <> 0 THEN
      NEW.sort_order := NEW.order_index;
    ELSIF NEW.order_index = 0 AND NEW.sort_order <> 0 THEN
      NEW.order_index := NEW.sort_order;
    END IF;
  ELSE
    IF NEW.order_index IS DISTINCT FROM OLD.order_index AND NEW.sort_order IS NOT DISTINCT FROM OLD.sort_order THEN
      NEW.sort_order := NEW.order_index;
    ELSIF NEW.sort_order IS DISTINCT FROM OLD.sort_order AND NEW.order_index IS NOT DISTINCT FROM OLD.order_index THEN
      NEW.order_index := NEW.sort_order;
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS freshman_guide_sync_order ON public.freshman_guide;
CREATE TRIGGER freshman_guide_sync_order
  BEFORE INSERT OR UPDATE ON public.freshman_guide
  FOR EACH ROW EXECUTE FUNCTION public.freshman_guide_sync_order();

ALTER TABLE public.freshman_guide ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS freshman_guide_public_read ON public.freshman_guide;
CREATE POLICY freshman_guide_public_read ON public.freshman_guide
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS freshman_guide_admin_insert ON public.freshman_guide;
CREATE POLICY freshman_guide_admin_insert ON public.freshman_guide
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('can_edit_guide'));

DROP POLICY IF EXISTS freshman_guide_admin_update ON public.freshman_guide;
CREATE POLICY freshman_guide_admin_update ON public.freshman_guide
  FOR UPDATE TO authenticated
  USING (public.has_permission('can_edit_guide'))
  WITH CHECK (public.has_permission('can_edit_guide'));

DROP POLICY IF EXISTS freshman_guide_admin_delete ON public.freshman_guide;
CREATE POLICY freshman_guide_admin_delete ON public.freshman_guide
  FOR DELETE TO authenticated
  USING (public.has_permission('can_edit_guide'));

GRANT SELECT ON public.freshman_guide TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.freshman_guide TO authenticated;
GRANT ALL ON public.freshman_guide TO service_role;

-- ---------------------------------------------------------------------
-- member_applications (legacy přihlášky před membership_applications_v2)
-- GDPR export hledá podle e-mailu (select * where email = ...).
-- Nové přihlášky jdou do membership_applications_v2; tabulka slouží pro
-- historická data a jejich GDPR export. Zápis jen přes service role / RBAC apps.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text NOT NULL,
  first_name text,
  last_name text,
  phone text,
  address text,
  date_of_birth date,
  university_email text,
  faculty text,
  study_program text,
  study_year text,
  membership_type text,
  motivation text,
  gdpr_consent boolean NOT NULL DEFAULT false,
  gdpr_consent_at timestamptz,
  status text NOT NULL DEFAULT 'pending',
  decided_at timestamptz,
  decided_by_email text,
  decision_note text,
  scan_bucket text DEFAULT 'member_applications',
  scan_path text,
  source text DEFAULT 'legacy',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS first_name text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS last_name text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS date_of_birth date;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS university_email text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS faculty text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS study_program text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS study_year text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS membership_type text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS motivation text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS gdpr_consent boolean NOT NULL DEFAULT false;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS gdpr_consent_at timestamptz;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS decided_by_email text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS decision_note text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS scan_bucket text DEFAULT 'member_applications';
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS scan_path text;
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS source text DEFAULT 'legacy';
ALTER TABLE public.member_applications ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS member_applications_email_idx ON public.member_applications (lower(email));
CREATE INDEX IF NOT EXISTS member_applications_status_idx ON public.member_applications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS member_applications_user_idx ON public.member_applications (user_id);

ALTER TABLE public.member_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS member_applications_own_read ON public.member_applications;
CREATE POLICY member_applications_own_read ON public.member_applications
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS member_applications_admin_read ON public.member_applications;
CREATE POLICY member_applications_admin_read ON public.member_applications
  FOR SELECT TO authenticated
  USING (public.has_permission('can_view_apps'));

DROP POLICY IF EXISTS member_applications_admin_write ON public.member_applications;
CREATE POLICY member_applications_admin_write ON public.member_applications
  FOR ALL TO authenticated
  USING (public.has_permission('can_edit_apps'))
  WITH CHECK (public.has_permission('can_edit_apps'));

REVOKE ALL ON public.member_applications FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_applications TO authenticated;
GRANT ALL ON public.member_applications TO service_role;

COMMENT ON TABLE public.member_applications IS
  'Legacy členské přihlášky (před membership_applications_v2). Používá GDPR export; nové přihlášky jdou do v2.';

-- ---------------------------------------------------------------------
-- Krizový Read-Only režim: restriktivní politiky i na nové tabulky (pokud je Vlna 1 nasazená)
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
