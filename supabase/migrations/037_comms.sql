-- 037: modul Newsletter & PR (COM-002 až COM-050). Výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Bez policies: vše jde přes service role v API po guardu nebo s ověřeným tokenem.

insert into public.module_settings (module_key, visibility) values ('newsletter', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.nl_subscribers (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique check (email = lower(email) and length(email) <= 200),
  name            text not null default '',
  segments        text[] not null default '{}',
  status          text not null default 'pending' check (status in ('pending', 'active', 'unsubscribed', 'bounced', 'inactive')),
  token           text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  source          text not null default 'web',
  lang            text not null default 'cs' check (lang in ('cs', 'en')),
  confirmed_at    timestamptz,
  last_open_at    timestamptz,
  welcome_step    integer not null default 0,
  welcome_next_at timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists public.nl_campaigns (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  kind         text not null default 'newsletter' check (kind in ('newsletter', 'welcome1', 'welcome2', 'welcome3', 'assembly', 'outreach')),
  subject      text not null check (length(subject) between 1 and 200),
  subject_b    text not null default '',
  ab_percent   integer not null default 0 check (ab_percent between 0 and 50),
  ab_until     timestamptz,
  blocks       jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks) = 'array'),
  segments     text[] not null default '{}',
  recipients   text[] not null default '{}',
  links        text[] not null default '{}',
  status       text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent')),
  scheduled_at timestamptz,
  sent_at      timestamptz,
  public_archive boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.nl_sends (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references public.nl_campaigns (id) on delete cascade,
  subscriber_id   uuid references public.nl_subscribers (id) on delete set null,
  email           text not null,
  variant         text not null default 'a' check (variant in ('a', 'b', 'rest')),
  token           text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  error           text not null default '',
  sent_at         timestamptz,
  opened_at       timestamptz,
  clicked_at      timestamptz,
  unsubscribed_at timestamptz,
  unique (campaign_id, email)
);
create index if not exists nl_sends_queue_idx on public.nl_sends (status, campaign_id);

create table if not exists public.pr_posts (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 200),
  campaign    text not null default '',
  channels    text[] not null default '{}',
  stage       text not null default 'brief' check (stage in ('brief', 'design', 'copy', 'approval', 'published')),
  publish_at  timestamptz,
  brief       text not null default '',
  copy        text not null default '',
  hashtags    text not null default '',
  image       text not null default '',
  url         text not null default '',
  designer_id uuid references auth.users (id) on delete set null,
  writer_id   uuid references auth.users (id) on delete set null,
  event_id    uuid references public.events (id) on delete set null,
  approved_by uuid references auth.users (id) on delete set null,
  reach       integer not null default 0 check (reach >= 0),
  clicks      integer not null default 0 check (clicks >= 0),
  show_on_home boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.pr_snippets (
  id    uuid primary key default gen_random_uuid(),
  kind  text not null default 'caption' check (kind in ('hashtag', 'bio', 'caption', 'reply', 'outreach')),
  title text not null,
  body  text not null default ''
);

create table if not exists public.pr_places (
  id         uuid primary key default gen_random_uuid(),
  place      text not null,
  what       text not null default '',
  hung_on    date,
  remove_on  date,
  removed    boolean not null default false
);

create table if not exists public.pr_contacts (
  id    uuid primary key default gen_random_uuid(),
  kind  text not null default 'media' check (kind in ('media', 'faculty', 'club', 'ambassador', 'sponsor')),
  name  text not null,
  org   text not null default '',
  email text not null default '',
  phone text not null default '',
  note  text not null default ''
);

create table if not exists public.pr_press (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'mention' check (kind in ('release', 'mention')),
  title        text not null,
  url          text not null default '',
  body         text not null default '',
  published_on date,
  is_public    boolean not null default false
);

create table if not exists public.pr_media (
  id      uuid primary key default gen_random_uuid(),
  url     text not null,
  title   text not null default '',
  tags    text[] not null default '{}',
  consent text not null default 'unknown' check (consent in ('unknown', 'granted', 'forbidden')),
  note    text not null default ''
);

create table if not exists public.pr_days (
  id    uuid primary key default gen_random_uuid(),
  month integer not null check (month between 1 and 12),
  day   integer not null check (day between 1 and 31),
  title text not null,
  unique (month, day, title)
);
insert into public.pr_days (month, day, title) values
  (1, 24, 'Mezinárodní den vzdělávání'), (3, 22, 'Světový den vody'), (4, 22, 'Den Země'), (5, 1, 'Majáles sezóna'),
  (6, 5, 'Světový den životního prostředí'), (10, 4, 'Světový den zvířat'), (10, 16, 'Světový den výživy'),
  (11, 17, 'Den studentstva'), (12, 5, 'Mezinárodní den dobrovolnictví')
on conflict do nothing;

create table if not exists public.pr_team_members (
  team    text not null check (team in ('leadership', 'pr', 'production', 'it', 'finance', 'education')),
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (team, user_id)
);

create table if not exists public.member_notices (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(title) between 1 and 200),
  body       text not null default '',
  team       text,
  created_at timestamptz not null default now(),
  emailed_at timestamptz
);

create table if not exists public.mail_inbox (
  id          uuid primary key default gen_random_uuid(),
  message_id  text not null unique,
  from_email  text not null,
  from_name   text not null default '',
  subject     text not null default '',
  body        text not null default '',
  received_at timestamptz not null default now(),
  status      text not null default 'new' check (status in ('new', 'open', 'done')),
  assignee    uuid references auth.users (id) on delete set null,
  replies     jsonb not null default '[]'::jsonb
);

do $$
declare t text;
begin
  foreach t in array array['nl_subscribers','nl_campaigns','nl_sends','pr_posts','pr_snippets','pr_places','pr_contacts','pr_press','pr_media','pr_days','pr_team_members','member_notices','mail_inbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end
$$;

-- Dávku k odeslání si cron zamkne, aby souběžné běhy neposlaly totéž dvakrát (COM-013).
create or replace function public.nl_claim_batch(p_limit integer)
returns setof public.nl_sends
language sql
security definer
set search_path = public
as $$
  update public.nl_sends s set status = 'sending'
  where s.id in (
    select q.id from public.nl_sends q join public.nl_campaigns c on c.id = q.campaign_id
    where q.status = 'queued' and c.status in ('sending', 'sent') and (q.variant <> 'rest' or c.ab_until is null)
    order by q.id limit greatest(1, least(p_limit, 200)) for update of q skip locked
  )
  returning s.*;
$$;
revoke all on function public.nl_claim_batch(integer) from public, anon, authenticated;
grant execute on function public.nl_claim_batch(integer) to service_role;
