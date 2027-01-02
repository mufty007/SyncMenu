-- SyncMenu migration 0041 — tap payments charge only what is due and can be
-- recovered after a lost connection. Stock counts stop overwriting each other.
-- Run after 0040_booking_timezone_emails.sql, together with deploying the
-- tap-pay and stripe-connect-webhook functions.

-- ------------------------------------------------------------------
-- Tap to Pay attempts
-- ------------------------------------------------------------------

-- One row per try. Stripe's PaymentIntent is tied to it, so a payment that
-- succeeded while the phone was offline can still be recorded.
create table if not exists public.tap_payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  device_id uuid references public.pos_devices(id) on delete set null,
  staff_id uuid references public.pos_staff(id) on delete set null,
  account_id text not null,
  payment_id text unique,
  amount numeric(12, 2) not null check (amount > 0),
  -- Tip added on the phone. It joins the order only once the payment succeeds.
  added_tip numeric(12, 2) not null default 0 check (added_tip >= 0),
  tip numeric(12, 2) not null default 0,
  application_fee numeric(12, 2) not null default 0,
  status text not null default 'open' check (status in ('open', 'paid', 'closed')),
  created_at timestamptz not null default now(),
  unique (restaurant_id, client_id)
);
create index if not exists tap_payments_open_idx on public.tap_payments (restaurant_id, order_id) where status = 'open';
create index if not exists tap_payments_account_idx on public.tap_payments (account_id);
alter table public.tap_payments enable row level security;
revoke all on public.tap_payments from public, anon, authenticated;
grant select on public.tap_payments to service_role;

drop function if exists public.service_start_tap_payment(uuid);
drop function if exists public.service_settle_tap_payment(uuid, text, text, numeric, numeric);

create or replace function public.service_start_tap_payment(
  p_device text, p_session text, p_order_id uuid, p_client_id uuid,
  p_amount numeric default null, p_tip numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders; v public.tap_payments; v_account text; v_currency text;
  v_due numeric(12, 2); v_amount numeric(12, 2); v_left numeric(12, 2);
  v_added numeric(12, 2) := round(coalesce(p_tip, 0), 2);
begin
  if p_client_id is null then raise exception 'client_id required'; end if;
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  select currency into v_currency from public.restaurants where id = v_order.restaurant_id;

  select * into v from public.tap_payments
  where restaurant_id = v_order.restaurant_id and client_id = p_client_id;
  if v.id is null then
    if v_order.status in ('canceled', 'awaiting_acceptance', 'awaiting_payment') then
      raise exception 'This order cannot be paid yet';
    end if;
    if exists (select 1 from public.tap_payments where order_id = p_order_id and status = 'open'
               and (payment_id is not null or created_at > now() - interval '1 minute')) then
      raise exception 'A card payment is already open for this order. Try again in a moment.';
    end if;
    if v_added < 0 then raise exception 'invalid tip'; end if;
    v_due := v_order.total + v_added - public.order_amount_paid(p_order_id);
    v_amount := round(coalesce(p_amount, v_due), 2);
    if v_due <= 0 then raise exception 'Nothing left to pay'; end if;
    if v_amount <= 0 or v_amount < v_added then raise exception 'Enter an amount'; end if;
    if v_amount > v_due and v_amount - v_due <= 0.01 then v_amount := v_due; end if;
    if v_amount > v_due then raise exception 'That is more than the balance due'; end if;
    select account_id into v_account from public.payment_accounts
    where restaurant_id = v_order.restaurant_id and charges_enabled and disconnected_at is null;
    if v_account is null then raise exception 'Connect Stripe before taking a tap payment'; end if;
    -- A tip already on the order that no earlier payment covered.
    v_left := greatest(0, v_order.tip - (select coalesce(sum(tip), 0) from public.order_payments
      where order_id = p_order_id and status = 'succeeded'));
    insert into public.tap_payments (client_id, order_id, restaurant_id, device_id, staff_id, account_id,
      amount, added_tip, tip, application_fee)
    values (p_client_id, p_order_id, v_order.restaurant_id, v_device.id, v_staff.id, v_account,
      v_amount, v_added, least(v_left + v_added, v_amount),
      public.platform_application_fee(v_amount, v_left + v_added, v_currency))
    returning * into v;
  end if;
  return to_jsonb(v) || jsonb_build_object('order_number', v_order.order_number, 'currency', v_currency);
end;
$$;

create or replace function public.service_attach_tap_intent(p_id uuid, p_payment_id text)
returns void language sql security definer set search_path = public as $$
  update public.tap_payments set payment_id = p_payment_id where id = p_id and payment_id is null;
$$;

-- Attempts Stripe still has to be asked about.
create or replace function public.service_open_taps(p_device text, p_session text, p_order_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  perform public.pos_session_staff(v_device, p_session);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'order_id', order_id, 'account_id', account_id,
      'payment_id', payment_id, 'currency', (select currency from public.restaurants where id = t.restaurant_id),
      'stale', created_at < now() - interval '1 hour') order by created_at)
    from (select * from public.tap_payments
      where restaurant_id = v_device.restaurant_id and status = 'open' and payment_id is not null
        and (p_order_id is null or order_id = p_order_id)
      order by created_at desc limit 20) t), '[]'::jsonb);
end;
$$;

create or replace function public.service_close_tap(p_payment_id text)
returns void language sql security definer set search_path = public as $$
  update public.tap_payments set status = 'closed' where payment_id = p_payment_id and status = 'open';
$$;

-- Called by the phone, the webhook and the next till refresh. Safe to repeat.
create or replace function public.service_settle_tap_payment(p_account text, p_payment_id text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.tap_payments; v_order public.orders;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid payment'; end if;
  select * into v from public.tap_payments where payment_id = p_payment_id and account_id = p_account;
  if not found then raise exception 'unknown payment'; end if;
  perform 1 from public.orders where id = v.order_id for update;
  select * into v from public.tap_payments where id = v.id for update;
  if v.status <> 'paid' then
    update public.tap_payments set status = 'paid' where id = v.id;
    if v.added_tip > 0 then
      update public.orders set tip = tip + v.added_tip where id = v.order_id;
      perform public.recalc_order_totals(v.order_id);
    end if;
    insert into public.order_payments (order_id, restaurant_id, client_id, method, amount, tip, status,
      provider, provider_account, provider_payment_id, application_fee, staff_id, device_id)
    values (v.order_id, v.restaurant_id, v.client_id, 'card', p_amount, least(v.tip, p_amount), 'succeeded',
      'stripe', v.account_id, v.payment_id, v.application_fee, v.staff_id, v.device_id);
    insert into public.order_events (order_id, restaurant_id, event_type, staff_id, payload)
    values (v.order_id, v.restaurant_id, 'payment', v.staff_id,
      jsonb_build_object('method', 'card', 'amount', p_amount, 'tap', true));
    v_order := public.refresh_order_payment_status(v.order_id);
    if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(v.order_id, 'receipt'); end if;
  end if;
  return public.pos_order_json(v.order_id);
end;
$$;

-- The same list as 0038, with what is still due instead of only the total.
create or replace function public.service_tap_context(p_device text, p_session text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices; v_staff public.pos_staff; v_account text; v_rest public.restaurants;
begin
  v_device := public.pos_device(p_device);
  if v_device.kind <> 'terminal' then raise exception 'not authorized'; end if;
  v_staff := public.pos_session_staff(v_device, p_session);
  if not public.restaurant_ordering_entitled(v_device.restaurant_id) then raise exception 'Ordering is turned off'; end if;
  select account_id into v_account from public.payment_accounts
  where restaurant_id = v_device.restaurant_id and charges_enabled and disconnected_at is null;
  select * into v_rest from public.restaurants where id = v_device.restaurant_id;
  return jsonb_build_object(
    'restaurant_id', v_rest.id, 'restaurant_name', v_rest.name, 'device_id', v_device.id,
    'staff', jsonb_build_object('id', v_staff.id, 'name', v_staff.name, 'role', v_staff.role),
    'account_id', v_account, 'currency', v_rest.currency,
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'total', o.total,
        'due', o.total - public.order_amount_paid(o.id), 'tip', o.tip,
        'payment_status', o.payment_status, 'guest_label', o.guest_label) order by o.created_at)
      from public.orders o
      where o.restaurant_id = v_rest.id
        and o.status not in ('canceled', 'completed', 'awaiting_acceptance', 'awaiting_payment')
        and o.payment_status in ('unpaid', 'partial')
        and o.total - public.order_amount_paid(o.id) > 0
    ), '[]'::jsonb));
end;
$$;

-- ------------------------------------------------------------------
-- Stock
-- ------------------------------------------------------------------

-- An item the owner switched off by hand stays off. Only an item that ran out
-- comes back by itself when stock returns.
create or replace function public.apply_item_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items;
begin
  if tg_op = 'INSERT' then
    if new.menu_item_id is null then return new; end if;
    select * into v_item from public.menu_items where id = new.menu_item_id for update;
    if not found or not v_item.stock_tracked then return new; end if;
    if v_item.stock_qty < new.qty then raise exception 'sold out'; end if;
    update public.menu_items
      set stock_qty = stock_qty - new.qty, available = available and stock_qty > new.qty
      where id = v_item.id;
    new.stock_applied := new.qty;
  elsif old.stock_applied > 0 and new.kitchen_status = 'voided' and old.kitchen_status <> 'voided' then
    update public.menu_items
      set stock_qty = stock_qty + old.stock_applied, available = available or stock_qty = 0
      where id = old.menu_item_id and stock_tracked;
    new.stock_applied := 0;
  end if;
  return new;
end;
$$;

create or replace function public.restore_canceled_stock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'canceled' and old.status is distinct from 'canceled' then
    update public.menu_items i
      set stock_qty = i.stock_qty + x.qty, available = i.available or i.stock_qty = 0
    from (select menu_item_id, sum(stock_applied) as qty from public.order_items
      where order_id = new.id and stock_applied > 0 group by menu_item_id) x
    where i.id = x.menu_item_id and i.stock_tracked;
    update public.order_items set stock_applied = 0 where order_id = new.id and stock_applied > 0;
  end if;
  return new;
end;
$$;

-- Adds a delivery to whatever is left now, not to what the page last showed.
create or replace function public.receive_item_stock(p_item_id uuid, p_qty int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items; v_restaurant uuid;
begin
  select m.restaurant_id into v_restaurant
  from public.menu_items i
  join public.menu_sections s on s.id = i.section_id
  join public.menus m on m.id = s.menu_id
  where i.id = p_item_id;
  if v_restaurant is null or not public.user_is_accepted_member(v_restaurant) then raise exception 'not authorized'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 100000 then raise exception 'Enter how many came in'; end if;
  update public.menu_items
    set available = case when stock_tracked then available or stock_qty = 0 else available end,
        stock_qty = case when stock_tracked then stock_qty + p_qty else p_qty end,
        stock_tracked = true
    where id = p_item_id returning * into v_item;
  return jsonb_build_object('id', v_item.id, 'stock_tracked', v_item.stock_tracked,
    'stock_qty', v_item.stock_qty, 'available', v_item.available);
end;
$$;

-- Starting to count an item leaves it on sale or off as it was, and needs a count.
create or replace function public.set_item_stock(p_item_id uuid, p_tracked boolean, p_qty int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items; v_restaurant uuid;
begin
  select m.restaurant_id into v_restaurant
  from public.menu_items i
  join public.menu_sections s on s.id = i.section_id
  join public.menus m on m.id = s.menu_id
  where i.id = p_item_id;
  if v_restaurant is null or not public.user_is_accepted_member(v_restaurant) then raise exception 'not authorized'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Enter a stock count of 0 or more'; end if;
  update public.menu_items
    set available = case
          when not coalesce(p_tracked, false) then available
          when p_qty = 0 then false
          when stock_tracked and stock_qty = 0 then true
          else available end,
        stock_tracked = coalesce(p_tracked, false),
        stock_qty = p_qty
    where id = p_item_id returning * into v_item;
  return jsonb_build_object('id', v_item.id, 'stock_tracked', v_item.stock_tracked,
    'stock_qty', v_item.stock_qty, 'available', v_item.available);
end;
$$;

-- ------------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------------

revoke all on function
  public.service_start_tap_payment(text, text, uuid, uuid, numeric, numeric),
  public.service_attach_tap_intent(uuid, text),
  public.service_open_taps(text, text, uuid),
  public.service_close_tap(text),
  public.service_settle_tap_payment(text, text, numeric),
  public.service_tap_context(text, text),
  public.apply_item_stock(), public.restore_canceled_stock(),
  public.receive_item_stock(uuid, int)
from public, anon, authenticated;
grant execute on function
  public.service_start_tap_payment(text, text, uuid, uuid, numeric, numeric),
  public.service_attach_tap_intent(uuid, text),
  public.service_open_taps(text, text, uuid),
  public.service_close_tap(text),
  public.service_settle_tap_payment(text, text, numeric),
  public.service_tap_context(text, text)
to service_role;
grant execute on function public.receive_item_stock(uuid, int) to authenticated;
