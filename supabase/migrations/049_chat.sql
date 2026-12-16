-- Modul šifrovaný chat (COM-043). Server ukládá jen šifrovaný obsah a veřejné klíče. Bez policies (jen service role po guardu).
insert into public.module_settings (module_key, visibility) values ('chat', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.chat_keys (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  public_key text not null check (length(public_key) between 80 and 200),
  updated_at timestamptz not null default now()
);
create table if not exists public.chat_rooms (
  id          uuid primary key,
  name_iv     text not null check (length(name_iv) <= 32),
  name_cipher text not null check (length(name_cipher) <= 600),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists public.chat_members (
  room_id     uuid not null references public.chat_rooms (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  wrapped_key text not null check (length(wrapped_key) <= 200),
  wrap_iv     text not null check (length(wrap_iv) <= 32),
  wrapper_key text not null check (length(wrapper_key) <= 200),
  for_key     text not null check (length(for_key) <= 200),
  primary key (room_id, user_id)
);
create table if not exists public.chat_messages (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.chat_rooms (id) on delete cascade,
  sender_id  uuid references auth.users (id) on delete cascade,
  iv         text not null check (length(iv) <= 32),
  cipher     text not null check (length(cipher) <= 12000),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_room_idx on public.chat_messages (room_id, id);

alter table public.gallery_photos add column if not exists backed_up_at timestamptz;

do $$
declare t text;
begin
  foreach t in array array['chat_keys', 'chat_rooms', 'chat_members', 'chat_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
