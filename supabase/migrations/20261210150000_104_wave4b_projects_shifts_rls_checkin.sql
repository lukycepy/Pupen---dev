-- =====================================================================
-- Vlna 4B: projekty + směny – doplnění k migraci 103
--
--   * stavy projektů `paused` / `done` (používalo je provizorium v admin_logs; 103 je při
--     přenosu převáděla na `open`) + oprava již přenesených záznamů podle zdrojového logu
--   * dodatečný (idempotentní) přenos projektů / žádostí z admin_logs, které vznikly po 103
--   * RLS politiky pro čtení přihlášenými uživateli (zápisy jen přes serverové API / service role)
--   * event_checkin_allowed() – smí uživatel odbavovat vstupenky dané akce bez admin práv?
--     (event_staff.can_check_in, nebo aktivní přiřazení na směnu s grants_check_in)
--   * RBAC modul `shifts` – sloupce už přidala 103
--
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210150000_104_wave4b_projects_shifts_rls_checkin.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- Stavy projektů
-- ---------------------------------------------------------------------
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_status_chk;
ALTER TABLE public.projects
  ADD CONSTRAINT projects_status_chk CHECK (status IN ('open', 'in_progress', 'paused', 'done', 'closed', 'archived'));

-- Přenos z admin_logs (stejná logika jako 103 – zachytí záznamy vzniklé mezi 103 a nasazením nového kódu).
INSERT INTO public.projects (title, description, tags, status, owner_id, created_by_email, created_at, updated_at, legacy_admin_log_id)
SELECT
  left(coalesce(nullif(btrim(l.details->>'title'), ''), 'Projekt'), 200),
  coalesce(l.details->>'description', ''),
  coalesce(ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.details->'tags') = 'array' THEN l.details->'tags' ELSE '[]'::jsonb END)), '{}'::text[]),
  CASE WHEN l.details->>'status' IN ('open', 'in_progress', 'paused', 'done', 'closed', 'archived') THEN l.details->>'status' ELSE 'open' END,
  (SELECT p.id FROM public.profiles p WHERE p.id::text = l.details->'createdBy'->>'id'),
  coalesce(l.details->'createdBy'->>'email', l.admin_email),
  l.created_at,
  coalesce(nullif(l.details->>'updatedAt', '')::timestamptz, l.created_at),
  l.id
FROM public.admin_logs l
WHERE l.action = 'PROJECT'
  AND coalesce(l.details->>'kind', 'project') = 'project'
  AND NOT EXISTS (SELECT 1 FROM public.projects x WHERE x.legacy_admin_log_id = l.id);

-- Oprava stavů u projektů přenesených migrací 103 (paused/done tehdy spadly na open).
UPDATE public.projects pr
   SET status = l.details->>'status'
  FROM public.admin_logs l
 WHERE pr.legacy_admin_log_id = l.id
   AND pr.status = 'open'
   AND l.details->>'status' IN ('paused', 'done');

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

-- Zakladatel projektu = schválený vedoucí (jen pokud ještě nemá vlastní řádek).
INSERT INTO public.project_members (project_id, user_id, role, status, decided_at)
SELECT pr.id, pr.owner_id, 'lead', 'approved', pr.created_at
  FROM public.projects pr
 WHERE pr.owner_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.project_members x WHERE x.project_id = pr.id AND x.user_id = pr.owner_id);

-- ---------------------------------------------------------------------
-- Oprávnění k odbavení akce bez admin práv
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.event_checkin_allowed(p_event_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
           SELECT 1 FROM public.event_staff s
            WHERE s.event_id = p_event_id AND s.user_id = p_user_id AND s.can_check_in
         )
      OR EXISTS (
           SELECT 1
             FROM public.event_shift_assignments a
             JOIN public.event_shifts sh ON sh.id = a.shift_id
            WHERE sh.event_id = p_event_id
              AND sh.grants_check_in
              AND a.user_id = p_user_id
              AND a.status IN ('assigned', 'completed')
         );
$$;

REVOKE ALL ON FUNCTION public.event_checkin_allowed(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.event_checkin_allowed(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------
-- RLS: čtení pro přihlášené (UI jde přes API, politiky chrání přímý přístup SDK)
-- ---------------------------------------------------------------------
GRANT SELECT ON public.projects, public.project_members, public.event_shifts, public.event_shift_assignments,
  public.event_shift_swaps, public.event_staff TO authenticated;

-- projects: členové vidí nearchivované projekty, správci modulu vše
DROP POLICY IF EXISTS projects_select_members ON public.projects;
CREATE POLICY projects_select_members ON public.projects
  FOR SELECT TO authenticated
  USING (
    public.has_permission('can_view_projects')
    OR (
      status <> 'archived'
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_member OR p.is_admin))
    )
  );

-- project_members: vlastní žádosti, členové týmu (schválení) vidí tým, správci vše
-- (kontrola členství přes SECURITY DEFINER funkci – přímý dotaz by v politice způsobil rekurzi)
CREATE OR REPLACE FUNCTION public.project_is_approved_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members
     WHERE project_id = p_project_id AND user_id = auth.uid() AND status = 'approved'
  );
$$;
REVOKE ALL ON FUNCTION public.project_is_approved_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_is_approved_member(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS project_members_select ON public.project_members;
CREATE POLICY project_members_select ON public.project_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_permission('can_view_projects')
    OR (status = 'approved' AND public.project_is_approved_member(project_id))
  );

-- event_shifts: směny vidí členové, správci směn vše
DROP POLICY IF EXISTS event_shifts_select ON public.event_shifts;
CREATE POLICY event_shifts_select ON public.event_shifts
  FOR SELECT TO authenticated
  USING (
    public.has_permission('can_view_shifts')
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_member OR p.is_admin))
  );

-- event_shift_assignments: vlastní přiřazení, správci vše
DROP POLICY IF EXISTS event_shift_assignments_select ON public.event_shift_assignments;
CREATE POLICY event_shift_assignments_select ON public.event_shift_assignments
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('can_view_shifts'));

-- event_shift_swaps: otevřené nabídky (veřejné nebo adresované mně), vlastní, správci vše
DROP POLICY IF EXISTS event_shift_swaps_select ON public.event_shift_swaps;
CREATE POLICY event_shift_swaps_select ON public.event_shift_swaps
  FOR SELECT TO authenticated
  USING (
    from_user_id = auth.uid()
    OR to_user_id = auth.uid()
    OR accepted_by = auth.uid()
    OR (status = 'open' AND to_user_id IS NULL AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_member))
    OR public.has_permission('can_view_shifts')
  );

-- event_staff: vlastní řádky, správci směn / akcí vše
DROP POLICY IF EXISTS event_staff_select ON public.event_staff;
CREATE POLICY event_staff_select ON public.event_staff
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('can_view_shifts') OR public.has_permission('can_view_events'));

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
