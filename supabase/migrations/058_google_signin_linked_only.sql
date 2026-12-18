-- Přihlášení přes Google jen pro propojené účty: GoTrue nesmí přes OAuth zakládat nové uživatele.
-- Propojení (linkIdentity) přidává identitu ke stávajícímu účtu a do auth.users nic nevkládá,
-- takže tento trigger blokuje právě jen „nepropojený“ Google účet. Vložení se vrátí zpět,
-- v auth.users nezůstane osiřelý řádek.
create or replace function public.block_oauth_signup()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'google' then
    raise exception 'google_not_linked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists a_block_oauth_signup on auth.users;
create trigger a_block_oauth_signup
  before insert on auth.users
  for each row execute function public.block_oauth_signup();
