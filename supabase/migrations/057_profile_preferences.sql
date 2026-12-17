-- Nastavení profilu: přezdívka, sociální sítě, jazyk a e-mailová upozornění (vše volitelné, výchozí vypnuto / prázdné).
alter table public.profiles add column if not exists nickname text;
alter table public.profiles add column if not exists socials jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists preferred_lang text;
alter table public.profiles add column if not exists notify_prefs jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_preferred_lang_check') then
    alter table public.profiles add constraint profiles_preferred_lang_check check (preferred_lang is null or preferred_lang in ('cs', 'en'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_nickname_check') then
    alter table public.profiles add constraint profiles_nickname_check check (nickname is null or length(nickname) between 2 and 40);
  end if;
end $$;
