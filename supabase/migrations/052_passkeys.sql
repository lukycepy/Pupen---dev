-- SEC-009: přihlášení passkey (WebAuthn). Zapíná se v Admin → Nastavení (auth.methods.passkeys, výchozí vypnuto).
create table if not exists public.passkeys (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  credential_id text not null unique,
  public_key    text not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  name          text not null default '' check (length(name) <= 60),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index if not exists passkeys_user_idx on public.passkeys (user_id);

-- Jednorázové výzvy; platí 5 minut a po ověření se mažou.
create table if not exists public.passkey_challenges (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users (id) on delete cascade,
  challenge  text not null,
  expires_at timestamptz not null default now() + interval '5 minutes'
);

alter table public.passkeys enable row level security;
alter table public.passkey_challenges enable row level security;
revoke all on public.passkeys, public.passkey_challenges from anon, authenticated;
