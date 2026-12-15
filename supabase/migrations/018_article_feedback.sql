-- 018_article_feedback.sql: WEB-040 hodnocení užitečnosti článků („Pomohl vám tento text? Ano / Ne“).
-- Idempotentní; bez BEGIN/COMMIT. Hlas = HMAC klíč zařízení (bez IP a účtu), tabulka bez policies: jen service role.

create table if not exists public.article_feedback (
  article_id  uuid not null references public.articles (id) on delete cascade,
  voter_key   text not null check (voter_key ~ '^[0-9a-f]{64}$'),
  helpful     boolean not null,
  created_at  timestamptz not null default date_trunc('hour', now()),
  primary key (article_id, voter_key)
);

alter table public.article_feedback enable row level security;
revoke all on public.article_feedback from anon, authenticated;
