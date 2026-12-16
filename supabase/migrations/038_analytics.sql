-- 038: modul Analytika & provoz (DEV-001 až DEV-050). Výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Měření je bez cookies a bez identifikátorů návštěvníka: ukládají se jen denní součty.

insert into public.module_settings (module_key, visibility) values ('analytics', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.web_stats (
  day      date not null,
  kind     text not null check (kind ~ '^[a-z_]{2,30}$'),
  path     text not null default '' check (length(path) <= 200),
  source   text not null default '' check (length(source) <= 60),
  campaign text not null default '' check (length(campaign) <= 80),
  hits     integer not null default 0,
  total    numeric not null default 0,
  primary key (day, kind, path, source, campaign)
);

create table if not exists public.web_feedback (
  id         uuid primary key default gen_random_uuid(),
  rating     integer not null check (rating between 1 and 5),
  body       text not null default '' check (length(body) <= 1000),
  path       text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.app_errors (
  signature  text primary key,
  message    text not null,
  path       text not null default '',
  hits       integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  alerted_at timestamptz
);

create table if not exists public.roadmap_items (
  id        uuid primary key default gen_random_uuid(),
  title_cs  text not null check (length(title_cs) between 1 and 200),
  title_en  text not null default '',
  note_cs   text not null default '',
  note_en   text not null default '',
  phase     text not null default 'mvp' check (phase in ('mvp', 'v15', 'v2')),
  status    text not null default 'planned' check (status in ('planned', 'doing', 'done')),
  done_on   date,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.module_owners (
  module_key text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade
);

create table if not exists public.push_subscriptions (
  endpoint   text primary key check (length(endpoint) <= 700),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.push_messages (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(title) between 1 and 120),
  body       text not null default '' check (length(body) <= 300),
  url        text not null default '',
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['web_stats','web_feedback','app_errors','roadmap_items','module_owners','push_subscriptions','push_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end
$$;

create or replace function public.web_hit(p_day date, p_kind text, p_path text, p_source text, p_campaign text, p_value numeric)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.web_stats (day, kind, path, source, campaign, hits, total)
  values (p_day, p_kind, p_path, p_source, p_campaign, 1, p_value)
  on conflict (day, kind, path, source, campaign) do update set hits = web_stats.hits + 1, total = web_stats.total + excluded.total;
$$;

create or replace function public.record_app_error(p_signature text, p_message text, p_path text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alert boolean;
begin
  insert into public.app_errors (signature, message, path) values (p_signature, p_message, p_path)
  on conflict (signature) do update set hits = app_errors.hits + 1, last_seen = now();
  -- Upozornění nejvýš jednou denně na tutéž chybu.
  update public.app_errors set alerted_at = now() where signature = p_signature and (alerted_at is null or alerted_at < now() - interval '1 day') returning true into v_alert;
  return coalesce(v_alert, false);
end;
$$;

revoke all on function public.web_hit(date, text, text, text, text, numeric) from public, anon, authenticated;
revoke all on function public.record_app_error(text, text, text) from public, anon, authenticated;
grant execute on function public.web_hit(date, text, text, text, text, numeric) to service_role;
grant execute on function public.record_app_error(text, text, text) to service_role;
