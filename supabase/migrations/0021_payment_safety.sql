-- SyncMenu migration 0021 — payment safety.
-- An order is paid only when the ledger covers its total, and orders, lines
-- and payments can only be changed through functions.

alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
  check (payment_status in ('unpaid', 'pending', 'partial', 'paid', 'refunded', 'failed'));

-- Supabase grants API roles access to new tables and functions by default,
-- so revoking from "public" alone is not enough.
revoke insert, update, delete, truncate on
  public.orders, public.order_items, public.order_payments, public.order_events
  from anon, authenticated;
revoke all on public.restaurant_order_counters from anon, authenticated;
alter table public.restaurant_order_counters enable row level security;

revoke all on function public.recalc_order_totals(uuid) from public, anon, authenticated;
revoke all on function public.enqueue_order_prints(uuid, text) from public, anon, authenticated;
revoke all on function public.broadcast_order_event(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.recalc_order_totals(uuid) to service_role;
grant execute on function public.enqueue_order_prints(uuid, text) to service_role;

-- ------------------------------------------------------------------
-- Ledger
-- ------------------------------------------------------------------

create or replace function public.order_amount_paid(p_order_id uuid)
returns numeric
language sql stable security definer set search_path = public
as $$
  select coalesce(sum(amount), 0) from public.order_payments
  where order_id = p_order_id and status = 'succeeded';
$$;
revoke all on function public.order_amount_paid(uuid) from public, anon, authenticated;

create or replace function public.refresh_order_payment_status(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders;
  v_paid numeric(12, 2) := public.order_amount_paid(p_order_id);
begin
  update public.orders o
  set payment_status = case
        when v_paid > 0 and v_paid >= o.total then 'paid'
        when v_paid > 0 then 'partial'
        when exists (
          select 1 from public.order_payments p
          where p.order_id = o.id and p.status = 'refunded'
        ) then 'refunded'
        else 'unpaid'
      end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;
revoke all on function public.refresh_order_payment_status(uuid) from public, anon, authenticated;

create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_method text,
  p_amount numeric default null,
  p_note text default ''
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders;
  v_pay public.order_payments;
  v_due numeric(12, 2);
  v_amount numeric(12, 2);
begin
  if p_method is null or p_method not in ('cash', 'external', 'clover') then
    raise exception 'invalid method';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;
  if v_order.status = 'canceled' then raise exception 'order is canceled'; end if;

  v_due := v_order.total - public.order_amount_paid(p_order_id);
  if v_due <= 0 then raise exception 'nothing left to pay'; end if;
  v_amount := coalesce(p_amount, v_due);
  if v_amount <= 0 then raise exception 'amount must be greater than zero'; end if;
  if v_amount > v_due then raise exception 'amount is more than the balance due'; end if;

  insert into public.order_payments (
    order_id, restaurant_id, method, amount, status, recorded_by, note
  ) values (
    p_order_id, v_order.restaurant_id, p_method, v_amount, 'succeeded',
    auth.uid(), coalesce(p_note, '')
  )
  returning * into v_pay;

  v_order := public.refresh_order_payment_status(p_order_id);

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (
    p_order_id, v_order.restaurant_id, 'payment', auth.uid(),
    jsonb_build_object('method', p_method, 'amount', v_amount)
  );

  if v_order.payment_status = 'paid' then
    perform public.enqueue_order_prints(p_order_id, 'receipt');
  end if;
  return jsonb_build_object('order', to_jsonb(v_order), 'payment', to_jsonb(v_pay));
end;
$$;

-- Nothing legitimate calls this until Clover Hosted Checkout is built.
drop function if exists public.service_record_clover_payment(uuid, numeric, text, text, jsonb);

-- Totals can change after a payment (a second round, a voided line), so keep
-- the payment status in step with them.
create or replace function public.recalc_order_totals(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_subtotal numeric(12, 2);
  v_tax_bps int;
  v_tax numeric(12, 2);
  v_tip numeric(12, 2);
  v_restaurant uuid;
begin
  select restaurant_id, tip into v_restaurant, v_tip
  from public.orders where id = p_order_id;
  if v_restaurant is null then return; end if;

  select coalesce(sum(line_total), 0) into v_subtotal
  from public.order_items
  where order_id = p_order_id and kitchen_status <> 'voided';

  select coalesce(tax_rate_bps, 0) into v_tax_bps
  from public.restaurant_ordering_settings where restaurant_id = v_restaurant;

  v_tax := round(v_subtotal * coalesce(v_tax_bps, 0) / 10000.0, 2);

  update public.orders
  set subtotal = v_subtotal, tax = v_tax,
      total = v_subtotal + v_tax + coalesce(v_tip, 0), updated_at = now()
  where id = p_order_id;

  perform public.refresh_order_payment_status(p_order_id);
end;
$$;

-- ------------------------------------------------------------------
-- Broadcasts: the channel is public, so send only a "refresh" signal.
-- ------------------------------------------------------------------

create or replace function public.broadcast_order_event(
  p_restaurant_id uuid, p_event text, p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform realtime.send(
    jsonb_build_object('at', now()), p_event, 'orders:' || p_restaurant_id::text, false
  );
exception when others then
  null;
end;
$$;

create or replace function public.print_jobs_after_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform realtime.send(
    jsonb_build_object('at', now()), 'print_jobs_updated',
    'prints:' || coalesce(new.restaurant_id, old.restaurant_id)::text, false
  );
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end;
$$;
