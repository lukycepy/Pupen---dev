-- 019_event_registration_rules.sql: rozšíření registrací na akce (Modul 3, položky TODO-1).
--   EVT-004 přednostní registrace členů, EVT-006 lhůta na potvrzení místa z waitlistu, EVT-018 storno pravidla a vratka,
--   EVT-019 slevové / zvací kódy, EVT-040 doprovod (+N), EVT-041 souhlas s focením, EVT-055 omezení na e-mailové domény,
--   EVT-060 online akce (odkaz jen pro registrované).
-- Vše výchozí vypnuto (CUST-001): pravidla jsou v events.registration_rules ('{}' = žádná). Idempotentní; bez BEGIN/COMMIT.

alter table public.events add column if not exists registration_rules jsonb not null default '{}'::jsonb;
alter table public.events drop constraint if exists events_registration_rules_object;
alter table public.events add constraint events_registration_rules_object check (jsonb_typeof(registration_rules) = 'object');
-- Odkaz na online akci (Teams / Zoom / Meet): NENÍ ve veřejných sloupcích, vrací ho jen vstupenka registrovaného.
alter table public.events add column if not exists online_url text;
alter table public.events drop constraint if exists events_online_url_https;
alter table public.events add constraint events_online_url_https check (online_url is null or online_url ~ '^https://[^\s]{4,500}$');

grant select (registration_rules) on public.events to anon, authenticated;

-- get_private_event vrací i pravidla registrace (online_url nikdy).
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
           e.waitlist_enabled, e.custom_fields, e.registration_retention_days, e.registration_rules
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
-- event_codes: slevové a zvací kódy (EVT-019)
-- ---------------------------------------------------------------------------
create table if not exists public.event_codes (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  code        text not null check (code ~ '^[A-Z0-9-]{3,32}$'),
  kind        text not null default 'percent' check (kind in ('percent', 'fixed', 'free')),
  value       numeric(10, 2) not null default 0 check (value >= 0),
  max_uses    integer check (max_uses is null or max_uses >= 1),
  expires_at  timestamptz,
  note        text not null default '' check (length(note) <= 200),
  is_active   boolean not null default true,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (kind <> 'percent' or value between 1 and 100),
  check (kind <> 'fixed' or value > 0),
  unique (event_id, code)
);

alter table public.event_codes enable row level security;
revoke all on public.event_codes from anon, authenticated;
grant select on public.event_codes to authenticated;
drop policy if exists event_codes_select_staff on public.event_codes;
create policy event_codes_select_staff on public.event_codes
  for select to authenticated using (public.has_module_permission('events', 'view'));

-- ---------------------------------------------------------------------------
-- event_registrations: nové sloupce
-- ---------------------------------------------------------------------------
alter table public.event_registrations add column if not exists seats integer not null default 1;
alter table public.event_registrations drop constraint if exists event_registrations_seats_range;
alter table public.event_registrations add constraint event_registrations_seats_range check (seats between 1 and 6);
alter table public.event_registrations add column if not exists guest_names text check (guest_names is null or length(guest_names) <= 500);
alter table public.event_registrations add column if not exists photo_consent boolean;
alter table public.event_registrations add column if not exists code_id uuid references public.event_codes (id) on delete set null;
alter table public.event_registrations add column if not exists discount_czk numeric(10, 2) not null default 0 check (discount_czk >= 0);
alter table public.event_registrations add column if not exists confirm_by timestamptz;
alter table public.event_registrations add column if not exists confirmed_at timestamptz;
alter table public.event_registrations add column if not exists refund_due_czk numeric(10, 2) check (refund_due_czk is null or refund_due_czk >= 0);

create index if not exists event_registrations_code_idx on public.event_registrations (code_id) where code_id is not null;
create index if not exists event_registrations_confirm_idx on public.event_registrations (confirm_by) where confirm_by is not null and confirmed_at is null;

-- ---------------------------------------------------------------------------
-- register_for_event: nové parametry (doprovod, souhlas s focením, kód) a pravidla z registration_rules
-- ---------------------------------------------------------------------------
drop function if exists public.register_for_event(uuid, text, text, text, jsonb, uuid, boolean, text, boolean);

create or replace function public.register_for_event(
  p_event_id uuid,
  p_full_name text,
  p_email text,
  p_phone text default null,
  p_custom_answers jsonb default '{}'::jsonb,
  p_user_id uuid default null,
  p_is_member boolean default false,
  p_lang text default 'cs',
  p_bypass_window boolean default false,
  p_guests integer default 0,
  p_photo_consent boolean default null,
  p_code text default null,
  p_guest_names text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  e public.events%rowtype;
  rules jsonb;
  v_early integer;
  v_domain text;
  v_ok boolean;
  v_max_guests integer;
  v_seats integer;
  v_taken integer;
  v_unit numeric(10, 2);
  v_gross numeric(10, 2);
  v_discount numeric(10, 2) := 0;
  v_amount numeric(10, 2);
  v_status text;
  v_payment text;
  v_code public.event_codes%rowtype;
  v_row public.event_registrations%rowtype;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found or e.deleted_at is not null or e.status = 'draft' then
    return jsonb_build_object('error', 'not_found');
  end if;
  rules := coalesce(e.registration_rules, '{}'::jsonb);

  if not p_bypass_window then
    if not e.registration_enabled or e.status in ('cancelled', 'finished') then
      return jsonb_build_object('error', 'registration_closed');
    end if;
    if e.registration_opens_at is not null and now() < e.registration_opens_at then
      -- EVT-004: přihlášený člen smí X hodin před veřejností.
      v_early := nullif(rules ->> 'early_access_hours', '')::integer;
      if not (p_is_member and v_early is not null and v_early > 0 and now() >= e.registration_opens_at - make_interval(hours => v_early)) then
        return jsonb_build_object('error', 'registration_not_open');
      end if;
    end if;
    if now() >= coalesce(e.registration_closes_at, coalesce(e.ends_at, e.starts_at)) then
      return jsonb_build_object('error', 'registration_closed');
    end if;
    -- EVT-055: jen vybrané e-mailové domény (včetně poddomén).
    if jsonb_typeof(rules -> 'email_domains') = 'array' and jsonb_array_length(rules -> 'email_domains') > 0 then
      v_domain := split_part(lower(btrim(p_email)), '@', 2);
      select exists (
        select 1 from jsonb_array_elements_text(rules -> 'email_domains') d
        where v_domain = lower(d) or v_domain like '%.' || lower(d)
      ) into v_ok;
      if not v_ok then
        return jsonb_build_object('error', 'email_domain_not_allowed');
      end if;
    end if;
  end if;

  -- EVT-040: doprovod; kapacita se počítá v místech.
  v_max_guests := least(greatest(coalesce(nullif(rules ->> 'max_guests', '')::integer, 0), 0), 5);
  if p_guests < 0 or p_guests > 5 or (not p_bypass_window and p_guests > v_max_guests) then
    return jsonb_build_object('error', 'too_many_guests');
  end if;
  v_seats := 1 + p_guests;

  if exists (
    select 1 from public.event_registrations r
    where r.event_id = e.id and lower(r.email) = lower(btrim(p_email)) and r.status <> 'cancelled' and r.anonymized_at is null
  ) then
    return jsonb_build_object('error', 'already_registered');
  end if;

  -- EVT-019: kód (event je zamčený, souběh na max_uses je tedy vyloučen).
  if p_code is not null and btrim(p_code) <> '' then
    select * into v_code from public.event_codes c where c.event_id = e.id and c.code = upper(btrim(p_code)) and c.is_active;
    if not found
       or (v_code.expires_at is not null and now() >= v_code.expires_at)
       or (v_code.max_uses is not null and (select count(*) from public.event_registrations r where r.code_id = v_code.id and r.status <> 'cancelled') >= v_code.max_uses) then
      return jsonb_build_object('error', 'code_invalid');
    end if;
  elsif not p_bypass_window and coalesce((rules ->> 'require_code')::boolean, false) then
    return jsonb_build_object('error', 'code_required');
  end if;

  v_unit := case when p_is_member and e.price_member_czk is not null then e.price_member_czk else e.price_czk end;
  v_gross := v_unit * v_seats;
  if v_code.id is not null then
    v_discount := case v_code.kind
      when 'percent' then round(v_gross * v_code.value / 100, 2)
      when 'fixed' then least(v_gross, v_code.value)
      else v_gross
    end;
  end if;
  v_amount := greatest(v_gross - v_discount, 0);

  select coalesce(sum(r.seats), 0) into v_taken from public.event_registrations r
  where r.event_id = e.id and r.status in ('confirmed', 'pending_payment');

  if (e.capacity is null or v_taken + v_seats <= e.capacity) and e.status <> 'sold_out' then
    v_status := case when v_amount > 0 then 'pending_payment' else 'confirmed' end;
    v_payment := case when v_amount > 0 then 'unpaid' else 'not_required' end;
  elsif e.waitlist_enabled and (e.capacity is null or v_seats <= e.capacity) then
    v_status := 'waitlist';
    v_payment := 'not_required';
  else
    return jsonb_build_object('error', 'full');
  end if;

  insert into public.event_registrations (
    event_id, user_id, full_name, email, phone, custom_answers, status, payment_status, amount_czk,
    variable_symbol, ticket_token, lang, gdpr_consent_at, seats, guest_names, photo_consent, code_id, discount_czk
  ) values (
    e.id, p_user_id, btrim(p_full_name), lower(btrim(p_email)), nullif(btrim(coalesce(p_phone, '')), ''),
    coalesce(p_custom_answers, '{}'::jsonb), v_status, v_payment, v_amount,
    public.new_variable_symbol(e.payment_vs_prefix), public.new_ticket_token(),
    case when p_lang = 'en' then 'en' else 'cs' end, now(),
    v_seats, nullif(btrim(coalesce(p_guest_names, '')), ''), p_photo_consent, v_code.id, v_discount
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'status', v_row.status,
    'payment_status', v_row.payment_status,
    'amount_czk', v_row.amount_czk,
    'variable_symbol', v_row.variable_symbol,
    'ticket_token', v_row.ticket_token,
    'seats', v_row.seats
  );
exception
  when unique_violation then
    return jsonb_build_object('error', 'already_registered');
end;
$$;

revoke all on function public.register_for_event(uuid, text, text, text, jsonb, uuid, boolean, text, boolean, integer, boolean, text, text) from public, anon, authenticated;
grant execute on function public.register_for_event(uuid, text, text, text, jsonb, uuid, boolean, text, boolean, integer, boolean, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Waitlist: kapacita v místech, lhůta na potvrzení (EVT-006)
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
  v_confirm integer;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found or e.deleted_at is not null or e.status in ('cancelled', 'finished', 'sold_out') then
    return 0;
  end if;
  v_confirm := nullif(coalesce(e.registration_rules, '{}'::jsonb) ->> 'confirm_hours', '')::integer;

  loop
    select coalesce(sum(r.seats), 0) into v_taken from public.event_registrations r
    where r.event_id = e.id and r.status in ('confirmed', 'pending_payment');

    select * into v_next from public.event_registrations r
    where r.event_id = e.id and r.status = 'waitlist' and r.anonymized_at is null
    order by r.created_at, r.id
    limit 1
    for update skip locked;
    exit when not found;
    -- Pořadí se neobchází: když první náhradník (se svým doprovodem) nevejde, čeká se.
    exit when e.capacity is not null and v_taken + v_next.seats > e.capacity;

    update public.event_registrations
    set status = case when amount_czk > 0 then 'pending_payment' else 'confirmed' end,
        payment_status = case when amount_czk > 0 then 'unpaid' else 'not_required' end,
        promoted_at = now(),
        notify_promotion = true,
        confirm_by = case when v_confirm is not null and v_confirm > 0 then now() + make_interval(hours => v_confirm) else null end,
        confirmed_at = null
    where id = v_next.id;
    v_promoted := v_promoted + 1;
  end loop;

  return v_promoted;
end;
$$;

revoke all on function public.promote_event_waitlist(uuid) from public, anon, authenticated;
grant execute on function public.promote_event_waitlist(uuid) to service_role;

-- Obsazenost veřejně jen jako počty míst.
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
      'taken', coalesce(sum(r.seats) filter (where r.status in ('confirmed', 'pending_payment')), 0),
      'waitlist', coalesce(sum(r.seats) filter (where r.status = 'waitlist'), 0)
    )
    from public.event_registrations r
    where r.event_id = p_event_id
  ) end;
$$;

revoke all on function public.event_registration_stats(uuid) from public;
grant execute on function public.event_registration_stats(uuid) to anon, authenticated, service_role;

-- Anonymizace: navíc jména doprovodu.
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
      guest_names = null,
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
