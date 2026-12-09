-- =====================================================================
-- Vlna 1 – dotažení po testu (3/3)
-- Idempotentní: lze spustit opakovaně.
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < migrations/sandbox/03_wave1_email_and_ro_audit.sql
--
-- 1) Systémový audit naplánovaného zapnutí/vypnutí Read-Only režimu
--    (READ_ONLY_AUTO_ENABLE / READ_ONLY_AUTO_DISABLE v admin_logs, právě jednou i při souběhu).
-- 2) email_settings: dynamická jména odesílatele (sender_names) + předvyplnění funkčních
--    neveřejných hodnot SMTP/IMAP pro pupen.org (BEZ hesel – ta se doplňují v Pupen Control).
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Read-Only: poslední zalogovaný efektivní stav
-- ---------------------------------------------------------------------
ALTER TABLE public.site_public_config ADD COLUMN IF NOT EXISTS read_only_last_logged_active boolean;

-- Výchozí hodnota = aktuální efektivní stav (po nasazení tedy nevznikne falešný AUTO záznam).
UPDATE public.site_public_config
   SET read_only_last_logged_active = public.is_read_only_active()
 WHERE id = 1 AND read_only_last_logged_active IS NULL;

ALTER TABLE public.site_public_config ALTER COLUMN read_only_last_logged_active SET DEFAULT false;

-- Ruční změna (READ_ONLY_ENABLE / DISABLE / SCHEDULE, nouzový endpoint, přímý zápis do DB) synchronizuje
-- read_only_last_logged_active ve stejném UPDATE → systémový sync pak nezaloguje duplicitní AUTO záznam.
-- Samotný sync mění jen read_only_last_logged_active, takže ho tento trigger nepřepíše.
CREATE OR REPLACE FUNCTION public.site_public_config_read_only_mark_logged()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.read_only_mode IS DISTINCT FROM OLD.read_only_mode
     OR NEW.read_only_auto_enable_at IS DISTINCT FROM OLD.read_only_auto_enable_at
     OR NEW.read_only_auto_disable_at IS DISTINCT FROM OLD.read_only_auto_disable_at THEN
    NEW.read_only_last_logged_active :=
      (COALESCE(NEW.read_only_mode, false) OR (NEW.read_only_auto_enable_at IS NOT NULL AND now() >= NEW.read_only_auto_enable_at))
      AND (NEW.read_only_auto_disable_at IS NULL OR now() < NEW.read_only_auto_disable_at);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_site_public_config_read_only_mark_logged ON public.site_public_config;
CREATE TRIGGER trg_site_public_config_read_only_mark_logged
  BEFORE UPDATE ON public.site_public_config
  FOR EACH ROW EXECUTE FUNCTION public.site_public_config_read_only_mark_logged();

-- Atomický sync: podmíněný UPDATE ... WHERE IS DISTINCT FROM ... RETURNING → při souběžných requestech
-- projde jen jeden (ostatní po uvolnění zámku řádku podmínku nesplní) a log se zapíše právě jednou.
CREATE OR REPLACE FUNCTION public.security_read_only_sync_audit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
DECLARE
  v_active boolean := public.is_read_only_active();
  c public.site_public_config%ROWTYPE;
  v_action text;
  v_log_id uuid;
BEGIN
  UPDATE public.site_public_config
     SET read_only_last_logged_active = v_active
   WHERE id = 1
     AND read_only_last_logged_active IS DISTINCT FROM v_active
  RETURNING * INTO c;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('changed', false, 'active', v_active);
  END IF;

  v_action := CASE WHEN v_active THEN 'READ_ONLY_AUTO_ENABLE' ELSE 'READ_ONLY_AUTO_DISABLE' END;

  -- admin_email = 'system' → LogsTab ho řadí pod filtr SYSTÉM.
  INSERT INTO public.admin_logs (admin_email, admin_name, action, target_id, details)
  VALUES (
    'system',
    'Systém (plánovač Read-Only)',
    v_action,
    'site_public_config:read_only',
    jsonb_build_object(
      'before', NOT v_active,
      'after', v_active,
      'source', COALESCE(c.read_only_source, 'schedule'),
      'auto_enable_at', c.read_only_auto_enable_at,
      'auto_disable_at', c.read_only_auto_disable_at,
      'reason_cs', c.read_only_reason_cs,
      'reason_en', c.read_only_reason_en,
      'scheduled_by', c.read_only_enabled_by
    )
  )
  RETURNING id INTO v_log_id;

  RETURN jsonb_build_object('changed', true, 'action', v_action, 'active', v_active, 'log_id', v_log_id);
END;
$$;

REVOKE ALL ON FUNCTION public.security_read_only_sync_audit() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_read_only_sync_audit() TO service_role;

-- Stav doplněn o `last_logged_active`, aby server poznal, že je potřeba sync (bez dalšího dotazu).
CREATE OR REPLACE FUNCTION public.security_read_only_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
SET row_security TO 'off'
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'active', public.is_read_only_active(),
        'manual', c.read_only_mode,
        'scheduled',
          NOT public.is_read_only_active()
          AND c.read_only_auto_enable_at IS NOT NULL
          AND c.read_only_auto_enable_at > now(),
        'reason_cs', c.read_only_reason_cs,
        'reason_en', c.read_only_reason_en,
        'enabled_at', c.read_only_enabled_at,
        'enabled_by', c.read_only_enabled_by,
        'auto_enable_at', c.read_only_auto_enable_at,
        'auto_disable_at', c.read_only_auto_disable_at,
        'source', c.read_only_source,
        'last_logged_active', c.read_only_last_logged_active,
        'server_now', now()
      )
      FROM public.site_public_config c
      WHERE c.id = 1
    ),
    jsonb_build_object('active', false)
  );
$$;

GRANT EXECUTE ON FUNCTION public.security_read_only_status() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2) email_settings: dynamická jména odesílatele + funkční SMTP/IMAP pro pupen.org
-- ---------------------------------------------------------------------
ALTER TABLE public.email_settings ADD COLUMN IF NOT EXISTS sender_names jsonb;

INSERT INTO public.email_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Jen prázdná pole (nepřepisuje ručně nastavené hodnoty); hesla se nedotýká.
UPDATE public.email_settings SET
  smtp_host                    = COALESCE(NULLIF(btrim(smtp_host), ''), 'mail.pupen.org'),
  smtp_port                    = COALESCE(smtp_port, 587),
  smtp_secure                  = COALESCE(smtp_secure, false),          -- 587 = STARTTLS
  smtp_tls_reject_unauthorized = COALESCE(smtp_tls_reject_unauthorized, true),
  smtp_user                    = COALESCE(NULLIF(btrim(smtp_user), ''), 'no-reply@pupen.org'),
  imap_host                    = COALESCE(NULLIF(btrim(imap_host), ''), 'mail.pupen.org'),
  imap_port                    = COALESCE(imap_port, 993),
  imap_secure                  = COALESCE(imap_secure, true),           -- 993 = implicitní TLS
  imap_user                    = COALESCE(NULLIF(btrim(imap_user), ''), 'no-reply@pupen.org'),
  sender_email                 = COALESCE(NULLIF(btrim(sender_email), ''), 'no-reply@pupen.org'),
  sender_name                  = COALESCE(NULLIF(btrim(sender_name), ''), 'Studentský spolek Pupen 🌱'),
  sender_names                 = jsonb_build_object(
                                   'default',    'Studentský spolek Pupen 🌱',
                                   'security',   'Systém Pupen 🌱 - Auth',
                                   'membership', 'Systém Pupen 🌱 - Členství',
                                   'events',     'Systém Pupen 🌱 - Akce',
                                   'newsletter', 'Systém Pupen 🌱 - Novinky',
                                   'finance',    'Systém Pupen 🌱 - Finance',
                                   'trustbox',   'Systém Pupen 🌱 - Schránka důvěry'
                                 ) || COALESCE(sender_names, '{}'::jsonb)
WHERE id = 1;

COMMIT;

NOTIFY pgrst, 'reload schema';
