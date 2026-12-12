-- Anonymní schránka důvěry, jednotný audit log s retencí, koš (soft delete),
-- zabezpečení přihlášení (2FA politika, sessions, username), razítko/podpis do PDF
-- a podpisy u předávacích protokolů půjčovny. Idempotentní.

-- 1) Anonymní schránka důvěry -------------------------------------------------
-- Ověřovací záznamy: e-mail žije max. 5 minut, bez IP a User-Agentu. Anonymní záznamy
-- nepotřebují jméno, proto jméno přestává být povinné (stávající tok ho vyplňuje dál).
ALTER TABLE public.trust_box_verifications ALTER COLUMN first_name DROP NOT NULL;
ALTER TABLE public.trust_box_verifications ALTER COLUMN last_name DROP NOT NULL;
ALTER TABLE public.trust_box_verifications ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'identified';
ALTER TABLE public.trust_box_verifications ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trust_box_verifications_kind_check') THEN
    ALTER TABLE public.trust_box_verifications ADD CONSTRAINT trust_box_verifications_kind_check CHECK (kind IN ('identified', 'anonymous'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_trust_box_verifications_kind_expires ON public.trust_box_verifications (kind, expires_at);

CREATE TABLE IF NOT EXISTS public.trust_box_anon_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL UNIQUE,
  category text NOT NULL DEFAULT 'other' CHECK (category ~ '^[a-z_]{2,30}$'),
  content_enc text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting', 'resolved', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_reporter_at timestamptz NOT NULL DEFAULT now(),
  last_handler_at timestamptz,
  first_response_at timestamptz,
  info_requested_at timestamptz,
  sla_notified_at timestamptz,
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_trust_box_anon_reports_status_created ON public.trust_box_anon_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trust_box_anon_reports_sla ON public.trust_box_anon_reports (created_at) WHERE first_response_at IS NULL AND sla_notified_at IS NULL;

CREATE TABLE IF NOT EXISTS public.trust_box_anon_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.trust_box_anon_reports (id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('reporter', 'handler')),
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'info_request', 'info_response')),
  body_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trust_box_anon_messages_report_created ON public.trust_box_anon_messages (report_id, created_at);

-- Pověřené osoby (max. 2). Bez této role nevidí podněty nikdo, ani superadmin.
CREATE TABLE IF NOT EXISTS public.trust_box_handlers (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text
);
CREATE OR REPLACE FUNCTION public.trust_box_handlers_limit()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('trust_box_handlers_limit'));
  IF (SELECT count(*) FROM public.trust_box_handlers) >= 2 THEN
    RAISE EXCEPTION 'TRUST_BOX_HANDLER_LIMIT' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_trust_box_handlers_limit ON public.trust_box_handlers;
CREATE TRIGGER trg_trust_box_handlers_limit BEFORE INSERT ON public.trust_box_handlers FOR EACH ROW EXECUTE FUNCTION public.trust_box_handlers_limit();

ALTER TABLE public.trust_box_anon_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_box_anon_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_box_handlers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trust_box_anon_reports FROM anon, authenticated;
REVOKE ALL ON public.trust_box_anon_messages FROM anon, authenticated;
REVOKE ALL ON public.trust_box_handlers FROM anon, authenticated;

-- Modul je ve výchozím stavu vypnutý (veřejný formulář se otevře až vědomým zapnutím).
INSERT INTO public.module_settings (module_id, visibility) VALUES ('schranka_anon', 'hidden') ON CONFLICT (module_id) DO NOTHING;

-- 2) Jednotný audit log -------------------------------------------------------
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_type text NOT NULL DEFAULT 'admin';
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS old_value jsonb;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS new_value jsonb;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_actor_type_check') THEN
    ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_actor_type_check CHECK (actor_type IN ('admin', 'member', 'system', 'cron'));
  END IF;
  IF (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_logs' AND column_name = 'entity_id') = 'uuid' THEN
    ALTER TABLE public.audit_logs ALTER COLUMN entity_id TYPE text USING entity_id::text;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_type_created ON public.audit_logs (actor_type, created_at DESC);

-- 3) Singleton nastavení: zálohy audit logu, 2FA politika, razítko a podpis -----------
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS audit_backup_emails text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS audit_retention_last_run_at timestamptz;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS audit_retention_last_error text;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS require_admin_2fa boolean NOT NULL DEFAULT false;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS pdf_attach_stamp boolean NOT NULL DEFAULT false;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS pdf_stamp_path text;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS pdf_signature_path text;

-- 4) Koš (soft delete 30 dní) -------------------------------------------------
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_by text;
CREATE INDEX IF NOT EXISTS idx_events_deleted_at ON public.events (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_posts_deleted_at ON public.posts (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_deleted_at ON public.profiles (deleted_at) WHERE deleted_at IS NOT NULL;

-- Položky v koši nejsou přes anon/authenticated klienta vidět (restriktivní politika navíc ke stávajícím).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'events' AND policyname = 'events_hide_trashed') THEN
    CREATE POLICY events_hide_trashed ON public.events AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (deleted_at IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'posts' AND policyname = 'posts_hide_trashed') THEN
    CREATE POLICY posts_hide_trashed ON public.posts AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (deleted_at IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_hide_trashed') THEN
    CREATE POLICY profiles_hide_trashed ON public.profiles AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (deleted_at IS NULL);
  END IF;
END $$;

-- 5) RBAC: koš a razítko/podpis -------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_trash boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_trash boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_pdf_branding boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_pdf_branding boolean NOT NULL DEFAULT false;

-- 6) Přihlašovací jméno --------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_username_format_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_format_check CHECK (username IS NULL OR username ~ '^[a-z0-9._-]{3,32}$');
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_username_lower ON public.profiles (lower(username)) WHERE username IS NOT NULL;

-- 7) Aktivní přihlášení (vlastní sessions uživatele) ------------------------------
CREATE OR REPLACE FUNCTION public.my_auth_sessions()
RETURNS TABLE (id uuid, created_at timestamptz, updated_at timestamptz, refreshed_at timestamp, user_agent text, ip text, aal text, is_current boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT s.id, s.created_at, s.updated_at, s.refreshed_at, s.user_agent, host(s.ip), s.aal::text,
         s.id::text = coalesce(auth.jwt() ->> 'session_id', '')
  FROM auth.sessions s
  WHERE s.user_id = auth.uid() AND (s.not_after IS NULL OR s.not_after > now())
  ORDER BY coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) DESC
  LIMIT 50;
$$;
CREATE OR REPLACE FUNCTION public.revoke_my_session(p_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  DELETE FROM auth.sessions WHERE id = p_session_id AND user_id = auth.uid() AND id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.my_auth_sessions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_my_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_auth_sessions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_my_session(uuid) TO authenticated;

-- 8) Privátní úložiště razítka a podpisu ---------------------------------------
INSERT INTO storage.buckets (id, name, public) VALUES ('pdf_branding', 'pdf_branding', false) ON CONFLICT (id) DO NOTHING;

-- 9) Předávací / vratné protokoly půjčovny s podpisy ------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_loan_protocols (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.inventory_loans (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('handover', 'return')),
  giver_name text NOT NULL CHECK (char_length(giver_name) BETWEEN 1 AND 120),
  receiver_name text NOT NULL CHECK (char_length(receiver_name) BETWEEN 1 AND 120),
  giver_signature text NOT NULL,
  receiver_signature text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  UNIQUE (loan_id, kind)
);
ALTER TABLE public.inventory_loan_protocols ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_loan_protocols FROM anon, authenticated;
