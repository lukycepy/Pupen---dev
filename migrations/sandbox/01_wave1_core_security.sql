-- =====================================================================
-- Vlna 1: core security (RBAC, krizový Read-Only režim, Passkeys, bezpečnostní notifikace)
-- Idempotentní: lze spustit opakovaně (sandbox i produkce).
--   docker exec -i supabase-db psql -U postgres -d postgres -f - < migrations/sandbox/01_wave1_core_security.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- A) RBAC: superadmin = vždy plný přístup i na úrovni DB helperů
-- ---------------------------------------------------------------------

-- Obecný helper: má aktuální uživatel dané oprávnění (profil NEBO některá z přiřazených rolí)?
-- Superadmin (can_manage_admins) má vždy true.
CREATE OR REPLACE FUNCTION public.has_permission(permission_key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
DECLARE
  uid uuid := auth.uid();
  prof jsonb;
BEGIN
  IF uid IS NULL OR permission_key IS NULL OR permission_key = '' THEN
    RETURN false;
  END IF;

  SELECT to_jsonb(p) INTO prof FROM public.profiles p WHERE p.id = uid;
  IF prof IS NULL THEN
    RETURN false;
  END IF;

  IF COALESCE((prof ->> 'can_manage_admins')::boolean, false) THEN
    RETURN true;
  END IF;

  IF COALESCE((prof ->> permission_key)::boolean, false) THEN
    RETURN true;
  END IF;

  -- can_view_X je splněno i oprávněním can_edit_X
  IF permission_key LIKE 'can_view_%'
     AND COALESCE((prof ->> ('can_edit_' || substr(permission_key, 10)))::boolean, false) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.app_user_roles ur
    JOIN public.app_roles r ON r.id = ur.role_id
    WHERE ur.user_id = uid
      AND (
        COALESCE((r.permissions ->> 'can_manage_admins')::boolean, false)
        OR COALESCE((r.permissions ->> permission_key)::boolean, false)
        OR (
          permission_key LIKE 'can_view_%'
          AND COALESCE((r.permissions ->> ('can_edit_' || substr(permission_key, 10)))::boolean, false)
        )
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_permission(text) FROM public;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- B) Krizový Read-Only režim
-- ---------------------------------------------------------------------

ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_mode boolean NOT NULL DEFAULT false;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_reason_cs text;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_reason_en text;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_enabled_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_enabled_by text;
-- Automatika: plánované zapnutí / automatické vypnutí (např. po skončení incidentu)
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_auto_enable_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_auto_disable_at timestamptz;
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_source text; -- 'manual' | 'schedule' | 'automation'

INSERT INTO public.site_public_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Efektivní stav (jediný zdroj pravdy; zohledňuje plánovaná okna)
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
        'active',
          (
            c.read_only_mode
            OR (c.read_only_auto_enable_at IS NOT NULL AND now() >= c.read_only_auto_enable_at)
          )
          AND (c.read_only_auto_disable_at IS NULL OR now() < c.read_only_auto_disable_at),
        'manual', c.read_only_mode,
        'reason_cs', c.read_only_reason_cs,
        'reason_en', c.read_only_reason_en,
        'enabled_at', c.read_only_enabled_at,
        'enabled_by', c.read_only_enabled_by,
        'auto_enable_at', c.read_only_auto_enable_at,
        'auto_disable_at', c.read_only_auto_disable_at,
        'source', c.read_only_source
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
  SELECT COALESCE((public.security_read_only_status() ->> 'active')::boolean, false);
$$;

GRANT EXECUTE ON FUNCTION public.security_is_read_only() TO anon, authenticated, service_role;

-- Má být zápis z klienta (anon/authenticated) zablokován? Superadmin může dál zapisovat (krizová správa).
CREATE OR REPLACE FUNCTION public.security_read_only_blocks_write()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT public.security_is_read_only() AND NOT public.is_superadmin();
$$;

GRANT EXECUTE ON FUNCTION public.security_read_only_blocks_write() TO anon, authenticated, service_role;

-- Restriktivní RLS politiky: v Read-Only režimu blokují INSERT/UPDATE/DELETE z klientských rolí
-- na všech tabulkách v public s RLS. Service role (serverové API) RLS obchází; API chrání proxy.ts.
-- Po přidání nových tabulek stačí zavolat: SELECT public.security_apply_read_only_policies();
CREATE OR REPLACE FUNCTION public.security_apply_read_only_policies()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  t record;
  n integer := 0;
  excluded text[] := ARRAY[
    'schema_migrations',
    'user_security_logs',
    'webauthn_challenges',
    'user_passkeys'
  ];
BEGIN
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

-- ---------------------------------------------------------------------
-- C) Passkeys (WebAuthn)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id text NOT NULL,
  public_key text NOT NULL,               -- base64url (COSE)
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}'::text[],
  device_name text,
  device_type text,                        -- singleDevice | multiDevice
  backed_up boolean NOT NULL DEFAULT false,
  rp_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

ALTER TABLE public.user_passkeys ADD COLUMN IF NOT EXISTS device_type text;
ALTER TABLE public.user_passkeys ADD COLUMN IF NOT EXISTS backed_up boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_passkeys ADD COLUMN IF NOT EXISTS rp_id text;

CREATE UNIQUE INDEX IF NOT EXISTS user_passkeys_credential_id_key ON public.user_passkeys (credential_id);
CREATE INDEX IF NOT EXISTS user_passkeys_user_id_idx ON public.user_passkeys (user_id);

ALTER TABLE public.user_passkeys ENABLE ROW LEVEL SECURITY;

-- Uživatel smí vidět a mazat jen své passkeys; zápisy (registrace, counter) dělá výhradně server (service role).
DROP POLICY IF EXISTS user_passkeys_select_own ON public.user_passkeys;
CREATE POLICY user_passkeys_select_own ON public.user_passkeys
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

DROP POLICY IF EXISTS user_passkeys_delete_own ON public.user_passkeys;
CREATE POLICY user_passkeys_delete_own ON public.user_passkeys
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

REVOKE ALL ON public.user_passkeys FROM anon, authenticated;
-- public_key/counter nejsou tajné, ale klient je nepotřebuje
GRANT SELECT (id, user_id, device_name, device_type, backed_up, transports, created_at, last_used_at) ON public.user_passkeys TO authenticated;
GRANT DELETE ON public.user_passkeys TO authenticated;

CREATE TABLE IF NOT EXISTS public.webauthn_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  type text NOT NULL CHECK (type IN ('registration', 'authentication')),
  rp_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes')
);

ALTER TABLE public.webauthn_challenges ADD COLUMN IF NOT EXISTS rp_id text;
ALTER TABLE public.webauthn_challenges ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS webauthn_challenges_expires_idx ON public.webauthn_challenges (expires_at);
CREATE INDEX IF NOT EXISTS webauthn_challenges_user_idx ON public.webauthn_challenges (user_id);

ALTER TABLE public.webauthn_challenges ENABLE ROW LEVEL SECURITY;

-- Výzvy jsou čistě serverová záležitost: žádný přístup pro klienty.
DROP POLICY IF EXISTS webauthn_challenges_deny_all ON public.webauthn_challenges;
CREATE POLICY webauthn_challenges_deny_all ON public.webauthn_challenges
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

REVOKE ALL ON public.webauthn_challenges FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.webauthn_cleanup_challenges()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH d AS (DELETE FROM public.webauthn_challenges WHERE expires_at < now() - interval '1 hour' RETURNING 1)
  SELECT count(*)::integer FROM d;
$$;

REVOKE ALL ON FUNCTION public.webauthn_cleanup_challenges() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.webauthn_cleanup_challenges() TO service_role;

-- ---------------------------------------------------------------------
-- D) Bezpečnostní logy a notifikace
-- ---------------------------------------------------------------------

ALTER TABLE public.user_security_logs ADD COLUMN IF NOT EXISTS ip text;
ALTER TABLE public.user_security_logs ADD COLUMN IF NOT EXISTS user_agent text;

-- Vlastní logy může uživatel číst (přehled aktivity v portálu), superadmin vše.
DROP POLICY IF EXISTS user_security_logs_select_own ON public.user_security_logs;
CREATE POLICY user_security_logs_select_own ON public.user_security_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

INSERT INTO public.email_trigger_settings (trigger_key, enabled, settings)
VALUES ('security_notification', true, '{"template_cs":"security_notification","template_en":"security_notification"}'::jsonb)
ON CONFLICT (trigger_key) DO NOTHING;

COMMIT;

-- Read-only politiky aplikujeme až po vytvoření nových tabulek (mimo hlavní transakci kvůli přehlednosti výstupu).
SELECT public.security_apply_read_only_policies() AS read_only_policies_applied_tables;

NOTIFY pgrst, 'reload schema';
