-- =====================================================================
-- Pokročilý ticketing (stavy akce, oddělená kapacita/cena pro členy, early access,
-- týmové přihlášky, +1 doprovod, samoobslužné storno/předání, waitlist s limitem,
-- auto-storno nezaplacených, připomínky s deduplikací) + tajné/veřejné hlasování
-- per rollam (oddělená účast a anonymní lístky s receipt hashem, typy voleb,
-- zdržení se, změna hlasu, přílohy, diskuze, plné moci evidované adminem)
-- + moduly `ticketing_pro` a `wallet` (výchozí stav hidden).
--
-- Vše nové je ve výchozím stavu vypnuté (false / NULL / hidden). Idempotentní.
-- Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261213040000_127_ticketing_voting_wallet.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Moduly (feature flags) – bez vědomého zapnutí správcem nic neběží
-- ---------------------------------------------------------------------
INSERT INTO public.module_settings (module_id, visibility) VALUES
  ('ticketing_pro', 'hidden'),
  ('wallet', 'hidden')
ON CONFLICT (module_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2) Akce: stavový automat a volitelné ticketingové funkce
-- ---------------------------------------------------------------------
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS lifecycle_status text;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS member_capacity integer;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS public_capacity integer;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS member_price_czk numeric(10,2);
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS public_price_czk numeric(10,2);
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS early_access_until timestamptz;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS team_registration_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS team_min_size integer;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS team_max_size integer;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS plus_one_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS self_cancel_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS cancel_deadline_hours integer NOT NULL DEFAULT 24;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS self_transfer_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS payment_due_days integer;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS waitlist_auto_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS waitlist_offer_hours integer NOT NULL DEFAULT 12;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_lifecycle_status_chk') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_lifecycle_status_chk
      CHECK (lifecycle_status IS NULL OR lifecycle_status IN ('draft', 'planned', 'open', 'sold_out', 'ended', 'cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_ticketing_numbers_chk') THEN
    ALTER TABLE public.events ADD CONSTRAINT events_ticketing_numbers_chk CHECK (
      (member_capacity IS NULL OR member_capacity >= 0)
      AND (public_capacity IS NULL OR public_capacity >= 0)
      AND (member_price_czk IS NULL OR member_price_czk >= 0)
      AND (public_price_czk IS NULL OR public_price_czk >= 0)
      AND (team_min_size IS NULL OR team_min_size BETWEEN 1 AND 50)
      AND (team_max_size IS NULL OR team_max_size BETWEEN 1 AND 50)
      AND (team_min_size IS NULL OR team_max_size IS NULL OR team_min_size <= team_max_size)
      AND cancel_deadline_hours BETWEEN 0 AND 8760
      AND (payment_due_days IS NULL OR payment_due_days BETWEEN 1 AND 90)
      AND waitlist_offer_hours BETWEEN 1 AND 168
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_events_lifecycle_date ON public.events (lifecycle_status, date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_events_reminders ON public.events (date) WHERE reminders_enabled = true AND deleted_at IS NULL;

COMMENT ON COLUMN public.events.lifecycle_status IS
  'Stav akce: draft → planned → open → sold_out → ended → cancelled. NULL = odvozeno z publikace a data (původní chování).';
COMMENT ON COLUMN public.events.early_access_until IS
  'Do tohoto okamžiku se mohou registrovat jen členové (přednostní registrace).';

-- ---------------------------------------------------------------------
-- 3) Registrace: management token, týmy, +1, předání, připomínky
-- ---------------------------------------------------------------------
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS manage_token_hash text;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS team_name text;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS team_members jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS plus_one_name text;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS audience text;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS transferred_at timestamptz;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS transfer_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS revoked_qr_tokens text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS reminder_24h_sent_at timestamptz;
ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS reminder_2h_sent_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rsvp_audience_chk') THEN
    ALTER TABLE public.rsvp ADD CONSTRAINT rsvp_audience_chk CHECK (audience IS NULL OR audience IN ('member', 'public'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rsvp_team_members_chk') THEN
    ALTER TABLE public.rsvp ADD CONSTRAINT rsvp_team_members_chk CHECK (jsonb_typeof(team_members) = 'array' AND jsonb_array_length(team_members) <= 50);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS rsvp_manage_token_hash_uidx ON public.rsvp (manage_token_hash) WHERE manage_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS rsvp_waitlist_queue_idx ON public.rsvp (event_id, created_at) WHERE status = 'waitlist';
CREATE INDEX IF NOT EXISTS rsvp_unpaid_idx ON public.rsvp (event_id, created_at) WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS rsvp_reminder_pending_idx ON public.rsvp (event_id)
  WHERE status IN ('confirmed', 'paid') AND (reminder_24h_sent_at IS NULL OR reminder_2h_sent_at IS NULL);
CREATE INDEX IF NOT EXISTS rsvp_revoked_qr_tokens_gin ON public.rsvp USING gin (revoked_qr_tokens);

COMMENT ON COLUMN public.rsvp.manage_token_hash IS
  'SHA-256 tajného odkazu pro samoobslužné storno/předání (samotný token se neukládá).';
COMMENT ON COLUMN public.rsvp.revoked_qr_tokens IS
  'QR tokeny zneplatněné předáním vstupenky – čtečka je odmítne jako „předaná vstupenka“.';

-- ---------------------------------------------------------------------
-- 4) Hlasování: režim, typy voleb, změna hlasu, přílohy, diskuze, týmy
-- ---------------------------------------------------------------------
-- Stávající hlasování zůstanou veřejná (false), nová jsou ve výchozím stavu tajná.
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS is_secret boolean NOT NULL DEFAULT false;
ALTER TABLE public.formal_votes ALTER COLUMN is_secret SET DEFAULT true;
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS vote_type text NOT NULL DEFAULT 'single';
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS max_choices integer;
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS allow_vote_change boolean NOT NULL DEFAULT false;
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS discussion_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.formal_votes ADD COLUMN IF NOT EXISTS eligible_role_id uuid;
-- Plné moci jsou volitelné: nově ve výchozím stavu vypnuté.
ALTER TABLE public.formal_votes ALTER COLUMN allow_proxy SET DEFAULT false;

ALTER TABLE public.formal_votes DROP CONSTRAINT IF EXISTS formal_votes_scope_chk;
ALTER TABLE public.formal_votes ADD CONSTRAINT formal_votes_scope_chk CHECK (eligible_scope IN ('members', 'board', 'team', 'custom'));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'formal_votes_type_chk') THEN
    ALTER TABLE public.formal_votes ADD CONSTRAINT formal_votes_type_chk CHECK (vote_type IN ('single', 'multiple', 'ranked'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'formal_votes_max_choices_chk') THEN
    ALTER TABLE public.formal_votes ADD CONSTRAINT formal_votes_max_choices_chk CHECK (max_choices IS NULL OR max_choices BETWEEN 1 AND 20);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'formal_votes_attachments_chk') THEN
    ALTER TABLE public.formal_votes ADD CONSTRAINT formal_votes_attachments_chk CHECK (jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) <= 20);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'formal_votes_secret_change_chk') THEN
    -- U tajného hlasování nelze hlas měnit (lístek není spojen s voličem).
    ALTER TABLE public.formal_votes ADD CONSTRAINT formal_votes_secret_change_chk CHECK (NOT (is_secret AND allow_vote_change));
  END IF;
END $$;

ALTER TABLE public.formal_vote_settings ADD COLUMN IF NOT EXISTS proxies_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.formal_vote_settings.proxies_enabled IS
  'Globální přepínač „Povolit plné moci (valná hromada)“. Vypnuto = plné moci nelze udělit ani nemají váhu.';

-- Veřejné lístky: více voleb / pořadí / zdržení se.
ALTER TABLE public.formal_vote_ballots ADD COLUMN IF NOT EXISTS option_keys text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.formal_vote_ballots ADD COLUMN IF NOT EXISTS ranked_order text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.formal_vote_ballots ADD COLUMN IF NOT EXISTS abstain boolean NOT NULL DEFAULT false;

-- Tajné hlasování: ŽE hlasoval (zabrání dvojímu hlasu) ...
CREATE TABLE IF NOT EXISTS public.voting_participation (
  poll_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  voted_at timestamptz NOT NULL DEFAULT now(),
  weight integer NOT NULL DEFAULT 1 CHECK (weight >= 1),
  PRIMARY KEY (poll_id, user_id)
);
CREATE INDEX IF NOT EXISTS voting_participation_user_idx ON public.voting_participation (user_id);

-- ... a JAK se hlasovalo – bez user_id. Čas je zaokrouhlen na hodinu (ztěžuje časovou korelaci s účastí).
CREATE TABLE IF NOT EXISTS public.voting_ballots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  option_ids text[] NOT NULL DEFAULT '{}'::text[],
  ranked_order text[] NOT NULL DEFAULT '{}'::text[],
  abstain boolean NOT NULL DEFAULT false,
  weight integer NOT NULL DEFAULT 1 CHECK (weight >= 1),
  receipt_hash text NOT NULL,
  cast_at timestamptz NOT NULL DEFAULT date_trunc('hour', now()),
  CONSTRAINT voting_ballots_receipt_chk CHECK (receipt_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS voting_ballots_receipt_uidx ON public.voting_ballots (receipt_hash);
CREATE INDEX IF NOT EXISTS voting_ballots_poll_idx ON public.voting_ballots (poll_id);

COMMENT ON TABLE public.voting_ballots IS
  'Anonymní lístky tajného hlasování. Záměrně bez vazby na voliče; ověření přes receipt_hash.';

CREATE TABLE IF NOT EXISTS public.formal_vote_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  vote_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  user_id uuid,
  author_name text,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  deleted_at timestamptz,
  deleted_by_email text
);
CREATE INDEX IF NOT EXISTS formal_vote_comments_vote_idx ON public.formal_vote_comments (vote_id, created_at);

-- Neměnnost: lístky, účast a audit jen pro zápis. Výjimka: změna veřejného hlasu uvnitř
-- formal_vote_cast_v2 (transakčně lokální příznak) a kaskádové smazání celého hlasování.
CREATE OR REPLACE FUNCTION public.formal_vote_immutable_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_vote_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'formal_vote_ballots' AND coalesce(current_setting('pupen.formal_vote_change', true), '') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'FORMAL_VOTE_IMMUTABLE: % je pouze pro zápis', TG_TABLE_NAME;
  END IF;
  v_vote_id := CASE WHEN TG_TABLE_NAME IN ('voting_participation', 'voting_ballots') THEN (to_jsonb(OLD)->>'poll_id')::uuid ELSE (to_jsonb(OLD)->>'vote_id')::uuid END;
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM public.formal_votes v WHERE v.id = v_vote_id) THEN
    RAISE EXCEPTION 'FORMAL_VOTE_IMMUTABLE: % je pouze pro zápis', TG_TABLE_NAME;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS voting_participation_immutable ON public.voting_participation;
CREATE TRIGGER voting_participation_immutable
  BEFORE UPDATE OR DELETE ON public.voting_participation
  FOR EACH ROW EXECUTE FUNCTION public.formal_vote_immutable_guard();
DROP TRIGGER IF EXISTS voting_ballots_immutable ON public.voting_ballots;
CREATE TRIGGER voting_ballots_immutable
  BEFORE UPDATE OR DELETE ON public.voting_ballots
  FOR EACH ROW EXECUTE FUNCTION public.formal_vote_immutable_guard();

-- ---------------------------------------------------------------------
-- 5) Výsledek: single / multiple / ranked (Borda), zdržel se vs. nehlasoval
-- ---------------------------------------------------------------------
-- Sjednocený pohled na lístky (veřejné i anonymní) pro výpočet výsledku.
CREATE OR REPLACE FUNCTION public.formal_vote_ballot_rows(p_vote_id uuid)
RETURNS TABLE (weight integer, keys text[], ranked text[], abst boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT b.weight,
         CASE WHEN cardinality(b.option_keys) > 0 THEN b.option_keys WHEN b.abstain THEN '{}'::text[] ELSE ARRAY[b.option_key] END,
         b.ranked_order,
         (b.abstain OR b.option_key = 'abstain')
    FROM public.formal_vote_ballots b WHERE b.vote_id = p_vote_id
  UNION ALL
  SELECT s.weight, s.option_ids, s.ranked_order, (s.abstain OR 'abstain' = ANY (s.option_ids))
    FROM public.voting_ballots s WHERE s.poll_id = p_vote_id;
$$;

CREATE OR REPLACE FUNCTION public.formal_vote_tally(p_vote_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  v_eligible integer;
  v_participation integer;
  v_ballots integer;
  v_abstained integer;
  v_required numeric;
  v_quorum_met boolean;
  v_counts jsonb;
  v_first jsonb := NULL;
  v_nopts integer;
  v_approve integer;
  v_leader text;
  v_leader_weight integer;
  v_tie boolean;
  v_passed boolean;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*) INTO v_eligible FROM public.formal_vote_eligible WHERE vote_id = p_vote_id;
  SELECT count(*) INTO v_nopts FROM jsonb_array_elements(v.options) opt WHERE opt->>'key' <> 'abstain';

  SELECT coalesce(sum(weight), 0), count(*), coalesce(sum(weight) FILTER (WHERE abst), 0)
    INTO v_participation, v_ballots, v_abstained FROM public.formal_vote_ballot_rows(p_vote_id);

  v_required := CASE v.quorum_type
    WHEN 'percent' THEN ceil(v_eligible * v.quorum_value / 100.0)
    WHEN 'absolute' THEN v.quorum_value
    ELSE 0 END;
  v_quorum_met := v_participation >= v_required AND (v.quorum_type = 'none' OR v_participation > 0);

  IF v.vote_type = 'ranked' THEN
    SELECT coalesce(jsonb_object_agg(o.key, coalesce(p.pts, 0)), '{}'::jsonb) INTO v_counts
      FROM (SELECT opt->>'key' AS key FROM jsonb_array_elements(v.options) opt) o
      LEFT JOIN (
        SELECT r.k, sum(t.weight * greatest(v_nopts - r.ord::integer + 1, 0))::integer AS pts
          FROM public.formal_vote_ballot_rows(p_vote_id) t, unnest(t.ranked) WITH ORDINALITY AS r(k, ord)
         WHERE NOT t.abst
         GROUP BY r.k
      ) p ON p.k = o.key;
    SELECT coalesce(jsonb_object_agg(o.key, coalesce(f.w, 0)), '{}'::jsonb) INTO v_first
      FROM (SELECT opt->>'key' AS key FROM jsonb_array_elements(v.options) opt) o
      LEFT JOIN (
        SELECT t.ranked[1] AS k, sum(t.weight)::integer AS w FROM public.formal_vote_ballot_rows(p_vote_id) t
         WHERE NOT t.abst AND cardinality(t.ranked) > 0 GROUP BY t.ranked[1]
      ) f ON f.k = o.key;
  ELSE
    SELECT coalesce(jsonb_object_agg(o.key, coalesce(c.w, 0)), '{}'::jsonb) INTO v_counts
      FROM (SELECT opt->>'key' AS key FROM jsonb_array_elements(v.options) opt) o
      LEFT JOIN (
        SELECT k, sum(t.weight)::integer AS w FROM public.formal_vote_ballot_rows(p_vote_id) t, unnest(t.keys) AS k GROUP BY k
      ) c ON c.k = o.key;
  END IF;

  SELECT key, value::integer INTO v_leader, v_leader_weight
    FROM jsonb_each_text(v_counts) WHERE key <> 'abstain' ORDER BY value::integer DESC, key LIMIT 1;
  SELECT count(*) > 1 INTO v_tie FROM jsonb_each_text(v_counts) WHERE key <> 'abstain' AND value::integer = v_leader_weight;

  v_approve := coalesce((v_counts->>coalesce(v.approval_option_key, ''))::integer, 0);

  v_passed := v_quorum_met AND v_participation > 0 AND CASE v.approval_threshold
    WHEN 'simple_majority' THEN v_approve * 2 > v_participation
    WHEN 'two_thirds' THEN v_approve * 3 >= v_participation * 2
    WHEN 'unanimous' THEN v_approve = v_participation
    WHEN 'plurality' THEN v_leader_weight > 0 AND NOT v_tie
    ELSE false END;

  RETURN jsonb_build_object(
    'eligible', v_eligible,
    'ballots', v_ballots,
    'participation', v_participation,
    'abstained', v_abstained,
    'not_voted', greatest(v_eligible - v_participation, 0),
    'quorum_required', v_required,
    'quorum_met', v_quorum_met,
    'counts', v_counts,
    'first_choice', v_first,
    'vote_type', v.vote_type,
    'is_secret', v.is_secret,
    'approval_option_key', v.approval_option_key,
    'approval_weight', v_approve,
    'leader', CASE WHEN v_tie THEN NULL ELSE v_leader END,
    'tie', coalesce(v_tie, false),
    'passed', coalesce(v_passed, false),
    'computed_at', now()
  );
END;
$$;

-- ---------------------------------------------------------------------
-- 6) Odevzdání hlasu (tajné i veřejné, single/multiple/ranked, změna hlasu)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.formal_vote_cast_v2(
  p_vote_id uuid,
  p_voter_id uuid,
  p_option_keys text[],
  p_ranked text[],
  p_abstain boolean,
  p_receipt_hash text,
  p_ip_hash text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  v_valid text[];
  v_keys text[] := coalesce(p_option_keys, '{}'::text[]);
  v_ranked text[] := coalesce(p_ranked, '{}'::text[]);
  v_abstain boolean := coalesce(p_abstain, false);
  v_proxy_on boolean;
  v_represented uuid[];
  v_weight integer;
  v_ballot_id uuid;
  v_existing uuid;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  IF v.status <> 'published' THEN RAISE EXCEPTION 'VOTE_NOT_OPEN'; END IF;
  IF now() < v.starts_at THEN RAISE EXCEPTION 'VOTE_NOT_STARTED'; END IF;
  IF now() >= v.ends_at THEN RAISE EXCEPTION 'VOTE_ENDED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_voter_id) THEN
    RAISE EXCEPTION 'VOTE_NOT_ELIGIBLE';
  END IF;

  SELECT coalesce(array_agg(opt->>'key'), '{}'::text[]) INTO v_valid FROM jsonb_array_elements(v.options) opt;

  IF v_abstain THEN
    v_keys := CASE WHEN 'abstain' = ANY (v_valid) THEN ARRAY['abstain'] ELSE '{}'::text[] END;
    v_ranked := '{}'::text[];
  ELSIF v.vote_type = 'single' THEN
    IF cardinality(v_keys) <> 1 THEN RAISE EXCEPTION 'VOTE_INVALID_OPTION'; END IF;
    v_ranked := '{}'::text[];
    v_abstain := v_keys[1] = 'abstain';
  ELSIF v.vote_type = 'multiple' THEN
    IF cardinality(v_keys) < 1 THEN RAISE EXCEPTION 'VOTE_INVALID_OPTION'; END IF;
    IF v.max_choices IS NOT NULL AND cardinality(v_keys) > v.max_choices THEN RAISE EXCEPTION 'VOTE_TOO_MANY_CHOICES'; END IF;
    IF 'abstain' = ANY (v_keys) THEN RAISE EXCEPTION 'VOTE_INVALID_OPTION'; END IF;
    v_ranked := '{}'::text[];
  ELSE
    IF cardinality(v_ranked) < 1 OR 'abstain' = ANY (v_ranked) THEN RAISE EXCEPTION 'VOTE_INVALID_OPTION'; END IF;
    v_keys := ARRAY[v_ranked[1]];
  END IF;

  IF EXISTS (SELECT 1 FROM unnest(v_keys || v_ranked) k WHERE NOT (k = ANY (v_valid))) THEN
    RAISE EXCEPTION 'VOTE_INVALID_OPTION';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT k) FROM unnest(v_keys) k) OR (SELECT count(*) <> count(DISTINCT k) FROM unnest(v_ranked) k) THEN
    RAISE EXCEPTION 'VOTE_INVALID_OPTION';
  END IF;

  v_proxy_on := v.allow_proxy AND coalesce((SELECT s.proxies_enabled FROM public.formal_vote_settings s WHERE s.id = 1), false);

  IF v_proxy_on AND EXISTS (
    SELECT 1 FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND grantor_id = p_voter_id AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'VOTE_DELEGATED';
  END IF;

  v_represented := '{}'::uuid[];
  IF v_proxy_on THEN
    SELECT coalesce(array_agg(p.grantor_id ORDER BY p.created_at), '{}'::uuid[]) INTO v_represented
      FROM public.formal_vote_proxies p
      JOIN public.formal_vote_eligible e ON e.vote_id = p.vote_id AND e.user_id = p.grantor_id
     WHERE p.vote_id = p_vote_id AND p.proxy_id = p_voter_id AND p.revoked_at IS NULL;
  END IF;
  v_weight := 1 + coalesce(array_length(v_represented, 1), 0);

  IF v.is_secret THEN
    IF p_receipt_hash IS NULL OR p_receipt_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'VOTE_RECEIPT_INVALID'; END IF;
    INSERT INTO public.voting_participation (poll_id, user_id, weight) VALUES (p_vote_id, p_voter_id, v_weight)
      ON CONFLICT (poll_id, user_id) DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_ALREADY_CAST'; END IF;
    INSERT INTO public.voting_ballots (poll_id, option_ids, ranked_order, abstain, weight, receipt_hash)
      VALUES (p_vote_id, v_keys, v_ranked, v_abstain, v_weight, p_receipt_hash);
    -- Audit bez volby: jen že hlasoval a s jakou vahou.
    INSERT INTO public.formal_vote_audit (vote_id, actor_id, action, details)
      VALUES (p_vote_id, p_voter_id, 'ballot_cast_secret', jsonb_build_object('weight', v_weight, 'represented_count', coalesce(array_length(v_represented, 1), 0)));
    RETURN jsonb_build_object('secret', true, 'receipt_hash', p_receipt_hash, 'weight', v_weight);
  END IF;

  SELECT id INTO v_existing FROM public.formal_vote_ballots WHERE vote_id = p_vote_id AND voter_id = p_voter_id;
  IF FOUND THEN
    IF NOT v.allow_vote_change THEN RAISE EXCEPTION 'VOTE_ALREADY_CAST'; END IF;
    PERFORM set_config('pupen.formal_vote_change', 'on', true);
    DELETE FROM public.formal_vote_ballots WHERE id = v_existing;
    PERFORM set_config('pupen.formal_vote_change', 'off', true);
  END IF;

  INSERT INTO public.formal_vote_ballots (vote_id, voter_id, option_key, option_keys, ranked_order, abstain, weight, represented_user_ids, ip_hash, user_agent)
  VALUES (p_vote_id, p_voter_id, coalesce(v_keys[1], 'abstain'), v_keys, v_ranked, v_abstain, v_weight, v_represented, p_ip_hash, left(p_user_agent, 300))
  RETURNING id INTO v_ballot_id;

  INSERT INTO public.formal_vote_audit (vote_id, actor_id, action, details)
  VALUES (p_vote_id, p_voter_id, CASE WHEN v_existing IS NULL THEN 'ballot_cast' ELSE 'ballot_changed' END, jsonb_build_object(
    'ballot_id', v_ballot_id,
    'replaced_ballot_id', v_existing,
    'option_keys', to_jsonb(v_keys),
    'ranked_order', to_jsonb(v_ranked),
    'abstain', v_abstain,
    'weight', v_weight,
    'represented_user_ids', to_jsonb(v_represented),
    'ip_hash', p_ip_hash
  ));

  RETURN jsonb_build_object('secret', false, 'ballot_id', v_ballot_id, 'weight', v_weight, 'changed', v_existing IS NOT NULL, 'represented', to_jsonb(v_represented));
END;
$$;

-- Původní rozhraní deleguje na novou funkci (tajné hlasování nikdy neuloží jmenovitý lístek).
CREATE OR REPLACE FUNCTION public.formal_vote_cast(
  p_vote_id uuid,
  p_voter_id uuid,
  p_option_key text,
  p_ip_hash text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN public.formal_vote_cast_v2(
    p_vote_id, p_voter_id, ARRAY[p_option_key], '{}'::text[], false,
    encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'),
    p_ip_hash, p_user_agent
  );
END;
$$;

-- ---------------------------------------------------------------------
-- 7) Vyhlášení: rozsah „team“ (RBAC role z app_user_roles)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.formal_vote_publish(p_vote_id uuid, p_actor_id uuid DEFAULT NULL, p_actor_email text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  v_count integer;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  IF v.status <> 'draft' THEN RAISE EXCEPTION 'VOTE_NOT_DRAFT'; END IF;
  IF v.ends_at <= now() THEN RAISE EXCEPTION 'VOTE_WINDOW_IN_PAST'; END IF;

  DELETE FROM public.formal_vote_eligible WHERE vote_id = p_vote_id;

  IF v.eligible_scope = 'members' THEN
    INSERT INTO public.formal_vote_eligible (vote_id, user_id)
    SELECT p_vote_id, p.id FROM public.profiles p
     WHERE p.is_member = true AND (p.member_expires_at IS NULL OR p.member_expires_at > now());
  ELSIF v.eligible_scope = 'board' THEN
    INSERT INTO public.formal_vote_eligible (vote_id, user_id)
    SELECT DISTINCT p_vote_id, p.id FROM public.profiles p
      JOIN public.team_members t ON lower(btrim(t.email)) = lower(btrim(p.email))
     WHERE coalesce(t.is_active, true) = true AND coalesce(btrim(t.email), '') <> '';
  ELSIF v.eligible_scope = 'team' THEN
    INSERT INTO public.formal_vote_eligible (vote_id, user_id)
    SELECT DISTINCT p_vote_id, ur.user_id FROM public.app_user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
     WHERE ur.role_id = v.eligible_role_id;
  ELSE
    INSERT INTO public.formal_vote_eligible (vote_id, user_id)
    SELECT DISTINCT p_vote_id, p.id FROM public.profiles p WHERE p.id = ANY (v.eligible_user_ids);
  END IF;

  SELECT count(*) INTO v_count FROM public.formal_vote_eligible WHERE vote_id = p_vote_id;
  IF v_count = 0 THEN RAISE EXCEPTION 'VOTE_NO_ELIGIBLE'; END IF;

  UPDATE public.formal_votes SET status = 'published', published_at = now(), updated_at = now() WHERE id = p_vote_id;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, actor_email, action, details)
  VALUES (p_vote_id, p_actor_id, p_actor_email, 'vote_published', jsonb_build_object('eligible', v_count, 'scope', v.eligible_scope, 'secret', v.is_secret, 'type', v.vote_type));
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------
-- 8) Plné moci evidované adminem (valná hromada)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.formal_vote_admin_set_proxy(
  p_vote_id uuid, p_grantor_id uuid, p_proxy_id uuid, p_actor_id uuid DEFAULT NULL, p_actor_email text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  g public.formal_vote_settings%ROWTYPE;
  v_max integer;
  v_held integer;
  v_id uuid;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  SELECT * INTO g FROM public.formal_vote_settings WHERE id = 1;
  IF NOT coalesce(g.proxies_enabled, false) OR NOT v.allow_proxy THEN RAISE EXCEPTION 'PROXY_NOT_ALLOWED'; END IF;
  IF v.status <> 'published' OR now() >= v.ends_at THEN RAISE EXCEPTION 'VOTE_NOT_OPEN'; END IF;
  IF p_grantor_id = p_proxy_id THEN RAISE EXCEPTION 'PROXY_SELF'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_grantor_id) THEN RAISE EXCEPTION 'VOTE_NOT_ELIGIBLE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_proxy_id) THEN RAISE EXCEPTION 'PROXY_TARGET_NOT_ELIGIBLE'; END IF;
  -- Nikdo nesmí hlasovat za sebe dvakrát: zmocnitel ani zmocněnec ještě nehlasovali.
  IF EXISTS (SELECT 1 FROM public.formal_vote_ballots WHERE vote_id = p_vote_id AND voter_id = p_grantor_id)
     OR EXISTS (SELECT 1 FROM public.voting_participation WHERE poll_id = p_vote_id AND user_id = p_grantor_id) THEN
    RAISE EXCEPTION 'PROXY_GRANTOR_ALREADY_VOTED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.formal_vote_ballots WHERE vote_id = p_vote_id AND voter_id = p_proxy_id)
     OR EXISTS (SELECT 1 FROM public.voting_participation WHERE poll_id = p_vote_id AND user_id = p_proxy_id) THEN
    RAISE EXCEPTION 'PROXY_HOLDER_ALREADY_VOTED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND proxy_id = p_grantor_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'PROXY_HOLDER_CANNOT_DELEGATE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND grantor_id = p_proxy_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'PROXY_TARGET_DELEGATED';
  END IF;
  v_max := coalesce(v.max_proxies_per_holder, g.max_proxies_per_holder, 2);
  SELECT count(*) INTO v_held FROM public.formal_vote_proxies
   WHERE vote_id = p_vote_id AND proxy_id = p_proxy_id AND revoked_at IS NULL AND grantor_id <> p_grantor_id;
  IF v_held >= v_max THEN RAISE EXCEPTION 'PROXY_LIMIT_REACHED'; END IF;

  UPDATE public.formal_vote_proxies SET revoked_at = now()
   WHERE vote_id = p_vote_id AND grantor_id = p_grantor_id AND revoked_at IS NULL;
  INSERT INTO public.formal_vote_proxies (vote_id, grantor_id, proxy_id) VALUES (p_vote_id, p_grantor_id, p_proxy_id)
  RETURNING id INTO v_id;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, actor_email, action, details)
  VALUES (p_vote_id, p_actor_id, p_actor_email, 'proxy_registered_by_admin', jsonb_build_object('proxy_row_id', v_id, 'grantor_id', p_grantor_id, 'proxy_id', p_proxy_id));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.formal_vote_admin_revoke_proxy(
  p_vote_id uuid, p_grantor_id uuid, p_actor_id uuid DEFAULT NULL, p_actor_email text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_proxy uuid;
BEGIN
  PERFORM 1 FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  SELECT proxy_id INTO v_proxy FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND grantor_id = p_grantor_id AND revoked_at IS NULL;
  IF v_proxy IS NULL THEN RETURN false; END IF;
  -- Po odevzdání hlasu zmocněncem už je váha započtena – plnou moc nelze zpětně odebrat.
  IF EXISTS (SELECT 1 FROM public.formal_vote_ballots WHERE vote_id = p_vote_id AND voter_id = v_proxy)
     OR EXISTS (SELECT 1 FROM public.voting_participation WHERE poll_id = p_vote_id AND user_id = v_proxy) THEN
    RAISE EXCEPTION 'PROXY_HOLDER_ALREADY_VOTED';
  END IF;
  UPDATE public.formal_vote_proxies SET revoked_at = now() WHERE vote_id = p_vote_id AND grantor_id = p_grantor_id AND revoked_at IS NULL;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, actor_email, action, details)
  VALUES (p_vote_id, p_actor_id, p_actor_email, 'proxy_revoked_by_admin', jsonb_build_object('grantor_id', p_grantor_id, 'proxy_id', v_proxy));
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------
-- 9) Oprávnění funkcí a RLS (vše jen přes serverové API se service role)
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.formal_vote_cast_v2(uuid, uuid, text[], text[], boolean, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_cast(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_tally(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_ballot_rows(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_publish(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_admin_set_proxy(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_admin_revoke_proxy(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.formal_vote_cast_v2(uuid, uuid, text[], text[], boolean, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_cast(uuid, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_tally(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_ballot_rows(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_publish(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_admin_set_proxy(uuid, uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_admin_revoke_proxy(uuid, uuid, uuid, text) TO service_role;

ALTER TABLE public.voting_participation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voting_ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_vote_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voting_participation, public.voting_ballots, public.formal_vote_comments FROM anon, authenticated;
GRANT ALL ON public.voting_participation, public.voting_ballots, public.formal_vote_comments TO service_role;

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
