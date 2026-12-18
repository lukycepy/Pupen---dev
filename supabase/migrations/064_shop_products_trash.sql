-- Koš produktů e-shopu: měkké smazání (obnovitelné), historie objednávek zůstává.
alter table public.shop_products add column if not exists deleted_at timestamptz;
create index if not exists shop_products_trash_idx on public.shop_products (deleted_at) where deleted_at is not null;
