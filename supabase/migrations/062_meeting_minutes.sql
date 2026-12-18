-- Zápisy ze schůzí: jednotná šablona, viditelnost (vedení / členové) a úkoly do příště.
alter table public.meetings add column if not exists kind text not null default 'committee';
alter table public.meetings add column if not exists decisions text not null default '';
alter table public.meetings add column if not exists visibility text not null default 'leadership';
alter table public.meetings add column if not exists published boolean not null default false;
alter table public.meetings add column if not exists absent text not null default '';
alter table public.meetings drop constraint if exists meetings_kind_check;
alter table public.meetings add constraint meetings_kind_check check (kind in ('committee', 'general'));
alter table public.meetings drop constraint if exists meetings_visibility_check;
alter table public.meetings add constraint meetings_visibility_check check (visibility in ('leadership', 'members'));
alter table public.meetings drop constraint if exists meetings_decisions_len;
alter table public.meetings add constraint meetings_decisions_len check (length(decisions) <= 8000 and length(absent) <= 500);

create table if not exists public.meeting_tasks (
  id         uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  text       text not null check (length(text) between 1 and 300),
  assignee   uuid references public.profiles (id) on delete set null,
  due_on     date,
  done       boolean not null default false,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists meeting_tasks_meeting_idx on public.meeting_tasks (meeting_id);
create index if not exists meeting_tasks_assignee_idx on public.meeting_tasks (assignee) where done = false;
alter table public.meeting_tasks enable row level security;
revoke all on public.meeting_tasks from anon, authenticated;
