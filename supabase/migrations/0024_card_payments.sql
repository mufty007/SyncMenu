-- SyncMenu migration 0024 — card payments from the guest's phone.
-- Each restaurant connects its own Stripe account and is paid directly.
-- An order reaches the kitchen once the server has confirmed the payment.
-- Refunds are rows of their own, so the ledger is payments minus refunds.

-- ------------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------------

alter table public.restaurant_ordering_settings
  add column guest_payment_methods text[] not null default '{card,cash}'
    check (guest_payment_methods <@ array['card', 'cash'] and cardinality(guest_payment_methods) > 0);

create table public.payment_accounts (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  provider text not null check (provider in ('stripe')),
  account_id text not null unique,
  livemode boolean not null,
  charges_enabled boolean not null default false,
  details_submitted boolean not null default false,
  disconnected_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, provider)
);

-- One row per checkout page we ask the provider for.
create table public.payment_checkouts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  provider text not null,
  account_id text not null,
  session_id text unique,
  url text,
  amount numeric(12, 2) not null,
  status text not null default 'open' check (status in ('open', 'paid', 'closed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index payment_checkouts_order_idx on public.payment_checkouts (order_id);

alter table public.order_payments drop constraint if exists order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check
  check (method in ('cash', 'external', 'clover', 'card'));
alter table public.order_payments
  add column provider text,
  add column provider_account text,
  add column provider_payment_id text;
create unique index order_payments_provider_uidx on public.order_payments (provider, provider_payment_id);

create table public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.order_payments(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  client_id uuid,
  amount numeric(12, 2) not null check (amount > 0),
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  provider_refund_id text unique,
  reason text not null default '',
  staff_id uuid references public.pos_staff(id) on delete set null,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (restaurant_id, client_id)
);
create index order_refunds_order_idx on public.order_refunds (order_id);
create index order_refunds_payment_idx on public.order_refunds (payment_id);

alter table public.payment_accounts enable row level security;
alter table public.payment_checkouts enable row level security;
alter table public.order_refunds enable row level security;
revoke all on public.payment_accounts, public.payment_checkouts, public.order_refunds
  from public, anon, authenticated;
grant select on public.payment_accounts, public.order_refunds to authenticated;
create policy payment_accounts_member on public.payment_accounts for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));
create policy order_refunds_member on public.order_refunds for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));

-- ------------------------------------------------------------------
-- Ledger
-- ------------------------------------------------------------------

-- A pending refund counts already, so the same money can't be refunded twice.
create or replace function public.order_amount_paid(p_order_id uuid)
returns numeric
language sql stable security definer set search_path = public
as $$
  select (select coalesce(sum(amount), 0) from public.order_payments
          where order_id = p_order_id and status = 'succeeded')
       - (select coalesce(sum(amount), 0) from public.order_refunds
          where order_id = p_order_id and status <> 'failed');
$$;

-- On a finished order a part refund doesn't mean anything is owed again.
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
        when v_paid > 0 and (v_paid >= o.total or o.status = 'completed') then 'paid'
        when v_paid > 0 then 'partial'
        when exists (select 1 from public.order_refunds r
          where r.order_id = o.id and r.status <> 'failed') then 'refunded'
        else 'unpaid'
      end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;

-- As in 0023, but an unpaid checkout never held the table.
create or replace function public.orders_release_table()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'awaiting_payment' and not exists (
    select 1 from public.orders o
    where o.table_id = new.table_id and o.status not in ('completed', 'canceled', 'awaiting_payment')
  ) then
    update public.floor_tables
    set status = case when new.status = 'completed' then 'dirty' else 'open' end
    where id = new.table_id;
  end if;
  return null;
end;
$$;

create or replace function public.order_payments_json(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'method', p.method, 'amount', p.amount, 'status', p.status, 'created_at', p.created_at,
    'refundable', case when p.status = 'succeeded' then p.amount - coalesce((select sum(r.amount)
      from public.order_refunds r where r.payment_id = p.id and r.status <> 'failed'), 0) else 0 end,
    'refunds', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'amount', r.amount, 'status', r.status, 'created_at', r.created_at) order by r.created_at)
      from public.order_refunds r where r.payment_id = p.id), '[]'::jsonb)) order by p.created_at), '[]'::jsonb)
  from public.order_payments p where p.order_id = p_order_id
$$;

-- As in 0023, plus refunds. "refund_due" is money taken that isn't owed.
create or replace function public.pos_order_json(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'order_number', o.order_number, 'source', o.source, 'status', o.status,
    'payment_status', o.payment_status, 'table_id', o.table_id,
    'table_label', (select label from public.floor_tables where id = o.table_id),
    'guest_label', o.guest_label, 'guest_count', o.guest_count, 'notes', o.notes,
    'subtotal', o.subtotal, 'tax', o.tax, 'tip', o.tip, 'total', o.total,
    'paid', p.net,
    'due', case when o.status in ('completed', 'canceled') then 0 else greatest(o.total - p.net, 0) end,
    'refund_due', greatest(p.net - case when o.status = 'canceled' then 0 else o.total end, 0),
    'created_at', o.created_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'client_id', i.client_id, 'name', i.name, 'qty', i.qty, 'unit_price', i.unit_price,
        'line_total', i.line_total, 'instructions', i.instructions, 'options', i.options,
        'round', i.round, 'kitchen_status', i.kitchen_status) order by i.round, i.created_at)
      from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided'), '[]'::jsonb),
    'payments', public.order_payments_json(o.id))
  from public.orders o, lateral (select public.order_amount_paid(o.id) as net) p
  where o.id = p_order_id
$$;

-- As in 0023, without checkouts that are still open or were abandoned.
create or replace function public.pos_orders(p_device text, p_session text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  perform public.pos_session_staff(v_device, p_session);
  return coalesce((select jsonb_agg(public.pos_order_json(o.id) order by o.created_at desc) from (
    select id, created_at from public.orders
    where restaurant_id = v_device.restaurant_id and status <> 'awaiting_payment'
      and (status <> 'canceled' or void_reason is distinct from 'Not paid in time')
      and (status not in ('completed', 'canceled') or created_at > now() - interval '12 hours')
    order by (status in ('completed', 'canceled')), created_at desc limit 150) o), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------
-- What a guest may choose
-- ------------------------------------------------------------------

create or replace function public.guest_payment_options(p_restaurant_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('card', x.card, 'counter', not x.card or 'cash' = any (x.m))
  from (select s.m, 'card' = any (s.m) and exists (select 1 from public.payment_accounts a
      where a.restaurant_id = p_restaurant_id and a.charges_enabled and a.disconnected_at is null) as card
    from (select coalesce((select guest_payment_methods from public.restaurant_ordering_settings
      where restaurant_id = p_restaurant_id), '{card,cash}') as m) s) x
$$;

-- Without a terminal nobody could accept an order, so it goes straight in.
create or replace function public.guest_order_waits(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pos_devices where restaurant_id = p_restaurant_id
    and kind = 'terminal' and token_hash is not null and revoked_at is null)
$$;

create or replace function public.send_guest_order_to_kitchen(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.orders set status = 'in_kitchen', submitted_at = now(), canceled_at = null,
    void_reason = null, updated_at = now() where id = p_order_id;
  update public.order_items set kitchen_status = 'firing', created_at = clock_timestamp()
  where order_id = p_order_id and kitchen_status = 'queued';
  update public.floor_tables set status = 'occupied'
  where id = (select table_id from public.orders where id = p_order_id);
  perform public.enqueue_order_prints(p_order_id, 'kitchen');
end;
$$;

-- As in 0022, plus the ways to pay.
create or replace function public.get_ordering_context(
  p_restaurant_id uuid default null,
  p_table_token text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_restaurant public.restaurants;
  v_settings public.restaurant_ordering_settings;
  v_table public.floor_tables;
  v_menus jsonb;
  v_rid uuid;
begin
  if p_table_token is not null and length(trim(p_table_token)) > 0 then
    select * into v_table from public.floor_tables where qr_token = trim(p_table_token);
    if not found then
      return jsonb_build_object('status', 'not_found');
    end if;
    v_rid := v_table.restaurant_id;
  else
    v_rid := p_restaurant_id;
  end if;

  if v_rid is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into v_restaurant from public.restaurants where id = v_rid;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into v_settings from public.restaurant_ordering_settings where restaurant_id = v_rid;

  if not coalesce(v_settings.enabled, false)
     or not public.restaurant_ordering_entitled(v_rid) then
    return jsonb_build_object(
      'status', 'disabled',
      'restaurant', jsonb_build_object(
        'id', v_restaurant.id,
        'name', v_restaurant.name,
        'logo_url', v_restaurant.logo_url,
        'brand_color', v_restaurant.brand_color,
        'currency', v_restaurant.currency
      )
    );
  end if;

  select coalesce(jsonb_agg(public.order_menu_payload(m.*) order by m.name), '[]'::jsonb)
  into v_menus
  from public.menus m
  where m.restaurant_id = v_rid
    and m.show_on_hub = true;

  return jsonb_build_object(
    'status', 'ok',
    'ordering_enabled', true,
    'mode', coalesce(v_settings.mode, 'hub_only'),
    'tax_rate_bps', coalesce(v_settings.tax_rate_bps, 0),
    'tip_prompts', coalesce(v_settings.tip_prompts, '[15,18,20]'::jsonb),
    'require_guest_name', coalesce(v_settings.require_guest_name, false),
    'accept_qr_orders', coalesce(v_settings.accept_qr_orders, true),
    'pay', public.guest_payment_options(v_rid),
    'clover_payments', exists (
      select 1 from public.clover_integrations ci
      where ci.restaurant_id = v_rid
        and ci.status = 'active'
        and public.restaurant_addon_enabled(v_rid, 'clover')
    ),
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'logo_url', v_restaurant.logo_url,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency
    ),
    'table', case when v_table.id is not null then jsonb_build_object(
      'id', v_table.id,
      'label', v_table.label,
      'seat_count', v_table.seat_count
    ) else null end,
    'menus', v_menus
  );
end;
$$;

-- As in 0019, plus the ways to pay and what was paid.
create or replace function public.get_guest_order_status(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_restaurant public.restaurants;
  v_table public.floor_tables;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;
  select * into v_table from public.floor_tables where id = v_order.table_id;

  return jsonb_build_object(
    'status', 'ok',
    'order', jsonb_build_object(
      'id', v_order.id,
      'order_number', v_order.order_number,
      'order_status', v_order.status,
      'payment_status', v_order.payment_status,
      'total', v_order.total,
      'guest_label', v_order.guest_label,
      'table_label', v_table.label,
      'submitted_at', v_order.submitted_at,
      'paid', public.order_amount_paid(v_order.id),
      'refunded', (select coalesce(sum(amount), 0) from public.order_refunds
        where order_id = v_order.id and status <> 'failed')
    ),
    'pay', public.guest_payment_options(v_restaurant.id),
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency
    )
  );
end;
$$;

-- As in 0023, plus paying by card and safe retries.
drop function public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric);
create or replace function public.submit_guest_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_table_id uuid default null,
  p_table_token text default null,
  p_guest_label text default null,
  p_notes text default '',
  p_tip numeric default 0,
  p_payment text default 'counter',
  p_client_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.restaurant_ordering_settings;
  v_table public.floor_tables;
  v_order public.orders;
  v_num int;
  v_elem jsonb;
  v_price record;
  v_qty int;
  v_instructions text;
  v_menu_item_id uuid;
  v_choice_ids uuid[];
  v_wait boolean;
  v_card boolean := p_payment is not distinct from 'card';
  v_pay jsonb;
begin
  -- A phone that lost the first answer sends the same order again.
  if p_client_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
    select * into v_order from public.orders
    where restaurant_id = p_restaurant_id and client_id = p_client_id and source = 'qr';
    if found then return jsonb_build_object('status', 'ok', 'order', to_jsonb(v_order)); end if;
  end if;
  if p_table_token is not null and length(trim(p_table_token)) > 0 then
    select * into v_table from public.floor_tables where qr_token = trim(p_table_token);
    if not found then raise exception 'invalid table'; end if;
    if v_table.restaurant_id is distinct from p_restaurant_id then
      raise exception 'table mismatch';
    end if;
    p_table_id := v_table.id;
  elsif p_table_id is not null then
    select * into v_table from public.floor_tables
    where id = p_table_id and restaurant_id = p_restaurant_id;
    if not found then raise exception 'invalid table'; end if;
  end if;

  select * into v_settings
  from public.restaurant_ordering_settings
  where restaurant_id = p_restaurant_id;

  if not coalesce(v_settings.enabled, false)
     or not coalesce(v_settings.accept_qr_orders, true)
     or not public.restaurant_ordering_entitled(p_restaurant_id) then
    raise exception 'ordering disabled';
  end if;

  if coalesce(v_settings.mode, 'hub_only') = 'tables' and p_table_id is null then
    raise exception 'table required';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'items required';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'This order is too large. Please ask staff for help';
  end if;

  if coalesce(v_settings.require_guest_name, false)
     and nullif(trim(coalesce(p_guest_label, '')), '') is null then
    raise exception 'guest name required';
  end if;

  v_pay := public.guest_payment_options(p_restaurant_id);
  if v_card and not (v_pay->>'card')::boolean then
    raise exception 'Card payment is not available right now. Please pay at the counter';
  elsif not v_card and not (v_pay->>'counter')::boolean then
    raise exception 'Please pay by card to place this order';
  end if;

  -- Card orders wait for the payment. Others wait for staff to confirm them.
  v_wait := v_card or public.guest_order_waits(p_restaurant_id);
  if v_card and (select count(*) from public.orders
       where restaurant_id = p_restaurant_id and status = 'awaiting_payment') >= 200 then
    raise exception 'Too many orders are being paid right now. Please ask staff for help';
  end if;
  if v_wait and not v_card and ((p_table_id is not null and (select count(*) from public.orders
       where table_id = p_table_id and status = 'awaiting_acceptance') >= 5)
     or (select count(*) from public.orders
       where restaurant_id = p_restaurant_id and status = 'awaiting_acceptance') >= 50) then
    raise exception 'There are already orders waiting. Please ask staff for help';
  end if;

  v_num := public.next_order_number(p_restaurant_id);

  insert into public.orders (
    restaurant_id, order_number, source, client_id, table_id, guest_label, notes, tip, status, submitted_at
  ) values (
    p_restaurant_id,
    v_num,
    'qr',
    p_client_id,
    p_table_id,
    nullif(trim(coalesce(p_guest_label, '')), ''),
    coalesce(p_notes, ''),
    greatest(coalesce(p_tip, 0), 0),
    case when v_card then 'awaiting_payment' when v_wait then 'awaiting_acceptance'
      when coalesce(v_settings.auto_send_to_kitchen, true) then 'in_kitchen' else 'submitted' end,
    case when v_wait then null else now() end
  )
  returning * into v_order;

  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    v_menu_item_id := (v_elem->>'menu_item_id')::uuid;
    v_qty := greatest(coalesce((v_elem->>'qty')::int, 1), 1);
    if v_qty > 99 then raise exception 'Choose 99 or fewer of each item'; end if;
    v_instructions := left(coalesce(v_elem->>'instructions', ''), 300);
    v_choice_ids := case when jsonb_typeof(v_elem->'option_ids') = 'array'
      then array(select x::uuid from jsonb_array_elements_text(v_elem->'option_ids') x)
      else '{}' end;

    select * into v_price
    from public.price_order_item(p_restaurant_id, v_menu_item_id, v_choice_ids);

    insert into public.order_items (
      order_id, menu_item_id, name, unit_price, qty, instructions, options, line_total, kitchen_status
    ) values (
      v_order.id, v_menu_item_id, v_price.o_name, v_price.o_unit_price, v_qty, v_instructions,
      v_price.o_options, round(v_price.o_unit_price * v_qty, 2),
      case when v_wait then 'queued' else 'firing' end
    );
  end loop;

  perform public.recalc_order_totals(v_order.id);

  if p_table_id is not null and not v_card then
    update public.floor_tables set status = 'occupied' where id = p_table_id;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, p_restaurant_id, 'created', jsonb_build_object('source', 'qr'));

  if not v_wait then perform public.enqueue_order_prints(v_order.id, 'kitchen'); end if;

  select * into v_order from public.orders where id = v_order.id;

  return jsonb_build_object(
    'status', 'ok',
    'order', to_jsonb(v_order)
  );
end;
$$;

-- ------------------------------------------------------------------
-- Checkout. Only our Edge Functions (service role) can call these.
-- ------------------------------------------------------------------

-- Returns the open checkout, or starts one. The same row means the same
-- idempotency key, so a double tap never creates two payment pages.
create or replace function public.service_start_checkout(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v public.payment_checkouts; v_account text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'awaiting_payment' then
    return jsonb_build_object('order_status', v_order.status);
  end if;
  if v_order.total <= 0 then raise exception 'There is nothing to pay by card'; end if;
  select * into v from public.payment_checkouts where order_id = p_order_id and status = 'open'
    and (session_id is not null or created_at > now() - interval '30 seconds')
  order by created_at desc limit 1;
  if v.id is null then
    select account_id into v_account from public.payment_accounts
    where restaurant_id = v_order.restaurant_id and charges_enabled and disconnected_at is null;
    if v_account is null then raise exception 'Card payment is not available right now'; end if;
    -- Stripe needs at least 30 minutes.
    insert into public.payment_checkouts (order_id, restaurant_id, provider, account_id, amount, expires_at)
    values (p_order_id, v_order.restaurant_id, 'stripe', v_account, v_order.total, now() + interval '32 minutes')
    returning * into v;
  end if;
  return jsonb_build_object('order_status', v_order.status, 'checkout', to_jsonb(v),
    'order_number', v_order.order_number, 'tax', v_order.tax, 'tip', v_order.tip, 'total', v_order.total,
    'restaurant', (select jsonb_build_object('id', id, 'name', name, 'currency', currency)
      from public.restaurants where id = v_order.restaurant_id),
    'items', (select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit_price', unit_price,
        'options', (select string_agg(e->>'name', ', ') from jsonb_array_elements(options) e)) order by created_at)
      from public.order_items where order_id = p_order_id and kitchen_status <> 'voided'));
end;
$$;

-- Records a confirmed payment once and sends the order to the kitchen.
create or replace function public.service_settle_checkout(
  p_checkout_id uuid, p_account text, p_session_id text, p_payment_id text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.payment_checkouts; v_order public.orders;
begin
  select * into v from public.payment_checkouts where id = p_checkout_id and account_id = p_account;
  if not found or (v.session_id is not null and v.session_id <> p_session_id) then
    raise exception 'unknown checkout';
  end if;
  if p_payment_id is null or p_amount is null or p_amount <= 0 then raise exception 'invalid payment'; end if;
  select * into v_order from public.orders where id = v.order_id for update;
  if exists (select 1 from public.order_payments
             where provider = v.provider and provider_payment_id = p_payment_id) then
    return jsonb_build_object('status', v_order.status);
  end if;
  update public.payment_checkouts set status = 'paid', session_id = p_session_id where id = v.id;
  insert into public.order_payments (order_id, restaurant_id, method, amount, tip, status,
    provider, provider_account, provider_payment_id)
  values (v_order.id, v_order.restaurant_id, 'card', p_amount, least(v_order.tip, p_amount), 'succeeded',
    v.provider, v.account_id, p_payment_id);
  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, v_order.restaurant_id, 'payment', jsonb_build_object(
    'method', 'card', 'amount', p_amount, 'late', v_order.status = 'canceled'));
  -- A payment that lands after the order timed out reopens it. If staff
  -- canceled the order, it stays canceled and shows as owing a refund.
  if v_order.status in ('awaiting_payment', 'awaiting_acceptance')
     or (v_order.status = 'canceled' and v_order.void_reason = 'Not paid in time') then
    perform public.send_guest_order_to_kitchen(v_order.id);
  end if;
  v_order := public.refresh_order_payment_status(v_order.id);
  if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(v_order.id, 'receipt'); end if;
  return jsonb_build_object('status', v_order.status);
end;
$$;

create or replace function public.cancel_unpaid_order(p_order_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.orders set status = 'canceled', void_reason = 'Not paid in time', updated_at = now()
  where id = p_order_id and status = 'awaiting_payment'
    and not exists (select 1 from public.payment_checkouts c where c.order_id = p_order_id and c.status = 'open')
$$;

-- The provider says this page can no longer be paid.
create or replace function public.service_close_checkout(p_checkout_id uuid, p_account text, p_cancel_order boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_order uuid;
begin
  update public.payment_checkouts set status = 'closed'
  where id = p_checkout_id and account_id = p_account and status = 'open' returning order_id into v_order;
  if v_order is not null and p_cancel_order then perform public.cancel_unpaid_order(v_order); end if;
end;
$$;

-- The guest changed their mind and pays staff instead. The Edge Function then
-- closes the payment page. If it was paid after all, that is still recorded.
create or replace function public.service_pay_at_counter(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'awaiting_payment' then return jsonb_build_object('status', v_order.status); end if;
  if not (public.guest_payment_options(v_order.restaurant_id)->>'counter')::boolean then
    raise exception 'Please pay by card to place this order';
  end if;
  if public.guest_order_waits(v_order.restaurant_id) then
    update public.orders set status = 'awaiting_acceptance', updated_at = now() where id = p_order_id;
    update public.floor_tables set status = 'occupied' where id = v_order.table_id;
  else
    perform public.send_guest_order_to_kitchen(p_order_id);
  end if;
  select * into v_order from public.orders where id = p_order_id;
  return jsonb_build_object('status', v_order.status);
end;
$$;

-- For guests who never opened the payment page, and for missed webhooks. If
-- one of these was paid after all, settling it reopens the order.
create or replace function public.expire_unpaid_orders()
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.payment_checkouts set status = 'closed'
  where status = 'open' and expires_at < now() - interval '10 minutes';
  perform public.cancel_unpaid_order(id) from public.orders
  where status = 'awaiting_payment' and created_at < now() - interval '45 minutes';
end;
$$;
select cron.schedule('expire-unpaid-orders', '*/10 * * * *', 'select public.expire_unpaid_orders()');

-- ------------------------------------------------------------------
-- Refunds
-- ------------------------------------------------------------------

-- Cash and card-machine refunds are done by hand and recorded here. Card
-- refunds start as pending; the refund-payment function completes them.
create or replace function public.begin_refund(
  p_restaurant_id uuid, p_payment_id uuid, p_client_id uuid, p_amount numeric, p_reason text,
  p_staff uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_pay public.order_payments; v public.order_refunds; v_left numeric(12, 2);
begin
  if p_client_id is null then raise exception 'client_id required'; end if;
  select * into v_pay from public.order_payments
  where id = p_payment_id and restaurant_id = p_restaurant_id and status = 'succeeded';
  if not found then raise exception 'payment not found'; end if;
  perform 1 from public.orders where id = v_pay.order_id for update;
  select * into v from public.order_refunds where restaurant_id = p_restaurant_id and client_id = p_client_id;
  if not found then
    select v_pay.amount - coalesce(sum(amount), 0) into v_left
    from public.order_refunds where payment_id = p_payment_id and status <> 'failed';
    if p_amount is null or round(p_amount, 2) <= 0 then raise exception 'Enter an amount'; end if;
    if round(p_amount, 2) > v_left then raise exception 'That is more than is left to refund'; end if;
    insert into public.order_refunds (payment_id, order_id, restaurant_id, client_id, amount, status,
      reason, staff_id, recorded_by)
    values (p_payment_id, v_pay.order_id, p_restaurant_id, p_client_id, round(p_amount, 2),
      case when v_pay.provider is null then 'succeeded' else 'pending' end,
      left(coalesce(p_reason, ''), 200), p_staff, p_actor)
    returning * into v;
    insert into public.order_events (order_id, restaurant_id, event_type, staff_id, actor_id, payload)
    values (v.order_id, p_restaurant_id, 'refund', p_staff, p_actor,
      jsonb_build_object('method', v_pay.method, 'amount', v.amount, 'reason', v.reason));
    perform public.refresh_order_payment_status(v.order_id);
  end if;
  return jsonb_build_object('refund_id', v.id, 'status', v.status, 'order', public.pos_order_json(v.order_id));
end;
$$;

create or replace function public.pos_refund(
  p_device text, p_session text, p_payment_id uuid, p_client_id uuid, p_amount numeric, p_reason text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
begin
  if v_staff.role <> 'manager' then raise exception 'A manager needs to do this'; end if;
  return public.begin_refund(v_device.restaurant_id, p_payment_id, p_client_id, p_amount, p_reason, v_staff.id, null);
end;
$$;

create or replace function public.refund_order_payment(
  p_payment_id uuid, p_client_id uuid, p_amount numeric, p_reason text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from public.order_payments where id = p_payment_id;
  if v_rid is null or coalesce(public.user_restaurant_role(v_rid), '') not in ('owner', 'operator') then
    raise exception 'not authorized';
  end if;
  return public.begin_refund(v_rid, p_payment_id, p_client_id, p_amount, p_reason, null, auth.uid());
end;
$$;

create or replace function public.get_order_payments(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.orders
    where id = p_order_id and public.user_is_accepted_member(restaurant_id)) then
    raise exception 'not authorized';
  end if;
  return public.pos_order_json(p_order_id);
end;
$$;

create or replace function public.service_refund(p_refund_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'amount', r.amount,
    'account_id', p.provider_account, 'payment_id', p.provider_payment_id, 'currency', x.currency)
  from public.order_refunds r join public.order_payments p on p.id = r.payment_id
  join public.restaurants x on x.id = r.restaurant_id
  where r.id = p_refund_id and p.provider is not null
$$;

-- Stores what the provider reports, including refunds made on its own site.
create or replace function public.service_sync_refund(
  p_account text, p_payment_id text, p_refund_id uuid, p_provider_refund_id text, p_amount numeric, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_pay public.order_payments; v_id uuid;
begin
  select * into v_pay from public.order_payments
  where provider_payment_id = p_payment_id and provider_account = p_account;
  if not found then return; end if;
  perform 1 from public.orders where id = v_pay.order_id for update;
  update public.order_refunds
  set status = p_status, provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id)
  where payment_id = v_pay.id and (id = p_refund_id or provider_refund_id = p_provider_refund_id)
  returning id into v_id;
  if v_id is null and p_provider_refund_id is not null then
    insert into public.order_refunds (payment_id, order_id, restaurant_id, amount, status, provider_refund_id, reason)
    values (v_pay.id, v_pay.order_id, v_pay.restaurant_id, p_amount, p_status, p_provider_refund_id, 'Made in Stripe');
  end if;
  perform public.refresh_order_payment_status(v_pay.order_id);
end;
$$;

-- ------------------------------------------------------------------
-- Grants. Everything is closed first, then opened to who needs it.
-- ------------------------------------------------------------------

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace and proname in (
      'order_amount_paid', 'refresh_order_payment_status', 'orders_release_table', 'pos_order_json',
      'order_payments_json', 'pos_orders', 'guest_payment_options', 'guest_order_waits',
      'send_guest_order_to_kitchen', 'submit_guest_order', 'service_start_checkout', 'service_settle_checkout',
      'cancel_unpaid_order', 'service_close_checkout', 'service_pay_at_counter', 'expire_unpaid_orders',
      'begin_refund', 'pos_refund', 'refund_order_payment', 'get_order_payments', 'service_refund',
      'service_sync_refund')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^(public\.)?(pos_orders|pos_refund|submit_guest_order)\(' then
      execute format('grant execute on function %s to anon, authenticated', f);
    elsif f::text ~ '^(public\.)?(refund_order_payment|get_order_payments)\(' then
      execute format('grant execute on function %s to authenticated', f);
    elsif f::text ~ '^(public\.)?service_' then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
