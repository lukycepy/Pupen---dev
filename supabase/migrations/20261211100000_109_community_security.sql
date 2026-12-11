-- =====================================================================
-- Členská komunita (body, odměny, kudos, dovednosti, wiki) a bezpečnost / GDPR
-- (ověření studentského e-mailu, 48h SLA Schránky důvěry, záznam souhlasů, GDPR lhůty).
-- Idempotentní; tabulky jsou dostupné jen přes API (service role), RLS zapnuté bez politik.
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

-- RBAC sloupce
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_gamification boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_gamification boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_skills boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_skills boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_wiki boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_wiki boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_gdpr boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_gdpr boolean NOT NULL DEFAULT false;

-- Studentský e-mail ČZU
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS czu_email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS czu_email_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS public.czu_email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS czu_email_verifications_user_idx ON public.czu_email_verifications (user_id, created_at DESC);

-- Pupen body
CREATE TABLE IF NOT EXISTS public.point_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delta int NOT NULL,
  reason text NOT NULL,
  ref_type text,
  ref_id uuid,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT point_ledger_delta_chk CHECK (delta <> 0)
);
CREATE INDEX IF NOT EXISTS point_ledger_user_idx ON public.point_ledger (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.rewards_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  title_cs text NOT NULL,
  title_en text,
  description_cs text NOT NULL DEFAULT '',
  description_en text,
  cost_points int NOT NULL,
  stock int,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  CONSTRAINT rewards_catalog_cost_chk CHECK (cost_points > 0),
  CONSTRAINT rewards_catalog_stock_chk CHECK (stock IS NULL OR stock >= 0)
);

CREATE TABLE IF NOT EXISTS public.reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reward_id uuid NOT NULL REFERENCES public.rewards_catalog(id) ON DELETE RESTRICT,
  cost_points int NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  note text,
  decided_at timestamptz,
  decided_by_email text,
  CONSTRAINT reward_redemptions_status_chk CHECK (status IN ('requested', 'approved', 'fulfilled', 'rejected', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS reward_redemptions_user_idx ON public.reward_redemptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reward_redemptions_status_idx ON public.reward_redemptions (status, created_at);

-- Atomická výměna bodů za odměnu (zámek na uživateli brání dvojímu utracení)
CREATE OR REPLACE FUNCTION public.redeem_reward(p_user_id uuid, p_reward_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_reward public.rewards_catalog%ROWTYPE;
  v_balance int;
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('points:' || p_user_id::text));
  SELECT * INTO v_reward FROM public.rewards_catalog WHERE id = p_reward_id FOR UPDATE;
  IF NOT FOUND OR NOT v_reward.is_active THEN RAISE EXCEPTION 'REWARD_NOT_FOUND'; END IF;
  IF v_reward.stock IS NOT NULL AND v_reward.stock <= 0 THEN RAISE EXCEPTION 'REWARD_OUT_OF_STOCK'; END IF;
  SELECT COALESCE(SUM(delta), 0) INTO v_balance FROM public.point_ledger WHERE user_id = p_user_id;
  IF v_balance < v_reward.cost_points THEN RAISE EXCEPTION 'NOT_ENOUGH_POINTS'; END IF;
  INSERT INTO public.reward_redemptions (user_id, reward_id, cost_points) VALUES (p_user_id, p_reward_id, v_reward.cost_points) RETURNING id INTO v_id;
  INSERT INTO public.point_ledger (user_id, delta, reason, ref_type, ref_id)
    VALUES (p_user_id, -v_reward.cost_points, 'Výměna za odměnu: ' || v_reward.title_cs, 'redemption', v_id);
  IF v_reward.stock IS NOT NULL THEN UPDATE public.rewards_catalog SET stock = stock - 1, updated_at = now() WHERE id = p_reward_id; END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.redeem_reward(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Kudos
CREATE TABLE IF NOT EXISTS public.kudos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  from_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message text NOT NULL,
  is_hidden boolean NOT NULL DEFAULT false,
  CONSTRAINT kudos_not_self_chk CHECK (from_user_id <> to_user_id),
  CONSTRAINT kudos_message_chk CHECK (length(btrim(message)) BETWEEN 3 AND 280)
);
CREATE INDEX IF NOT EXISTS kudos_created_idx ON public.kudos (created_at DESC);
CREATE INDEX IF NOT EXISTS kudos_from_idx ON public.kudos (from_user_id, created_at DESC);

-- Skill Matrix
CREATE TABLE IF NOT EXISTS public.member_skills (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  skills text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_skills_gin ON public.member_skills USING gin (skills);

-- Pupen Wiki
CREATE TABLE IF NOT EXISTS public.wiki_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  category text NOT NULL DEFAULT 'Obecné',
  title text NOT NULL,
  content text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'members',
  is_published boolean NOT NULL DEFAULT true,
  updated_by_email text,
  CONSTRAINT wiki_pages_visibility_chk CHECK (visibility IN ('members', 'board')),
  CONSTRAINT wiki_pages_title_chk CHECK (length(btrim(title)) BETWEEN 1 AND 200)
);
CREATE INDEX IF NOT EXISTS wiki_pages_cat_idx ON public.wiki_pages (category, title);

-- Záznam souhlasů a GDPR žádosti
CREATE TABLE IF NOT EXISTS public.consent_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text,
  consent_type text NOT NULL,
  granted boolean NOT NULL,
  version text,
  source text
);
CREATE INDEX IF NOT EXISTS consent_log_user_idx ON public.consent_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS consent_log_type_idx ON public.consent_log (consent_type, created_at DESC);

CREATE TABLE IF NOT EXISTS public.gdpr_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text,
  request_type text NOT NULL DEFAULT 'other',
  status text NOT NULL DEFAULT 'open',
  due_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  handled_at timestamptz,
  handled_by_email text,
  note text,
  reminder_sent_at timestamptz,
  CONSTRAINT gdpr_requests_type_chk CHECK (request_type IN ('export', 'delete', 'rectify', 'restrict', 'object', 'other')),
  CONSTRAINT gdpr_requests_status_chk CHECK (status IN ('open', 'done', 'rejected'))
);
CREATE INDEX IF NOT EXISTS gdpr_requests_status_idx ON public.gdpr_requests (status, due_at);

-- SLA Schránky důvěry: kdy už správci upozornění odešlo
ALTER TABLE public.trust_box_threads ADD COLUMN IF NOT EXISTS sla_alert_sent_at timestamptz;

ALTER TABLE public.czu_email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.point_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rewards_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kudos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wiki_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gdpr_requests ENABLE ROW LEVEL SECURITY;

COMMIT;
NOTIFY pgrst, 'reload schema';
