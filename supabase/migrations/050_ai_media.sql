-- AI nad obrázky, zvukem a vektory (AI-017/020/021/060). Vše lokální modely; bez nich se nic nepoužije.
create schema if not exists extensions;
create extension if not exists vector with schema extensions;

alter table public.gallery_photos add column if not exists alt text not null default '';
alter table public.gallery_photos add column if not exists tags text[] not null default '{}';

-- Vyhledávací index; rozměr vektoru určuje zvolený model, proto bez pevné dimenze.
create table if not exists public.ai_embeddings (
  key       text primary key,
  title     text not null,
  body      text not null,
  url       text not null default '',
  audience  text not null check (audience in ('public', 'members', 'board')),
  hash      text not null,
  model     text not null,
  embedding extensions.vector not null
);
alter table public.ai_embeddings enable row level security;
revoke all on public.ai_embeddings from anon, authenticated;

create or replace function public.ai_match(p_query text, p_model text, p_audiences text[], p_limit integer)
returns table (title text, body text, url text, score double precision)
language sql stable security definer set search_path = public, extensions as $$
  select e.title, e.body, e.url, 1 - (e.embedding <=> p_query::vector) as score
  from ai_embeddings e
  where e.model = p_model and e.audience = any (p_audiences) and vector_dims(e.embedding) = vector_dims(p_query::vector)
  order by e.embedding <=> p_query::vector
  limit least(greatest(p_limit, 1), 20)
$$;
revoke all on function public.ai_match(text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.ai_match(text, text, text[], integer) to service_role;
