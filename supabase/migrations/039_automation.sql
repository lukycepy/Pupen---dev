-- Modul Automatizace (AUT). Vše vypnuté, dokud správce modul nezveřejní a jednotlivé úlohy nezapne.
insert into public.module_settings (module_key, visibility) values ('automation', 'hidden') on conflict (module_key) do nothing;

-- Události čekající na zpracování cronem (plní triggery, zpracované se mažou).
create table if not exists public.automation_queue (
  id          bigint generated always as identity primary key,
  trigger     text not null check (trigger in ('member_approved', 'member_ended', 'event_created', 'event_finished', 'article_published')),
  ref_id      uuid not null,
  created_at  timestamptz not null default now()
);
-- Pojistka proti dvojímu spuštění periodické úlohy.
create table if not exists public.automation_runs (
  key         text not null check (length(key) <= 80),
  period      text not null check (length(period) <= 80),
  created_at  timestamptz not null default now(),
  primary key (key, period)
);
-- Fronta neodeslaných e-mailů (AUT-049). Po odeslání nebo po 5 pokusech se maže.
create table if not exists public.mail_outbox (
  id          uuid primary key default gen_random_uuid(),
  payload     jsonb not null,
  attempts    integer not null default 0,
  next_at     timestamptz not null default now(),
  last_error  text not null default '' check (length(last_error) <= 300),
  created_at  timestamptz not null default now()
);

alter table public.automation_queue enable row level security;
alter table public.automation_runs enable row level security;
alter table public.mail_outbox enable row level security;
revoke all on public.automation_queue, public.automation_runs, public.mail_outbox from anon, authenticated;

alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists birthday_greetings boolean not null default false;

insert into storage.buckets (id, name, public) values ('automation-exports', 'automation-exports', false) on conflict (id) do nothing;

create or replace function public.automation_enqueue()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  kind text;
begin
  if not exists (select 1 from public.module_settings where module_key = 'automation' and visibility <> 'hidden') then
    return new;
  end if;
  if tg_table_name = 'profiles' then
    if new.is_member and not old.is_member then
      kind := 'member_approved';
    elsif (old.is_member and not new.is_member and coalesce(new.membership_status, 'ended') in ('ended', 'alumni'))
       or (new.membership_status = 'ended' and old.membership_status is distinct from 'ended') then
      kind := 'member_ended';
    end if;
  elsif tg_table_name = 'events' then
    if tg_op = 'INSERT' then
      kind := 'event_created';
    elsif new.status = 'finished' and old.status is distinct from 'finished' then
      kind := 'event_finished';
    end if;
  elsif new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    kind := 'article_published';
  end if;
  if kind is not null then
    insert into public.automation_queue (trigger, ref_id) values (kind, new.id);
  end if;
  return new;
end $$;

drop trigger if exists profiles_automation on public.profiles;
create trigger profiles_automation after update of is_member, membership_status on public.profiles
  for each row execute function public.automation_enqueue();
drop trigger if exists events_automation on public.events;
create trigger events_automation after insert or update of status on public.events
  for each row execute function public.automation_enqueue();
drop trigger if exists articles_automation on public.articles;
create trigger articles_automation after insert or update of status on public.articles
  for each row execute function public.automation_enqueue();
