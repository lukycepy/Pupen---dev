-- Modul Nástroje správy (ADM). Tabulky bez policies: přístup jen přes service role po guardu.
insert into public.module_settings (module_key, visibility) values ('admintools', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.redirects (
  id     uuid primary key default gen_random_uuid(),
  slug   text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  target text not null check (target ~ '^(https://|/)' and length(target) <= 1000),
  active boolean not null default true,
  hits   integer not null default 0
);
create table if not exists public.handover_items (
  id       uuid primary key default gen_random_uuid(),
  role     text not null check (length(role) between 1 and 80),
  title    text not null check (length(title) between 1 and 200),
  done     boolean not null default false,
  position integer not null default 0
);
create table if not exists public.meetings (
  id        uuid primary key default gen_random_uuid(),
  title     text not null check (length(title) between 1 and 160),
  starts_on date not null,
  place     text not null default '',
  points    text not null default '' check (length(points) <= 4000),
  minutes   text not null default '' check (length(minutes) <= 20000),
  attendees uuid[] not null default '{}'
);
create table if not exists public.meeting_votes (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  point      integer not null check (point between 0 and 99),
  user_id    uuid not null references auth.users (id) on delete cascade,
  vote       text not null check (vote in ('yes', 'no', 'abstain')),
  primary key (meeting_id, point, user_id)
);
create table if not exists public.email_templates (
  id      uuid primary key default gen_random_uuid(),
  key     text not null check (length(key) <= 60),
  lang    text not null check (lang in ('cs', 'en')),
  subject text not null default '' check (length(subject) <= 200),
  body    text not null default '' check (length(body) <= 4000),
  unique (key, lang)
);
create table if not exists public.email_log (
  id         bigint generated always as identity primary key,
  recipient  text not null,
  subject    text not null,
  ok         boolean not null,
  error      text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.ui_texts (
  id    uuid primary key default gen_random_uuid(),
  lang  text not null check (lang in ('cs', 'en')),
  key   text not null check (length(key) <= 120),
  value text not null check (length(value) <= 2000),
  unique (lang, key)
);
create table if not exists public.nav_links (
  id       uuid primary key default gen_random_uuid(),
  label_cs text not null check (length(label_cs) between 1 and 40),
  label_en text not null default '' check (length(label_en) <= 40),
  href     text not null check (href ~ '^(https://|/)' and length(href) <= 500),
  position integer not null default 0,
  active   boolean not null default true
);
create table if not exists public.grant_applications (
  id       uuid primary key default gen_random_uuid(),
  title    text not null check (length(title) between 1 and 160),
  provider text not null default '' check (length(provider) <= 120),
  deadline date,
  amount   numeric(12, 2) not null default 0 check (amount >= 0),
  status   text not null default 'idea' check (status in ('idea', 'writing', 'submitted', 'granted', 'rejected', 'settled')),
  note     text not null default '' check (length(note) <= 2000)
);
create table if not exists public.admin_comments (
  id          uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('event', 'message', 'meeting')),
  entity_id   uuid not null,
  author_id   uuid references auth.users (id) on delete set null,
  body        text not null check (length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null check (length(title) <= 200),
  url        text not null default '' check (length(url) <= 300),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.notification_prefs (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      boolean not null default false,
  quiet_from integer not null default 22 check (quiet_from between 0 and 23),
  quiet_to   integer not null default 7 check (quiet_to between 0 and 23)
);
create table if not exists public.bug_reports (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users (id) on delete set null,
  url        text not null default '',
  role       text not null default '',
  agent      text not null default '',
  body       text not null check (length(body) between 3 and 2000),
  screenshot text,
  resolved   boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.roadmap_votes (
  item_id uuid not null references public.roadmap_items (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (item_id, user_id)
);
create table if not exists public.draws (
  id       uuid primary key default gen_random_uuid(),
  title    text not null,
  source   text not null,
  entrants integer not null,
  winners  text[] not null,
  drawn_by uuid references auth.users (id) on delete set null,
  drawn_at timestamptz not null default now()
);
create table if not exists public.admin_presence (
  page    text not null check (length(page) <= 40),
  user_id uuid not null references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (page, user_id)
);

alter table public.contact_messages add column if not exists assignee uuid references auth.users (id) on delete set null;
alter table public.contact_messages add column if not exists internal_note text not null default '';
alter table public.contact_messages add column if not exists sla_notified_at timestamptz;
alter table public.event_organizer_shifts add column if not exists user_id uuid references auth.users (id) on delete set null;

insert into storage.buckets (id, name, public) values ('bug-screenshots', 'bug-screenshots', false) on conflict (id) do nothing;

do $$
declare t text;
begin
  foreach t in array array['redirects', 'handover_items', 'meetings', 'meeting_votes', 'email_templates', 'email_log', 'ui_texts', 'nav_links', 'grant_applications', 'admin_comments', 'notifications', 'notification_prefs', 'bug_reports', 'roadmap_votes', 'draws', 'admin_presence'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function public.redirect_hit(p_slug text)
returns text language sql security definer set search_path = public as $$
  update public.redirects set hits = hits + 1
  where slug = p_slug and active
    and exists (select 1 from public.module_settings where module_key = 'admintools' and visibility <> 'hidden')
  returning target
$$;

create or replace function public.admin_usage()
returns jsonb language sql security definer set search_path = public, storage as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'connections', (select count(*) from pg_stat_activity where datname = current_database()),
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'bytes', bytes, 'files', files)) from
      (select bucket_id, sum((metadata ->> 'size')::bigint) as bytes, count(*) as files from storage.objects group by bucket_id) s), '[]'::jsonb))
$$;

revoke all on function public.redirect_hit(text), public.admin_usage() from public, anon, authenticated;
grant execute on function public.redirect_hit(text), public.admin_usage() to service_role;
