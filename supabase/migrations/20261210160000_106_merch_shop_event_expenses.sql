-- =====================================================================
-- E-shop merche + ekonomika akcí.
--
--   merch_items, merch_variants          – katalog (produkty, varianty se skladem)
--   merch_orders, merch_order_items      – objednávky s VS (max. 10 číslic, začíná 1) a kódem pro vyzvednutí
--   merch_create_order()                 – atomické vytvoření objednávky + odečtení skladu
--   merch_set_order_status()             – změna stavu (storno vrací sklad, platba ukládá transakci)
--   event_expenses                       – ruční náklady akcí (příjmy se počítají z RSVP)
--
-- RBAC: nový modul `merch`; ekonomika akcí spadá pod modul `events`.
-- Idempotentní. Sandbox:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < supabase/migrations/20261210160000_106_merch_shop_event_expenses.sql
-- =====================================================================

SET client_min_messages = warning;

BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_merch boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_merch boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Katalog
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merch_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  name_cs text NOT NULL,
  name_en text,
  description_cs text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  price_czk numeric(10,2) NOT NULL DEFAULT 0,
  image_url text,
  category text NOT NULL DEFAULT 'other',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT merch_items_name_chk CHECK (length(btrim(name_cs)) BETWEEN 1 AND 200),
  CONSTRAINT merch_items_price_chk CHECK (price_czk >= 0 AND price_czk <= 1000000),
  CONSTRAINT merch_items_category_chk CHECK (category IN ('clothing', 'accessories', 'stationery', 'other'))
);
CREATE INDEX IF NOT EXISTS merch_items_active_idx ON public.merch_items (active, sort_order, created_at);

CREATE TABLE IF NOT EXISTS public.merch_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  item_id uuid NOT NULL REFERENCES public.merch_items(id) ON DELETE CASCADE,
  size text,
  color text,
  stock_qty integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT merch_variants_stock_chk CHECK (stock_qty >= 0)
);
CREATE INDEX IF NOT EXISTS merch_variants_item_idx ON public.merch_variants (item_id, sort_order);

-- ---------------------------------------------------------------------
-- Objednávky
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merch_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  note text,
  lang text NOT NULL DEFAULT 'cs',
  total_czk numeric(10,2) NOT NULL DEFAULT 0,
  variable_symbol text NOT NULL,
  status text NOT NULL DEFAULT 'pending_payment',
  pickup_code text NOT NULL,
  paid_amount numeric(10,2),
  paid_at timestamptz,
  ready_at timestamptz,
  picked_up_at timestamptz,
  cancelled_at timestamptz,
  stock_released boolean NOT NULL DEFAULT false,
  bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  status_changed_by text,
  CONSTRAINT merch_orders_status_chk CHECK (status IN ('pending_payment', 'paid', 'ready_for_pickup', 'picked_up', 'cancelled')),
  CONSTRAINT merch_orders_vs_chk CHECK (variable_symbol ~ '^[0-9]{1,10}$'),
  CONSTRAINT merch_orders_total_chk CHECK (total_czk >= 0),
  CONSTRAINT merch_orders_lang_chk CHECK (lang IN ('cs', 'en'))
);
CREATE UNIQUE INDEX IF NOT EXISTS merch_orders_vs_uidx ON public.merch_orders (variable_symbol);
CREATE UNIQUE INDEX IF NOT EXISTS merch_orders_pickup_uidx ON public.merch_orders (pickup_code);
CREATE UNIQUE INDEX IF NOT EXISTS merch_orders_bank_tx_uidx ON public.merch_orders (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS merch_orders_status_idx ON public.merch_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS merch_orders_user_idx ON public.merch_orders (user_id);

CREATE TABLE IF NOT EXISTS public.merch_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.merch_orders(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.merch_items(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.merch_variants(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  variant_label text,
  unit_price numeric(10,2) NOT NULL,
  qty integer NOT NULL,
  CONSTRAINT merch_order_items_qty_chk CHECK (qty BETWEEN 1 AND 50)
);
CREATE INDEX IF NOT EXISTS merch_order_items_order_idx ON public.merch_order_items (order_id);

-- ---------------------------------------------------------------------
-- Atomické vytvoření objednávky: p_items = [{"variant_id": uuid, "qty": int}, ...]
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.merch_create_order(
  p_customer_name text,
  p_customer_email text,
  p_note text,
  p_user_id uuid,
  p_lang text,
  p_items jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_total numeric(10,2) := 0;
  v_vs text;
  v_pickup text;
  v_line record;
  v_attempt int;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'MERCH_EMPTY_CART';
  END IF;
  IF jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'MERCH_TOO_MANY_ITEMS';
  END IF;

  -- Zamknout varianty ve stabilním pořadí (bez deadlocků při souběžných objednávkách).
  PERFORM 1 FROM public.merch_variants v
   WHERE v.id IN (SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(p_items) e)
   ORDER BY v.id
   FOR UPDATE;

  FOR v_line IN
    SELECT (e->>'variant_id')::uuid AS variant_id, sum((e->>'qty')::int)::int AS qty
      FROM jsonb_array_elements(p_items) e
     GROUP BY 1
  LOOP
    IF v_line.qty IS NULL OR v_line.qty < 1 OR v_line.qty > 50 THEN
      RAISE EXCEPTION 'MERCH_INVALID_QTY';
    END IF;
    PERFORM 1 FROM public.merch_variants v JOIN public.merch_items i ON i.id = v.item_id
     WHERE v.id = v_line.variant_id AND v.active AND i.active;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'MERCH_VARIANT_UNAVAILABLE';
    END IF;
    UPDATE public.merch_variants SET stock_qty = stock_qty - v_line.qty, updated_at = now()
     WHERE id = v_line.variant_id AND stock_qty >= v_line.qty;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'MERCH_OUT_OF_STOCK';
    END IF;
  END LOOP;

  FOR v_attempt IN 1..20 LOOP
    v_vs := '1' || lpad((floor(random() * 1000000000))::bigint::text, 9, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.merch_orders WHERE variable_symbol = v_vs);
    IF v_attempt = 20 THEN RAISE EXCEPTION 'MERCH_VS_FAILED'; END IF;
  END LOOP;
  FOR v_attempt IN 1..20 LOOP
    v_pickup := '';
    FOR i IN 1..6 LOOP
      v_pickup := v_pickup || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.merch_orders WHERE pickup_code = v_pickup);
    IF v_attempt = 20 THEN RAISE EXCEPTION 'MERCH_PICKUP_FAILED'; END IF;
  END LOOP;

  INSERT INTO public.merch_orders (user_id, customer_name, customer_email, note, lang, variable_symbol, pickup_code)
  VALUES (p_user_id, left(btrim(p_customer_name), 200), lower(btrim(p_customer_email)), nullif(left(btrim(coalesce(p_note, '')), 2000), ''),
          CASE WHEN p_lang = 'en' THEN 'en' ELSE 'cs' END, v_vs, v_pickup)
  RETURNING id INTO v_order_id;

  INSERT INTO public.merch_order_items (order_id, item_id, variant_id, item_name, variant_label, unit_price, qty)
  SELECT v_order_id, i.id, v.id,
         CASE WHEN p_lang = 'en' THEN coalesce(nullif(i.name_en, ''), i.name_cs) ELSE i.name_cs END,
         nullif(concat_ws(' / ', nullif(v.size, ''), nullif(v.color, '')), ''),
         i.price_czk, l.qty
    FROM (SELECT (e->>'variant_id')::uuid AS variant_id, sum((e->>'qty')::int)::int AS qty
            FROM jsonb_array_elements(p_items) e GROUP BY 1) l
    JOIN public.merch_variants v ON v.id = l.variant_id
    JOIN public.merch_items i ON i.id = v.item_id;

  SELECT coalesce(sum(unit_price * qty), 0) INTO v_total FROM public.merch_order_items WHERE order_id = v_order_id;
  UPDATE public.merch_orders SET total_czk = v_total WHERE id = v_order_id;

  RETURN jsonb_build_object('id', v_order_id, 'variable_symbol', v_vs, 'pickup_code', v_pickup, 'total_czk', v_total);
END;
$$;

-- ---------------------------------------------------------------------
-- Změna stavu objednávky (admin i bankovní párování).
-- Storno vrátí sklad (jen jednou), ze storna už se nelze vrátit.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.merch_set_order_status(
  p_order_id uuid,
  p_status text,
  p_actor text DEFAULT NULL,
  p_bank_transaction_id uuid DEFAULT NULL,
  p_paid_amount numeric DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.merch_orders%ROWTYPE;
BEGIN
  IF p_status NOT IN ('pending_payment', 'paid', 'ready_for_pickup', 'picked_up', 'cancelled') THEN
    RAISE EXCEPTION 'MERCH_INVALID_STATUS';
  END IF;
  SELECT * INTO v_order FROM public.merch_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MERCH_ORDER_NOT_FOUND'; END IF;
  IF v_order.status = 'cancelled' AND p_status <> 'cancelled' THEN RAISE EXCEPTION 'MERCH_ORDER_CANCELLED'; END IF;

  IF p_status = 'cancelled' AND NOT v_order.stock_released THEN
    UPDATE public.merch_variants v SET stock_qty = v.stock_qty + x.qty, updated_at = now()
      FROM (SELECT variant_id, sum(qty)::int AS qty FROM public.merch_order_items
             WHERE order_id = p_order_id AND variant_id IS NOT NULL GROUP BY variant_id) x
     WHERE v.id = x.variant_id;
  END IF;

  UPDATE public.merch_orders SET
    status = p_status,
    updated_at = now(),
    status_changed_by = coalesce(p_actor, status_changed_by),
    stock_released = stock_released OR p_status = 'cancelled',
    paid_at = CASE WHEN p_status IN ('paid', 'ready_for_pickup', 'picked_up') THEN coalesce(paid_at, now())
                   WHEN p_status = 'pending_payment' THEN NULL ELSE paid_at END,
    paid_amount = CASE WHEN p_paid_amount IS NOT NULL THEN p_paid_amount
                       WHEN p_status IN ('paid', 'ready_for_pickup', 'picked_up') THEN coalesce(paid_amount, total_czk)
                       WHEN p_status = 'pending_payment' THEN NULL ELSE paid_amount END,
    bank_transaction_id = coalesce(p_bank_transaction_id, bank_transaction_id),
    ready_at = CASE WHEN p_status = 'ready_for_pickup' THEN coalesce(ready_at, now()) ELSE ready_at END,
    picked_up_at = CASE WHEN p_status = 'picked_up' THEN coalesce(picked_up_at, now()) ELSE picked_up_at END,
    cancelled_at = CASE WHEN p_status = 'cancelled' THEN coalesce(cancelled_at, now()) ELSE cancelled_at END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.merch_create_order(text, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.merch_set_order_status(uuid, text, text, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merch_create_order(text, text, text, uuid, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.merch_set_order_status(uuid, text, text, uuid, numeric) TO service_role;

-- ---------------------------------------------------------------------
-- Ekonomika akcí: ruční náklady
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'other',
  description text NOT NULL DEFAULT '',
  amount_czk numeric(10,2) NOT NULL,
  spent_on date NOT NULL DEFAULT current_date,
  receipt_url text,
  created_by_email text,
  CONSTRAINT event_expenses_category_chk CHECK (category IN ('venue', 'food', 'drinks', 'material', 'transport', 'marketing', 'performers', 'fees', 'other')),
  CONSTRAINT event_expenses_amount_chk CHECK (amount_czk >= 0 AND amount_czk <= 100000000)
);
CREATE INDEX IF NOT EXISTS event_expenses_event_idx ON public.event_expenses (event_id, spent_on);

-- ---------------------------------------------------------------------
-- RLS: jen přes serverové API (service role) po guardu
-- ---------------------------------------------------------------------
ALTER TABLE public.merch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merch_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merch_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merch_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_expenses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.merch_items, public.merch_variants, public.merch_orders, public.merch_order_items, public.event_expenses
  FROM anon, authenticated;
GRANT ALL ON public.merch_items, public.merch_variants, public.merch_orders, public.merch_order_items, public.event_expenses
  TO service_role;

COMMENT ON TABLE public.merch_items IS 'E-shop merche: produkty. Správa: Pupen Control → Merch (RBAC merch).';
COMMENT ON TABLE public.merch_orders IS 'Objednávky merche; VS začíná 1 (10 číslic), páruje se v /api/cron/bank-matching.';
COMMENT ON TABLE public.event_expenses IS 'Ruční náklady akce pro sekci Ekonomika (RBAC events).';

DO $$
BEGIN
  IF to_regprocedure('public.security_apply_read_only_policies()') IS NOT NULL THEN
    PERFORM public.security_apply_read_only_policies();
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
