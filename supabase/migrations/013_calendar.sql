-- 013_calendar.sql: Modul Kalendář (CAL-001 až CAL-044, AUT-001: interaktivní kalendář, import PDF/ICS/textu, ICS a JSON feed).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Obsah:
--   * module_settings: calendar, výchozí 'hidden' (CUST-001).
--   * calendar_imports: historie importů (kdo, kdy, jaký soubor, SHA-256 proti duplicitnímu importu, rollback).
--   * calendar_entries: položky kalendáře. Celodenní jako datum (start_date/end_date), ostatní timestamptz.
--     audience public / members / internal (CAL-015): internal vidí jen správci modulu.
--   * Privátní bucket calendar-sources: zdrojové PDF a .ics importů. Odkaz z položky jde přes
--     /api/calendar/sources/[importId] (kontrola, že návštěvník vidí aspoň jednu položku importu, pak podepsaný odkaz 60 s).
--   * RLS na všech tabulkách (SEC-005). Zápis jen service role (server po requireModulePermission).

-- ---------------------------------------------------------------------------
-- Modul (CUST-001: výchozí 'hidden', existující nastavení se nemění)
-- ---------------------------------------------------------------------------
insert into public.module_settings (module_key, visibility)
values ('calendar', 'hidden')
on conflict (module_key) do nothing;

-- ---------------------------------------------------------------------------
-- calendar_imports
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_imports (
  id                uuid primary key default gen_random_uuid(),
  kind              text not null check (kind in ('pdf', 'ics', 'text')),
  -- Pojmenovaný zdroj, např. „Harmonogram FAPPZ 2026/27“: podle něj se hledá předchozí verze pro diff (CAL-009).
  source_label      text not null check (length(trim(source_label)) between 1 and 200),
  file_name         text check (file_name is null or length(file_name) <= 255),
  file_sha256       text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  -- Cesta v privátním bucketu calendar-sources (ne veřejná URL).
  file_path         text check (file_path is null or length(file_path) <= 300),
  entries_count     integer not null default 0 check (entries_count >= 0),
  created_by        uuid references auth.users (id) on delete set null,
  created_by_email  text,
  created_at        timestamptz not null default now(),
  rolled_back_at    timestamptz,
  superseded_by     uuid references public.calendar_imports (id) on delete set null
);

-- Stejný soubor nejde naimportovat dvakrát, dokud jeho import nebyl vrácen (CAL-007).
create unique index if not exists calendar_imports_active_sha_key
  on public.calendar_imports (file_sha256)
  where file_sha256 is not null and rolled_back_at is null;
create index if not exists calendar_imports_label_idx on public.calendar_imports (lower(source_label), created_at desc);

alter table public.calendar_imports enable row level security;
revoke all on public.calendar_imports from anon, authenticated;
grant select on public.calendar_imports to authenticated;

drop policy if exists calendar_imports_select_admin on public.calendar_imports;
create policy calendar_imports_select_admin on public.calendar_imports
  for select to authenticated
  using (public.has_module_permission('calendar', 'view'));

-- ---------------------------------------------------------------------------
-- calendar_entries
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_entries (
  id              uuid primary key default gen_random_uuid(),
  title_cs        text not null check (length(trim(title_cs)) between 1 and 200),
  title_en        text not null default '' check (length(title_en) <= 200),
  description_cs  text not null default '' check (length(description_cs) <= 4000),
  description_en  text not null default '' check (length(description_en) <= 4000),
  category        text not null default 'event' check (category in ('event', 'meeting', 'academic', 'deadline', 'pr', 'holiday')),
  scope           text not null default 'pupen' check (scope in ('pupen', 'fappz', 'czu')),
  audience        text not null default 'internal' check (audience in ('public', 'members', 'internal')),
  team            text check (team is null or team in ('leadership', 'pr', 'production', 'it', 'finance', 'education')),
  location        text not null default '' check (length(location) <= 200),
  room_key        text check (room_key is null or room_key in ('A341', 'A237', 'KLUB_B', 'AULA', 'ONLINE')),
  all_day         boolean not null default false,
  starts_at       timestamptz,
  ends_at         timestamptz,
  start_date      date,
  end_date        date,
  is_tentative    boolean not null default false,
  is_background   boolean not null default false,
  tags            text[] not null default '{}' check (cardinality(tags) <= 10),
  url             text check (url is null or url ~ '^(https://|/)[^\s]*$'),
  import_id       uuid references public.calendar_imports (id) on delete set null,
  -- Import má uložený zdrojový soubor (odkaz „Zdroj“ u položky, CAL-026).
  has_source_file boolean not null default false,
  source_page     integer check (source_page is null or source_page between 1 and 10000),
  source_text     text not null default '' check (length(source_text) <= 400),
  external_uid    text check (external_uid is null or length(external_uid) <= 300),
  -- Normalizovaný název + začátek + působnost (CAL-007): stejný termín se neuloží dvakrát.
  dedupe_key      text not null check (length(dedupe_key) <= 300),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint calendar_entries_time_shape check (
    (all_day and start_date is not null and end_date is not null and end_date >= start_date and starts_at is null and ends_at is null)
    or (not all_day and starts_at is not null and (ends_at is null or ends_at >= starts_at) and start_date is null and end_date is null)
  )
);

create unique index if not exists calendar_entries_dedupe_key on public.calendar_entries (dedupe_key);
create index if not exists calendar_entries_starts_idx on public.calendar_entries (starts_at) where not all_day;
create index if not exists calendar_entries_dates_idx on public.calendar_entries (start_date, end_date) where all_day;
create index if not exists calendar_entries_import_idx on public.calendar_entries (import_id) where import_id is not null;

drop trigger if exists calendar_entries_set_updated_at on public.calendar_entries;
create trigger calendar_entries_set_updated_at
  before update on public.calendar_entries
  for each row execute function public.set_updated_at();

alter table public.calendar_entries enable row level security;

-- Autor, zdrojový řádek a deduplikační klíč nejsou veřejné ani u řádků, které RLS pustí: práva na sloupce.
revoke all on public.calendar_entries from anon, authenticated;
grant select (
  id, title_cs, title_en, description_cs, description_en, category, scope, audience, team, location, room_key,
  all_day, starts_at, ends_at, start_date, end_date, is_tentative, is_background, tags, url, import_id, has_source_file, source_page,
  created_at, updated_at
) on public.calendar_entries to anon, authenticated;

drop policy if exists calendar_entries_select_visible on public.calendar_entries;
create policy calendar_entries_select_visible on public.calendar_entries
  for select to anon, authenticated
  using (
    (public.module_readable('calendar')
      and (audience = 'public' or (audience = 'members' and public.auth_profile_role() is not null)))
    or public.has_module_permission('calendar', 'view')
  );

-- ---------------------------------------------------------------------------
-- calendar_apply_import(): uložení importu v jedné transakci (jen service role, volá server po guardu).
-- Při nahrazení předchozí verze (CAL-009) smaže její položky, vloží nové (duplicity podle dedupe_key
-- přeskočí, CAL-007) a předchozí import označí superseded_by. Vrací počet vložených položek.
-- ---------------------------------------------------------------------------
create or replace function public.calendar_apply_import(p_import_id uuid, p_supersede_id uuid, p_entries jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer;
begin
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 1000 then
    raise exception 'invalid_entries';
  end if;

  if p_supersede_id is not null then
    delete from public.calendar_entries where import_id = p_supersede_id;
    update public.calendar_imports set superseded_by = p_import_id where id = p_supersede_id and rolled_back_at is null;
  end if;

  with inserted as (
    insert into public.calendar_entries (
      title_cs, title_en, description_cs, description_en, category, scope, audience, team, location, room_key,
      all_day, starts_at, ends_at, start_date, end_date, is_tentative, is_background, tags, url,
      import_id, has_source_file, source_page, source_text, external_uid, dedupe_key, created_by
    )
    select
      x.title_cs, coalesce(x.title_en, ''), coalesce(x.description_cs, ''), coalesce(x.description_en, ''), x.category, x.scope,
      x.audience, x.team, coalesce(x.location, ''), x.room_key, x.all_day, x.starts_at, x.ends_at, x.start_date, x.end_date,
      coalesce(x.is_tentative, false), coalesce(x.is_background, false), coalesce(x.tags, '{}'), x.url,
      p_import_id, coalesce(x.has_source_file, false), x.source_page, coalesce(x.source_text, ''), x.external_uid, x.dedupe_key, x.created_by
    from jsonb_to_recordset(p_entries) as x(
      title_cs text, title_en text, description_cs text, description_en text, category text, scope text, audience text,
      team text, location text, room_key text, all_day boolean, starts_at timestamptz, ends_at timestamptz,
      start_date date, end_date date, is_tentative boolean, is_background boolean, tags text[], url text,
      has_source_file boolean, source_page integer, source_text text, external_uid text, dedupe_key text, created_by uuid
    )
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_inserted from inserted;

  update public.calendar_imports set entries_count = v_inserted where id = p_import_id;
  return v_inserted;
end;
$$;

revoke all on function public.calendar_apply_import(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.calendar_apply_import(uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: privátní bucket calendar-sources (PDF a .ics). Bez policies: čte i zapisuje jen service role.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('calendar-sources', 'calendar-sources', false, 15728640, array['application/pdf', 'text/calendar'])
    on conflict (id) do nothing;
  end if;
end;
$$;
