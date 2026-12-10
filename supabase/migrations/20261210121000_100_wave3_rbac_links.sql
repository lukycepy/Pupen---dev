-- =====================================================================
-- Vlna 3 / 2: RBAC rozšíření + zkracovač odkazů pupen.org/link/[slug]
--   1) RBAC modul `links` (sloupce can_view_links / can_edit_links v profiles)
--   2) app_roles.description + ukázková upravitelná role „KVV FAPPZ“
--   3) short_links + short_link_daily_stats + RPC short_link_register_click
--
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210121000_100_wave3_rbac_links.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- 1) RBAC modul links
-- ---------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_links boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_links boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- 2) Dynamické role: popis + šablona KVV FAPPZ
-- ---------------------------------------------------------------------
ALTER TABLE public.app_roles ADD COLUMN IF NOT EXISTS description text;

-- Ukázková role (upravitelná v Pupen Control → Role). Nevkládá se znovu, pokud
-- role stejného jména existuje – úpravy superadmina se tedy nepřepíšou.
INSERT INTO public.app_roles (name, description, color_hex, permissions)
SELECT
  'KVV FAPPZ',
  'Komise pro vnější vztahy FAPPZ: statistiky webu a komunikace / schvalování článků vůči fakultě.',
  '#0e7490',
  jsonb_build_object(
    'is_admin', true,
    'can_view_analytics', true,
    'can_view_news', true,
    'can_edit_news', true,
    'can_view_blog_mod', true,
    'can_edit_blog_mod', true,
    'can_view_messages', true,
    'can_edit_messages', true,
    'can_view_og_preview', true
  )
WHERE NOT EXISTS (SELECT 1 FROM public.app_roles WHERE lower(name) = lower('KVV FAPPZ'));

-- ---------------------------------------------------------------------
-- 3) Zkracovač odkazů
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.short_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  slug text NOT NULL,
  target_url text NOT NULL,
  title text,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  password_hash text,
  click_count bigint NOT NULL DEFAULT 0,
  last_clicked_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_email text,
  CONSTRAINT short_links_slug_format CHECK (slug ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  CONSTRAINT short_links_target_format CHECK (target_url ~* '^(https?://|/)')
);

-- Slug je unikátní bez ohledu na velikost písmen (/link/Ples == /link/ples).
CREATE UNIQUE INDEX IF NOT EXISTS short_links_slug_lower_uidx ON public.short_links (lower(slug));
CREATE INDEX IF NOT EXISTS short_links_created_idx ON public.short_links (created_at DESC);

CREATE TABLE IF NOT EXISTS public.short_link_daily_stats (
  link_id uuid NOT NULL REFERENCES public.short_links(id) ON DELETE CASCADE,
  day date NOT NULL,
  clicks integer NOT NULL DEFAULT 0,
  PRIMARY KEY (link_id, day)
);

CREATE INDEX IF NOT EXISTS short_link_daily_stats_day_idx ON public.short_link_daily_stats (day);

-- Atomické započtení prokliku (celkem + denní přehled + poslední proklik).
CREATE OR REPLACE FUNCTION public.short_link_register_click(p_link_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.short_links
     SET click_count = click_count + 1,
         last_clicked_at = now()
   WHERE id = p_link_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  INSERT INTO public.short_link_daily_stats (link_id, day, clicks)
  VALUES (p_link_id, (now() AT TIME ZONE 'Europe/Prague')::date, 1)
  ON CONFLICT (link_id, day) DO UPDATE SET clicks = public.short_link_daily_stats.clicks + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.short_link_register_click(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.short_link_register_click(uuid) TO service_role;

-- Přístup jen přes serverové API (service role) po RBAC guardu (requireModulePermission 'links').
-- Hash hesla se tak nikdy nedostane ke klientovi.
ALTER TABLE public.short_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.short_link_daily_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.short_links FROM anon, authenticated;
REVOKE ALL ON public.short_link_daily_stats FROM anon, authenticated;
GRANT ALL ON public.short_links TO service_role;
GRANT ALL ON public.short_link_daily_stats TO service_role;

COMMENT ON TABLE public.short_links IS
  'Zkrácené odkazy pupen.org/link/[slug] (volitelná expirace a heslo). Správa: Pupen Control → Zkracovač (RBAC links).';
COMMENT ON TABLE public.short_link_daily_stats IS
  'Denní počty prokliků zkrácených odkazů (den v časové zóně Europe/Prague).';

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
