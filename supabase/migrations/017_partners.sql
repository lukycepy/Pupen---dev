-- 017_partners.sql: Modul Partneři & CRM.
-- WEB-017 veřejná sekce partnerů (loga, úrovně, prokliky), WEB-018 stránka Spolupráce s media kitem,
-- ADM-029 interní CRM (organizace, kontakty, historie), ADM-030 follow-upy, ADM-052 smlouvy a prodloužení,
-- AUT-018 upozornění na konec smluv, INT-015 doplnění údajů z ARES (veřejné bezplatné API).
-- Idempotentní; bez vlastního BEGIN/COMMIT.
--
-- CRM data čte jen správce s partners/view (RLS), zapisuje jen service role po guardu.
-- Veřejnost vidí jen vybrané sloupce přes public_partners() (security definer).

insert into public.module_settings (module_key, visibility)
values ('partners', 'hidden')
on conflict (module_key) do nothing;

-- ---------------------------------------------------------------------------
-- partner_orgs: organizace (partner, sponzor, dodavatel, fakulta…)
-- ---------------------------------------------------------------------------
create table if not exists public.partner_orgs (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (length(trim(name)) between 1 and 200),
  ico                   text check (ico is null or ico ~ '^[0-9]{8}$'),
  dic                   text check (dic is null or dic ~ '^[A-Z]{2}[0-9A-Z]{2,12}$'),
  address               text not null default '' check (length(address) <= 400),
  website               text check (website is null or website ~ '^https?://'),
  kind                  text not null default 'partner' check (kind in ('partner', 'sponsor', 'supplier', 'faculty', 'media', 'other')),
  stage                 text not null default 'lead' check (stage in ('lead', 'contacted', 'negotiating', 'active', 'paused', 'ended')),
  notes                 text not null default '' check (length(notes) <= 8000),
  owner_id              uuid references auth.users (id) on delete set null,
  next_followup_on      date,
  followup_note         text not null default '' check (length(followup_note) <= 500),
  followup_reminded_on  date,
  -- Veřejná prezentace (WEB-017): jen když is_public = true
  is_public             boolean not null default false,
  public_tier           text not null default 'partner' check (public_tier in ('general', 'gold', 'silver', 'bronze', 'partner', 'media', 'faculty')),
  logo_url              text check (logo_url is null or logo_url ~ '^https://'),
  public_url            text check (public_url is null or public_url ~ '^https://'),
  public_text_cs        text not null default '' check (length(public_text_cs) <= 600),
  public_text_en        text not null default '' check (length(public_text_en) <= 600),
  public_position       integer not null default 0,
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create unique index if not exists partner_orgs_ico_key on public.partner_orgs (ico) where ico is not null;
create index if not exists partner_orgs_followup_idx on public.partner_orgs (next_followup_on) where next_followup_on is not null;

drop trigger if exists partner_orgs_set_updated_at on public.partner_orgs;
create trigger partner_orgs_set_updated_at
  before update on public.partner_orgs
  for each row execute function public.set_updated_at();

create table if not exists public.partner_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.partner_orgs (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 200),
  role        text not null default '' check (length(role) <= 200),
  email       text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+$')),
  phone       text check (phone is null or phone ~ '^[0-9 +()-]{6,30}$'),
  note        text not null default '' check (length(note) <= 1000),
  created_at  timestamptz not null default now()
);

create index if not exists partner_contacts_org_idx on public.partner_contacts (org_id);

create table if not exists public.partner_interactions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.partner_orgs (id) on delete cascade,
  kind         text not null default 'note' check (kind in ('email', 'call', 'meeting', 'note')),
  happened_on  date not null default current_date,
  summary      text not null check (length(trim(summary)) between 1 and 4000),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists partner_interactions_org_idx on public.partner_interactions (org_id, happened_on desc);

create table if not exists public.partner_contracts (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.partner_orgs (id) on delete cascade,
  title                text not null check (length(trim(title)) between 1 and 200),
  value_czk            numeric(12, 2) check (value_czk is null or value_czk >= 0),
  starts_on            date,
  ends_on              date,
  renewal_notice_days  integer not null default 30 check (renewal_notice_days between 1 and 365),
  file_path            text check (file_path is null or file_path ~ '^[0-9]{4}/[0-9a-f-]{36}\.pdf$'),
  notes                text not null default '' check (length(notes) <= 2000),
  reminded_on          date,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create index if not exists partner_contracts_end_idx on public.partner_contracts (ends_on) where ends_on is not null;

drop trigger if exists partner_contracts_set_updated_at on public.partner_contracts;
create trigger partner_contracts_set_updated_at
  before update on public.partner_contracts
  for each row execute function public.set_updated_at();

-- Texty stránky Spolupráce a media kit (WEB-018): jeden řádek.
create table if not exists public.partner_page (
  id              boolean primary key default true check (id),
  intro_cs        text not null default '' check (length(intro_cs) <= 4000),
  intro_en        text not null default '' check (length(intro_en) <= 4000),
  offer_cs        text not null default '' check (length(offer_cs) <= 4000),
  offer_en        text not null default '' check (length(offer_en) <= 4000),
  media_kit_url   text check (media_kit_url is null or media_kit_url ~ '^https://'),
  contact_email   text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+$'),
  updated_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);

insert into public.partner_page (id) values (true) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- RLS: CRM jen pro správce modulu (čtení), zápis service role.
-- ---------------------------------------------------------------------------
alter table public.partner_orgs enable row level security;
alter table public.partner_contacts enable row level security;
alter table public.partner_interactions enable row level security;
alter table public.partner_contracts enable row level security;
alter table public.partner_page enable row level security;

revoke all on public.partner_orgs, public.partner_contacts, public.partner_interactions, public.partner_contracts, public.partner_page from anon, authenticated;
grant select on public.partner_orgs, public.partner_contacts, public.partner_interactions, public.partner_contracts, public.partner_page to authenticated;

drop policy if exists partner_orgs_select_staff on public.partner_orgs;
create policy partner_orgs_select_staff on public.partner_orgs for select to authenticated using (public.has_module_permission('partners', 'view'));
drop policy if exists partner_contacts_select_staff on public.partner_contacts;
create policy partner_contacts_select_staff on public.partner_contacts for select to authenticated using (public.has_module_permission('partners', 'view'));
drop policy if exists partner_interactions_select_staff on public.partner_interactions;
create policy partner_interactions_select_staff on public.partner_interactions for select to authenticated using (public.has_module_permission('partners', 'view'));
drop policy if exists partner_contracts_select_staff on public.partner_contracts;
create policy partner_contracts_select_staff on public.partner_contracts for select to authenticated using (public.has_module_permission('partners', 'view'));
drop policy if exists partner_page_select_staff on public.partner_page;
create policy partner_page_select_staff on public.partner_page for select to authenticated using (public.has_module_permission('partners', 'view'));

-- Veřejný výpis: jen zveřejnění partneři a texty stránky, jen když je modul pro volajícího viditelný.
create or replace function public.public_partners()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.module_readable('partners') then null else jsonb_build_object(
    'page', (select jsonb_build_object('intro_cs', p.intro_cs, 'intro_en', p.intro_en, 'offer_cs', p.offer_cs, 'offer_en', p.offer_en, 'media_kit_url', p.media_kit_url, 'contact_email', p.contact_email)
             from public.partner_page p where p.id),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'tier', o.public_tier, 'logo_url', o.logo_url, 'url', o.public_url, 'text_cs', o.public_text_cs, 'text_en', o.public_text_en)
                       order by o.public_position, o.name)
      from public.partner_orgs o where o.is_public
    ), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.public_partners() from public;
grant execute on function public.public_partners() to anon, authenticated, service_role;

-- Privátní bucket pro PDF smluv (stažení jen podepsaným odkazem po guardu).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('partner-contracts', 'partner-contracts', false, 15728640, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end;
$$;
