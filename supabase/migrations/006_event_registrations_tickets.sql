-- 006_event_registrations_tickets.sql: Modul 3 (online registrace na akce, waitlist, SPAYD platby, QR vstupenky, check-in).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Obsah:
--   * events: nastavení registrací (EVT-002/003/005/008/016). Registrace jsou u každé akce výchozí vypnuté (CUST-001).
--   * event_registrations: přihlášky, stav platby, QR vstupenka, check-in (EVT-010/011/013/014), GDPR souhlas (CUST-002).
--   * register_for_event(): atomická registrace se zámkem řádku akce (SEC-016, žádný overbooking).
--   * promote_event_waitlist() + triggery: uvolněné místo dostane první náhradník (EVT-005) a označí se k notifikaci.
--   * anonymize_event_registrations(): anonymizace osobních údajů po retenční lhůtě (CUST-002, SEC-015).
--   * RLS (SEC-005): veřejnost nic, přihlášený jen své řádky, správce modulu events vše. Zápis jen service role.
--   Modul nemá vlastní klíč v module_settings: patří pod modul 'events' (výchozí 'hidden' z migrace 005).

-- ---------------------------------------------------------------------------
-- events: nastavení registrací
-- ---------------------------------------------------------------------------
alter table public.events add column if not exists registration_enabled boolean not null default false;
alter table public.events add column if not exists registration_opens_at timestamptz;
alter table public.events add column if not exists registration_closes_at timestamptz;
alter table public.events add column if not exists price_czk numeric(10, 2) not null default 0;
alter table public.events add column if not exists price_member_czk numeric(10, 2);
alter table public.events add column if not exists payment_iban text;
alter table public.events add column if not exists payment_vs_prefix text;
alter table public.events add column if not exists waitlist_enabled boolean not null default true;
-- [{ id, label_cs, label_en, type: 'text' | 'select' | 'checkbox', required, options: string[] }]
alter table public.events add column if not exists custom_fields jsonb not null default '[]'::jsonb;
alter table public.events add column if not exists registration_retention_days integer not null default 90;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_registration_settings_check' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_registration_settings_check check (
      price_czk >= 0 and price_czk <= 100000
      and (price_member_czk is null or (price_member_czk >= 0 and price_member_czk <= 100000))
      and (payment_iban is null or payment_iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$')
      and (payment_vs_prefix is null or payment_vs_prefix ~ '^[1-9][0-9]{0,3}$')
      and jsonb_typeof(custom_fields) = 'array' and jsonb_array_length(custom_fields) <= 20
      and registration_retention_days between 1 and 3650
      and (registration_opens_at is null or registration_closes_at is null or registration_closes_at >= registration_opens_at)
    );
  end if;
end
$$;

-- Veřejné sloupce registrací (IBAN a prefix VS jsou interní; IBAN se ukazuje jen na vstupence přes server).
-- Retenční lhůta je veřejná, protože ji uvádí informace o zpracování u formuláře (CUST-002).
grant select (
  registration_enabled, registration_opens_at, registration_closes_at, price_czk, price_member_czk, waitlist_enabled, custom_fields,
  registration_retention_days
) on public.events to anon, authenticated;

-- Neveřejná akce přes tajný odkaz: navíc veřejné sloupce registrací (token se nikdy nevrací).
create or replace function public.get_private_event(p_slug text, p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(x) from (
    select e.id, e.slug, e.title_cs, e.title_en, e.description_cs, e.description_en, e.event_type, e.location_name,
           e.location_address, e.location_instructions_cs, e.location_instructions_en, e.map_links, e.starts_at,
           e.ends_at, e.capacity, e.cover_image_url, e.status, e.visibility, e.is_featured, e.co_organizers,
           e.series_id, e.created_at, e.updated_at,
           e.registration_enabled, e.registration_opens_at, e.registration_closes_at, e.price_czk, e.price_member_czk,
           e.waitlist_enabled, e.custom_fields, e.registration_retention_days
    from public.events e
    where e.slug = p_slug
      and e.visibility = 'private_link'
      and e.private_token is not null
      and length(coalesce(p_token, '')) >= 24
      and e.private_token = p_token
      and e.deleted_at is null
      and e.status <> 'draft'
      and public.module_readable('events')
  ) x;
$$;

revoke all on function public.get_private_event(text, text) from public;
grant execute on function public.get_private_event(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- event_registrations
-- ---------------------------------------------------------------------------
create sequence if not exists public.event_registration_vs_seq start with 1001;

create table if not exists public.event_registrations (
  id                 uuid primary key default gen_random_uuid(),
  event_id           uuid not null references public.events (id) on delete cascade,
  user_id            uuid references public.profiles (id) on delete set null,
  full_name          text not null check (length(full_name) between 1 and 120),
  email              text not null check (length(email) between 3 and 254),
  phone              text check (phone is null or length(phone) <= 30),
  custom_answers     jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_answers) = 'object'),
  status             text not null check (status in ('confirmed', 'waitlist', 'pending_payment', 'cancelled')),
  payment_status     text not null default 'not_required' check (payment_status in ('not_required', 'unpaid', 'paid', 'refunded')),
  amount_czk         numeric(10, 2) not null default 0 check (amount_czk >= 0),
  variable_symbol    text unique check (variable_symbol is null or variable_symbol ~ '^[0-9]{1,10}$'),
  ticket_token       text unique not null check (ticket_token ~ '^[A-Za-z0-9_-]{32,80}$'),
  lang               text not null default 'cs' check (lang in ('cs', 'en')),
  -- Posun z waitlistu (EVT-005): kdy se uvolnilo místo; notify_promotion = čeká na e-mail náhradníkovi.
  promoted_at        timestamptz,
  notify_promotion   boolean not null default false,
  paid_at            timestamptz,
  cancelled_at       timestamptz,
  checked_in_at      timestamptz,
  checked_in_by      uuid references public.profiles (id) on delete set null,
  gdpr_consent_at    timestamptz not null default now(),
  anonymized_at      timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Jedna aktivní registrace na e-mail a akci (i při souběhu: unikátní index je poslední pojistka).
create unique index if not exists event_registrations_active_email_key
  on public.event_registrations (event_id, lower(email))
  where status <> 'cancelled' and anonymized_at is null;
create index if not exists event_registrations_event_idx on public.event_registrations (event_id, status, created_at);
create index if not exists event_registrations_user_idx on public.event_registrations (user_id) where user_id is not null;
create index if not exists event_registrations_notify_idx on public.event_registrations (event_id) where notify_promotion;

drop trigger if exists event_registrations_set_updated_at on public.event_registrations;
create trigger event_registrations_set_updated_at
  before update on public.event_registrations
  for each row execute function public.set_updated_at();

alter table public.event_registrations enable row level security;
revoke all on public.event_registrations from anon, authenticated;
grant select on public.event_registrations to authenticated;

drop policy if exists event_registrations_select_own_or_staff on public.event_registrations;
create policy event_registrations_select_own_or_staff on public.event_registrations
  for select to authenticated
  using ((user_id is not null and user_id = auth.uid()) or public.has_module_permission('events', 'view'));

revoke all on sequence public.event_registration_vs_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pomocné funkce
-- ---------------------------------------------------------------------------

-- Tajný token vstupenky: 64 hex znaků (2× gen_random_uuid, bez rozšíření pgcrypto).
create or replace function public.new_ticket_token()
returns text
language sql
volatile
set search_path = public
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

-- Unikátní variabilní symbol: volitelný prefix akce + pořadové číslo, max. 10 číslic (FIN-003).
create or replace function public.new_variable_symbol(p_prefix text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_prefix text := coalesce(p_prefix, '');
  v_candidate text;
begin
  for i in 1..20 loop
    -- Bez prefixu jen pořadové číslo, s prefixem prefix + 6 číslic (např. 26 + 001234).
    v_candidate := case when v_prefix = '' then nextval('public.event_registration_vs_seq')::text
                        else v_prefix || lpad(nextval('public.event_registration_vs_seq')::text, 6, '0') end;
    if length(v_candidate) > 10 then
      v_candidate := right(v_candidate, 10);
    end if;
    if not exists (select 1 from public.event_registrations r where r.variable_symbol = v_candidate) then
      return v_candidate;
    end if;
  end loop;
  raise exception 'variable_symbol_exhausted';
end;
$$;

revoke all on function public.new_ticket_token() from public;
revoke all on function public.new_variable_symbol(text) from public;

-- ---------------------------------------------------------------------------
-- register_for_event(): atomická registrace (SEC-016)
-- Zámek řádku akce (FOR UPDATE) serializuje souběžné registrace na stejnou akci, takže počet obsazených míst
-- (confirmed + pending_payment) nikdy nepřekročí kapacitu. Vrací jsonb { ok, ... } nebo { error: '<kód>' }.
-- Volá jen server (service role) po validaci, honeypotu, rate limitu a kontrole viditelnosti akce.
-- ---------------------------------------------------------------------------
create or replace function public.register_for_event(
  p_event_id uuid,
  p_full_name text,
  p_email text,
  p_phone text default null,
  p_custom_answers jsonb default '{}'::jsonb,
  p_user_id uuid default null,
  p_is_member boolean default false,
  p_lang text default 'cs',
  p_bypass_window boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  e public.events%rowtype;
  v_taken integer;
  v_amount numeric(10, 2);
  v_status text;
  v_payment text;
  v_row public.event_registrations%rowtype;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found or e.deleted_at is not null or e.status = 'draft' then
    return jsonb_build_object('error', 'not_found');
  end if;
  if not p_bypass_window then
    if not e.registration_enabled or e.status in ('cancelled', 'finished') then
      return jsonb_build_object('error', 'registration_closed');
    end if;
    if e.registration_opens_at is not null and now() < e.registration_opens_at then
      return jsonb_build_object('error', 'registration_not_open');
    end if;
    if now() >= coalesce(e.registration_closes_at, coalesce(e.ends_at, e.starts_at)) then
      return jsonb_build_object('error', 'registration_closed');
    end if;
  end if;

  if exists (
    select 1 from public.event_registrations r
    where r.event_id = e.id and lower(r.email) = lower(btrim(p_email)) and r.status <> 'cancelled' and r.anonymized_at is null
  ) then
    return jsonb_build_object('error', 'already_registered');
  end if;

  v_amount := case when p_is_member and e.price_member_czk is not null then e.price_member_czk else e.price_czk end;

  select count(*) into v_taken from public.event_registrations r
  where r.event_id = e.id and r.status in ('confirmed', 'pending_payment');

  if (e.capacity is null or v_taken < e.capacity) and e.status <> 'sold_out' then
    v_status := case when v_amount > 0 then 'pending_payment' else 'confirmed' end;
    v_payment := case when v_amount > 0 then 'unpaid' else 'not_required' end;
  elsif e.waitlist_enabled then
    -- Na waitlistu se neplatí; platba se vyžádá až po posunu na volné místo.
    v_status := 'waitlist';
    v_payment := 'not_required';
  else
    return jsonb_build_object('error', 'full');
  end if;

  insert into public.event_registrations (
    event_id, user_id, full_name, email, phone, custom_answers, status, payment_status, amount_czk,
    variable_symbol, ticket_token, lang, gdpr_consent_at
  ) values (
    e.id, p_user_id, btrim(p_full_name), lower(btrim(p_email)), nullif(btrim(coalesce(p_phone, '')), ''),
    coalesce(p_custom_answers, '{}'::jsonb), v_status, v_payment, v_amount,
    public.new_variable_symbol(e.payment_vs_prefix), public.new_ticket_token(),
    case when p_lang = 'en' then 'en' else 'cs' end, now()
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'status', v_row.status,
    'payment_status', v_row.payment_status,
    'amount_czk', v_row.amount_czk,
    'variable_symbol', v_row.variable_symbol,
    'ticket_token', v_row.ticket_token
  );
exception
  when unique_violation then
    return jsonb_build_object('error', 'already_registered');
end;
$$;

revoke all on function public.register_for_event(uuid, text, text, text, jsonb, uuid, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.register_for_event(uuid, text, text, text, jsonb, uuid, boolean, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Waitlist (EVT-005): posun náhradníků na uvolněná místa podle pořadí registrace.
-- Posunutý náhradník dostane notify_promotion = true; e-mail pošle server a příznak smaže.
-- ---------------------------------------------------------------------------
create or replace function public.promote_event_waitlist(p_event_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  e public.events%rowtype;
  v_taken integer;
  v_next public.event_registrations%rowtype;
  v_promoted integer := 0;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found or e.deleted_at is not null or e.status in ('cancelled', 'finished', 'sold_out') then
    return 0;
  end if;

  loop
    select count(*) into v_taken from public.event_registrations r
    where r.event_id = e.id and r.status in ('confirmed', 'pending_payment');
    exit when e.capacity is not null and v_taken >= e.capacity;

    select * into v_next from public.event_registrations r
    where r.event_id = e.id and r.status = 'waitlist' and r.anonymized_at is null
    order by r.created_at, r.id
    limit 1
    for update skip locked;
    exit when not found;

    update public.event_registrations
    set status = case when amount_czk > 0 then 'pending_payment' else 'confirmed' end,
        payment_status = case when amount_czk > 0 then 'unpaid' else 'not_required' end,
        promoted_at = now(),
        notify_promotion = true
    where id = v_next.id;
    v_promoted := v_promoted + 1;
  end loop;

  return v_promoted;
end;
$$;

revoke all on function public.promote_event_waitlist(uuid) from public, anon, authenticated;
grant execute on function public.promote_event_waitlist(uuid) to service_role;

-- Uvolnění místa (zrušení, přesun na waitlist, smazání) → posun náhradníka.
create or replace function public.event_registrations_release_seat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('confirmed', 'pending_payment') then
      perform public.promote_event_waitlist(old.event_id);
    end if;
    return old;
  end if;
  if old.status in ('confirmed', 'pending_payment') and new.status not in ('confirmed', 'pending_payment') then
    perform public.promote_event_waitlist(new.event_id);
  end if;
  return new;
end;
$$;

revoke all on function public.event_registrations_release_seat() from public;

drop trigger if exists event_registrations_release_seat on public.event_registrations;
create trigger event_registrations_release_seat
  after update of status or delete on public.event_registrations
  for each row execute function public.event_registrations_release_seat();

-- Navýšení kapacity, zrušení limitu nebo znovuotevření z „vyprodáno“ → posun náhradníků.
create or replace function public.events_capacity_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.capacity is null and old.capacity is not null)
     or (new.capacity is not null and old.capacity is not null and new.capacity > old.capacity)
     or (old.status = 'sold_out' and new.status <> 'sold_out') then
    perform public.promote_event_waitlist(new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.events_capacity_changed() from public;

drop trigger if exists events_capacity_changed on public.events;
create trigger events_capacity_changed
  after update of capacity, status on public.events
  for each row execute function public.events_capacity_changed();

-- ---------------------------------------------------------------------------
-- Obsazenost pro veřejný detail akce (EVT-036): jen počty, žádné osobní údaje (EVT-051 je ❌ NE).
-- Jen u akce se zapnutou registrací a viditelným modulem events; jinak null.
-- ---------------------------------------------------------------------------
create or replace function public.event_registration_stats(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when exists (
    select 1 from public.events e
    where e.id = p_event_id and e.registration_enabled and e.deleted_at is null and e.status <> 'draft'
      and (public.module_readable('events') or public.has_module_permission('events', 'view'))
  ) then (
    select jsonb_build_object(
      'taken', count(*) filter (where r.status in ('confirmed', 'pending_payment')),
      'waitlist', count(*) filter (where r.status = 'waitlist')
    )
    from public.event_registrations r
    where r.event_id = p_event_id
  ) end;
$$;

revoke all on function public.event_registration_stats(uuid) from public;
grant execute on function public.event_registration_stats(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Anonymizace po retenční lhůtě (CUST-002, SEC-015). Variabilní symbol a částka zůstávají kvůli účetnictví,
-- token vstupenky se vymění, aby staré odkazy z e-mailů přestaly fungovat.
-- ---------------------------------------------------------------------------
create or replace function public.anonymize_event_registrations()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.event_registrations r
  set full_name = 'Anonymizovaný účastník',
      email = 'anonymized@local',
      phone = null,
      custom_answers = '{}'::jsonb,
      user_id = null,
      notify_promotion = false,
      ticket_token = public.new_ticket_token(),
      anonymized_at = now()
  from public.events e
  where e.id = r.event_id
    and r.anonymized_at is null
    and coalesce(e.ends_at, e.starts_at) + make_interval(days => e.registration_retention_days) < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.anonymize_event_registrations() from public, anon, authenticated;
grant execute on function public.anonymize_event_registrations() to service_role;
