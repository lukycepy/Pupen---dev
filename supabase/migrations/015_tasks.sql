-- 015_tasks.sql: Modul Úkoly & Kanban (ADM-012 Kanban, ADM-013 termíny/priority/zodpovědní s upomínkami, ADM-048 sdílené poznámky).
-- Idempotentní: lze spustit opakovaně (IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY IF EXISTS).
-- Bez vlastního BEGIN/COMMIT: transakci obstarává Ostatní/scripts/db/migrate.js.
--
-- Interní agenda výboru bez veřejné stránky. Čtení přes RLS jen s oprávněním tasks/view, zápis jen service role
-- (server po requireModulePermission('tasks', 'edit')).

insert into public.module_settings (module_key, visibility)
values ('tasks', 'hidden')
on conflict (module_key) do nothing;

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id                uuid primary key default gen_random_uuid(),
  title             text not null check (length(trim(title)) between 1 and 200),
  description       text not null default '' check (length(description) <= 8000),
  status            text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  priority          text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date          date,
  team              text check (team is null or team in ('leadership', 'pr', 'production', 'it', 'finance', 'education')),
  -- Pořadí v rámci sloupce (float kvůli vkládání mezi dvě karty bez přečíslování).
  position          double precision not null default 0,
  event_id          uuid references public.events (id) on delete set null,
  -- Poslední den, kdy odešla upomínka (ADM-013): nejvýš jedna denně.
  reminder_sent_on  date,
  completed_at      timestamptz,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists tasks_board_idx on public.tasks (status, position);
create index if not exists tasks_due_idx on public.tasks (due_date) where status <> 'done';

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select on public.tasks to authenticated;

drop policy if exists tasks_select_staff on public.tasks;
create policy tasks_select_staff on public.tasks
  for select to authenticated
  using (public.has_module_permission('tasks', 'view'));

-- ---------------------------------------------------------------------------
-- task_assignees: zodpovědné osoby
-- ---------------------------------------------------------------------------
create table if not exists public.task_assignees (
  task_id  uuid not null references public.tasks (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  primary key (task_id, user_id)
);

create index if not exists task_assignees_user_idx on public.task_assignees (user_id);

alter table public.task_assignees enable row level security;
revoke all on public.task_assignees from anon, authenticated;
grant select on public.task_assignees to authenticated;

drop policy if exists task_assignees_select_staff on public.task_assignees;
create policy task_assignees_select_staff on public.task_assignees
  for select to authenticated
  using (public.has_module_permission('tasks', 'view'));

-- ---------------------------------------------------------------------------
-- task_notes: sdílený zápisník výboru (ADM-048). Souběžné úpravy hlídá server přes updated_at (409 conflict).
-- ---------------------------------------------------------------------------
create table if not exists public.task_notes (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 1 and 200),
  body        text not null default '' check (length(body) <= 50000),
  is_pinned   boolean not null default false,
  updated_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists task_notes_set_updated_at on public.task_notes;
create trigger task_notes_set_updated_at
  before update on public.task_notes
  for each row execute function public.set_updated_at();

alter table public.task_notes enable row level security;
revoke all on public.task_notes from anon, authenticated;
grant select on public.task_notes to authenticated;

drop policy if exists task_notes_select_staff on public.task_notes;
create policy task_notes_select_staff on public.task_notes
  for select to authenticated
  using (public.has_module_permission('tasks', 'view'));
