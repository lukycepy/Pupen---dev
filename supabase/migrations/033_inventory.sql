-- 033: modul Sklad & půjčovna (INV-001 až INV-049). Modul je výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Tabulky nemají žádné policies: vše jde přes service role až po guardu v API.

insert into public.module_settings (module_key, visibility) values ('inventory', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.inv_items (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(name) between 1 and 160),
  category          text not null default 'equipment' check (category in ('equipment', 'consumable', 'game', 'book', 'promo', 'merch', 'key', 'borrowed')),
  description       text not null default '' check (length(description) <= 2000),
  room              text not null default 'A51' check (length(room) <= 40),
  location          text not null default '' check (length(location) <= 120),
  owner             text not null default 'pupen' check (owner in ('pupen', 'fappz', 'external')),
  external_lender   text not null default '' check (length(external_lender) <= 160),
  external_return_by date,
  quantity          integer not null default 1 check (quantity >= 0),
  min_quantity      integer not null default 0 check (min_quantity >= 0),
  bundle            text not null default '' check (length(bundle) <= 80),
  accessories       text[] not null default '{}',
  serial_number     text not null default '' check (length(serial_number) <= 120),
  warranty_until    date,
  next_inspection   date,
  invoice_url       text not null default '' check (length(invoice_url) <= 500),
  manual_url        text not null default '' check (length(manual_url) <= 500),
  requires_training boolean not null default false,
  is_public         boolean not null default false,
  price_member_czk  integer not null default 0 check (price_member_czk >= 0),
  price_external_czk integer not null default 0 check (price_external_czk >= 0),
  deposit_czk       integer not null default 0 check (deposit_czk >= 0),
  status            text not null default 'available' check (status in ('available', 'service', 'retired')),
  holder_id         uuid references auth.users (id) on delete set null,
  last_audit_at     timestamptz,
  qr_token          text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at        timestamptz not null default now()
);

create table if not exists public.inv_loans (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users (id) on delete set null,
  borrower_name  text not null check (length(borrower_name) between 1 and 160),
  borrower_email text check (borrower_email is null or length(borrower_email) <= 200),
  event_id       uuid references public.events (id) on delete set null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text not null default 'requested' check (status in ('requested', 'approved', 'issued', 'returned', 'rejected', 'cancelled')),
  note           text not null default '' check (length(note) <= 1000),
  fee_czk        integer not null default 0 check (fee_czk >= 0),
  deposit_czk    integer not null default 0 check (deposit_czk >= 0),
  deposit_state  text not null default 'none' check (deposit_state in ('none', 'received', 'returned', 'forfeited')),
  vs             text not null,
  confirmed_at   timestamptz,
  issued_at      timestamptz,
  returned_at    timestamptz,
  pickup_reminder_at  timestamptz,
  return_reminder_at  timestamptz,
  overdue_reminder_at timestamptz,
  created_at     timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists inv_loans_status_idx on public.inv_loans (status, ends_at);
create index if not exists inv_loans_user_idx on public.inv_loans (user_id);

create table if not exists public.inv_loan_items (
  loan_id   uuid not null references public.inv_loans (id) on delete cascade,
  item_id   uuid not null references public.inv_items (id) on delete restrict,
  qty       integer not null check (qty > 0),
  photo_out text,
  photo_in  text,
  condition_note text not null default '' check (length(condition_note) <= 500),
  primary key (loan_id, item_id)
);

create table if not exists public.inv_log (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid references public.inv_items (id) on delete cascade,
  kind        text not null check (kind in ('fault', 'repair', 'inspection', 'key_handover', 'shortage', 'cleaning', 'stock')),
  text        text not null default '' check (length(text) <= 1000),
  cost_czk    integer not null default 0 check (cost_czk >= 0),
  photo_path  text,
  actor_id    uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.inv_wishlist (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 160),
  note       text not null default '' check (length(note) <= 500),
  price_czk  integer not null default 0 check (price_czk >= 0),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.inv_items enable row level security;
alter table public.inv_loans enable row level security;
alter table public.inv_loan_items enable row level security;
alter table public.inv_log enable row level security;
alter table public.inv_wishlist enable row level security;
revoke all on public.inv_items, public.inv_loans, public.inv_loan_items, public.inv_log, public.inv_wishlist from anon, authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('inventory-photos', 'inventory-photos', false, 2097152, array['image/webp'])
    on conflict (id) do nothing;
  end if;
end
$$;

-- Volné kusy v intervalu (INV-003). Vydaná a nevrácená věc blokuje i po termínu.
create or replace function public.inv_available(p_item uuid, p_from timestamptz, p_to timestamptz, p_exclude uuid default null)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when i.status <> 'available' or i.category in ('consumable', 'key') then 0 else greatest(0, i.quantity - coalesce((
    select sum(li.qty)::int
    from public.inv_loan_items li
    join public.inv_loans l on l.id = li.loan_id
    where li.item_id = i.id
      and l.status in ('requested', 'approved', 'issued')
      and (p_exclude is null or l.id <> p_exclude)
      and l.starts_at < p_to
      and (case when l.status = 'issued' then greatest(l.ends_at, now()) else l.ends_at end) > p_from
  ), 0)) end
  from public.inv_items i
  where i.id = p_item;
$$;

-- Založení výpůjčky se zámkem položek. p_self_service = žádost z webu: jen veřejné položky, blokace při
-- nevrácených věcech po termínu (INV-045) a limit aktivních výpůjček (INV-044).
create or replace function public.inv_create_loan(
  p_user uuid, p_name text, p_email text, p_from timestamptz, p_to timestamptz, p_items jsonb,
  p_status text, p_event uuid, p_note text, p_fee integer, p_deposit integer, p_max_active integer, p_self_service boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan uuid;
  r record;
begin
  if p_to <= p_from or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'invalid_input';
  end if;
  if p_self_service then
    perform pg_advisory_xact_lock(hashtext('inv:' || p_user::text));
    if exists (select 1 from public.inv_loans where user_id = p_user and status = 'issued' and ends_at < now()) then
      raise exception 'overdue_block';
    end if;
    if p_max_active > 0 and (select count(*) from public.inv_loans where user_id = p_user and status in ('requested', 'approved', 'issued')) >= p_max_active then
      raise exception 'too_many_loans';
    end if;
  end if;

  perform 1 from public.inv_items i where i.id in (select (e ->> 'id')::uuid from jsonb_array_elements(p_items) e) order by i.id for update;

  insert into public.inv_loans (user_id, borrower_name, borrower_email, event_id, starts_at, ends_at, status, note, fee_czk, deposit_czk, vs)
  values (p_user, p_name, p_email, p_event, p_from, p_to, p_status, coalesce(p_note, ''), p_fee, p_deposit,
          '7' || lpad((floor(random() * 1000000000))::bigint::text, 9, '0'))
  returning id into v_loan;

  for r in
    select (e ->> 'id')::uuid as id, sum((e ->> 'qty')::int)::int as qty from jsonb_array_elements(p_items) e group by 1
  loop
    if r.qty < 1 then raise exception 'invalid_input'; end if;
    if p_self_service and not exists (select 1 from public.inv_items where id = r.id and is_public) then
      raise exception 'unavailable';
    end if;
    if coalesce(public.inv_available(r.id, p_from, p_to, v_loan), 0) < r.qty then
      raise exception 'unavailable';
    end if;
    insert into public.inv_loan_items (loan_id, item_id, qty) values (v_loan, r.id, r.qty);
  end loop;
  return v_loan;
end;
$$;

-- Prodloužení jen bez kolize s další rezervací (INV-041).
create or replace function public.inv_extend_loan(p_loan uuid, p_to timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan public.inv_loans%rowtype;
  r record;
begin
  select * into v_loan from public.inv_loans where id = p_loan for update;
  if not found or v_loan.status not in ('approved', 'issued') or p_to <= v_loan.ends_at or v_loan.ends_at < now() then
    raise exception 'invalid_status';
  end if;
  perform 1 from public.inv_items i where i.id in (select item_id from public.inv_loan_items where loan_id = p_loan) order by i.id for update;
  for r in select item_id, qty from public.inv_loan_items where loan_id = p_loan loop
    if coalesce(public.inv_available(r.item_id, v_loan.ends_at, p_to, p_loan), 0) < r.qty then
      raise exception 'unavailable';
    end if;
  end loop;
  update public.inv_loans set ends_at = p_to, return_reminder_at = null where id = p_loan;
end;
$$;

-- Atomický pohyb zásob (INV-014).
create or replace function public.inv_stock_move(p_item uuid, p_delta integer)
returns integer
language sql
security definer
set search_path = public
as $$
  update public.inv_items set quantity = quantity + p_delta where id = p_item and quantity + p_delta >= 0 returning quantity;
$$;

revoke all on function public.inv_available(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.inv_create_loan(uuid, text, text, timestamptz, timestamptz, jsonb, text, uuid, text, integer, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.inv_extend_loan(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.inv_stock_move(uuid, integer) from public, anon, authenticated;
grant execute on function public.inv_available(uuid, timestamptz, timestamptz, uuid) to service_role;
grant execute on function public.inv_create_loan(uuid, text, text, timestamptz, timestamptz, jsonb, text, uuid, text, integer, integer, integer, boolean) to service_role;
grant execute on function public.inv_extend_loan(uuid, timestamptz) to service_role;
grant execute on function public.inv_stock_move(uuid, integer) to service_role;
