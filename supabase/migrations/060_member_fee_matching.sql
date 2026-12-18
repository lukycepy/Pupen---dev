-- Členské příspěvky: variabilní symbol pro QR platbu a idempotentní spárování bankovní platby.
create sequence if not exists public.member_fee_vs_seq start 7000000001;
alter table public.member_fees add column if not exists vs text;
alter table public.member_fees add column if not exists paid_tx_id uuid references public.fin_transactions (id) on delete set null;
update public.member_fees set vs = nextval('public.member_fee_vs_seq')::text where vs is null;
alter table public.member_fees alter column vs set default nextval('public.member_fee_vs_seq')::text;
create unique index if not exists member_fees_vs_key on public.member_fees (vs);
-- Jedna bankovní platba smí uhradit nejvýše jeden příspěvek (ochrana proti dvojímu spárování).
create unique index if not exists member_fees_paid_tx_key on public.member_fees (paid_tx_id) where paid_tx_id is not null;

alter table public.fin_transactions drop constraint if exists fin_transactions_match_type_check;
alter table public.fin_transactions add constraint fin_transactions_match_type_check check (match_type in ('registration', 'invoice', 'loan', 'manual', 'order', 'member_fee'));
