-- Merch: slevové kupóny (discount_coupons), způsob platby a mobilní pokladna (POS).
-- Idempotentní.
SET client_min_messages = warning;
BEGIN;

CREATE TABLE IF NOT EXISTS public.discount_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  code text NOT NULL,
  description text,
  discount_type text NOT NULL DEFAULT 'percent',
  discount_value numeric(10,2) NOT NULL,
  min_order_czk numeric(10,2) NOT NULL DEFAULT 0,
  valid_from timestamptz,
  valid_until timestamptz,
  max_uses integer,
  used_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  CONSTRAINT discount_coupons_type_chk CHECK (discount_type IN ('percent', 'fixed')),
  CONSTRAINT discount_coupons_value_chk CHECK (discount_value > 0 AND (discount_type <> 'percent' OR discount_value <= 100)),
  CONSTRAINT discount_coupons_code_chk CHECK (code ~ '^[A-Z0-9_-]{3,40}$'),
  CONSTRAINT discount_coupons_uses_chk CHECK (max_uses IS NULL OR max_uses >= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS discount_coupons_code_uidx ON public.discount_coupons (code);
ALTER TABLE public.discount_coupons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.discount_coupons FROM anon, authenticated;
GRANT ALL ON public.discount_coupons TO service_role;

ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS discount_czk numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS coupon_code text;
ALTER TABLE public.merch_orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'bank_transfer';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'merch_orders_payment_method_chk') THEN
    ALTER TABLE public.merch_orders ADD CONSTRAINT merch_orders_payment_method_chk CHECK (payment_method IN ('bank_transfer', 'cash', 'qr_pos'));
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.merch_create_order(text, text, text, uuid, text, jsonb);

-- Atomické vytvoření objednávky (sklad + kupón) – p_items = [{"variant_id": uuid, "qty": int}]
CREATE OR REPLACE FUNCTION public.merch_create_order(
  p_customer_name text,
  p_customer_email text,
  p_note text,
  p_user_id uuid,
  p_lang text,
  p_items jsonb,
  p_coupon_code text DEFAULT NULL,
  p_payment_method text DEFAULT 'bank_transfer',
  p_actor text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_subtotal numeric(10,2) := 0;
  v_discount numeric(10,2) := 0;
  v_total numeric(10,2);
  v_vs text;
  v_pickup text;
  v_line record;
  v_attempt int;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text := nullif(upper(btrim(coalesce(p_coupon_code, ''))), '');
  v_coupon public.discount_coupons%ROWTYPE;
  v_method text := CASE WHEN p_payment_method IN ('cash', 'qr_pos') THEN p_payment_method ELSE 'bank_transfer' END;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'MERCH_EMPTY_CART';
  END IF;
  IF jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'MERCH_TOO_MANY_ITEMS';
  END IF;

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

  SELECT coalesce(sum(i.price_czk * l.qty), 0) INTO v_subtotal
    FROM (SELECT (e->>'variant_id')::uuid AS variant_id, sum((e->>'qty')::int)::int AS qty
            FROM jsonb_array_elements(p_items) e GROUP BY 1) l
    JOIN public.merch_variants v ON v.id = l.variant_id
    JOIN public.merch_items i ON i.id = v.item_id;

  IF v_code IS NOT NULL THEN
    SELECT * INTO v_coupon FROM public.discount_coupons WHERE code = v_code FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.active
       OR (v_coupon.valid_from IS NOT NULL AND v_coupon.valid_from > now())
       OR (v_coupon.valid_until IS NOT NULL AND v_coupon.valid_until < now()) THEN
      RAISE EXCEPTION 'MERCH_COUPON_INVALID';
    END IF;
    IF v_coupon.max_uses IS NOT NULL AND v_coupon.used_count >= v_coupon.max_uses THEN
      RAISE EXCEPTION 'MERCH_COUPON_EXHAUSTED';
    END IF;
    IF v_subtotal < v_coupon.min_order_czk THEN
      RAISE EXCEPTION 'MERCH_COUPON_MIN_ORDER';
    END IF;
    v_discount := CASE WHEN v_coupon.discount_type = 'percent'
                       THEN round(v_subtotal * v_coupon.discount_value / 100, 2)
                       ELSE least(v_coupon.discount_value, v_subtotal) END;
    UPDATE public.discount_coupons SET used_count = used_count + 1, updated_at = now() WHERE id = v_coupon.id;
  END IF;
  v_total := greatest(v_subtotal - v_discount, 0);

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

  INSERT INTO public.merch_orders (user_id, customer_name, customer_email, note, lang, variable_symbol, pickup_code,
                                   total_czk, discount_czk, coupon_code, payment_method)
  VALUES (p_user_id, left(btrim(p_customer_name), 200), lower(btrim(p_customer_email)), nullif(left(btrim(coalesce(p_note, '')), 2000), ''),
          CASE WHEN p_lang = 'en' THEN 'en' ELSE 'cs' END, v_vs, v_pickup, v_total, v_discount, v_code, v_method)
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

  -- Hotovost na stánku: zaplaceno a vydáno hned.
  IF v_method = 'cash' THEN
    UPDATE public.merch_orders SET status = 'picked_up', paid_at = now(), paid_amount = v_total, picked_up_at = now(),
           status_changed_by = p_actor WHERE id = v_order_id;
  END IF;

  RETURN jsonb_build_object('id', v_order_id, 'variable_symbol', v_vs, 'pickup_code', v_pickup,
                            'total_czk', v_total, 'discount_czk', v_discount, 'subtotal_czk', v_subtotal);
END;
$$;

-- Storno vrací i využití kupónu (jednou, společně se skladem).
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
    IF v_order.coupon_code IS NOT NULL THEN
      UPDATE public.discount_coupons SET used_count = greatest(used_count - 1, 0), updated_at = now() WHERE code = v_order.coupon_code;
    END IF;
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

REVOKE ALL ON FUNCTION public.merch_create_order(text, text, text, uuid, text, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merch_create_order(text, text, text, uuid, text, jsonb, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
