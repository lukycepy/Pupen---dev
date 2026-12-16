-- Modul Nástěnka a interakce (VOT): inzerce, nápady, petice, recenze, komentáře, Q&A, kvíz, telefonní seznam.
-- Všechny tabulky jsou bez policies (jen service role po guardu v API).
insert into public.module_settings (module_key, visibility) values ('board', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.board_items (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('flat', 'tutoring', 'ride', 'book', 'lost', 'found', 'idea', 'petition', 'review', 'club', 'scholarship', 'playlist')),
  title      text not null check (length(title) between 3 and 160),
  body       text not null default '' check (length(body) <= 4000),
  contact    text not null default '' check (length(contact) <= 200),
  url        text not null default '' check (url = '' or url like 'https://%'),
  rating     smallint check (rating between 1 and 5),
  author_id  uuid references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'closed')),
  expires_at date,
  created_at timestamptz not null default now()
);
create index if not exists board_items_kind_idx on public.board_items (kind, status, created_at desc);
-- Jedna recenze předmětu od jednoho člověka (VOT-018).
create unique index if not exists board_review_once_idx on public.board_items (author_id, lower(title)) where kind = 'review';

create table if not exists public.board_support (
  item_id    uuid not null references public.board_items (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create table if not exists public.content_comments (
  id         uuid primary key default gen_random_uuid(),
  target     text not null check (target in ('article', 'event')),
  target_id  uuid not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  body       text not null check (length(body) between 1 and 2000),
  hidden     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists content_comments_target_idx on public.content_comments (target, target_id, created_at);

create table if not exists public.qa_rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[a-z0-9]{6}$'),
  title      text not null check (length(title) between 1 and 160),
  open       boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.qa_questions (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.qa_rooms (id) on delete cascade,
  body       text not null check (length(body) between 3 and 500),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'answered', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_games (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[a-z0-9]{6}$'),
  title      text not null check (length(title) between 1 and 160),
  questions  jsonb not null default '[]'::jsonb,
  current    integer not null default -1,
  revealed   boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.quiz_players (
  id         uuid primary key default gen_random_uuid(),
  game_id    uuid not null references public.quiz_games (id) on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  token_hash text not null unique,
  unique (game_id, name)
);
create table if not exists public.quiz_answers (
  player_id uuid not null references public.quiz_players (id) on delete cascade,
  question  integer not null,
  choice    integer not null,
  primary key (player_id, question)
);

create table if not exists public.phone_contacts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 200),
  department text not null default '' check (length(department) <= 200),
  room       text not null default '' check (length(room) <= 100),
  extension  text not null default '' check (length(extension) <= 10),
  phone      text not null default '' check (length(phone) <= 40),
  email      text not null default '' check (length(email) <= 200)
);

do $$
declare t text;
begin
  foreach t in array array['board_items', 'board_support', 'content_comments', 'qa_rooms', 'qa_questions', 'quiz_games', 'quiz_players', 'quiz_answers', 'phone_contacts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
