-- Žádosti o povolení IP z blokovací stránky sandboxu. Idempotentní.
CREATE TABLE IF NOT EXISTS public.ip_whitelist_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address text NOT NULL,
  requester_name text NOT NULL,
  requester_email text,
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ip_whitelist_requests_status_idx ON public.ip_whitelist_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ip_whitelist_requests_ip_idx ON public.ip_whitelist_requests (ip_address, status);
CREATE UNIQUE INDEX IF NOT EXISTS ip_whitelist_requests_one_pending_idx ON public.ip_whitelist_requests (ip_address) WHERE status = 'pending';

-- Jen service role (RLS bez politik).
ALTER TABLE public.ip_whitelist_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ip_whitelist_requests FROM anon, authenticated;

-- Schválení v jedné transakci: zamkne žádost, doplní IP do seznamu (bez duplicit) a označí ji jako vyřízenou.
CREATE OR REPLACE FUNCTION public.approve_ip_whitelist_request(p_id uuid, p_reviewer text)
RETURNS SETOF public.ip_whitelist_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  req public.ip_whitelist_requests;
  ips text[];
BEGIN
  SELECT * INTO req FROM public.ip_whitelist_requests WHERE id = p_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  INSERT INTO public.site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  SELECT sandbox_allowed_ips INTO ips FROM public.site_settings WHERE id = 1 FOR UPDATE;
  IF NOT (req.ip_address = ANY (ips)) THEN
    IF cardinality(ips) >= 200 THEN RAISE EXCEPTION 'LIST_FULL'; END IF;
    UPDATE public.site_settings
      SET sandbox_allowed_ips = array_append(sandbox_allowed_ips, req.ip_address), updated_at = now(), updated_by = p_reviewer
      WHERE id = 1;
  END IF;

  RETURN QUERY
    UPDATE public.ip_whitelist_requests
      SET status = 'approved', reviewed_by = p_reviewer, reviewed_at = now()
      WHERE id = p_id
      RETURNING *;
END $$;
REVOKE ALL ON FUNCTION public.approve_ip_whitelist_request(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_ip_whitelist_request(uuid, text) TO service_role;
