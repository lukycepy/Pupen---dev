-- Modul Spolkový život (MEM). Tabulky bez policies: přístup jen přes service role po guardu.
insert into public.module_settings (module_key, visibility) values ('community', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.member_applications (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (length(full_name) between 2 and 120),
  email         text not null check (length(email) between 5 and 200),
  study_program text not null default '' check (length(study_program) <= 120),
  faculty       text not null default '' check (length(faculty) <= 60),
  motivation    text not null default '' check (length(motivation) <= 1500),
  referrer_id   uuid references auth.users (id) on delete set null,
  status        text not null default 'new' check (status in ('new', 'info', 'approved', 'rejected')),
  lang          text not null default 'cs' check (lang in ('cs', 'en')),
  admin_note    text not null default '' check (length(admin_note) <= 1000),
  linked_at     timestamptz,
  decided_at    timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists member_applications_open_idx on public.member_applications (lower(email)) where status in ('new', 'info');

create table if not exists public.member_prefs (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  referral_code  text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  leaderboard    boolean not null default false,
  alumni_listed  boolean not null default false,
  buddy_id       uuid references auth.users (id) on delete set null,
  onboarding     text[] not null default '{}'
);
create table if not exists public.member_fees (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references auth.users (id) on delete cascade,
  period    text not null check (length(period) between 1 and 20),
  amount    numeric(10, 2) not null default 0 check (amount >= 0),
  status    text not null default 'unpaid' check (status in ('unpaid', 'paid', 'exempt')),
  due_on    date,
  paid_on   date,
  reminded  text[] not null default '{}',
  unique (user_id, period)
);
create table if not exists public.member_hours (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references auth.users (id) on delete cascade,
  event_id  uuid references public.events (id) on delete set null,
  worked_on date not null,
  hours     numeric(5, 1) not null check (hours > 0 and hours <= 24),
  note      text not null default '' check (length(note) <= 300),
  approved  boolean not null default false
);
create table if not exists public.member_kudos (
  id         uuid primary key default gen_random_uuid(),
  from_user  uuid not null references auth.users (id) on delete cascade,
  to_user    uuid not null references auth.users (id) on delete cascade,
  message    text not null check (length(message) between 3 and 300),
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create table if not exists public.member_certs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('isic', 'safety', 'first_aid', 'driving', 'photo', 'other')),
  label       text not null default '' check (length(label) <= 120),
  valid_until date,
  verified    boolean not null default false
);
create table if not exists public.team_goals (
  id     uuid primary key default gen_random_uuid(),
  team   text not null check (team in ('leadership', 'pr', 'production', 'it', 'finance', 'education')),
  title  text not null check (length(title) between 1 and 200),
  due_on date,
  done   boolean not null default false
);
create table if not exists public.community_pages (
  id       uuid primary key default gen_random_uuid(),
  kind     text not null check (kind in ('benefit', 'wiki', 'contact', 'alumni')),
  title    text not null check (length(title) between 1 and 160),
  body     text not null default '' check (length(body) <= 8000),
  position integer not null default 0
);
create table if not exists public.member_requests (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('agenda', 'confirmation')),
  title      text not null check (length(title) between 3 and 160),
  body       text not null default '' check (length(body) <= 1500),
  status     text not null default 'new' check (status in ('new', 'accepted', 'rejected')),
  reply      text not null default '' check (length(reply) <= 500),
  created_at timestamptz not null default now()
);
create table if not exists public.notice_reads (
  notice_id uuid not null references public.member_notices (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  read_at   timestamptz not null default now(),
  primary key (notice_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['member_applications', 'member_prefs', 'member_fees', 'member_hours', 'member_kudos', 'member_certs', 'team_goals', 'community_pages', 'member_requests', 'notice_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
