-- =====================================================================
-- Pupen Inteligence: chytřejší české vyhledávání ve znalostní bázi.
-- Místo přísného AND (websearch_to_tsquery) se hledá OR + prefixy (`slovo:*`)
-- nad klíčovými slovy, která očistí aplikace (lib/ai/pi-text.ts). Skóre = počet
-- shodných slov + shoda v názvu (LIKE / pg_trgm) + ts_rank_cd. Idempotentní.
-- Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261213060000_129_pi_search_keywords.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.pi_search(q text, p_lang text DEFAULT 'cs', p_limit integer DEFAULT 5)
RETURNS TABLE (id uuid, source_type text, source_id text, title text, url text, content text, rank real)
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  WITH words AS (
    SELECT DISTINCT w
    FROM regexp_split_to_table(
      regexp_replace(public.pi_unaccent(lower(left(coalesce(q, ''), 500))), '[^[:alnum:]]+', ' ', 'g'), '\s+'
    ) AS w
    WHERE char_length(w) >= 3
    LIMIT 12
  ),
  query AS (
    SELECT string_agg(quote_literal(w) || ':*', ' | ')::tsquery AS tsq, string_agg(w, ' ') AS phrase FROM words
  ),
  candidates AS (
    SELECT c.id, c.source_type, c.source_id, c.title, c.url, c.content, c.updated_at, c.tsv,
           public.pi_unaccent(lower(c.title)) AS plain_title
    FROM public.pi_knowledge_chunks c
    WHERE c.lang = p_lang OR p_lang IS NULL
  )
  SELECT c.id, c.source_type, c.source_id, c.title, c.url, c.content,
         (
           (SELECT count(*) FROM words w WHERE c.tsv @@ (quote_literal(w.w) || ':*')::tsquery)
           + 0.5 * (SELECT count(*) FROM words w WHERE c.plain_title LIKE '%' || w.w || '%')
           + word_similarity(query.phrase, c.plain_title)
           + ts_rank_cd(c.tsv, query.tsq)
         )::real AS rank
  FROM candidates c CROSS JOIN query
  WHERE query.tsq IS NOT NULL
    AND (c.tsv @@ query.tsq OR word_similarity(query.phrase, c.plain_title) >= 0.45)
  ORDER BY rank DESC, c.updated_at DESC
  LIMIT LEAST(GREATEST(coalesce(p_limit, 5), 1), 10)
$$;
REVOKE ALL ON FUNCTION public.pi_search(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pi_search(text, text, integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
