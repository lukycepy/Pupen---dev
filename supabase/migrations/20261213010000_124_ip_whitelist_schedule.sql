-- Časový rozvrh IP whitelistu sandboxu. Idempotentní.
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS sandbox_ip_schedule jsonb NOT NULL DEFAULT '{"mode":"always"}'::jsonb;
