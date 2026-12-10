-- =====================================================================
-- Vlna 2 – Akce, RSVP, Wallet, QR check-in, changelog
-- Idempotentní: lze spustit opakovaně.
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < migrations/sandbox/04_wave2_events_wallet_changelog.sql
--
-- 1) Typy vstupenek v cenových pravidlech (free / member / standard / vip) + snapshot typu v rsvp.
-- 2) Indexy pro vyhledání vstupenky podle QR tokenu (check-in, PDF, Wallet, zrušení).
-- 3) ticket_scan_attempts – log pokusů o odbavení (anti-fraud: opakované skeny, špatné podpisy).
-- 4) Reload schema cache PostgREST.
-- Changelog (data/changelog.json) DB nepotřebuje.
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Typy vstupenek
-- ---------------------------------------------------------------------
ALTER TABLE public.event_price_rules ADD COLUMN IF NOT EXISTS ticket_type text;
UPDATE public.event_price_rules SET ticket_type = 'standard' WHERE ticket_type IS NULL;
ALTER TABLE public.event_price_rules ALTER COLUMN ticket_type SET DEFAULT 'standard';
ALTER TABLE public.event_price_rules ALTER COLUMN ticket_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_price_rules_ticket_type_check'
  ) THEN
    ALTER TABLE public.event_price_rules
      ADD CONSTRAINT event_price_rules_ticket_type_check
      CHECK (ticket_type IN ('free', 'member', 'standard', 'vip'));
  END IF;
  -- Vstupenka „zdarma“ nesmí mít cenu.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_price_rules_free_amount_check'
  ) THEN
    ALTER TABLE public.event_price_rules
      ADD CONSTRAINT event_price_rules_free_amount_check
      CHECK (ticket_type <> 'free' OR coalesce(amount_czk, 0) = 0) NOT VALID;
  END IF;
END $$;

COMMENT ON COLUMN public.event_price_rules.ticket_type IS
  'free = zdarma, member = jen pro členy (sleva), standard, vip = jen při výslovné volbě';

ALTER TABLE public.rsvp ADD COLUMN IF NOT EXISTS ticket_type text;
COMMENT ON COLUMN public.rsvp.ticket_type IS 'Snapshot typu vstupenky z event_price_rules při registraci';

-- ---------------------------------------------------------------------
-- 2) Indexy pro vyhledání podle tokenu
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS rsvp_qr_token_idx ON public.rsvp (qr_token) WHERE qr_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS rsvp_qr_code_idx ON public.rsvp (qr_code) WHERE qr_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS rsvp_event_status_idx ON public.rsvp (event_id, status);

-- ---------------------------------------------------------------------
-- 3) Log pokusů o odbavení (zapisuje jen server přes service role)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ticket_scan_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid REFERENCES public.events(id) ON DELETE CASCADE,
  rsvp_id uuid REFERENCES public.rsvp(id) ON DELETE SET NULL,
  token_hash text,
  result text NOT NULL,
  signature text,
  scanned_by_email text,
  source text,
  ip text,
  user_agent text,
  suspicious boolean NOT NULL DEFAULT false,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS ticket_scan_attempts_event_created_idx ON public.ticket_scan_attempts (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ticket_scan_attempts_token_created_idx ON public.ticket_scan_attempts (token_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS ticket_scan_attempts_suspicious_idx ON public.ticket_scan_attempts (created_at DESC) WHERE suspicious;

-- RLS zapnuté bez politik pro anon/authenticated → přístup jen přes service role (API s requireAdmin).
ALTER TABLE public.ticket_scan_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ticket_scan_attempts FROM anon, authenticated;
GRANT ALL ON public.ticket_scan_attempts TO service_role;

COMMENT ON TABLE public.ticket_scan_attempts IS
  'Pokusy o odbavení vstupenek (výsledek, podpis QR, kdo skenoval). Anti-fraud přehled v Pupen Control → QR.';

COMMIT;

-- ---------------------------------------------------------------------
-- 4) Reload schema cache
-- ---------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
