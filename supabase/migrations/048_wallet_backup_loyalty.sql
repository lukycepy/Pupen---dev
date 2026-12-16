-- Certifikát organizátora (AUT-033), záloha PDF mimo server (DOC-044), body z dobrovolnických hodin (SHP-042).
insert into public.doc_templates (key, name_cs, name_en, title_cs, title_en, body_cs, body_en, verifiable, checklist)
values ('organizer_certificate', 'Certifikát organizátora', 'Organiser certificate', 'Certifikát', 'Certificate',
 E'# {{jmeno}}\n\npomáhal(a) organizovat akci {{akce}} studentského spolku Pupen.\n\nV Praze dne {{datum}}',
 E'# {{jmeno}}\n\nhelped organise {{akce}} by the Pupen student association.\n\nPrague, {{datum}}', true, '{}')
on conflict (key) do nothing;

alter table public.doc_issued add column if not exists backed_up_at timestamptz;

create table if not exists public.loyalty_redemptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  hours      integer not null check (hours > 0),
  code       text not null,
  created_at timestamptz not null default now()
);
alter table public.loyalty_redemptions enable row level security;
revoke all on public.loyalty_redemptions from anon, authenticated;

-- Výměna všech nevyčerpaných schválených hodin za poukaz; zámek brání dvojímu čerpání.
create or replace function public.loyalty_redeem(p_user uuid, p_rate integer, p_code text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_hours integer;
begin
  perform pg_advisory_xact_lock(hashtext('loyalty:' || p_user::text));
  select floor(coalesce((select sum(hours) from member_hours where user_id = p_user and approved), 0)
             - coalesce((select sum(hours) from loyalty_redemptions where user_id = p_user), 0)) into v_hours;
  if v_hours < 1 or p_rate < 1 then return 0; end if;
  insert into shop_codes (code, kind, value, balance, valid_until) values (p_code, 'voucher', v_hours * p_rate, v_hours * p_rate, now() + interval '1 year');
  insert into loyalty_redemptions (user_id, hours, code) values (p_user, v_hours, p_code);
  return v_hours * p_rate;
end $$;
revoke all on function public.loyalty_redeem(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.loyalty_redeem(uuid, integer, text) to service_role;
