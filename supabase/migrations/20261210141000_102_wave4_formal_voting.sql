-- =====================================================================
-- Vlna 4 / 2: Formální spolková hlasování (členská schůze / výbor / per rollam)
-- s kvórem, plnou mocí (zastupitelností) a auditní stopou (#188, #428).
--
--   formal_vote_settings   – globální limity plných mocí (lhůta před začátkem, strop zastoupených)
--   formal_votes           – hlasování (předmět, možnosti, okno, kvórum, práh přijetí)
--   formal_vote_eligible   – snapshot oprávněných voličů při vyhlášení (kvórum se počítá z něj)
--   formal_vote_proxies    – plné moci (zmocnitel → zmocněnec), měnitelné jen do lhůty
--   formal_vote_ballots    – odevzdané hlasy (váha = 1 + počet zastoupených)
--   formal_vote_audit      – append-only auditní záznam (vyhlášení, plné moci, hlasy, uzavření)
--   formal_vote_cast()     – atomické odevzdání hlasu (okno, oprávnění, plné moci, váha)
--   formal_vote_tally()    – průběžný výsledek + usnášeníschopnost
--
-- Přístup jen přes serverové API (service role) po guardu – RBAC modul `voting`.
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210141000_102_wave4_formal_voting.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_voting boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_voting boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Globální nastavení
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.formal_vote_settings (
  id integer PRIMARY KEY DEFAULT 1,
  proxy_deadline_hours integer NOT NULL DEFAULT 24,
  max_proxies_per_holder integer NOT NULL DEFAULT 2,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_email text,
  CONSTRAINT formal_vote_settings_singleton CHECK (id = 1),
  CONSTRAINT formal_vote_settings_deadline_chk CHECK (proxy_deadline_hours BETWEEN 0 AND 720),
  CONSTRAINT formal_vote_settings_max_chk CHECK (max_proxies_per_holder BETWEEN 0 AND 50)
);
INSERT INTO public.formal_vote_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Hlasování
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.formal_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  body text NOT NULL DEFAULT 'per_rollam',
  title text NOT NULL,
  title_en text,
  description text,
  description_en text,
  options jsonb NOT NULL DEFAULT '[{"key":"yes","label":"Pro","label_en":"For"},{"key":"no","label":"Proti","label_en":"Against"},{"key":"abstain","label":"Zdržel/a se","label_en":"Abstain"}]'::jsonb,
  approval_option_key text DEFAULT 'yes',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  quorum_type text NOT NULL DEFAULT 'percent',
  quorum_value numeric(8,2) NOT NULL DEFAULT 50,
  approval_threshold text NOT NULL DEFAULT 'simple_majority',
  eligible_scope text NOT NULL DEFAULT 'members',
  eligible_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  allow_proxy boolean NOT NULL DEFAULT true,
  proxy_deadline_hours integer,
  max_proxies_per_holder integer,
  status text NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  closed_at timestamptz,
  result jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_email text,
  CONSTRAINT formal_votes_body_chk CHECK (body IN ('general_assembly', 'board', 'per_rollam')),
  CONSTRAINT formal_votes_window_chk CHECK (ends_at > starts_at),
  CONSTRAINT formal_votes_quorum_type_chk CHECK (quorum_type IN ('percent', 'absolute', 'none')),
  CONSTRAINT formal_votes_quorum_value_chk CHECK (quorum_value >= 0),
  CONSTRAINT formal_votes_threshold_chk CHECK (approval_threshold IN ('simple_majority', 'two_thirds', 'unanimous', 'plurality')),
  CONSTRAINT formal_votes_scope_chk CHECK (eligible_scope IN ('members', 'board', 'custom')),
  CONSTRAINT formal_votes_status_chk CHECK (status IN ('draft', 'published', 'closed', 'cancelled')),
  CONSTRAINT formal_votes_options_chk CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 20),
  CONSTRAINT formal_votes_proxy_deadline_chk CHECK (proxy_deadline_hours IS NULL OR proxy_deadline_hours BETWEEN 0 AND 720),
  CONSTRAINT formal_votes_max_proxies_chk CHECK (max_proxies_per_holder IS NULL OR max_proxies_per_holder BETWEEN 0 AND 50)
);
CREATE INDEX IF NOT EXISTS formal_votes_status_idx ON public.formal_votes (status, starts_at DESC);

CREATE TABLE IF NOT EXISTS public.formal_vote_eligible (
  vote_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  -- Bez FK na profiles: snapshot musí přežít smazání účtu (jmenovatel kvóra se nesmí měnit).
  user_id uuid NOT NULL,
  PRIMARY KEY (vote_id, user_id)
);
CREATE INDEX IF NOT EXISTS formal_vote_eligible_user_idx ON public.formal_vote_eligible (user_id);

CREATE TABLE IF NOT EXISTS public.formal_vote_proxies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  vote_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  grantor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  proxy_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  revoked_at timestamptz,
  CONSTRAINT formal_vote_proxies_self_chk CHECK (grantor_id <> proxy_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS formal_vote_proxies_active_uidx
  ON public.formal_vote_proxies (vote_id, grantor_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS formal_vote_proxies_holder_idx
  ON public.formal_vote_proxies (vote_id, proxy_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.formal_vote_ballots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vote_id uuid NOT NULL REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  -- Bez FK na profiles: hlas je neměnný a smazání účtu ho nesmí odstranit ani zablokovat.
  voter_id uuid NOT NULL,
  option_key text NOT NULL,
  weight integer NOT NULL DEFAULT 1 CHECK (weight >= 1),
  represented_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  cast_at timestamptz NOT NULL DEFAULT now(),
  ip_hash text,
  user_agent text,
  CONSTRAINT formal_vote_ballots_unique UNIQUE (vote_id, voter_id)
);

CREATE TABLE IF NOT EXISTS public.formal_vote_audit (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  vote_id uuid REFERENCES public.formal_votes(id) ON DELETE CASCADE,
  actor_id uuid,
  actor_email text,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS formal_vote_audit_vote_idx ON public.formal_vote_audit (vote_id, created_at);

-- Hlasy a audit jsou neměnné (výjimkou je kaskádové smazání celého hlasování).
CREATE OR REPLACE FUNCTION public.formal_vote_immutable_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'FORMAL_VOTE_IMMUTABLE: % je pouze pro zápis', TG_TABLE_NAME;
  END IF;
  -- DELETE povolíme jen jako kaskádu ze smazání hlasování (řádek formal_votes už neexistuje)
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM public.formal_votes v WHERE v.id = OLD.vote_id) THEN
    RAISE EXCEPTION 'FORMAL_VOTE_IMMUTABLE: % je pouze pro zápis', TG_TABLE_NAME;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS formal_vote_ballots_immutable ON public.formal_vote_ballots;
CREATE TRIGGER formal_vote_ballots_immutable
  BEFORE UPDATE OR DELETE ON public.formal_vote_ballots
  FOR EACH ROW EXECUTE FUNCTION public.formal_vote_immutable_guard();

DROP TRIGGER IF EXISTS formal_vote_audit_immutable ON public.formal_vote_audit;
CREATE TRIGGER formal_vote_audit_immutable
  BEFORE UPDATE OR DELETE ON public.formal_vote_audit
  FOR EACH ROW EXECUTE FUNCTION public.formal_vote_immutable_guard();

-- ---------------------------------------------------------------------
-- Průběžný výsledek a usnášeníschopnost
-- ---------------------------------------------------------------------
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
  v_required numeric;
  v_quorum_met boolean;
  v_counts jsonb;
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
  SELECT coalesce(sum(weight), 0), count(*) INTO v_participation, v_ballots
    FROM public.formal_vote_ballots WHERE vote_id = p_vote_id;

  v_required := CASE v.quorum_type
    WHEN 'percent' THEN ceil(v_eligible * v.quorum_value / 100.0)
    WHEN 'absolute' THEN v.quorum_value
    ELSE 0 END;
  v_quorum_met := v_participation >= v_required AND (v.quorum_type = 'none' OR v_participation > 0);

  SELECT coalesce(jsonb_object_agg(o.key, coalesce(b.w, 0)), '{}'::jsonb)
    INTO v_counts
    FROM (SELECT opt->>'key' AS key FROM jsonb_array_elements(v.options) opt) o
    LEFT JOIN (
      SELECT option_key, sum(weight)::integer AS w FROM public.formal_vote_ballots
       WHERE vote_id = p_vote_id GROUP BY option_key
    ) b ON b.option_key = o.key;

  SELECT key, value::integer INTO v_leader, v_leader_weight
    FROM jsonb_each_text(v_counts) ORDER BY value::integer DESC, key LIMIT 1;
  SELECT count(*) > 1 INTO v_tie FROM jsonb_each_text(v_counts) WHERE value::integer = v_leader_weight;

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
    'quorum_required', v_required,
    'quorum_met', v_quorum_met,
    'counts', v_counts,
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
-- Odevzdání hlasu (atomicky, se zámkem hlasování)
-- ---------------------------------------------------------------------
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
DECLARE
  v public.formal_votes%ROWTYPE;
  v_represented uuid[];
  v_weight integer;
  v_ballot_id uuid;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  IF v.status <> 'published' THEN RAISE EXCEPTION 'VOTE_NOT_OPEN'; END IF;
  IF now() < v.starts_at THEN RAISE EXCEPTION 'VOTE_NOT_STARTED'; END IF;
  IF now() >= v.ends_at THEN RAISE EXCEPTION 'VOTE_ENDED'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_voter_id) THEN
    RAISE EXCEPTION 'VOTE_NOT_ELIGIBLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v.options) opt WHERE opt->>'key' = p_option_key
  ) THEN
    RAISE EXCEPTION 'VOTE_INVALID_OPTION';
  END IF;

  -- Kdo udělil plnou moc, hlasuje prostřednictvím zmocněnce.
  IF EXISTS (
    SELECT 1 FROM public.formal_vote_proxies
     WHERE vote_id = p_vote_id AND grantor_id = p_voter_id AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'VOTE_DELEGATED';
  END IF;

  IF EXISTS (SELECT 1 FROM public.formal_vote_ballots WHERE vote_id = p_vote_id AND voter_id = p_voter_id) THEN
    RAISE EXCEPTION 'VOTE_ALREADY_CAST';
  END IF;

  SELECT coalesce(array_agg(p.grantor_id ORDER BY p.created_at), '{}'::uuid[])
    INTO v_represented
    FROM public.formal_vote_proxies p
    JOIN public.formal_vote_eligible e ON e.vote_id = p.vote_id AND e.user_id = p.grantor_id
   WHERE p.vote_id = p_vote_id AND p.proxy_id = p_voter_id AND p.revoked_at IS NULL;

  IF NOT v.allow_proxy THEN
    v_represented := '{}'::uuid[];
  END IF;

  v_weight := 1 + coalesce(array_length(v_represented, 1), 0);

  INSERT INTO public.formal_vote_ballots (vote_id, voter_id, option_key, weight, represented_user_ids, ip_hash, user_agent)
  VALUES (p_vote_id, p_voter_id, p_option_key, v_weight, v_represented, p_ip_hash, left(p_user_agent, 300))
  RETURNING id INTO v_ballot_id;

  INSERT INTO public.formal_vote_audit (vote_id, actor_id, action, details)
  VALUES (p_vote_id, p_voter_id, 'ballot_cast', jsonb_build_object(
    'ballot_id', v_ballot_id,
    'option_key', p_option_key,
    'weight', v_weight,
    'represented_user_ids', to_jsonb(v_represented),
    'ip_hash', p_ip_hash
  ));

  RETURN jsonb_build_object('ballot_id', v_ballot_id, 'weight', v_weight, 'represented', to_jsonb(v_represented));
END;
$$;

-- ---------------------------------------------------------------------
-- Vyhlášení (snapshot oprávněných), plné moci, uzavření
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
  ELSE
    INSERT INTO public.formal_vote_eligible (vote_id, user_id)
    SELECT DISTINCT p_vote_id, p.id FROM public.profiles p WHERE p.id = ANY (v.eligible_user_ids);
  END IF;

  SELECT count(*) INTO v_count FROM public.formal_vote_eligible WHERE vote_id = p_vote_id;
  IF v_count = 0 THEN RAISE EXCEPTION 'VOTE_NO_ELIGIBLE'; END IF;

  UPDATE public.formal_votes SET status = 'published', published_at = now(), updated_at = now() WHERE id = p_vote_id;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, actor_email, action, details)
  VALUES (p_vote_id, p_actor_id, p_actor_email, 'vote_published', jsonb_build_object('eligible', v_count, 'scope', v.eligible_scope));
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.formal_vote_set_proxy(p_vote_id uuid, p_grantor_id uuid, p_proxy_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  g public.formal_vote_settings%ROWTYPE;
  v_deadline_hours integer;
  v_max integer;
  v_held integer;
  v_id uuid;
BEGIN
  -- FOR UPDATE serializuje plné moci jednoho hlasování (strop zastoupených bez souběhů).
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  IF v.status <> 'published' THEN RAISE EXCEPTION 'VOTE_NOT_OPEN'; END IF;
  IF NOT v.allow_proxy THEN RAISE EXCEPTION 'PROXY_NOT_ALLOWED'; END IF;
  SELECT * INTO g FROM public.formal_vote_settings WHERE id = 1;
  v_deadline_hours := coalesce(v.proxy_deadline_hours, g.proxy_deadline_hours, 24);
  v_max := coalesce(v.max_proxies_per_holder, g.max_proxies_per_holder, 2);
  IF now() > v.starts_at - make_interval(hours => v_deadline_hours) THEN RAISE EXCEPTION 'PROXY_DEADLINE_PASSED'; END IF;
  IF p_grantor_id = p_proxy_id THEN RAISE EXCEPTION 'PROXY_SELF'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_grantor_id) THEN RAISE EXCEPTION 'VOTE_NOT_ELIGIBLE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.formal_vote_eligible WHERE vote_id = p_vote_id AND user_id = p_proxy_id) THEN RAISE EXCEPTION 'PROXY_TARGET_NOT_ELIGIBLE'; END IF;
  -- Žádné řetězení plných mocí.
  IF EXISTS (SELECT 1 FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND proxy_id = p_grantor_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'PROXY_HOLDER_CANNOT_DELEGATE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.formal_vote_proxies WHERE vote_id = p_vote_id AND grantor_id = p_proxy_id AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'PROXY_TARGET_DELEGATED';
  END IF;
  SELECT count(*) INTO v_held FROM public.formal_vote_proxies
   WHERE vote_id = p_vote_id AND proxy_id = p_proxy_id AND revoked_at IS NULL AND grantor_id <> p_grantor_id;
  IF v_held >= v_max THEN RAISE EXCEPTION 'PROXY_LIMIT_REACHED'; END IF;

  UPDATE public.formal_vote_proxies SET revoked_at = now()
   WHERE vote_id = p_vote_id AND grantor_id = p_grantor_id AND revoked_at IS NULL;
  INSERT INTO public.formal_vote_proxies (vote_id, grantor_id, proxy_id) VALUES (p_vote_id, p_grantor_id, p_proxy_id)
  RETURNING id INTO v_id;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, action, details)
  VALUES (p_vote_id, p_grantor_id, 'proxy_granted', jsonb_build_object('proxy_row_id', v_id, 'proxy_id', p_proxy_id));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.formal_vote_revoke_proxy(p_vote_id uuid, p_grantor_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  g public.formal_vote_settings%ROWTYPE;
  v_deadline_hours integer;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  SELECT * INTO g FROM public.formal_vote_settings WHERE id = 1;
  v_deadline_hours := coalesce(v.proxy_deadline_hours, g.proxy_deadline_hours, 24);
  IF now() > v.starts_at - make_interval(hours => v_deadline_hours) THEN RAISE EXCEPTION 'PROXY_DEADLINE_PASSED'; END IF;
  UPDATE public.formal_vote_proxies SET revoked_at = now()
   WHERE vote_id = p_vote_id AND grantor_id = p_grantor_id AND revoked_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, action, details)
  VALUES (p_vote_id, p_grantor_id, 'proxy_revoked', '{}'::jsonb);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.formal_vote_close(p_vote_id uuid, p_actor_id uuid DEFAULT NULL, p_actor_email text DEFAULT NULL, p_cancel boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.formal_votes%ROWTYPE;
  v_result jsonb;
BEGIN
  SELECT * INTO v FROM public.formal_votes WHERE id = p_vote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOTE_NOT_FOUND'; END IF;
  IF v.status NOT IN ('published', 'draft') THEN RETURN v.result; END IF;
  v_result := public.formal_vote_tally(p_vote_id);
  UPDATE public.formal_votes
     SET status = CASE WHEN p_cancel THEN 'cancelled' ELSE 'closed' END,
         closed_at = now(), result = v_result, updated_at = now()
   WHERE id = p_vote_id;
  INSERT INTO public.formal_vote_audit (vote_id, actor_id, actor_email, action, details)
  VALUES (p_vote_id, p_actor_id, coalesce(p_actor_email, 'system'), CASE WHEN p_cancel THEN 'vote_cancelled' ELSE 'vote_closed' END, coalesce(v_result, '{}'::jsonb));
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.formal_vote_publish(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_set_proxy(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_revoke_proxy(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_close(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.formal_vote_publish(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_set_proxy(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_revoke_proxy(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_close(uuid, uuid, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.formal_vote_cast(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.formal_vote_tally(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.formal_vote_cast(uuid, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.formal_vote_tally(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- RLS: vše jen přes service role (API s guardem)
-- ---------------------------------------------------------------------
ALTER TABLE public.formal_vote_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_vote_eligible ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_vote_proxies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_vote_ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.formal_vote_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.formal_vote_settings, public.formal_votes, public.formal_vote_eligible,
  public.formal_vote_proxies, public.formal_vote_ballots, public.formal_vote_audit FROM anon, authenticated;
GRANT ALL ON public.formal_vote_settings, public.formal_votes, public.formal_vote_eligible,
  public.formal_vote_proxies, public.formal_vote_ballots, public.formal_vote_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.formal_vote_audit_id_seq TO service_role;

COMMENT ON TABLE public.formal_votes IS
  'Formální hlasování spolku (členská schůze / výbor / per rollam). Správa: Pupen Control → Hlasování (RBAC voting).';
COMMENT ON TABLE public.formal_vote_proxies IS
  'Plné moci k hlasování. Měnitelné do lhůty před začátkem (formal_vote_settings.proxy_deadline_hours, případně přepsané u hlasování).';

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
