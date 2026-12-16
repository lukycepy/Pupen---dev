-- Modul Integrace (INT). Vše vypnuté, dokud se modul nezveřejní a správce integraci nezapne.
insert into public.module_settings (module_key, visibility) values ('integrations', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(name) between 1 and 80),
  prefix       text not null,
  hash         text not null unique,
  scopes       text[] not null default '{}',
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create table if not exists public.webhooks (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('http', 'telegram', 'cloudflare')),
  target     text not null default '' check (length(target) <= 500),
  secret     text not null default '',
  events     text[] not null default '{}',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.webhook_deliveries (
  id         uuid primary key default gen_random_uuid(),
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  event      text not null,
  payload    jsonb not null,
  attempts   integer not null default 0,
  next_at    timestamptz not null default now(),
  done_at    timestamptz,
  error      text not null default '' check (length(error) <= 300),
  created_at timestamptz not null default now()
);
create table if not exists public.czu_verifications (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   integer not null default 0
);
alter table public.profiles add column if not exists czu_email text;
alter table public.profiles add column if not exists czu_verified_at timestamptz;
create unique index if not exists profiles_czu_email_idx on public.profiles (lower(czu_email)) where czu_email is not null;
alter table public.pr_posts add column if not exists canva_url text not null default '';

do $$
declare t text;
begin
  foreach t in array array['api_keys', 'webhooks', 'webhook_deliveries', 'czu_verifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Ověření ČZU e-mailu smí zapsat jen server (service role), ne uživatel přes vlastní profil.
create or replace function public.protect_czu_columns()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.czu_email := old.czu_email;
    new.czu_verified_at := old.czu_verified_at;
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect_czu on public.profiles;
create trigger profiles_protect_czu before update on public.profiles for each row execute function public.protect_czu_columns();

-- Zveřejnění obsahu zařadí doručení aktivním webhookům. Jen veřejné údaje.
create or replace function public.webhook_enqueue()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind text;
begin
  if not exists (select 1 from public.module_settings where module_key = 'integrations' and visibility <> 'hidden') then
    return new;
  end if;
  if tg_table_name = 'events' then
    if new.visibility <> 'public' or new.deleted_at is not null then return new; end if;
    if new.status = 'cancelled' and tg_op = 'UPDATE' and old.status is distinct from 'cancelled' then
      kind := 'event.cancelled';
    elsif new.status in ('planned', 'registration_open') and (tg_op = 'INSERT' or old.status = 'draft') then
      kind := 'event.published';
    end if;
  elsif new.status = 'published' and new.deleted_at is null and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    kind := 'article.published';
  end if;
  if kind is not null then
    insert into public.webhook_deliveries (webhook_id, event, payload)
    select w.id, kind, jsonb_build_object('title', new.title_cs, 'slug', new.slug,
      'at', case when tg_table_name = 'events' then to_jsonb(new) ->> 'starts_at' else to_jsonb(new) ->> 'published_at' end)
    from public.webhooks w where w.active and kind = any (w.events);
  end if;
  return new;
end $$;

drop trigger if exists events_webhooks on public.events;
create trigger events_webhooks after insert or update of status on public.events for each row execute function public.webhook_enqueue();
drop trigger if exists articles_webhooks on public.articles;
create trigger articles_webhooks after insert or update of status on public.articles for each row execute function public.webhook_enqueue();
