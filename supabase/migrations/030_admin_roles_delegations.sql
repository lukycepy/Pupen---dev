-- 030_admin_roles_delegations.sql: vlastní pojmenované role (ADM-009), dočasná delegace (ADM-010) a osobní
-- nastavení administrace (ADM-007/021). Idempotentní; bez BEGIN/COMMIT.

create table if not exists public.admin_roles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) between 2 and 60),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  created_at  timestamptz not null default now()
);

create table if not exists public.admin_role_assignments (
  role_id uuid not null references public.admin_roles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (role_id, user_id)
);

create table if not exists public.permission_delegations (
  id          uuid primary key default gen_random_uuid(),
  from_user   uuid not null references auth.users (id) on delete cascade,
  to_user     uuid not null references auth.users (id) on delete cascade,
  permissions jsonb not null check (jsonb_typeof(permissions) = 'object'),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  note        text not null default '' check (length(note) <= 300),
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at),
  check (from_user <> to_user)
);
create index if not exists permission_delegations_to_idx on public.permission_delegations (to_user, ends_at);

create table if not exists public.admin_preferences (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null check (key ~ '^[a-z][a-z0-9_.]{0,63}$'),
  value      jsonb not null check (pg_column_size(value) <= 8192),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Bez politik: čte i zapisuje jen service role po guardu.
alter table public.admin_roles enable row level security;
alter table public.admin_role_assignments enable row level security;
alter table public.permission_delegations enable row level security;
alter table public.admin_preferences enable row level security;
revoke all on public.admin_roles, public.admin_role_assignments, public.permission_delegations, public.admin_preferences from anon, authenticated;

-- Trvalá oprávnění: přímá + z vlastních rolí (vyšší úroveň vyhrává).
create or replace function public.own_module_permissions(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.key, case when x.edit then 'edit' else 'view' end), '{}'::jsonb)
  from (
    select s.key, bool_or(s.value = 'edit') as edit
    from (
      select e.key, e.value from public.profiles p, lateral jsonb_each_text(p.module_permissions) e where p.id = p_user
      union all
      select e.key, e.value from public.admin_role_assignments a
      join public.admin_roles r on r.id = a.role_id, lateral jsonb_each_text(r.permissions) e
      where a.user_id = p_user
    ) s
    where s.value in ('view', 'edit')
    group by s.key
  ) x;
$$;

-- Účinná oprávnění: trvalá + platné delegace. Delegace nikdy nedá víc, než delegující právě sám trvale má.
create or replace function public.effective_module_permissions(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.key, case when x.edit then 'edit' else 'view' end), '{}'::jsonb)
  from (
    select s.key, bool_or(s.value = 'edit') as edit
    from (
      select e.key, e.value from jsonb_each_text(public.own_module_permissions(p_user)) e
      union all
      select e.key,
        case
          when e.value = 'edit' and (f.role = 'superadmin' or public.own_module_permissions(f.id) ->> e.key = 'edit') then 'edit'
          when f.role = 'superadmin' or public.own_module_permissions(f.id) ? e.key then 'view'
        end
      from public.permission_delegations d
      join public.profiles f on f.id = d.from_user and f.is_active and f.role in ('moderator', 'admin', 'superadmin'),
      lateral jsonb_each_text(d.permissions) e
      where d.to_user = p_user and d.revoked_at is null and now() >= d.starts_at and now() < d.ends_at
    ) s
    where s.value in ('view', 'edit')
    group by s.key
  ) x;
$$;

revoke all on function public.own_module_permissions(uuid) from public, anon, authenticated;
revoke all on function public.effective_module_permissions(uuid) from public, anon, authenticated;
grant execute on function public.own_module_permissions(uuid) to service_role;
grant execute on function public.effective_module_permissions(uuid) to service_role;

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
        case public.effective_module_permissions(p.id) ->> p_module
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
