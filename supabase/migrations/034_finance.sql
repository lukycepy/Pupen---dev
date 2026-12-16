-- 034: modul Finance (FIN-001 až FIN-050 bez platební brány). Výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Tabulky nemají policies: čte i zapisuje jen service role po guardu (oprávnění finance view/edit).

insert into public.module_settings (module_key, visibility) values ('finance', 'hidden') on conflict (module_key) do nothing;
insert into public.admin_roles (name, permissions) values
  ('Revizní komise', '{"finance":"view"}'), ('Pokladník', '{"finance":"edit"}')
on conflict (name) do nothing;

create table if not exists public.fin_accounts (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(name) between 1 and 80),
  kind            text not null default 'bank' check (kind in ('bank', 'cash')),
  account_number  text not null default '' check (length(account_number) <= 40),
  iban            text not null default '' check (length(iban) <= 40),
  opening_balance numeric(12, 2) not null default 0,
  active          boolean not null default true
);

create table if not exists public.fin_grants (
  id       uuid primary key default gen_random_uuid(),
  name     text not null check (length(name) between 1 and 160),
  provider text not null default 'FAPPZ' check (length(provider) <= 120),
  amount   numeric(12, 2) not null default 0 check (amount >= 0),
  valid_from date,
  valid_to   date
);

create table if not exists public.fin_collections (
  id             uuid primary key default gen_random_uuid(),
  title_cs       text not null check (length(title_cs) between 1 and 160),
  title_en       text not null default '' check (length(title_en) <= 160),
  description_cs text not null default '' check (length(description_cs) <= 1000),
  description_en text not null default '' check (length(description_en) <= 1000),
  target         numeric(12, 2) not null check (target > 0),
  is_public      boolean not null default false
);

create table if not exists public.fin_transactions (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid references public.fin_accounts (id),
  booked_on     date not null,
  amount        numeric(12, 2) not null check (amount <> 0),
  activity      text not null default 'main' check (activity in ('main', 'side')),
  category      text not null default 'other' check (length(category) <= 30),
  description   text not null default '' check (length(description) <= 500),
  counterparty  text not null default '' check (length(counterparty) <= 160),
  counterparty_account text not null default '' check (length(counterparty_account) <= 40),
  vs            text not null default '' check (vs ~ '^[0-9]{0,10}$'),
  project       text not null default '' check (length(project) <= 80),
  event_id      uuid references public.events (id) on delete set null,
  grant_id      uuid references public.fin_grants (id) on delete set null,
  eligible      boolean not null default false,
  collection_id uuid references public.fin_collections (id) on delete set null,
  donation      text check (donation in ('money', 'in_kind', 'sponsorship')),
  doc_number    text not null default '',
  source        text not null default 'manual' check (source in ('manual', 'import', 'fio', 'email', 'reimbursement', 'invoice', 'refund', 'storno')),
  external_id   text unique,
  match_type    text check (match_type in ('registration', 'invoice', 'loan', 'manual')),
  match_id      uuid,
  match_diff    numeric(12, 2) not null default 0,
  storno_of     uuid unique references public.fin_transactions (id),
  attachments   text[] not null default '{}',
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists fin_transactions_date_idx on public.fin_transactions (booked_on);

create table if not exists public.fin_locked_months (
  month     date primary key check (extract(day from month) = 1),
  locked_by uuid references auth.users (id) on delete set null,
  locked_at timestamptz not null default now()
);

create table if not exists public.fin_invoices (
  id            uuid primary key default gen_random_uuid(),
  direction     text not null check (direction in ('issued', 'received')),
  number        text not null check (length(number) between 1 and 40),
  partner_id    uuid references public.partner_orgs (id) on delete set null,
  party_name    text not null check (length(party_name) between 1 and 160),
  party_email   text not null default '' check (length(party_email) <= 200),
  party_ico     text not null default '' check (length(party_ico) <= 12),
  party_account text not null default '' check (length(party_account) <= 40),
  description   text not null default '' check (length(description) <= 1000),
  amount        numeric(12, 2) not null check (amount > 0),
  issued_on     date not null,
  due_on        date not null,
  vs            text not null default '' check (vs ~ '^[0-9]{0,10}$'),
  status        text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  event_id      uuid references public.events (id) on delete set null,
  reminded_at   timestamptz,
  attachments   text[] not null default '{}',
  created_at    timestamptz not null default now(),
  unique (direction, number)
);

create table if not exists public.fin_reimbursements (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users (id) on delete set null,
  claimant_name  text not null check (length(claimant_name) between 1 and 160),
  kind           text not null check (kind in ('receipt', 'travel', 'advance')),
  amount         numeric(12, 2) not null check (amount > 0),
  spent_on       date not null,
  category       text not null default 'other',
  event_id       uuid references public.events (id) on delete set null,
  account_number text not null check (length(account_number) between 4 and 40),
  note           text not null default '' check (length(note) <= 500),
  km             numeric(8, 1),
  receipts       text[] not null default '{}',
  status         text not null default 'submitted' check (status in ('submitted', 'treasurer', 'approved', 'paid', 'settled', 'rejected')),
  treasurer_by   uuid references auth.users (id) on delete set null,
  chair_by       uuid references auth.users (id) on delete set null,
  settled_amount numeric(12, 2),
  transaction_id uuid references public.fin_transactions (id),
  created_at     timestamptz not null default now()
);

create table if not exists public.fin_recurring (
  id        uuid primary key default gen_random_uuid(),
  name      text not null check (length(name) between 1 and 120),
  amount    numeric(12, 2) not null check (amount > 0),
  period    text not null default 'yearly' check (period in ('monthly', 'yearly')),
  category  text not null default 'it',
  next_due  date not null,
  reminded_on date
);

create table if not exists public.fin_budgets (
  id       uuid primary key default gen_random_uuid(),
  year     integer not null check (year between 2000 and 2100),
  event_id uuid references public.events (id) on delete cascade,
  category text not null,
  planned  numeric(12, 2) not null check (planned >= 0)
);
create unique index if not exists fin_budgets_uniq on public.fin_budgets (year, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid), category);

create table if not exists public.fin_event_cash (
  event_id  uuid primary key references public.events (id) on delete cascade,
  before_amount numeric(12, 2) not null default 0,
  revenue   numeric(12, 2) not null default 0,
  deposited numeric(12, 2) not null default 0,
  ticket_price numeric(10, 2) not null default 0,
  unit_cost numeric(10, 2) not null default 0,
  note      text not null default ''
);

create table if not exists public.fin_credits (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  amount          numeric(10, 2) not null check (amount <> 0),
  reason          text not null default '' check (length(reason) <= 300),
  transaction_id  uuid unique references public.fin_transactions (id),
  registration_id uuid references public.event_registrations (id) on delete set null,
  created_at      timestamptz not null default now()
);

create table if not exists public.fin_counters (key text primary key, value integer not null);

do $$
declare t text;
begin
  foreach t in array array['fin_accounts','fin_grants','fin_collections','fin_transactions','fin_locked_months','fin_invoices','fin_reimbursements','fin_recurring','fin_budgets','fin_event_cash','fin_credits','fin_counters'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('finance-docs', 'finance-docs', false, 10485760, array['image/webp', 'application/pdf'])
    on conflict (id) do nothing;
  end if;
end
$$;

-- Doklady se nemažou (FIN-049, oprava jen stornem) a zamčený měsíc je neměnný (FIN-027); přílohy lze doplnit.
create or replace function public.fin_tx_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  skip text[] := array['attachments', 'event_id', 'grant_id', 'collection_id', 'created_by'];
begin
  if tg_op = 'DELETE' then
    raise exception 'archived_record';
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) - skip) = (to_jsonb(new) - skip) then
    return new;
  end if;
  if exists (select 1 from public.fin_locked_months m where m.month = date_trunc('month', new.booked_on)::date)
     or (tg_op = 'UPDATE' and exists (select 1 from public.fin_locked_months m where m.month = date_trunc('month', old.booked_on)::date)) then
    raise exception 'period_locked';
  end if;
  return new;
end;
$$;
drop trigger if exists fin_tx_guard on public.fin_transactions;
create trigger fin_tx_guard before insert or update or delete on public.fin_transactions for each row execute function public.fin_tx_guard();

-- Číslo pokladního dokladu (P = příjmový, V = výdajový), FIN-006.
create or replace function public.fin_next_doc(p_key text)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.fin_counters (key, value) values (p_key, 1)
  on conflict (key) do update set value = fin_counters.value + 1
  returning value;
$$;

-- Úhrada registrace z kreditu (FIN-035): zámek na uživatele, ať nejde kredit vyčerpat dvakrát.
create or replace function public.fin_apply_credit(p_registration uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.event_registrations%rowtype;
begin
  select * into r from public.event_registrations where id = p_registration for update;
  if not found or r.status <> 'pending_payment' or r.payment_status <> 'unpaid' or r.user_id is null then
    raise exception 'invalid_status';
  end if;
  perform pg_advisory_xact_lock(hashtext('fin_credit:' || r.user_id::text));
  if coalesce((select sum(amount) from public.fin_credits where user_id = r.user_id), 0) < r.amount_czk then
    raise exception 'insufficient_credit';
  end if;
  insert into public.fin_credits (user_id, amount, reason, registration_id) values (r.user_id, -r.amount_czk, 'registrace', r.id);
  update public.event_registrations set status = 'confirmed', payment_status = 'paid', paid_at = now(), confirmed_at = now() where id = r.id;
end;
$$;

revoke all on function public.fin_next_doc(text) from public, anon, authenticated;
revoke all on function public.fin_apply_credit(uuid) from public, anon, authenticated;
grant execute on function public.fin_next_doc(text) to service_role;
grant execute on function public.fin_apply_credit(uuid) to service_role;
