-- Provozní pojistky: IP whitelist sandboxu, centrální viditelnost modulů, typ banneru,
-- verzované GDPR souhlasy a vypnutí Discord napojení. Idempotentní.

-- 1) Singleton nastavení webu (IP whitelist – výchozí stav vypnuto). Jen service role (RLS bez politik).
CREATE TABLE IF NOT EXISTS public.site_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sandbox_ip_whitelist_enabled boolean NOT NULL DEFAULT false,
  sandbox_allowed_ips text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
INSERT INTO public.site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_settings FROM anon, authenticated;

-- 2) Matice viditelnosti modulů (feature flags). Neznámé moduly aplikace bere jako 'hidden'.
CREATE TABLE IF NOT EXISTS public.module_settings (
  module_id text PRIMARY KEY CHECK (module_id ~ '^[a-z0-9_]{2,40}$'),
  visibility text NOT NULL DEFAULT 'hidden' CHECK (visibility IN ('public', 'members_only', 'hidden')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
-- Stávající veřejné moduly zůstávají veřejné; nové/budoucí moduly a integrace začínají skryté.
INSERT INTO public.module_settings (module_id, visibility) VALUES
  ('eshop', 'public'), ('pujcovna', 'public'), ('hlasovani', 'public'), ('harmonogram', 'public'),
  ('menza', 'public'), ('mhd', 'public'), ('patroni', 'public'), ('gamifikace', 'public'),
  ('ai', 'hidden'), ('webhooks', 'hidden'), ('public_api', 'hidden')
ON CONFLICT (module_id) DO NOTHING;
ALTER TABLE public.module_settings ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'module_settings' AND policyname = 'module_settings_read') THEN
    CREATE POLICY module_settings_read ON public.module_settings FOR SELECT TO anon, authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'module_settings' AND policyname = 'module_settings_superadmin_write') THEN
    CREATE POLICY module_settings_superadmin_write ON public.module_settings FOR ALL TO authenticated
      USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());
  END IF;
END $$;

-- 3) Typ urgentního banneru.
ALTER TABLE public.banners ADD COLUMN IF NOT EXISTS banner_type text NOT NULL DEFAULT 'info';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'banners_banner_type_check') THEN
    ALTER TABLE public.banners ADD CONSTRAINT banners_banner_type_check CHECK (banner_type IN ('info', 'warning', 'urgent'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_banners_active_created ON public.banners (created_at DESC) WHERE is_active;

-- 4) Verzované GDPR souhlasy (append-only, bez citlivých údajů navíc).
CREATE TABLE IF NOT EXISTS public.gdpr_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type ~ '^[a-z_]{2,40}$'),
  policy_version text NOT NULL CHECK (char_length(policy_version) BETWEEN 1 AND 20),
  granted boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gdpr_consents_user_type_created ON public.gdpr_consents (user_id, consent_type, created_at DESC);
ALTER TABLE public.gdpr_consents ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gdpr_consents' AND policyname = 'gdpr_consents_select_own') THEN
    CREATE POLICY gdpr_consents_select_own ON public.gdpr_consents FOR SELECT TO authenticated USING (user_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gdpr_consents' AND policyname = 'gdpr_consents_insert_own') THEN
    CREATE POLICY gdpr_consents_insert_own ON public.gdpr_consents FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'gdpr_consents' AND policyname = 'gdpr_consents_superadmin_select') THEN
    CREATE POLICY gdpr_consents_superadmin_select ON public.gdpr_consents FOR SELECT TO authenticated USING (public.is_superadmin());
  END IF;
END $$;
REVOKE UPDATE, DELETE ON public.gdpr_consents FROM anon, authenticated;

-- 5) Discord napojení zrušeno: vypnout existující Discord webhooky a skrýt pozvánky (data zůstávají).
DO $$
BEGIN
  IF to_regclass('public.webhook_endpoints') IS NOT NULL THEN
    UPDATE public.webhook_endpoints SET is_active = false, updated_at = now() WHERE kind = 'discord' AND is_active;
  END IF;
  IF to_regclass('public.discord_links') IS NOT NULL THEN
    UPDATE public.discord_links SET is_public = false, updated_at = now() WHERE is_public;
  END IF;
END $$;
