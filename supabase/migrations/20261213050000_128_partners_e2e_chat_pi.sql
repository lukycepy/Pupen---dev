-- =====================================================================
-- Poptávky partnerů, kategorie FAQ, E2E šifrovaný členský chat a znalostní
-- báze Pupen Inteligence (PI) + moduly `partners_portal`, `e2e_chat`,
-- `ai_assistant` (výchozí stav hidden) a RBAC modul `pi`.
--
-- Vše nové je ve výchozím stavu vypnuté. Idempotentní.
-- Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261213050000_128_partners_e2e_chat_pi.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- 1) Moduly (feature flags) ---------------------------------------------------
INSERT INTO public.module_settings (module_id, visibility) VALUES
  ('partners_portal', 'hidden'),
  ('e2e_chat', 'hidden'),
  ('ai_assistant', 'hidden')
ON CONFLICT (module_id) DO NOTHING;

-- 2) RBAC: správa Pupen Inteligence ------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_pi boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_pi boolean NOT NULL DEFAULT false;

-- 3) FAQ: viditelnost a řazení --------------------------------------------------
ALTER TABLE public.faqs ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS idx_faqs_public_sort ON public.faqs (is_public, sort_order);

-- 4) Poptávky spolupráce od partnerů (jen service role) -------------------------
CREATE TABLE IF NOT EXISTS public.partner_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (char_length(email) BETWEEN 5 AND 160),
  organization text CHECK (organization IS NULL OR char_length(organization) <= 160),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 40),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 3000),
  lang text NOT NULL DEFAULT 'cs' CHECK (lang IN ('cs', 'en')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'done', 'spam')),
  ip_hash text,
  handled_by text,
  handled_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_partner_inquiries_created ON public.partner_inquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_partner_inquiries_status ON public.partner_inquiries (status, created_at DESC);
ALTER TABLE public.partner_inquiries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_inquiries FROM anon, authenticated;

-- 5) E2E chat: veřejné klíče (ECDH P-256, JWK) ---------------------------------
CREATE TABLE IF NOT EXISTS public.user_e2e_keys (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  public_key_jwk jsonb NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9A-F]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_e2e_keys_jwk_public_only CHECK (NOT (public_key_jwk ? 'd'))
);
ALTER TABLE public.user_e2e_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_e2e_keys_select ON public.user_e2e_keys;
CREATE POLICY user_e2e_keys_select ON public.user_e2e_keys FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS user_e2e_keys_insert ON public.user_e2e_keys;
CREATE POLICY user_e2e_keys_insert ON public.user_e2e_keys FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS user_e2e_keys_update ON public.user_e2e_keys;
CREATE POLICY user_e2e_keys_update ON public.user_e2e_keys FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS user_e2e_keys_delete ON public.user_e2e_keys;
CREATE POLICY user_e2e_keys_delete ON public.user_e2e_keys FOR DELETE TO authenticated USING (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_e2e_keys TO authenticated;
REVOKE ALL ON public.user_e2e_keys FROM anon;

-- Záloha privátního klíče zašifrovaná heslem uživatele (PBKDF2 + AES-GCM v prohlížeči).
-- Server drží jen šifrovaný blob; čte ho výhradně vlastník.
CREATE TABLE IF NOT EXISTS public.user_e2e_key_backups (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9A-F]{64}$'),
  salt text NOT NULL CHECK (char_length(salt) BETWEEN 16 AND 64),
  iv text NOT NULL CHECK (char_length(iv) BETWEEN 12 AND 32),
  iterations integer NOT NULL CHECK (iterations BETWEEN 100000 AND 5000000),
  ciphertext text NOT NULL CHECK (char_length(ciphertext) BETWEEN 32 AND 8192),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_e2e_key_backups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_e2e_key_backups_own ON public.user_e2e_key_backups;
CREATE POLICY user_e2e_key_backups_own ON public.user_e2e_key_backups FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_e2e_key_backups TO authenticated;
REVOKE ALL ON public.user_e2e_key_backups FROM anon;

-- 6) E2E chat: zprávy – výhradně ciphertext ------------------------------------
CREATE TABLE IF NOT EXISTS public.e2e_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  ciphertext text NOT NULL CHECK (char_length(ciphertext) BETWEEN 16 AND 16384),
  iv text NOT NULL CHECK (char_length(iv) = 16),
  sender_key_fingerprint text NOT NULL CHECK (sender_key_fingerprint ~ '^[0-9A-F]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT e2e_chat_messages_not_self CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_e2e_chat_pair ON public.e2e_chat_messages (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_e2e_chat_recipient ON public.e2e_chat_messages (recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_e2e_chat_sender ON public.e2e_chat_messages (sender_id, created_at DESC);
ALTER TABLE public.e2e_chat_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS e2e_chat_messages_select ON public.e2e_chat_messages;
CREATE POLICY e2e_chat_messages_select ON public.e2e_chat_messages FOR SELECT TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());
DROP POLICY IF EXISTS e2e_chat_messages_insert ON public.e2e_chat_messages;
CREATE POLICY e2e_chat_messages_insert ON public.e2e_chat_messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid());
GRANT SELECT, INSERT ON public.e2e_chat_messages TO authenticated;
REVOKE ALL ON public.e2e_chat_messages FROM anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'e2e_chat_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.e2e_chat_messages;
  END IF;
END $$;

-- 7) Pupen Inteligence: znalostní báze z veřejných dat ----------------------------
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.pi_unaccent(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
SET search_path = extensions, public
AS $$ SELECT extensions.unaccent('extensions.unaccent'::regdictionary, value) $$;

CREATE TABLE IF NOT EXISTS public.pi_knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('event', 'post', 'faq', 'document', 'page')),
  source_id text NOT NULL,
  chunk_no integer NOT NULL DEFAULT 0,
  lang text NOT NULL CHECK (lang IN ('cs', 'en')),
  title text NOT NULL,
  url text NOT NULL,
  content text NOT NULL,
  tsv tsvector,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pi_knowledge_chunks_uniq UNIQUE (source_type, source_id, lang, chunk_no)
);
CREATE INDEX IF NOT EXISTS idx_pi_chunks_tsv ON public.pi_knowledge_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS idx_pi_chunks_lang ON public.pi_knowledge_chunks (lang);

CREATE OR REPLACE FUNCTION public.pi_chunks_tsv_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.tsv :=
    setweight(to_tsvector('simple', public.pi_unaccent(lower(coalesce(NEW.title, '')))), 'A') ||
    setweight(to_tsvector('simple', public.pi_unaccent(lower(coalesce(NEW.content, '')))), 'B');
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_pi_chunks_tsv ON public.pi_knowledge_chunks;
CREATE TRIGGER trg_pi_chunks_tsv BEFORE INSERT OR UPDATE ON public.pi_knowledge_chunks
  FOR EACH ROW EXECUTE FUNCTION public.pi_chunks_tsv_trigger();

ALTER TABLE public.pi_knowledge_chunks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pi_knowledge_chunks FROM anon, authenticated;

-- Full-text vyhledání: websearch_to_tsquery + ts_rank, bez diakritiky.
-- Fallback na OR všech slov, když přísný (AND) dotaz nic nenajde.
CREATE OR REPLACE FUNCTION public.pi_search(q text, p_lang text DEFAULT 'cs', p_limit integer DEFAULT 5)
RETURNS TABLE (id uuid, source_type text, source_id text, title text, url text, content text, rank real)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  clean text := public.pi_unaccent(lower(left(coalesce(q, ''), 500)));
  strict_q tsquery := websearch_to_tsquery('simple', clean);
  loose_q tsquery;
  lim integer := LEAST(GREATEST(coalesce(p_limit, 5), 1), 10);
BEGIN
  RETURN QUERY
    SELECT c.id, c.source_type, c.source_id, c.title, c.url, c.content, ts_rank(c.tsv, strict_q) AS rank
    FROM public.pi_knowledge_chunks c
    WHERE c.tsv @@ strict_q AND (c.lang = p_lang OR p_lang IS NULL)
    ORDER BY rank DESC, c.updated_at DESC
    LIMIT lim;
  IF FOUND THEN RETURN; END IF;

  SELECT string_agg(quote_literal(w) || ':*', ' | ')::tsquery INTO loose_q
  FROM (
    SELECT DISTINCT w FROM regexp_split_to_table(regexp_replace(clean, '[^[:alnum:]]+', ' ', 'g'), '\s+') AS w
    WHERE char_length(w) >= 3
    LIMIT 12
  ) words;
  IF loose_q IS NULL THEN RETURN; END IF;

  RETURN QUERY
    SELECT c.id, c.source_type, c.source_id, c.title, c.url, c.content, ts_rank(c.tsv, loose_q) AS rank
    FROM public.pi_knowledge_chunks c
    WHERE c.tsv @@ loose_q AND (c.lang = p_lang OR p_lang IS NULL)
    ORDER BY rank DESC, c.updated_at DESC
    LIMIT lim;
END $$;
REVOKE ALL ON FUNCTION public.pi_search(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pi_search(text, text, integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
