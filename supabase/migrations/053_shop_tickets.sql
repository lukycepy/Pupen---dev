-- SHP-019: vstupenky na akce v jednom košíku s merchem. Stav vstupenek se řídí stavem objednávky.
alter table public.event_registrations add column if not exists shop_order_id uuid references public.shop_orders (id) on delete set null;
alter table public.shop_orders add column if not exists tickets_czk integer not null default 0;
create index if not exists event_registrations_shop_order_idx on public.event_registrations (shop_order_id) where shop_order_id is not null;

-- Připojí čekající registraci k nezaplacené objednávce a přičte cenu; false = nešlo to.
create or replace function public.shop_attach_ticket(p_order uuid, p_registration uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_amount integer;
begin
  perform 1 from shop_orders where id = p_order and status = 'new' and paid_at is null for update;
  if not found then return false; end if;
  update event_registrations set shop_order_id = p_order
    where id = p_registration and shop_order_id is null and status = 'pending_payment' and payment_status = 'unpaid'
    returning round(amount_czk)::integer into v_amount;
  if v_amount is null then return false; end if;
  update shop_orders set total = total + v_amount, tickets_czk = tickets_czk + v_amount where id = p_order;
  return true;
end $$;
revoke all on function public.shop_attach_ticket(uuid, uuid) from public, anon, authenticated;
grant execute on function public.shop_attach_ticket(uuid, uuid) to service_role;

create or replace function public.shop_order_sync_tickets()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.paid_at is not null and old.paid_at is null and new.status <> 'cancelled' then
    update event_registrations set status = 'confirmed', payment_status = 'paid', paid_at = new.paid_at, confirmed_at = new.paid_at
      where shop_order_id = new.id and status = 'pending_payment';
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update event_registrations set status = 'cancelled', cancelled_at = now(), notify_promotion = false,
        refund_due_czk = case when payment_status = 'paid' then amount_czk end
      where shop_order_id = new.id and status <> 'cancelled';
  end if;
  return new;
end $$;
drop trigger if exists shop_orders_sync_tickets on public.shop_orders;
create trigger shop_orders_sync_tickets after update on public.shop_orders for each row execute function public.shop_order_sync_tickets();

-- Zrušená nezaplacená vstupenka se z otevřené objednávky odečte.
create or replace function public.shop_ticket_cancelled()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.shop_order_id is not null and new.status = 'cancelled' and old.status <> 'cancelled' and old.payment_status = 'unpaid' then
    update shop_orders set total = greatest(total - round(old.amount_czk)::integer, 0), tickets_czk = greatest(tickets_czk - round(old.amount_czk)::integer, 0)
      where id = new.shop_order_id and status = 'new' and paid_at is null;
  end if;
  return new;
end $$;
drop trigger if exists event_registrations_shop_cancel on public.event_registrations;
create trigger event_registrations_shop_cancel after update of status on public.event_registrations for each row execute function public.shop_ticket_cancelled();
