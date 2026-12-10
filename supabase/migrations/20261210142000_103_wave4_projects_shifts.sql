-- =====================================================================
-- Vlna 4 / 3: Projekty ve vlastních tabulkách + dobrovolnické směny u akcí
-- (#42, #193, #414).
--
--   projects, project_members        – náhrada provizoria v admin_logs (action PROJECT / PROJECT:join)
--   event_shifts                     – směny u akcí (kapacita, čas, role, oprávnění k QR check-inu)
--   event_shift_assignments          – přiřazení na směny
--   event_shift_swaps                – burza směn / přenechání směny jinému členovi
--   event_staff                      – organizátoři a dobrovolníci akce (QR check-in bez admin práv)
--   event_shift_signup()             – atomické přihlášení na směnu (kapacita)
--   event_shift_swap_accept()        – atomické převzetí směny z burzy
--
-- Bezpečná migrace dat z admin_logs: záznamy se kopírují (admin_logs zůstávají beze změny),
-- vazba přes legacy_admin_log_id brání duplicitám při opakovaném spuštění.
-- RBAC: existující modul `projects`, nový modul `shifts`.
--
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210142000_103_wave4_projects_shifts.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_shifts boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_shifts boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Projekty
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'open',
  owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_email text,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  legacy_admin_log_id uuid,
  CONSTRAINT projects_status_chk CHECK (status IN ('open', 'in_progress', 'closed', 'archived')),
  CONSTRAINT projects_title_chk CHECK (length(btrim(title)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS projects_legacy_uidx ON public.projects (legacy_admin_log_id) WHERE legacy_admin_log_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS projects_status_idx ON public.projects (status, created_at DESC);
CREATE INDEX IF NOT EXISTS projects_event_idx ON public.projects (event_id);

CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'pending',
  message text,
  decided_at timestamptz,
  decided_by_email text,
  legacy_admin_log_id uuid,
  CONSTRAINT project_members_role_chk CHECK (role IN ('lead', 'organizer', 'volunteer', 'member')),
  CONSTRAINT project_members_status_chk CHECK (status IN ('pending', 'approved', 'rejected', 'left')),
  CONSTRAINT project_members_unique UNIQUE (project_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS project_members_legacy_uidx ON public.project_members (legacy_admin_log_id) WHERE legacy_admin_log_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS project_members_user_idx ON public.project_members (user_id);

-- Migrace provizorních projektů z admin_logs (jen kopie, zdroj zůstává).
INSERT INTO public.projects (title, description, tags, status, owner_id, created_by_email, created_at, updated_at, legacy_admin_log_id)
SELECT
  left(coalesce(nullif(btrim(l.details->>'title'), ''), 'Projekt'), 200),
  coalesce(l.details->>'description', ''),
  coalesce(ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.details->'tags') = 'array' THEN l.details->'tags' ELSE '[]'::jsonb END)), '{}'::text[]),
  CASE WHEN l.details->>'status' IN ('open', 'in_progress', 'closed', 'archived') THEN l.details->>'status' ELSE 'open' END,
  (SELECT p.id FROM public.profiles p WHERE p.id::text = l.details->'createdBy'->>'id'),
  coalesce(l.details->'createdBy'->>'email', l.admin_email),
  l.created_at,
  coalesce(nullif(l.details->>'updatedAt', '')::timestamptz, l.created_at),
  l.id
FROM public.admin_logs l
WHERE l.action = 'PROJECT'
  AND coalesce(l.details->>'kind', 'project') = 'project'
  AND NOT EXISTS (SELECT 1 FROM public.projects x WHERE x.legacy_admin_log_id = l.id);

INSERT INTO public.project_members (project_id, user_id, role, status, message, created_at, updated_at, legacy_admin_log_id)
SELECT DISTINCT ON (pr.id, pf.id)
  pr.id,
  pf.id,
  'member',
  CASE l.details->>'status' WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END,
  l.details->>'message',
  l.created_at,
  l.created_at,
  l.id
FROM public.admin_logs l
JOIN public.projects pr ON pr.legacy_admin_log_id::text = coalesce(l.target_id, l.details->>'projectId')
JOIN public.profiles pf ON pf.id::text = l.details->'user'->>'id'
WHERE l.action = 'PROJECT:join'
  AND NOT EXISTS (SELECT 1 FROM public.project_members x WHERE x.legacy_admin_log_id = l.id)
  AND NOT EXISTS (SELECT 1 FROM public.project_members x WHERE x.project_id = pr.id AND x.user_id = pf.id)
ORDER BY pr.id, pf.id, l.created_at DESC;

-- ---------------------------------------------------------------------
-- Směny
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  capacity integer NOT NULL DEFAULT 1,
  role text NOT NULL DEFAULT 'volunteer',
  grants_check_in boolean NOT NULL DEFAULT false,
  self_signup boolean NOT NULL DEFAULT true,
  created_by_email text,
  CONSTRAINT event_shifts_window_chk CHECK (ends_at > starts_at),
  CONSTRAINT event_shifts_capacity_chk CHECK (capacity BETWEEN 1 AND 500),
  CONSTRAINT event_shifts_role_chk CHECK (role IN ('organizer', 'volunteer'))
);
CREATE INDEX IF NOT EXISTS event_shifts_event_idx ON public.event_shifts (event_id, starts_at);

CREATE TABLE IF NOT EXISTS public.event_shift_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  shift_id uuid NOT NULL REFERENCES public.event_shifts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'assigned',
  assigned_by_email text,
  note text,
  CONSTRAINT event_shift_assignments_status_chk CHECK (status IN ('assigned', 'transferred', 'cancelled', 'completed', 'no_show'))
);
CREATE UNIQUE INDEX IF NOT EXISTS event_shift_assignments_active_uidx
  ON public.event_shift_assignments (shift_id, user_id) WHERE status IN ('assigned', 'completed');
CREATE INDEX IF NOT EXISTS event_shift_assignments_user_idx ON public.event_shift_assignments (user_id, status);

CREATE TABLE IF NOT EXISTS public.event_shift_swaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  assignment_id uuid NOT NULL REFERENCES public.event_shift_assignments(id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.event_shifts(id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text,
  status text NOT NULL DEFAULT 'open',
  resolved_at timestamptz,
  accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT event_shift_swaps_status_chk CHECK (status IN ('open', 'accepted', 'withdrawn', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS event_shift_swaps_open_uidx ON public.event_shift_swaps (assignment_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS event_shift_swaps_status_idx ON public.event_shift_swaps (status, created_at DESC);

-- ---------------------------------------------------------------------
-- Tým akce (organizátoři / dobrovolníci s přístupem ke QR check-inu)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'volunteer',
  can_check_in boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'manual',
  source_id uuid,
  added_by_email text,
  CONSTRAINT event_staff_role_chk CHECK (role IN ('organizer', 'volunteer')),
  CONSTRAINT event_staff_source_chk CHECK (source IN ('manual', 'project', 'shift')),
  CONSTRAINT event_staff_unique UNIQUE (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS event_staff_user_idx ON public.event_staff (user_id);

-- ---------------------------------------------------------------------
-- Atomické operace
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.event_shift_signup(p_shift_id uuid, p_user_id uuid, p_assigned_by text DEFAULT NULL, p_ignore_capacity boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  s public.event_shifts%ROWTYPE;
  v_taken integer;
  v_id uuid;
BEGIN
  SELECT * INTO s FROM public.event_shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SHIFT_NOT_FOUND'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.event_shift_assignments
     WHERE shift_id = p_shift_id AND user_id = p_user_id AND status IN ('assigned', 'completed')
  ) THEN
    RAISE EXCEPTION 'SHIFT_ALREADY_ASSIGNED';
  END IF;
  SELECT count(*) INTO v_taken FROM public.event_shift_assignments
   WHERE shift_id = p_shift_id AND status IN ('assigned', 'completed');
  IF NOT p_ignore_capacity AND v_taken >= s.capacity THEN
    RAISE EXCEPTION 'SHIFT_FULL';
  END IF;
  INSERT INTO public.event_shift_assignments (shift_id, user_id, status, assigned_by_email)
  VALUES (p_shift_id, p_user_id, 'assigned', p_assigned_by)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.event_shift_swap_accept(p_swap_id uuid, p_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  w public.event_shift_swaps%ROWTYPE;
  a public.event_shift_assignments%ROWTYPE;
  v_new uuid;
BEGIN
  SELECT * INTO w FROM public.event_shift_swaps WHERE id = p_swap_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SWAP_NOT_FOUND'; END IF;
  IF w.status <> 'open' THEN RAISE EXCEPTION 'SWAP_NOT_OPEN'; END IF;
  IF w.from_user_id = p_user_id THEN RAISE EXCEPTION 'SWAP_OWN'; END IF;
  IF w.to_user_id IS NOT NULL AND w.to_user_id <> p_user_id THEN RAISE EXCEPTION 'SWAP_NOT_FOR_YOU'; END IF;

  SELECT * INTO a FROM public.event_shift_assignments WHERE id = w.assignment_id FOR UPDATE;
  IF NOT FOUND OR a.status <> 'assigned' THEN RAISE EXCEPTION 'SWAP_ASSIGNMENT_INVALID'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.event_shift_assignments
     WHERE shift_id = w.shift_id AND user_id = p_user_id AND status IN ('assigned', 'completed')
  ) THEN
    RAISE EXCEPTION 'SHIFT_ALREADY_ASSIGNED';
  END IF;

  UPDATE public.event_shift_assignments SET status = 'transferred', updated_at = now() WHERE id = a.id;
  INSERT INTO public.event_shift_assignments (shift_id, user_id, status, assigned_by_email, note)
  VALUES (w.shift_id, p_user_id, 'assigned', 'swap', 'Převzato z burzy směn')
  RETURNING id INTO v_new;
  UPDATE public.event_shift_swaps
     SET status = 'accepted', resolved_at = now(), accepted_by = p_user_id
   WHERE id = w.id;
  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.event_shift_signup(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.event_shift_swap_accept(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.event_shift_signup(uuid, uuid, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.event_shift_swap_accept(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------
-- RLS: jen přes serverové API (service role) po guardu
-- ---------------------------------------------------------------------
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_shift_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_shift_swaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_staff ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.projects, public.project_members, public.event_shifts, public.event_shift_assignments,
  public.event_shift_swaps, public.event_staff FROM anon, authenticated;
GRANT ALL ON public.projects, public.project_members, public.event_shifts, public.event_shift_assignments,
  public.event_shift_swaps, public.event_staff TO service_role;

COMMENT ON TABLE public.projects IS 'Projekty spolku (dříve admin_logs action=PROJECT). Správa: Pupen Control → Projekty.';
COMMENT ON TABLE public.event_shifts IS 'Dobrovolnické směny u akcí. Správa: Pupen Control → Směny (RBAC shifts).';
COMMENT ON TABLE public.event_staff IS 'Organizátoři a dobrovolníci akce; can_check_in = smí odbavovat vstupenky této akce.';

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
