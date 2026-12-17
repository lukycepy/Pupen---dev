-- Přihláška do spolku: typ členství, jméno a příjmení zvlášť, telefon, podpis (privátní bucket) a hlídání skutečného jména.
alter table public.member_applications add column if not exists first_name text not null default '';
alter table public.member_applications add column if not exists last_name text not null default '';
alter table public.member_applications add column if not exists membership_type text not null default 'regular';
alter table public.member_applications add column if not exists phone text not null default '';
alter table public.member_applications add column if not exists university_email text not null default '';
alter table public.member_applications add column if not exists signature_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'member_applications_membership_type_check') then
    alter table public.member_applications add constraint member_applications_membership_type_check check (membership_type in ('regular', 'external'));
  end if;
  -- Jméno nesmí být jen pomlčky, tečky nebo mezery (NOT VALID: stávající řádky se nepřekontrolují).
  if not exists (select 1 from pg_constraint where conname = 'member_applications_real_name_check') then
    alter table public.member_applications add constraint member_applications_real_name_check check (full_name ~ '[[:alpha:]]') not valid;
  end if;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('application-signatures', 'application-signatures', false, 524288, array['image/png'])
    on conflict (id) do nothing;
  end if;
end $$;

alter table public.member_applications enable row level security;
