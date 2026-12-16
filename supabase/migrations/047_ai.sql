-- Modul Pupen Inteligence (AI). Model běží lokálně; tabulky bez policies (jen service role po guardu).
insert into public.module_settings (module_key, visibility) values ('ai', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.ai_knowledge (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(title) between 3 and 200),
  body       text not null check (length(body) between 3 and 8000),
  url        text not null default '' check (url = '' or url ~ '^(https://|/)[^\s]*$'),
  audience   text not null default 'public' check (audience in ('public', 'members')),
  updated_at timestamptz not null default now()
);

-- Úlohy modelu: zároveň záznam spotřeby, cache odpovědí a anonymizovaný log chatbota (30 dní).
create table if not exists public.ai_jobs (
  id         uuid primary key default gen_random_uuid(),
  feature    text not null check (length(feature) <= 30),
  model      text not null default '' check (length(model) <= 100),
  user_id    uuid references auth.users (id) on delete set null,
  input_hash text not null,
  input      text not null default '' check (length(input) <= 30000),
  output     text not null default '' check (length(output) <= 30000),
  sources    jsonb not null default '[]'::jsonb,
  status     text not null default 'queued' check (status in ('queued', 'running', 'done', 'error')),
  tokens_in  integer not null default 0,
  tokens_out integer not null default 0,
  ms         integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_jobs_created_idx on public.ai_jobs (created_at desc);
create index if not exists ai_jobs_cache_idx on public.ai_jobs (feature, input_hash, model) where status = 'done';

alter table public.gallery_photos add column if not exists blurry boolean not null default false;

alter table public.ai_knowledge enable row level security;
alter table public.ai_jobs enable row level security;
revoke all on public.ai_knowledge, public.ai_jobs from anon, authenticated;
