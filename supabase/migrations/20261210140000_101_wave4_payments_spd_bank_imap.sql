-- =====================================================================
-- Vlna 4 / 1: QR platby (SPD 1.0), členské příspěvky s VS, dary a IMAP
-- import bankovních avíz pro párování plateb (#357).
--
--   1) payment_settings: IBAN/BIC, příjemce, předvolby darů, výše příspěvku,
--      nastavení IMAP importu bankovních avíz (sloupce imap_* v email_settings
--      zůstávají jediným zdrojem přihlašovacích údajů).
--   2) membership_fee_requests: výzvy k úhradě členského příspěvku (VS → QR).
--   3) bank_email_imports: deduplikační log zpracovaných e-mailů z IMAPu.
--   4) RBAC modul `payments` (bankovní pohyby, ruční synchronizace).
--
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210140000_101_wave4_payments_spd_bank_imap.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- 1) payment_settings
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_settings (
  id integer PRIMARY KEY,
  notification_email text,
  updated_at timestamptz DEFAULT now(),
  bank_account text,
  integration_type text,
  fio_api_token text
);

ALTER TABLE public.payment_settings
  ADD COLUMN IF NOT EXISTS iban text,
  ADD COLUMN IF NOT EXISTS bic text,
  ADD COLUMN IF NOT EXISTS recipient_name text DEFAULT 'Studentský spolek Pupen, z.s.',
  ADD COLUMN IF NOT EXISTS donation_presets jsonb NOT NULL DEFAULT '[100, 200, 500, 1000]'::jsonb,
  ADD COLUMN IF NOT EXISTS donation_vs text,
  ADD COLUMN IF NOT EXISTS donation_message text DEFAULT 'Dar spolku Pupen',
  ADD COLUMN IF NOT EXISTS membership_fee_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS membership_fee_months integer NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS bank_imap_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bank_imap_folder text NOT NULL DEFAULT 'INBOX',
  ADD COLUMN IF NOT EXISTS bank_imap_senders text[] NOT NULL DEFAULT ARRAY['automat@fio.cz']::text[],
  ADD COLUMN IF NOT EXISTS bank_imap_lookback_days integer NOT NULL DEFAULT 14,
  ADD COLUMN IF NOT EXISTS bank_imap_mark_seen boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_settings_fee_months_chk') THEN
    ALTER TABLE public.payment_settings
      ADD CONSTRAINT payment_settings_fee_months_chk CHECK (membership_fee_months BETWEEN 1 AND 60);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_settings_donation_vs_chk') THEN
    ALTER TABLE public.payment_settings
      ADD CONSTRAINT payment_settings_donation_vs_chk CHECK (donation_vs IS NULL OR donation_vs ~ '^[0-9]{0,10}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_settings_lookback_chk') THEN
    ALTER TABLE public.payment_settings
      ADD CONSTRAINT payment_settings_lookback_chk CHECK (bank_imap_lookback_days BETWEEN 1 AND 90);
  END IF;
END $$;

INSERT INTO public.payment_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2) Výzvy k úhradě členského příspěvku
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.membership_fee_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  member_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vs text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'CZK',
  months integer NOT NULL DEFAULT 12 CHECK (months BETWEEN 1 AND 60),
  status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  membership_payment_id uuid REFERENCES public.membership_payments(id) ON DELETE SET NULL,
  CONSTRAINT membership_fee_requests_status_chk CHECK (status IN ('pending', 'paid', 'cancelled')),
  CONSTRAINT membership_fee_requests_vs_chk CHECK (vs ~ '^[0-9]{1,10}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS membership_fee_requests_vs_uidx ON public.membership_fee_requests (vs);
-- Nejvýš jedna otevřená výzva na člena (opakované kliknutí vrací stejný VS).
CREATE UNIQUE INDEX IF NOT EXISTS membership_fee_requests_one_pending_uidx
  ON public.membership_fee_requests (member_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS membership_fee_requests_member_idx ON public.membership_fee_requests (member_id, created_at DESC);

ALTER TABLE public.membership_fee_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.membership_fee_requests FROM anon;
GRANT SELECT ON public.membership_fee_requests TO authenticated;
GRANT ALL ON public.membership_fee_requests TO service_role;

DROP POLICY IF EXISTS membership_fee_requests_own_select ON public.membership_fee_requests;
CREATE POLICY membership_fee_requests_own_select
  ON public.membership_fee_requests FOR SELECT TO authenticated
  USING (member_id = auth.uid() OR public.is_superadmin());

-- ---------------------------------------------------------------------
-- 3) Log importu bankovních avíz z IMAPu (deduplikace + audit běhu)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bank_email_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  run_id uuid REFERENCES public.bank_transactions_runs(id) ON DELETE SET NULL,
  mailbox text NOT NULL DEFAULT 'INBOX',
  uid_validity bigint,
  uid bigint,
  message_id text NOT NULL,
  from_address text,
  subject text,
  received_at timestamptz,
  parser text,
  status text NOT NULL,
  bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  amount numeric(12,2),
  currency text,
  vs text,
  error text,
  CONSTRAINT bank_email_imports_status_chk CHECK (status IN ('imported', 'duplicate', 'ignored', 'unparsed', 'error'))
);

CREATE UNIQUE INDEX IF NOT EXISTS bank_email_imports_message_uidx ON public.bank_email_imports (message_id);
CREATE INDEX IF NOT EXISTS bank_email_imports_created_idx ON public.bank_email_imports (created_at DESC);
CREATE INDEX IF NOT EXISTS bank_email_imports_run_idx ON public.bank_email_imports (run_id);

ALTER TABLE public.bank_email_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_email_imports FROM anon, authenticated;
GRANT ALL ON public.bank_email_imports TO service_role;

CREATE INDEX IF NOT EXISTS bank_transactions_provider_idx ON public.bank_transactions (provider, booked_at DESC);

-- ---------------------------------------------------------------------
-- 4) RBAC modul payments
-- ---------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_payments boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_payments boolean NOT NULL DEFAULT false;

COMMENT ON TABLE public.membership_fee_requests IS
  'Výzvy k úhradě členského příspěvku (VS + QR platba SPD). Párování: /api/cron/bank-matching.';
COMMENT ON TABLE public.bank_email_imports IS
  'Zpracované e-maily bankovních avíz z IMAPu (deduplikace podle Message-ID). Správa: Pupen Control → Bankovní pohyby.';

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
