-- 001_core.sql — základ Pupen v3 (Design Shell).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Obsah: profiles (napojené na auth.users), module_settings (feature flagy, výchozí 'hidden' dle CUST-001),
-- site_settings (globální klíč/hodnota). Všechny tabulky mají zapnuté RLS.
-- Bez vlastního BEGIN/COMMIT: transakci obstarává spouštěč migrací (Ostatní/scripts/db/migrate.js).

-- ---------------------------------------------------------------------------
-- Pomocná funkce: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  email              text,
  full_name          text,
  avatar_url         text,
  locale             text not null default 'cs' check (locale in ('cs', 'en')),
  is_member          boolean not null default false,
  is_admin           boolean not null default false,
  is_superadmin      boolean not null default false,
  -- Oprávnění po modulech: { "<module_key>": "view" | "edit" }. Čte je requireModulePermission().
  module_permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(module_permissions) = 'object'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Profil vzniká automaticky s novým uživatelem.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', null))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Doplnění profilů pro uživatele, kteří už existují.
insert into public.profiles (id, email)
select u.id, u.email from auth.users u
on conflict (id) do nothing;

-- Je aktuální uživatel superadmin? SECURITY DEFINER, aby se politika na profiles nezacyklila.
create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.is_superadmin from public.profiles p where p.id = auth.uid()), false);
$$;

alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_superadmin());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Uživatel smí sám měnit jen neprivilegované sloupce. Role a oprávnění mění jen service role (server po guardu).
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, locale) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- module_settings — feature flagy modulů (CUST-001: nový modul je ve výchozím stavu 'hidden')
-- ---------------------------------------------------------------------------
create table if not exists public.module_settings (
  module_key  text primary key check (module_key ~ '^[a-z][a-z0-9_]*$'),
  visibility  text not null default 'hidden' check (visibility in ('hidden', 'admin_only', 'members', 'public')),
  config      jsonb not null default '{}'::jsonb,
  updated_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists module_settings_set_updated_at on public.module_settings;
create trigger module_settings_set_updated_at
  before update on public.module_settings
  for each row execute function public.set_updated_at();

-- Plánované moduly zaregistrujeme jako skryté. Existující řádky (a ručně zapnuté moduly) se nemění.
insert into public.module_settings (module_key, visibility)
values
  ('events', 'hidden'),
  ('news', 'hidden')
on conflict (module_key) do nothing;

alter table public.module_settings enable row level security;

-- Veřejně čitelné jsou jen flagy modulů, které nejsou skryté; zápis jen service role.
drop policy if exists module_settings_select_visible on public.module_settings;
create policy module_settings_select_visible on public.module_settings
  for select to anon, authenticated
  using (visibility <> 'hidden' or public.is_superadmin());

-- ---------------------------------------------------------------------------
-- site_settings — globální nastavení webu (klíč/hodnota)
-- ---------------------------------------------------------------------------
create table if not exists public.site_settings (
  key         text primary key check (key ~ '^[a-z][a-z0-9_.]*$'),
  value       jsonb not null default '{}'::jsonb,
  is_public   boolean not null default false,
  updated_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
  before update on public.site_settings
  for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

-- Anon čte jen veřejné klíče (používá i /api/health); zápis jen service role.
drop policy if exists site_settings_select_public on public.site_settings;
create policy site_settings_select_public on public.site_settings
  for select to anon, authenticated
  using (is_public or public.is_superadmin());
