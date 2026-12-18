-- Zájmové kategorie člena pro cílené Web Push oznámení (výchozí prázdné = žádné cílení, jen obecná oznámení).
alter table public.profiles add column if not exists interests text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_interests_check;
alter table public.profiles add constraint profiles_interests_check check (interests <@ array['party', 'lecture', 'charity', 'volunteer']::text[]);
create index if not exists profiles_interests_idx on public.profiles using gin (interests);
