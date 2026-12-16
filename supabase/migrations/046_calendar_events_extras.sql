-- Zbytek kalendáře a akcí (CAL, EVT): dostupnost členů, odběr změn, fotky od účastníků, fronta písniček.
create table if not exists public.member_availability (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('vacation', 'exam', 'busy')),
  start_date date not null,
  end_date   date not null check (end_date >= start_date),
  created_at timestamptz not null default now()
);
create table if not exists public.calendar_subscriptions (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  categories text[] not null default '{}' check (cardinality(categories) <= 10),
  updated_at timestamptz not null default now()
);
alter table public.member_availability enable row level security;
alter table public.calendar_subscriptions enable row level security;
revoke all on public.member_availability, public.calendar_subscriptions from anon, authenticated;

-- Fotky od účastníků čekají na schválení (EVT-034).
alter table public.gallery_albums add column if not exists event_id uuid references public.events (id) on delete set null;
create unique index if not exists gallery_albums_event_idx on public.gallery_albums (event_id) where event_id is not null;
alter table public.gallery_photos add column if not exists approved boolean not null default true;
alter table public.gallery_photos add column if not exists registration_id uuid references public.event_registrations (id) on delete set null;

-- Fronta písniček = místnost živých dotazů druhu 'songs' s hlasováním (EVT-043).
alter table public.qa_rooms add column if not exists kind text not null default 'qa' check (kind in ('qa', 'songs'));
alter table public.qa_rooms add column if not exists event_id uuid references public.events (id) on delete set null;
create table if not exists public.qa_votes (
  question_id uuid not null references public.qa_questions (id) on delete cascade,
  device      text not null check (length(device) between 16 and 64),
  primary key (question_id, device)
);
alter table public.qa_votes enable row level security;
revoke all on public.qa_votes from anon, authenticated;
