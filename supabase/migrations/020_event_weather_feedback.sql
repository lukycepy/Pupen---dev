-- 020_event_weather_feedback.sql: počasí u venkovních akcí (EVT-056, INT-037) a dotazník zpětné vazby po akci (EVT-031).
-- Vše výchozí vypnuto (CUST-001). Idempotentní; bez BEGIN/COMMIT.

alter table public.events add column if not exists outdoor boolean not null default false;
alter table public.events add column if not exists feedback_enabled boolean not null default false;
grant select (outdoor) on public.events to anon, authenticated;

alter table public.event_registrations add column if not exists feedback_sent_at timestamptz;

-- Odpověď na dotazník: jedna na registraci, vyplňuje se přes tajný token vstupenky (service role po ověření tokenu).
create table if not exists public.event_feedback (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events (id) on delete cascade,
  registration_id  uuid not null unique references public.event_registrations (id) on delete cascade,
  rating           smallint not null check (rating between 1 and 5),
  would_recommend  boolean,
  comment          text not null default '' check (length(comment) <= 2000),
  created_at       timestamptz not null default now()
);
create index if not exists event_feedback_event_idx on public.event_feedback (event_id, created_at);

alter table public.event_feedback enable row level security;
revoke all on public.event_feedback from anon, authenticated;
grant select on public.event_feedback to authenticated;
drop policy if exists event_feedback_select_staff on public.event_feedback;
create policy event_feedback_select_staff on public.event_feedback
  for select to authenticated using (public.has_module_permission('events', 'view'));

-- Anonymizace registrace nemaže odpověď, ale odpověď po smazání registrace zmizí (on delete cascade).
-- Veřejné čtení neexistuje; admin vidí odpovědi bez vazby na jméno (jen počty a komentáře).

-- get_private_event vrací i příznak outdoor (feedback_enabled zůstává neveřejný).
create or replace function public.get_private_event(p_slug text, p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(x) from (
    select e.id, e.slug, e.title_cs, e.title_en, e.description_cs, e.description_en, e.event_type, e.location_name,
           e.location_address, e.location_instructions_cs, e.location_instructions_en, e.map_links, e.starts_at,
           e.ends_at, e.capacity, e.cover_image_url, e.status, e.visibility, e.is_featured, e.co_organizers,
           e.series_id, e.created_at, e.updated_at,
           e.registration_enabled, e.registration_opens_at, e.registration_closes_at, e.price_czk, e.price_member_czk,
           e.waitlist_enabled, e.custom_fields, e.registration_retention_days, e.registration_rules, e.outdoor
    from public.events e
    where e.slug = p_slug
      and e.visibility = 'private_link'
      and e.private_token is not null
      and length(coalesce(p_token, '')) >= 24
      and e.private_token = p_token
      and e.deleted_at is null
      and e.status <> 'draft'
      and public.module_readable('events')
  ) x;
$$;

revoke all on function public.get_private_event(text, text) from public;
grant execute on function public.get_private_event(text, text) to anon, authenticated;
