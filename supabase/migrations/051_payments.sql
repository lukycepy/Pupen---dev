-- Volitelná platební brána (FIN-021/022, SHP-010, INT-013) a Zásilkovna (SHP-008, INT-014). Ve výchozím stavu vypnuto.
create table if not exists public.payments (
  id         uuid primary key default gen_random_uuid(),
  session_id text not null unique,
  kind       text not null check (kind in ('order', 'registration')),
  ref_id     uuid not null,
  amount_czk integer not null check (amount_czk > 0),
  fee_czk    numeric(10, 2),
  status     text not null default 'created' check (status in ('created', 'paid', 'unmatched')),
  created_at timestamptz not null default now(),
  paid_at    timestamptz
);
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;

alter table public.shop_orders add column if not exists shipping_czk integer not null default 0;
alter table public.shop_orders add column if not exists packeta_point_id text;
alter table public.shop_orders add column if not exists packeta_point_name text;
alter table public.shop_orders add column if not exists packet_id text;

insert into public.site_settings (key, value, is_public)
values ('payments.config', '{"enabled": false, "account_id": null, "packeta": false, "shipping_czk": 89}'::jsonb, false)
on conflict (key) do nothing;
