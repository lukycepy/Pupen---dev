-- 005_content_events_core.sql: Modul 2 (veřejné stránky, Aktuality/Blog, jádro akcí).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Obsah:
--   * module_settings: news, events, documents, faq, contact, clubroom, links, about. Vše 'hidden' (CUST-001, WEB-053).
--   * module_readable() / module_access(): stejná pravidla viditelnosti modulu pro RLS i serverové stránky.
--   * articles (WEB-004/005/006/047, ADM-019), events (EVT-001/021/037/042/045/048/058),
--     event_checklist_items (EVT-025), event_organizer_shifts (EVT-024),
--     public_documents (WEB-012), faq_items (WEB-019), contact_messages (WEB-026/027, retence 12 měsíců).
--   * Texty stránek (O spolku, klubovna, /links, kontakty podle agendy, podpora spolku) v site_settings
--     pod klíči content.*: is_public = false, čtou se jen přes get_module_content() podle viditelnosti modulu.
--   * Storage bucket public-documents (PDF).
--   * Všechny tabulky mají RLS (SEC-005). Zápis jen service role (server po requireModulePermission).

-- ---------------------------------------------------------------------------
-- Moduly (CUST-001: výchozí stav 'hidden', existující nastavení se nemění)
-- ---------------------------------------------------------------------------
insert into public.module_settings (module_key, visibility)
values
  ('news', 'hidden'),
  ('events', 'hidden'),
  ('documents', 'hidden'),
  ('faq', 'hidden'),
  ('contact', 'hidden'),
  ('clubroom', 'hidden'),
  ('links', 'hidden'),
  ('about', 'hidden')
on conflict (module_key) do nothing;

-- Smí aktuální uživatel číst obsah modulu?
--   public → kdokoli; members → přihlášený aktivní účet; admin_only → oprávnění 'view' k modulu; hidden → nikdo.
create or replace function public.module_readable(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case m.visibility
      when 'public' then true
      when 'members' then public.auth_profile_role() is not null
      when 'admin_only' then public.has_module_permission(p_module, 'view')
      else false
    end
    from public.module_settings m
    where m.module_key = p_module
  ), false);
$$;

-- Pro serverové stránky: 'ok' (zobrazit), 'login' (modul jen pro členy, návštěvník není přihlášený), 'hidden' (404).
create or replace function public.module_access(p_module text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.module_readable(p_module) then 'ok'
    when exists (select 1 from public.module_settings m where m.module_key = p_module and m.visibility = 'members')
      and auth.uid() is null then 'login'
    else 'hidden'
  end;
$$;

revoke all on function public.module_readable(text) from public;
revoke all on function public.module_access(text) from public;
grant execute on function public.module_readable(text) to anon, authenticated;
grant execute on function public.module_access(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- articles: Aktuality / Blog
-- ---------------------------------------------------------------------------
create table if not exists public.articles (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title_cs         text not null check (length(title_cs) between 1 and 200),
  title_en         text not null default '' check (length(title_en) <= 200),
  excerpt_cs       text not null default '' check (length(excerpt_cs) <= 500),
  excerpt_en       text not null default '' check (length(excerpt_en) <= 500),
  content_cs       text not null default '' check (length(content_cs) <= 50000),
  content_en       text not null default '' check (length(content_en) <= 50000),
  category         text not null default 'news' check (category in ('news', 'blog', 'report', 'announcement', 'guide')),
  tags             text[] not null default '{}'::text[] check (cardinality(tags) <= 12),
  cover_image_url  text check (cover_image_url is null or cover_image_url ~ '^https://'),
  status           text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'archived')),
  is_featured      boolean not null default false,
  published_at     timestamptz,
  author_id        uuid references auth.users (id) on delete set null,
  approved_by      uuid references auth.users (id) on delete set null,
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create unique index if not exists articles_slug_key on public.articles (slug);
create index if not exists articles_public_idx on public.articles (published_at desc) where status = 'published' and deleted_at is null;
create index if not exists articles_tags_idx on public.articles using gin (tags);

drop trigger if exists articles_set_updated_at on public.articles;
create trigger articles_set_updated_at
  before update on public.articles
  for each row execute function public.set_updated_at();

alter table public.articles enable row level security;
revoke all on public.articles from anon, authenticated;
grant select on public.articles to anon, authenticated;

-- Veřejně jen publikované, nesmazané, s datem publikace v minulosti (WEB-006) a s viditelným modulem.
drop policy if exists articles_select_published on public.articles;
create policy articles_select_published on public.articles
  for select to anon, authenticated
  using (
    (status = 'published' and published_at is not null and published_at <= now() and deleted_at is null
      and public.module_readable('news'))
    or public.has_module_permission('news', 'view')
  );

-- ---------------------------------------------------------------------------
-- events: jádro akcí (bez registrací a vstupenek, ty přijdou v Modulu 3)
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id                         uuid primary key default gen_random_uuid(),
  slug                       text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title_cs                   text not null check (length(title_cs) between 1 and 200),
  title_en                   text not null default '' check (length(title_en) <= 200),
  description_cs             text not null default '' check (length(description_cs) <= 20000),
  description_en             text not null default '' check (length(description_en) <= 20000),
  event_type                 text not null default 'other' check (event_type in ('party', 'lecture', 'workshop', 'sport', 'trip', 'meeting', 'culture', 'other')),
  location_name              text not null default '' check (length(location_name) <= 200),
  location_address           text not null default '' check (length(location_address) <= 300),
  location_instructions_cs   text not null default '' check (length(location_instructions_cs) <= 2000),
  location_instructions_en   text not null default '' check (length(location_instructions_en) <= 2000),
  -- { lat, lng, mapy_cz, google_maps, osm }: GPS a volitelné vlastní odkazy na mapy (EVT-042)
  map_links                  jsonb not null default '{}'::jsonb check (jsonb_typeof(map_links) = 'object'),
  starts_at                  timestamptz not null,
  ends_at                    timestamptz,
  capacity                   integer check (capacity is null or capacity between 1 and 100000),
  cover_image_url            text check (cover_image_url is null or cover_image_url ~ '^https://'),
  status                     text not null default 'draft' check (status in ('draft', 'planned', 'registration_open', 'sold_out', 'finished', 'cancelled')),
  visibility                 text not null default 'public' check (visibility in ('public', 'members_only', 'private_link')),
  private_token              text check (private_token is null or private_token ~ '^[A-Za-z0-9_-]{24,64}$'),
  is_featured                boolean not null default false,
  -- [{ name, url }] spolupořadatelé (EVT-045)
  co_organizers              jsonb not null default '[]'::jsonb check (jsonb_typeof(co_organizers) = 'array'),
  -- Opakované akce (EVT-021): kopie vytvořené z jedné akce sdílí series_id.
  series_id                  uuid,
  lessons_learned            text not null default '' check (length(lessons_learned) <= 20000),
  deleted_at                 timestamptz,
  created_by                 uuid references auth.users (id) on delete set null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint events_dates_check check (ends_at is null or ends_at >= starts_at)
);

create unique index if not exists events_slug_key on public.events (slug);
create index if not exists events_starts_at_idx on public.events (starts_at) where deleted_at is null;
create index if not exists events_series_idx on public.events (series_id) where series_id is not null;

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

alter table public.events enable row level security;

-- Tajný token, poznámky organizátorů a autor nejsou veřejné ani pro řádky, které RLS pustí: práva na sloupce.
revoke all on public.events from anon, authenticated;
grant select (
  id, slug, title_cs, title_en, description_cs, description_en, event_type, location_name, location_address,
  location_instructions_cs, location_instructions_en, map_links, starts_at, ends_at, capacity, cover_image_url,
  status, visibility, is_featured, co_organizers, series_id, created_at, updated_at
) on public.events to anon, authenticated;

drop policy if exists events_select_visible on public.events;
create policy events_select_visible on public.events
  for select to anon, authenticated
  using (
    (deleted_at is null and status <> 'draft' and public.module_readable('events')
      and (visibility = 'public' or (visibility = 'members_only' and public.auth_profile_role() is not null)))
    or public.has_module_permission('events', 'view')
  );

-- Neveřejná akce přes tajný odkaz (EVT-037). Vrací jen veřejné sloupce, token se nikdy nevrací.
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
           e.series_id, e.created_at, e.updated_at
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
-- event_checklist_items (EVT-025) a event_organizer_shifts (EVT-024): jen interní
-- ---------------------------------------------------------------------------
create table if not exists public.event_checklist_items (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  phase       text not null default 'before' check (phase in ('before', 'during', 'after')),
  title       text not null check (length(title) between 1 and 200),
  assignee    text not null default '' check (length(assignee) <= 120),
  is_done     boolean not null default false,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists event_checklist_items_event_idx on public.event_checklist_items (event_id, phase, position);

drop trigger if exists event_checklist_items_set_updated_at on public.event_checklist_items;
create trigger event_checklist_items_set_updated_at
  before update on public.event_checklist_items
  for each row execute function public.set_updated_at();

create table if not exists public.event_organizer_shifts (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events (id) on delete cascade,
  role         text not null check (length(role) between 1 and 80),
  person_name  text not null default '' check (length(person_name) <= 120),
  starts_at    timestamptz,
  ends_at      timestamptz,
  note         text not null default '' check (length(note) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint event_organizer_shifts_dates_check check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create index if not exists event_organizer_shifts_event_idx on public.event_organizer_shifts (event_id, starts_at);

drop trigger if exists event_organizer_shifts_set_updated_at on public.event_organizer_shifts;
create trigger event_organizer_shifts_set_updated_at
  before update on public.event_organizer_shifts
  for each row execute function public.set_updated_at();

alter table public.event_checklist_items enable row level security;
alter table public.event_organizer_shifts enable row level security;
revoke all on public.event_checklist_items from anon, authenticated;
revoke all on public.event_organizer_shifts from anon, authenticated;
grant select on public.event_checklist_items to authenticated;
grant select on public.event_organizer_shifts to authenticated;

drop policy if exists event_checklist_items_select_staff on public.event_checklist_items;
create policy event_checklist_items_select_staff on public.event_checklist_items
  for select to authenticated
  using (public.has_module_permission('events', 'view'));

drop policy if exists event_organizer_shifts_select_staff on public.event_organizer_shifts;
create policy event_organizer_shifts_select_staff on public.event_organizer_shifts
  for select to authenticated
  using (public.has_module_permission('events', 'view'));

-- ---------------------------------------------------------------------------
-- public_documents (WEB-012)
-- ---------------------------------------------------------------------------
create table if not exists public.public_documents (
  id              uuid primary key default gen_random_uuid(),
  title_cs        text not null check (length(title_cs) between 1 and 200),
  title_en        text not null default '' check (length(title_en) <= 200),
  description_cs  text not null default '' check (length(description_cs) <= 1000),
  description_en  text not null default '' check (length(description_en) <= 1000),
  category        text not null default 'other' check (category in ('statutes', 'annual_report', 'ethics', 'minutes', 'other')),
  file_url        text not null check (file_url ~ '^https://'),
  year            integer check (year is null or year between 1990 and 2100),
  position        integer not null default 0,
  is_published    boolean not null default true,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists public_documents_order_idx on public.public_documents (category, position, year desc);

drop trigger if exists public_documents_set_updated_at on public.public_documents;
create trigger public_documents_set_updated_at
  before update on public.public_documents
  for each row execute function public.set_updated_at();

alter table public.public_documents enable row level security;
revoke all on public.public_documents from anon, authenticated;
grant select on public.public_documents to anon, authenticated;

drop policy if exists public_documents_select_visible on public.public_documents;
create policy public_documents_select_visible on public.public_documents
  for select to anon, authenticated
  using ((is_published and public.module_readable('documents')) or public.has_module_permission('documents', 'view'));

-- ---------------------------------------------------------------------------
-- faq_items (WEB-019)
-- ---------------------------------------------------------------------------
create table if not exists public.faq_items (
  id            uuid primary key default gen_random_uuid(),
  category      text not null default 'general' check (category in ('general', 'membership', 'events', 'study', 'clubroom', 'other')),
  question_cs   text not null check (length(question_cs) between 1 and 300),
  question_en   text not null default '' check (length(question_en) <= 300),
  answer_cs     text not null check (length(answer_cs) between 1 and 5000),
  answer_en     text not null default '' check (length(answer_en) <= 5000),
  position      integer not null default 0,
  is_published  boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists faq_items_order_idx on public.faq_items (category, position);

drop trigger if exists faq_items_set_updated_at on public.faq_items;
create trigger faq_items_set_updated_at
  before update on public.faq_items
  for each row execute function public.set_updated_at();

alter table public.faq_items enable row level security;
revoke all on public.faq_items from anon, authenticated;
grant select on public.faq_items to anon, authenticated;

drop policy if exists faq_items_select_visible on public.faq_items;
create policy faq_items_select_visible on public.faq_items
  for select to anon, authenticated
  using ((is_published and public.module_readable('faq')) or public.has_module_permission('faq', 'view'));

-- ---------------------------------------------------------------------------
-- contact_messages (WEB-026, WEB-027). Osobní údaje: jen pro správce modulu contact, mažou se po 12 měsících.
-- Zapisuje jen server (service role) po validaci, rate limitu a honeypotu v /api/contact.
-- ---------------------------------------------------------------------------
create table if not exists public.contact_messages (
  id           uuid primary key default gen_random_uuid(),
  topic        text not null check (topic in ('pr', 'membership', 'it', 'billing', 'general')),
  name         text not null check (length(name) between 2 and 100),
  email        text not null check (length(email) between 3 and 254),
  message      text not null check (length(message) between 10 and 5000),
  lang         text not null default 'cs' check (lang in ('cs', 'en')),
  status       text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  handled_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '12 months')
);

create index if not exists contact_messages_status_idx on public.contact_messages (status, created_at desc);
create index if not exists contact_messages_expires_idx on public.contact_messages (expires_at);

drop trigger if exists contact_messages_set_updated_at on public.contact_messages;
create trigger contact_messages_set_updated_at
  before update on public.contact_messages
  for each row execute function public.set_updated_at();

alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from anon, authenticated;
grant select on public.contact_messages to authenticated;

drop policy if exists contact_messages_select_staff on public.contact_messages;
create policy contact_messages_select_staff on public.contact_messages
  for select to authenticated
  using (public.has_module_permission('contact', 'view'));

-- ---------------------------------------------------------------------------
-- Texty stránek v site_settings (is_public = false). Veřejně jen přes get_module_content() podle modulu.
-- Výchozí obsah je prázdný (CUST-001); podpora spolku je vypnutá.
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value, is_public)
values
  ('content.about', '{"intro_cs": "", "intro_en": "", "mission_cs": "", "mission_en": "", "history_cs": "", "history_en": "", "committee": []}'::jsonb, false),
  ('content.clubroom', '{"intro_cs": "", "intro_en": "", "rules_cs": "", "rules_en": "", "rooms": []}'::jsonb, false),
  ('content.links', '{"intro_cs": "", "intro_en": "", "items": []}'::jsonb, false),
  ('content.contacts', '{"items": []}'::jsonb, false),
  ('content.support', '{"enabled": false, "account_number": "", "iban": "", "transparent_url": "", "note_cs": "", "note_en": "", "show_qr": false}'::jsonb, false),
  ('contact.routing', '{"pr": [], "membership": [], "it": [], "billing": [], "general": []}'::jsonb, false)
on conflict (key) do nothing;

create or replace function public.get_module_content(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select s.value
  from public.site_settings s
  where s.key = p_key
    and case p_key
      when 'content.about' then public.module_readable('about')
      when 'content.clubroom' then public.module_readable('clubroom')
      when 'content.links' then public.module_readable('links')
      when 'content.contacts' then public.module_readable('contact')
      -- Podpora spolku (WEB-049) má vlastní přepínač, výchozí vypnutý.
      when 'content.support' then coalesce((s.value ->> 'enabled')::boolean, false)
      else false
    end;
$$;

revoke all on function public.get_module_content(text) from public;
grant execute on function public.get_module_content(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: veřejný bucket public-documents (PDF dokumentů spolku). Nahrává jen server po guardu.
-- Obrázky (cover článků a akcí, fotky výboru) jdou do public-assets z 003.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('public-documents', 'public-documents', true, 15728640, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end
$$;
