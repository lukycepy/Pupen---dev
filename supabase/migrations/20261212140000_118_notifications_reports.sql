-- =====================================================================
-- In-app notifikace (zvoneček v /clen a adminu) + modul Přehledy & reporty
--   user_notifications – notifikace pro konkrétního uživatele, dedupe_key brání duplicitám
--   profiles.can_view_reports / can_edit_reports – RBAC modul „reports“
-- Idempotentní.
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_reports boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_reports boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'system',
  title text NOT NULL,
  body text,
  link_url text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_notifications ADD COLUMN IF NOT EXISTS read_at timestamptz;
ALTER TABLE public.user_notifications ADD COLUMN IF NOT EXISTS dedupe_key text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notifications_type_chk') THEN
    ALTER TABLE public.user_notifications ADD CONSTRAINT user_notifications_type_chk
      CHECK (type IN ('event_reminder','loan_overdue','loan_status','checklist_due','badge_earned','moderation','system'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notifications_title_chk') THEN
    ALTER TABLE public.user_notifications ADD CONSTRAINT user_notifications_title_chk
      CHECK (length(btrim(title)) BETWEEN 1 AND 200);
  END IF;
  -- Plný (ne částečný) unikátní klíč, aby šel použít v upsertu přes PostgREST (on_conflict=dedupe_key).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notifications_dedupe_key_key') THEN
    ALTER TABLE public.user_notifications ADD CONSTRAINT user_notifications_dedupe_key_key UNIQUE (dedupe_key);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS user_notifications_user_idx ON public.user_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_notifications_unread_idx ON public.user_notifications (user_id) WHERE NOT is_read;

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_notifications_select_own ON public.user_notifications;
CREATE POLICY user_notifications_select_own ON public.user_notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS user_notifications_update_own ON public.user_notifications;
CREATE POLICY user_notifications_update_own ON public.user_notifications
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Zápis nových notifikací jen ze serveru (service role).
REVOKE INSERT, DELETE ON public.user_notifications FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;

COMMIT;
