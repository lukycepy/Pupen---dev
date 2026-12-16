-- 035: modul E-shop (SHP-001 až SHP-045, INV-050). Výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Bez policies: vše jde přes service role v API po guardu nebo s ověřeným tokenem objednávky.

insert into public.module_settings (module_key, visibility) values ('shop', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.shop_products (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  category         text not null default 'accessory' check (category in ('clothing', 'accessory', 'bundle', 'digital', 'voucher')),
  name_cs          text not null check (length(name_cs) between 1 and 160),
  name_en          text not null default '',
  description_cs   text not null default '',
  description_en   text not null default '',
  size_guide_cs    text not null default '',
  size_guide_en    text not null default '',
  price_czk        integer not null default 0 check (price_czk >= 0),
  member_price_czk integer check (member_price_czk >= 0),
  images           text[] not null default '{}',
  labels           text[] not null default '{}',
  members_only     boolean not null default false,
  preorder_wave    text not null default '',
  preorder_until   timestamptz,
  limited_until    timestamptz,
  related          uuid[] not null default '{}',
  bundle_items     jsonb not null default '[]'::jsonb check (jsonb_typeof(bundle_items) = 'array'),
  digital_path     text,
  active           boolean not null default false,
  created_at       timestamptz not null default now()
);

create table if not exists public.shop_variants (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.shop_products (id) on delete cascade,
  label       text not null check (length(label) between 1 and 80),
  stock       integer not null default 0 check (stock >= 0),
  min_stock   integer not null default 0 check (min_stock >= 0),
  inv_item_id uuid references public.inv_items (id) on delete set null,
  active      boolean not null default true,
  sort        integer not null default 0
);

create table if not exists public.shop_orders (
  id            uuid primary key default gen_random_uuid(),
  number        bigint generated always as identity,
  token         text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  user_id       uuid references auth.users (id) on delete set null,
  email         text not null default '',
  name          text not null default '',
  status        text not null default 'new' check (status in ('new', 'paid', 'ready', 'issued', 'cancelled')),
  payment       text not null check (payment in ('qr', 'cash')),
  channel       text not null default 'web' check (channel in ('web', 'pos')),
  subtotal      integer not null default 0,
  discount      integer not null default 0,
  voucher_used  integer not null default 0,
  tip           integer not null default 0,
  total         integer not null default 0,
  coupon_code   text,
  voucher_code  text,
  vs            text not null unique,
  note          text not null default '',
  internal_note text not null default '',
  pickup_slot   text not null default '',
  log           jsonb not null default '[]'::jsonb,
  paid_at       timestamptz,
  issued_at     timestamptz,
  booked_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists shop_orders_status_idx on public.shop_orders (status, created_at);

create table if not exists public.shop_order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.shop_orders (id) on delete cascade,
  product_id  uuid references public.shop_products (id) on delete set null,
  name        text not null,
  qty         integer not null check (qty > 0),
  unit_price  integer not null check (unit_price >= 0),
  preorder_wave text not null default '',
  components  jsonb not null default '[]'::jsonb,
  recipient   text not null default '',
  message     text not null default '',
  returned    integer not null default 0 check (returned >= 0)
);

create table if not exists public.shop_codes (
  code        text primary key check (code ~ '^[A-Z0-9-]{4,30}$'),
  kind        text not null check (kind in ('percent', 'fixed', 'voucher')),
  value       integer not null check (value > 0),
  balance     integer not null default 0 check (balance >= 0),
  max_uses    integer check (max_uses > 0),
  uses        integer not null default 0,
  valid_from  timestamptz,
  valid_until timestamptz,
  recipient   text not null default '',
  message     text not null default '',
  order_id    uuid references public.shop_orders (id) on delete set null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.shop_watch (
  variant_id uuid not null references public.shop_variants (id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now(),
  primary key (variant_id, email)
);

create table if not exists public.shop_designs (
  id     uuid primary key default gen_random_uuid(),
  title  text not null check (length(title) between 1 and 120),
  image  text not null default '',
  active boolean not null default true
);
create table if not exists public.shop_design_votes (
  design_id uuid not null references public.shop_designs (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  primary key (design_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['shop_products','shop_variants','shop_orders','shop_order_items','shop_codes','shop_watch','shop_designs','shop_design_votes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit) values ('shop-digital', 'shop-digital', false, 26214400) on conflict (id) do nothing;
  end if;
end
$$;

alter table public.fin_transactions drop constraint if exists fin_transactions_match_type_check;
alter table public.fin_transactions add constraint fin_transactions_match_type_check check (match_type in ('registration', 'invoice', 'loan', 'manual', 'order'));

-- Jednotný sklad (INV-050): varianta navázaná na položku skladu čte a mění její počet.
create or replace function public.shop_stock(p_variant uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when v.inv_item_id is null then v.stock else coalesce(case when i.status = 'available' then i.quantity else 0 end, 0) end
  from public.shop_variants v left join public.inv_items i on i.id = v.inv_item_id
  where v.id = p_variant;
$$;

create or replace function public.shop_stock_move(p_variant uuid, p_delta integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.shop_variants%rowtype;
begin
  select * into v from public.shop_variants where id = p_variant for update;
  if not found then return; end if;
  if v.inv_item_id is null then
    update public.shop_variants set stock = stock + p_delta where id = v.id and stock + p_delta >= 0;
  else
    update public.inv_items set quantity = quantity + p_delta where id = v.inv_item_id and quantity + p_delta >= 0 and (p_delta > 0 or status = 'available');
  end if;
  if not found then raise exception 'out_of_stock'; end if;
end;
$$;

-- Založení objednávky: ceny, sklad, kupon i poukaz počítá jen databáze.
-- p_order: {user_id, email, name, payment, channel, note, pickup_slot, tip, coupon, voucher, is_member,
--           items: [{product_id, qty, variants: [uuid], amount, recipient, message}]}
create or replace function public.shop_create_order(p_order jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid;
  v_member boolean := coalesce((p_order ->> 'is_member')::boolean, false);
  v_pos boolean := p_order ->> 'channel' = 'pos';
  v_line jsonb;
  p public.shop_products%rowtype;
  c public.shop_codes%rowtype;
  v_qty integer;
  v_price integer;
  v_variant uuid;
  v_components jsonb;
  v_needed jsonb;
  v_part jsonb;
  v_index integer;
  v_preorder boolean;
  v_subtotal integer := 0;
  v_goods integer := 0;
  v_discount integer := 0;
  v_voucher integer := 0;
  v_tip integer := greatest(0, least(coalesce((p_order ->> 'tip')::integer, 0), 10000));
  v_total integer;
  v_coupon text := nullif(upper(btrim(coalesce(p_order ->> 'coupon', ''))), '');
  v_voucher_code text := nullif(upper(btrim(coalesce(p_order ->> 'voucher', ''))), '');
begin
  if jsonb_typeof(p_order -> 'items') <> 'array' or jsonb_array_length(p_order -> 'items') not between 1 and 40 then
    raise exception 'invalid_input';
  end if;

  insert into public.shop_orders (user_id, email, name, payment, channel, note, pickup_slot, tip, vs)
  values (nullif(p_order ->> 'user_id', '')::uuid, coalesce(p_order ->> 'email', ''), coalesce(p_order ->> 'name', ''),
          p_order ->> 'payment', coalesce(p_order ->> 'channel', 'web'), coalesce(p_order ->> 'note', ''), coalesce(p_order ->> 'pickup_slot', ''), v_tip,
          '6' || lpad((floor(random() * 1000000000))::bigint::text, 9, '0'))
  returning id into v_order;

  for v_line in select * from jsonb_array_elements(p_order -> 'items') loop
    select * into p from public.shop_products where id = (v_line ->> 'product_id')::uuid and active;
    v_qty := (v_line ->> 'qty')::integer;
    if not found or v_qty not between 1 and 100 then raise exception 'unavailable'; end if;
    if p.members_only and not v_member and not v_pos then raise exception 'members_only'; end if;
    if p.limited_until is not null and p.limited_until < now() then raise exception 'unavailable'; end if;
    v_preorder := p.preorder_wave <> '' and (p.preorder_until is null or p.preorder_until > now());
    if p.category = 'voucher' then
      v_price := (v_line ->> 'amount')::integer;
      if v_price not between 100 and 5000 then raise exception 'invalid_input'; end if;
    else
      v_price := case when v_member and p.member_price_czk is not null then p.member_price_czk else p.price_czk end;
      v_goods := v_goods + v_price * v_qty;
    end if;

    v_components := '[]'::jsonb;
    if p.category = 'bundle' then
      v_needed := p.bundle_items;
    elsif p.category in ('clothing', 'accessory') then
      v_needed := jsonb_build_array(jsonb_build_object('product_id', p.id, 'qty', 1));
    else
      v_needed := '[]'::jsonb;
    end if;
    v_index := 0;
    for v_part in select * from jsonb_array_elements(v_needed) loop
      v_variant := (v_line -> 'variants' ->> v_index)::uuid;
      v_index := v_index + 1;
      perform 1 from public.shop_variants where id = v_variant and active and product_id = (v_part ->> 'product_id')::uuid;
      if not found then raise exception 'invalid_input'; end if;
      if not v_preorder then
        perform public.shop_stock_move(v_variant, -(v_qty * (v_part ->> 'qty')::integer));
      end if;
      v_components := v_components || jsonb_build_object('variant_id', v_variant, 'qty', (v_part ->> 'qty')::integer,
        'label', (select sp.name_cs || ' – ' || sv.label from public.shop_variants sv join public.shop_products sp on sp.id = sv.product_id where sv.id = v_variant));
    end loop;
    v_subtotal := v_subtotal + v_price * v_qty;
    insert into public.shop_order_items (order_id, product_id, name, qty, unit_price, preorder_wave, components, recipient, message)
    values (v_order, p.id, p.name_cs, v_qty, v_price, case when v_preorder then p.preorder_wave else '' end, v_components,
            left(coalesce(v_line ->> 'recipient', ''), 120), left(coalesce(v_line ->> 'message', ''), 500));
  end loop;

  if v_coupon is not null then
    select * into c from public.shop_codes where code = v_coupon and kind in ('percent', 'fixed') and active for update;
    if not found or (c.valid_from is not null and c.valid_from > now()) or (c.valid_until is not null and c.valid_until < now())
       or (c.max_uses is not null and c.uses >= c.max_uses) then
      raise exception 'invalid_coupon';
    end if;
    -- Kupon neplatí na nákup dárkových poukazů.
    v_discount := case when c.kind = 'percent' then v_goods * least(c.value, 100) / 100 else least(c.value, v_goods) end;
    update public.shop_codes set uses = uses + 1 where code = c.code;
  end if;

  if v_voucher_code is not null then
    select * into c from public.shop_codes where code = v_voucher_code and kind = 'voucher' and active for update;
    if not found or c.balance <= 0 or (c.valid_until is not null and c.valid_until < now()) then
      raise exception 'invalid_voucher';
    end if;
    v_voucher := least(c.balance, v_goods - v_discount);
    update public.shop_codes set balance = balance - v_voucher, uses = uses + 1 where code = c.code;
  end if;

  v_total := v_subtotal - v_discount - v_voucher + v_tip;
  update public.shop_orders set subtotal = v_subtotal, discount = v_discount, voucher_used = v_voucher, total = v_total,
    coupon_code = v_coupon, voucher_code = v_voucher_code,
    status = case when v_total = 0 then 'paid' else 'new' end, paid_at = case when v_total = 0 then now() end
  where id = v_order;
  return v_order;
end;
$$;

-- Storno vrátí zboží na sklad i čerpání kuponu a poukazu (SHP-012/021).
create or replace function public.shop_cancel_order(p_order uuid, p_only_unpaid boolean default false)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.shop_orders%rowtype;
  i public.shop_order_items%rowtype;
  v_part jsonb;
begin
  select * into o from public.shop_orders where id = p_order for update;
  if not found or o.status in ('cancelled', 'issued') or (p_only_unpaid and o.status <> 'new') then return false; end if;
  for i in select * from public.shop_order_items where order_id = o.id loop
    if i.preorder_wave = '' then
      for v_part in select * from jsonb_array_elements(i.components) loop
        perform public.shop_stock_move((v_part ->> 'variant_id')::uuid, (i.qty - i.returned) * (v_part ->> 'qty')::integer);
      end loop;
    end if;
  end loop;
  if o.voucher_code is not null then update public.shop_codes set balance = balance + o.voucher_used where code = o.voucher_code; end if;
  if o.coupon_code is not null then update public.shop_codes set uses = greatest(0, uses - 1) where code = o.coupon_code; end if;
  update public.shop_codes set active = false where order_id = o.id;
  update public.shop_orders set status = 'cancelled' where id = o.id;
  return true;
end;
$$;

-- Vratka nebo výměna velikosti (SHP-022). p_new_variant null = jen vrácení na sklad.
create or replace function public.shop_return_item(p_item uuid, p_qty integer, p_new_variant uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i public.shop_order_items%rowtype;
  v_old uuid;
  v_component jsonb;
begin
  select * into i from public.shop_order_items where id = p_item for update;
  if not found or p_qty < 1 or p_qty > i.qty - i.returned or jsonb_array_length(i.components) <> 1 then raise exception 'invalid_input'; end if;
  v_old := (i.components -> 0 ->> 'variant_id')::uuid;
  perform public.shop_stock_move(v_old, p_qty * (i.components -> 0 ->> 'qty')::integer);
  if p_new_variant is null then
    update public.shop_order_items set returned = returned + p_qty where id = i.id;
  else
    perform 1 from public.shop_variants where id = p_new_variant and product_id = i.product_id;
    if not found then raise exception 'invalid_input'; end if;
    perform public.shop_stock_move(p_new_variant, -p_qty * (i.components -> 0 ->> 'qty')::integer);
    -- Řádek objednávky musí ukazovat, co zákazník opravdu má: celý se přepíše, část se oddělí.
    v_component := jsonb_build_array(jsonb_build_object('variant_id', p_new_variant, 'qty', (i.components -> 0 ->> 'qty')::integer,
      'label', (select sp.name_cs || ' – ' || sv.label from public.shop_variants sv join public.shop_products sp on sp.id = sv.product_id where sv.id = p_new_variant)));
    if p_qty = i.qty then
      update public.shop_order_items set components = v_component where id = i.id;
    else
      update public.shop_order_items set qty = qty - p_qty where id = i.id;
      insert into public.shop_order_items (order_id, product_id, name, qty, unit_price, preorder_wave, components)
      values (i.order_id, i.product_id, i.name, p_qty, i.unit_price, i.preorder_wave, v_component);
    end if;
  end if;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['shop_stock(uuid)', 'shop_stock_move(uuid, integer)', 'shop_create_order(jsonb)', 'shop_cancel_order(uuid, boolean)', 'shop_return_item(uuid, integer, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end
$$;
