-- Dárkové poukazy, A/B test předmětu newsletteru s vítězem, veřejný archiv newsletterů,
-- zmínky v médiích, redakční kalendář a plánovač příspěvků na sítě, odchozí webhooky a Discord.
-- Všechny nové tabulky jsou dostupné jen přes serverové API (service role); RLS zapnuté bez veřejných politik. Idempotentní.
SET client_min_messages = warning;
BEGIN;

-- Oprávnění nových admin sekcí
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_editorial boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_editorial boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_integrations boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_integrations boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Dárkové poukazy
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gift_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  initial_amount numeric(10,2) NOT NULL,
  balance numeric(10,2) NOT NULL,
  valid_until timestamptz,
  status text NOT NULL DEFAULT 'active',
  recipient_name text,
  note text,
  issued_by_email text,
  cancelled_at timestamptz,
  cancelled_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gift_vouchers_status_chk CHECK (status IN ('active','redeemed','expired','cancelled')),
  CONSTRAINT gift_vouchers_amount_chk CHECK (initial_amount > 0 AND initial_amount <= 100000),
  CONSTRAINT gift_vouchers_balance_chk CHECK (balance >= 0 AND balance <= initial_amount),
  CONSTRAINT gift_vouchers_code_chk CHECK (code ~ '^[A-Z0-9-]{6,40}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS gift_vouchers_code_uq ON public.gift_vouchers (code);
CREATE INDEX IF NOT EXISTS gift_vouchers_status_idx ON public.gift_vouchers (status, created_at DESC);
CREATE INDEX IF NOT EXISTS gift_vouchers_valid_idx ON public.gift_vouchers (valid_until) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.gift_voucher_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.gift_vouchers(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.merch_orders(id) ON DELETE SET NULL,
  amount numeric(10,2) NOT NULL,
  channel text NOT NULL DEFAULT 'eshop',
  actor_email text,
  refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gift_voucher_redemptions_amount_chk CHECK (amount > 0),
  CONSTRAINT gift_voucher_redemptions_channel_chk CHECK (channel IN ('eshop','pos'))
);
CREATE INDEX IF NOT EXISTS gift_voucher_redemptions_voucher_idx ON public.gift_voucher_redemptions (voucher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gift_voucher_redemptions_order_idx ON public.gift_voucher_redemptions (order_id);

ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS voucher_code text;
ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS voucher_czk numeric(10,2) NOT NULL DEFAULT 0;

-- Atomické uplatnění poukazu na objednávku (zámek poukazu i objednávky, odečet min(zůstatek, k úhradě)).
CREATE OR REPLACE FUNCTION public.gift_voucher_apply(p_code text, p_order_id uuid, p_channel text DEFAULT 'eshop', p_actor text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_v public.gift_vouchers%ROWTYPE;
  v_o public.merch_orders%ROWTYPE;
  v_amount numeric(10,2);
  v_total numeric(10,2);
BEGIN
  SELECT * INTO v_v FROM public.gift_vouchers WHERE code = upper(btrim(coalesce(p_code, ''))) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VOUCHER_INVALID'; END IF;
  IF v_v.status = 'active' AND v_v.valid_until IS NOT NULL AND v_v.valid_until < now() THEN
    UPDATE public.gift_vouchers SET status = 'expired', updated_at = now() WHERE id = v_v.id;
    RAISE EXCEPTION 'VOUCHER_EXPIRED';
  END IF;
  IF v_v.status <> 'active' OR v_v.balance <= 0 THEN RAISE EXCEPTION 'VOUCHER_INVALID'; END IF;

  SELECT * INTO v_o FROM public.merch_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_o.voucher_code IS NOT NULL THEN RAISE EXCEPTION 'VOUCHER_ALREADY_APPLIED'; END IF;
  IF v_o.status <> 'pending_payment' THEN RAISE EXCEPTION 'VOUCHER_ORDER_NOT_PAYABLE'; END IF;

  v_amount := least(v_v.balance, v_o.total_czk);
  IF v_amount <= 0 THEN RAISE EXCEPTION 'VOUCHER_NOTHING_TO_PAY'; END IF;
  v_total := v_o.total_czk - v_amount;

  UPDATE public.gift_vouchers
     SET balance = balance - v_amount,
         status = CASE WHEN balance - v_amount <= 0 THEN 'redeemed' ELSE status END,
         updated_at = now()
   WHERE id = v_v.id;

  UPDATE public.merch_orders
     SET total_czk = v_total,
         voucher_code = v_v.code,
         voucher_czk = v_amount,
         status = CASE WHEN v_total <= 0 THEN 'paid' ELSE status END,
         paid_at = CASE WHEN v_total <= 0 THEN now() ELSE paid_at END,
         paid_amount = CASE WHEN v_total <= 0 THEN 0 ELSE paid_amount END,
         updated_at = now()
   WHERE id = v_o.id;

  INSERT INTO public.gift_voucher_redemptions (voucher_id, order_id, amount, channel, actor_email)
  VALUES (v_v.id, v_o.id, v_amount, CASE WHEN p_channel = 'pos' THEN 'pos' ELSE 'eshop' END, p_actor);

  RETURN jsonb_build_object('amount', v_amount, 'balance', v_v.balance - v_amount, 'total', v_total, 'paid', v_total <= 0);
END $$;

-- Zrušení objednávky vrátí odečtenou částku zpět na poukaz.
CREATE OR REPLACE FUNCTION public.gift_voucher_refund_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND coalesce(NEW.voucher_czk, 0) > 0 THEN
    FOR r IN SELECT id, voucher_id, amount FROM public.gift_voucher_redemptions WHERE order_id = NEW.id AND refunded_at IS NULL FOR UPDATE LOOP
      UPDATE public.gift_vouchers
         SET balance = least(initial_amount, balance + r.amount),
             status = CASE WHEN status = 'redeemed' THEN 'active' ELSE status END,
             updated_at = now()
       WHERE id = r.voucher_id;
      UPDATE public.gift_voucher_redemptions SET refunded_at = now() WHERE id = r.id;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gift_voucher_refund_on_cancel_trg ON public.merch_orders;
CREATE TRIGGER gift_voucher_refund_on_cancel_trg AFTER UPDATE OF status ON public.merch_orders
  FOR EACH ROW EXECUTE FUNCTION public.gift_voucher_refund_on_cancel();

-- ---------------------------------------------------------------------
-- Newsletter: A/B test na vzorku s rozesláním vítěze, veřejný archiv
-- ---------------------------------------------------------------------
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS ab_mode text NOT NULL DEFAULT 'split';
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS ab_sample_pct int;
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS ab_winner text;
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS ab_decided_at timestamptz;
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS ab_holdout_count int NOT NULL DEFAULT 0;
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS is_public_archive boolean NOT NULL DEFAULT false;
ALTER TABLE public.newsletter ADD COLUMN IF NOT EXISTS archive_published_at timestamptz;
DO $$ BEGIN
  ALTER TABLE public.newsletter ADD CONSTRAINT newsletter_ab_mode_chk CHECK (ab_mode IN ('split','sample'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.newsletter ADD CONSTRAINT newsletter_ab_winner_chk CHECK (ab_winner IS NULL OR ab_winner IN ('a','b'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.newsletter ADD CONSTRAINT newsletter_ab_sample_chk CHECK (ab_sample_pct IS NULL OR ab_sample_pct BETWEEN 5 AND 45);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS newsletter_public_archive_idx ON public.newsletter (sent_at DESC) WHERE is_public_archive AND sent_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS newsletter_events_variant_idx ON public.newsletter_events (newsletter_id, event_type, variant);

CREATE TABLE IF NOT EXISTS public.newsletter_ab_holdout (
  newsletter_id uuid NOT NULL REFERENCES public.newsletter(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (newsletter_id, email)
);

-- ---------------------------------------------------------------------
-- Zmínky v médiích
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_mentions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  outlet text NOT NULL,
  published_on date NOT NULL,
  url text,
  excerpt text,
  kind text NOT NULL DEFAULT 'online',
  is_visible boolean NOT NULL DEFAULT true,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_mentions_kind_chk CHECK (kind IN ('press','tv','radio','online','czu')),
  CONSTRAINT media_mentions_url_chk CHECK (url IS NULL OR url ~* '^https?://'),
  CONSTRAINT media_mentions_title_chk CHECK (char_length(title) BETWEEN 2 AND 300)
);
CREATE INDEX IF NOT EXISTS media_mentions_public_idx ON public.media_mentions (published_on DESC) WHERE is_visible;

-- ---------------------------------------------------------------------
-- Redakční kalendář a příspěvky na sociální sítě
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.editorial_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'article',
  status text NOT NULL DEFAULT 'idea',
  publish_at timestamptz,
  author_name text,
  owner_email text,
  notes text,
  ref_url text,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT editorial_items_kind_chk CHECK (kind IN ('article','newsletter','event','video','other')),
  CONSTRAINT editorial_items_status_chk CHECK (status IN ('idea','draft','review','scheduled','published')),
  CONSTRAINT editorial_items_title_chk CHECK (char_length(title) BETWEEN 2 AND 300)
);
CREATE INDEX IF NOT EXISTS editorial_items_publish_idx ON public.editorial_items (publish_at);
CREATE INDEX IF NOT EXISTS editorial_items_status_idx ON public.editorial_items (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.social_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  editorial_item_id uuid REFERENCES public.editorial_items(id) ON DELETE SET NULL,
  platforms text[] NOT NULL DEFAULT ARRAY['instagram']::text[],
  body text NOT NULL DEFAULT '',
  hashtags text[] NOT NULL DEFAULT '{}'::text[],
  media_url text,
  status text NOT NULL DEFAULT 'idea',
  scheduled_at timestamptz,
  published_at timestamptz,
  published_url text,
  author_name text,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_posts_status_chk CHECK (status IN ('idea','draft','review','scheduled','published')),
  CONSTRAINT social_posts_platforms_chk CHECK (platforms <@ ARRAY['instagram','facebook','linkedin']::text[] AND cardinality(platforms) >= 1),
  CONSTRAINT social_posts_body_chk CHECK (char_length(body) <= 5000)
);
CREATE INDEX IF NOT EXISTS social_posts_scheduled_idx ON public.social_posts (scheduled_at) WHERE status IN ('draft','review','scheduled');
CREATE INDEX IF NOT EXISTS social_posts_item_idx ON public.social_posts (editorial_item_id);

-- ---------------------------------------------------------------------
-- Odchozí webhooky a Discord
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  url text NOT NULL,
  kind text NOT NULL DEFAULT 'generic',
  secret text,
  events text[] NOT NULL DEFAULT '{}'::text[],
  is_active boolean NOT NULL DEFAULT true,
  last_status int,
  last_error text,
  last_delivery_at timestamptz,
  failure_count int NOT NULL DEFAULT 0,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT webhook_endpoints_kind_chk CHECK (kind IN ('generic','discord')),
  CONSTRAINT webhook_endpoints_url_chk CHECK (url ~* '^https://'),
  CONSTRAINT webhook_endpoints_secret_chk CHECK (kind <> 'generic' OR (secret IS NOT NULL AND char_length(secret) >= 24))
);
CREATE INDEX IF NOT EXISTS webhook_endpoints_active_idx ON public.webhook_endpoints USING gin (events) WHERE is_active;

CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  event text NOT NULL,
  ref_id text,
  ok boolean NOT NULL DEFAULT false,
  status_code int,
  error text,
  duration_ms int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint_idx ON public.webhook_deliveries (endpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_deliveries_created_idx ON public.webhook_deliveries (created_at);

-- Deduplikace: každá událost (např. publikace konkrétní akce) se rozešle jen jednou.
CREATE TABLE IF NOT EXISTS public.webhook_event_log (
  event text NOT NULL,
  ref_id text NOT NULL,
  dispatched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event, ref_id)
);

CREATE TABLE IF NOT EXISTS public.discord_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  description text,
  invite_url text,
  endpoint_id uuid REFERENCES public.webhook_endpoints(id) ON DELETE SET NULL,
  mention_role_id text,
  is_public boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT discord_links_invite_chk CHECK (invite_url IS NULL OR invite_url ~* '^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]+$'),
  CONSTRAINT discord_links_role_chk CHECK (mention_role_id IS NULL OR mention_role_id ~ '^[0-9]{5,25}$')
);
CREATE INDEX IF NOT EXISTS discord_links_endpoint_idx ON public.discord_links (endpoint_id);
CREATE INDEX IF NOT EXISTS discord_links_public_idx ON public.discord_links (sort_order) WHERE is_public;

-- ---------------------------------------------------------------------
-- RLS: přístup výhradně přes serverové API
-- ---------------------------------------------------------------------
ALTER TABLE public.gift_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_voucher_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_ab_holdout ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_mentions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_event_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discord_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.gift_vouchers, public.gift_voucher_redemptions, public.newsletter_ab_holdout, public.media_mentions,
  public.editorial_items, public.social_posts, public.webhook_endpoints, public.webhook_deliveries,
  public.webhook_event_log, public.discord_links FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.gift_voucher_apply(text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gift_voucher_refund_on_cancel() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gift_voucher_apply(text, uuid, text, text) TO service_role;

COMMIT;
