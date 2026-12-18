-- Automatická aktualizace členské kartičky v Apple / Google Wallet: fronta změn a registrace zařízení Apple.
create table if not exists public.wallet_passes (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  updated_at timestamptz not null default now(),
  dirty      boolean not null default true
);
create table if not exists public.wallet_devices (
  device_id  text not null check (length(device_id) between 1 and 100),
  serial     text not null check (length(serial) between 1 and 80),
  pass_type  text not null check (length(pass_type) between 1 and 100),
  push_token text not null check (length(push_token) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (device_id, serial)
);
create index if not exists wallet_passes_dirty_idx on public.wallet_passes (dirty) where dirty;
create index if not exists wallet_devices_serial_idx on public.wallet_devices (serial);
alter table public.wallet_passes enable row level security;
alter table public.wallet_devices enable row level security;
revoke all on public.wallet_passes from anon, authenticated;
revoke all on public.wallet_devices from anon, authenticated;

create or replace function public.bump_wallet_pass(uid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.wallet_passes (user_id, updated_at, dirty) values (uid, now(), true)
  on conflict (user_id) do update set updated_at = now(), dirty = true;
$$;
revoke all on function public.bump_wallet_pass(uuid) from public, anon, authenticated;

create or replace function public.wallet_profile_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_member then perform public.bump_wallet_pass(new.id); end if;
  return new;
end;
$$;
drop trigger if exists wallet_profile_changed on public.profiles;
create trigger wallet_profile_changed
  after update of full_name, member_position, is_member, is_active, membership_status on public.profiles
  for each row
  when (old.full_name is distinct from new.full_name or old.member_position is distinct from new.member_position or old.is_member is distinct from new.is_member or old.is_active is distinct from new.is_active or old.membership_status is distinct from new.membership_status)
  execute function public.wallet_profile_changed();

create or replace function public.wallet_fee_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.bump_wallet_pass(new.user_id);
  return new;
end;
$$;
drop trigger if exists wallet_fee_changed on public.member_fees;
create trigger wallet_fee_changed
  after insert or update of status, amount, due_on, paid_on on public.member_fees
  for each row execute function public.wallet_fee_changed();
