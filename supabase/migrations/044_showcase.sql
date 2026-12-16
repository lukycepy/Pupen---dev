-- Modul Web spolku (WEB): obsahové stránky, galerie a nápady. Tabulky bez policies (jen service role).
insert into public.module_settings (module_key, visibility) values ('showcase', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.showcase_entries (
  id        uuid primary key default gen_random_uuid(),
  kind      text not null check (kind in ('project', 'position', 'timeline', 'glossary', 'place', 'page', 'perk')),
  slug      text not null default '' check (slug ~ '^[a-z0-9-]{0,60}$'),
  title_cs  text not null check (length(title_cs) between 1 and 160),
  title_en  text not null default '' check (length(title_en) <= 160),
  body_cs   text not null default '' check (length(body_cs) <= 20000),
  body_en   text not null default '' check (length(body_en) <= 20000),
  meta      text not null default '' check (length(meta) <= 300),
  position  integer not null default 0,
  published boolean not null default false
);
create unique index if not exists showcase_page_slug_idx on public.showcase_entries (slug) where kind = 'page';

create table if not exists public.gallery_albums (
  id        uuid primary key default gen_random_uuid(),
  slug      text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  title_cs  text not null check (length(title_cs) between 1 and 160),
  title_en  text not null default '' check (length(title_en) <= 160),
  taken_on  date not null,
  published boolean not null default false
);
create table if not exists public.gallery_photos (
  id         uuid primary key default gen_random_uuid(),
  album_id   uuid not null references public.gallery_albums (id) on delete cascade,
  path       text not null,
  thumb      text not null,
  created_at timestamptz not null default now()
);
create index if not exists gallery_photos_album_idx on public.gallery_photos (album_id, created_at);

create table if not exists public.ideas (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(title) between 3 and 160),
  body       text not null default '' check (length(body) <= 2000),
  author     text not null default '' check (length(author) <= 120),
  status     text not null default 'new' check (status in ('new', 'accepted', 'rejected')),
  task_id    uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Fotky jsou v privátním bucketu: web je vydá jen u zveřejněného alba.
insert into storage.buckets (id, name, public) values ('gallery', 'gallery', false) on conflict (id) do nothing;

do $$
declare t text;
begin
  foreach t in array array['showcase_entries', 'gallery_albums', 'gallery_photos', 'ideas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

insert into public.showcase_entries (kind, slug, title_cs, title_en, body_cs, body_en)
select 'page', 'schranka', 'Schránka č. 20', 'Mailbox no. 20',
  'Poštu a podklady pro spolek vhazujte do schránky č. 20 v budově FAPPZ-A.',
  'Drop mail for the association into mailbox no. 20 in the FAPPZ-A building.'
where not exists (select 1 from public.showcase_entries where kind = 'page' and slug = 'schranka');
