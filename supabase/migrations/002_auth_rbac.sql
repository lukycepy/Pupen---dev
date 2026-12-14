-- 002_auth_rbac.sql: Modul 1 (Auth, Profily, RBAC, minimální Admin Shell).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Obsah:
--   * profiles: role (member/moderator/admin/superadmin), is_active, unikátní username; převod starých
--     booleanů is_admin/is_superadmin na role
--   * handle_new_user (+ backfill), synchronizace e-mailu, pojistka „poslední aktivní superadmin“
--   * SQL helpery pro RLS: auth_profile_role(), is_superadmin(), has_module_permission()
--   * admin_audit_logs (ADM-008: actor_type user/system, old_value/new_value)
--   * user_consents (CUST-002: potvrzení seznámení se zásadami ochrany osobních údajů)
--   * site_settings: základní údaje webu, přihlašovací metody (MEM-033, SEC-008, SEC-009),
--     export audit logu, IP whitelist sandboxu (CUST-003). Vše kromě e-mailu a hesla je vypnuté (CUST-001).
--   * check_sandbox_ip(): ověření IP pro proxy bez zveřejnění seznamu adres

-- ---------------------------------------------------------------------------
-- profiles: role, is_active, username
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists role text not null default 'member';
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists username text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('member', 'moderator', 'admin', 'superadmin'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_username_format' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');
  end if;
end
$$;

create unique index if not exists profiles_username_key on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));

-- Převod starých příznaků z 001_core na role. Role je od teď jediný zdroj pravdy.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_superadmin'
  ) then
    execute 'update public.profiles set role = ''superadmin'' where is_superadmin and role = ''member''';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_admin'
  ) then
    execute 'update public.profiles set role = ''admin'' where is_admin and role = ''member''';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Helpery pro RLS (SECURITY DEFINER, aby se politiky na profiles nezacyklily)
-- ---------------------------------------------------------------------------

-- Role aktuálního uživatele, jen pokud je účet aktivní. Jinak null.
create or replace function public.auth_profile_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active;
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.auth_profile_role() = 'superadmin', false);
$$;

-- Stejná logika jako hasModulePermission() v lib/rbac.ts:
-- superadmin smí vše, admin/moderator jen s klíčem v module_permissions, ostatní nic.
create or replace function public.has_module_permission(p_module text, p_level text default 'view')
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case
      when p.role = 'superadmin' then true
      when p.role in ('admin', 'moderator') then
        case p.module_permissions ->> p_module
          when 'edit' then true
          when 'view' then p_level = 'view'
          else false
        end
      else false
    end
    from public.profiles p
    where p.id = auth.uid() and p.is_active
  ), false);
$$;

-- Staré sloupce už nic nečte (helpery výše i aplikace používají role).
alter table public.profiles drop column if exists is_superadmin;
alter table public.profiles drop column if exists is_admin;

-- ---------------------------------------------------------------------------
-- Nový uživatel → profil (+ potvrzení zásad ochrany osobních údajů z registrace)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_full_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  v_username  text := lower(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')), ''));
  v_privacy   text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'privacy_policy_version', '')), '');
begin
  -- Neplatné nebo obsazené uživatelské jméno nesmí shodit registraci, jen se neuloží.
  if v_username is not null and (
    v_username !~ '^[a-z0-9][a-z0-9._-]{2,31}$'
    or exists (select 1 from public.profiles p where lower(p.username) = v_username)
  ) then
    v_username := null;
  end if;

  insert into public.profiles (id, email, full_name, username)
  values (new.id, new.email, left(v_full_name, 120), v_username)
  on conflict (id) do nothing;

  if v_privacy is not null then
    insert into public.user_consents (user_id, document_type, document_version, metadata)
    values (new.id, 'privacy_policy', left(v_privacy, 32), jsonb_build_object('source', 'registration'))
    on conflict do nothing;
  end if;

  return new;
end;
$$;

-- Změna e-mailu v auth.users se propíše do profilu.
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set email = new.email where id = new.id and email is distinct from new.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Pojistka v DB: poslední aktivní superadmin nesmí přijít o roli ani být deaktivován.
-- Advisory lock serializuje souběžné změny dvou superadminů.
create or replace function public.guard_last_superadmin()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.role = 'superadmin' and old.is_active and (new.role <> 'superadmin' or not new.is_active) then
    perform pg_advisory_xact_lock(hashtext('pupen.profiles.last_superadmin'));
    if not exists (
      select 1 from public.profiles p
      where p.role = 'superadmin' and p.is_active and p.id <> old.id
    ) then
      raise exception 'last_superadmin' using hint = 'Nelze odebrat posledního aktivního superadmina.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_last_superadmin on public.profiles;
create trigger profiles_guard_last_superadmin
  before update of role, is_active on public.profiles
  for each row execute function public.guard_last_superadmin();

-- ---------------------------------------------------------------------------
-- user_consents (CUST-002, SEC-012, SEC-034, MEM-054)
-- Evidence potvrzení dokumentů (např. seznámení se Zásadami ochrany osobních údajů) po verzích.
-- ---------------------------------------------------------------------------
create table if not exists public.user_consents (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  document_type     text not null check (document_type ~ '^[a-z][a-z0-9_]*$'),
  document_version  text not null check (length(document_version) between 1 and 32),
  accepted_at       timestamptz not null default now(),
  revoked_at        timestamptz,
  metadata          jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object')
);

create unique index if not exists user_consents_unique_version
  on public.user_consents (user_id, document_type, document_version);
create index if not exists user_consents_user_idx on public.user_consents (user_id);

alter table public.user_consents enable row level security;

revoke all on public.user_consents from anon, authenticated;
grant select on public.user_consents to authenticated;

drop policy if exists user_consents_select_own on public.user_consents;
create policy user_consents_select_own on public.user_consents
  for select to authenticated
  using (user_id = auth.uid() or public.has_module_permission('users', 'view'));

-- Trigger profilu potřebuje user_consents, proto ho (pře)vytváříme až teď.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profilů pro účty, které už existují.
insert into public.profiles (id, email, full_name)
select u.id, u.email, left(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''), 120)
from auth.users u
on conflict (id) do nothing;

update public.profiles p
set email = u.email
from auth.users u
where p.id = u.id and p.email is null and u.email is not null;

-- ---------------------------------------------------------------------------
-- profiles: RLS a práva na sloupce
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.has_module_permission('users', 'view'));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Role, is_active, oprávnění a username mění jen server (service role) po guardu.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (full_name, avatar_url, locale) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- module_settings: RLS (CUST-001, výchozí stav nového modulu je 'hidden')
-- ---------------------------------------------------------------------------
alter table public.module_settings enable row level security;
revoke insert, update, delete on public.module_settings from anon, authenticated;

drop policy if exists module_settings_select_visible on public.module_settings;
create policy module_settings_select_visible on public.module_settings
  for select to anon, authenticated
  using (visibility <> 'hidden' or public.has_module_permission('settings', 'view'));

-- ---------------------------------------------------------------------------
-- site_settings: RLS + výchozí hodnoty
-- ---------------------------------------------------------------------------
alter table public.site_settings enable row level security;
revoke insert, update, delete on public.site_settings from anon, authenticated;

drop policy if exists site_settings_select_public on public.site_settings;
create policy site_settings_select_public on public.site_settings
  for select to anon, authenticated
  using (is_public or public.has_module_permission('settings', 'view'));

-- Výchozí hodnoty. Existující (už upravené) hodnoty se nepřepisují.
-- Přihlašovací metody: zapnuté je jen e-mail + heslo, ostatní jsou připravené a vypnuté.
insert into public.site_settings (key, value, is_public)
values
  ('site.name', to_jsonb('Studentský spolek Pupen, z.s.'::text), true),
  ('site.contact_email', to_jsonb('info@pupen.org'::text), true),
  ('site.banner', '{"enabled": false, "text_cs": "", "text_en": ""}'::jsonb, true),
  ('auth.methods', '{"email_password": true, "username_password": false, "magic_link": false, "google": false, "passkeys": false}'::jsonb, true),
  ('auth.admin_2fa_required', 'false'::jsonb, false),
  ('audit.retention_export', '{"enabled": false, "recipients": []}'::jsonb, false),
  ('sandbox.ip_whitelist', '{"enabled": false, "ips": []}'::jsonb, false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- admin_audit_logs (ADM-008)
-- Zápis jen service role (lib/auth.ts logAdminAction / logSystemAction), čtení admin a superadmin.
-- Hesla ani tokeny se neukládají (aplikace citlivé klíče maskuje před zápisem).
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_type   text not null default 'user' check (actor_type in ('user', 'system')),
  actor_id     uuid references auth.users (id) on delete set null,
  actor_email  text,
  action       text not null check (action ~ '^[a-z][a-z0-9_.]*$'),
  target_type  text,
  target_id    text,
  old_value    jsonb,
  new_value    jsonb,
  details      jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at   timestamptz not null default now()
);

-- Doplnění sloupců pro případ, že tabulka existovala ve starší podobě.
alter table public.admin_audit_logs add column if not exists actor_type text not null default 'user';
alter table public.admin_audit_logs add column if not exists old_value jsonb;
alter table public.admin_audit_logs add column if not exists new_value jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admin_audit_logs_actor_type_check' and conrelid = 'public.admin_audit_logs'::regclass
  ) then
    alter table public.admin_audit_logs
      add constraint admin_audit_logs_actor_type_check check (actor_type in ('user', 'system'));
  end if;
end
$$;

create index if not exists admin_audit_logs_created_at_idx on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_actor_idx on public.admin_audit_logs (actor_id);

alter table public.admin_audit_logs enable row level security;

revoke all on public.admin_audit_logs from anon, authenticated;
grant select on public.admin_audit_logs to authenticated;

drop policy if exists admin_audit_logs_select_admins on public.admin_audit_logs;
create policy admin_audit_logs_select_admins on public.admin_audit_logs
  for select to authenticated
  using (public.auth_profile_role() in ('admin', 'superadmin'));

-- ---------------------------------------------------------------------------
-- IP whitelist sandboxu (CUST-003)
-- Proxy volá tuto funkci s anon klíčem. Vrací jen true/false, seznam adres zůstává neveřejný.
-- Podporuje přesné adresy i CIDR rozsahy (inet/cidr).
-- ---------------------------------------------------------------------------
create or replace function public.check_sandbox_ip(p_ip text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cfg     jsonb;
  v_ip      inet;
  v_entry   text;
begin
  select s.value into v_cfg from public.site_settings s where s.key = 'sandbox.ip_whitelist';
  if v_cfg is null or coalesce((v_cfg ->> 'enabled')::boolean, false) = false then
    return true;
  end if;

  begin
    v_ip := p_ip::inet;
  exception when others then
    return false;
  end;

  for v_entry in select jsonb_array_elements_text(coalesce(v_cfg -> 'ips', '[]'::jsonb)) loop
    begin
      if v_ip <<= v_entry::cidr or v_ip = v_entry::inet then
        return true;
      end if;
    exception when others then
      -- Neplatnou položku přeskočíme (API ji při ukládání odmítne, tohle je jen pojistka).
      null;
    end;
  end loop;

  return false;
end;
$$;

revoke all on function public.check_sandbox_ip(text) from public;
grant execute on function public.check_sandbox_ip(text) to anon, authenticated;
