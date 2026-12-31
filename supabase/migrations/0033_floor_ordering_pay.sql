-- SyncMenu migration 0033 — terminal floor matches the admin map, public QR
-- ordering works in table mode, cash payment uses the order's real balance.

-- ------------------------------------------------------------------
-- Terminal: only the floor the admin is editing, same canvas as Tables.
-- ------------------------------------------------------------------

create or replace function public.pos_bootstrap(p_device text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_r public.restaurants;
  v_s public.restaurant_ordering_settings;
  v_plan public.floor_plans;
  v_out jsonb;
begin
  select * into v_r from public.restaurants where id = v_device.restaurant_id;
  select * into v_s from public.restaurant_ordering_settings where restaurant_id = v_device.restaurant_id;
  select * into v_plan from public.floor_plans
    where restaurant_id = v_r.id order by created_at limit 1;
  v_out := jsonb_build_object(
    'device', jsonb_build_object('id', v_device.id, 'name', v_device.name, 'kind', v_device.kind),
    'restaurant', jsonb_build_object('id', v_r.id, 'name', v_r.name, 'logo_url', v_r.logo_url, 'currency', v_r.currency));
  if v_device.kind = 'kitchen' then return v_out; end if;
  return v_out || jsonb_build_object(
    'entitled', public.restaurant_ordering_entitled(v_r.id),
    'service_style', coalesce(v_s.service_style, 'counter'),
    'payment_methods', to_jsonb(coalesce(v_s.payment_methods, '{cash,external}')),
    'tax_rate_bps', coalesce(v_s.tax_rate_bps, 0),
    'tip_prompts', coalesce(v_s.tip_prompts, '[15,18,20]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role) order by name)
      from public.pos_staff where restaurant_id = v_r.id and active), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(to_jsonb(t) - 'qr_token' order by t.sort_order, t.label)
      from public.floor_tables t
      where t.restaurant_id = v_r.id
        and (v_plan.id is null or t.floor_plan_id = v_plan.id)), '[]'::jsonb),
    'canvas', v_plan.canvas,
    'menus', coalesce((select jsonb_agg(public.order_menu_payload(m.*) order by m.name)
      from public.menus m where m.restaurant_id = v_r.id), '[]'::jsonb));
end;
$$;

-- ------------------------------------------------------------------
-- Guest context: public page can list tables to pick from.
-- ------------------------------------------------------------------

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
  v_plan uuid;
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

  select id into v_plan from public.floor_plans
    where restaurant_id = v_rid order by created_at limit 1;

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
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'label', t.label, 'seat_count', t.seat_count
      ) order by t.sort_order, t.label)
      from public.floor_tables t
      where t.restaurant_id = v_rid
        and (v_plan is null or t.floor_plan_id = v_plan)
    ), '[]'::jsonb),
    'menus', v_menus
  );
end;
$$;

-- Public restaurant QR can place an order even when each table also has a code.
-- A table QR still binds the order to that table.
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
-- Payment: refresh the bill first so the exact amount is accepted.
-- ------------------------------------------------------------------

create or replace function public.pos_record_payment(
  p_device text, p_session text, p_order_id uuid, p_client_id uuid, p_method text,
  p_amount numeric, p_tip numeric default 0, p_cash_tendered numeric default null, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders; v_due numeric(12, 2);
  v_amount numeric(12, 2) := round(p_amount, 2);
  v_tip numeric(12, 2) := round(coalesce(p_tip, 0), 2);
begin
  if p_client_id is null then raise exception 'client_id required'; end if;
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if exists (select 1 from public.order_payments
             where restaurant_id = v_order.restaurant_id and client_id = p_client_id) then
    return public.pos_order_json(p_order_id);
  end if;
  if v_order.status in ('canceled', 'awaiting_acceptance') then raise exception 'This order cannot be paid yet'; end if;
  if p_method is null or not p_method = any (coalesce((select payment_methods from public.restaurant_ordering_settings
    where restaurant_id = v_order.restaurant_id), '{cash,external}')) then
    raise exception 'This payment method is turned off';
  end if;
  if v_tip < 0 then raise exception 'invalid tip'; end if;
  if v_tip > 0 then
    update public.orders set tip = tip + v_tip where id = p_order_id;
    perform public.recalc_order_totals(p_order_id);
  end if;
  select total - public.order_amount_paid(id) into v_due from public.orders where id = p_order_id;
  if v_due <= 0 then raise exception 'Nothing left to pay'; end if;
  if v_amount is null or v_amount <= 0 or v_amount < v_tip then raise exception 'Enter an amount'; end if;
  -- A one-cent drift between the ticket and the ledger should still close the bill.
  if v_amount > v_due and v_amount - v_due <= 0.01 then v_amount := v_due; end if;
  if v_amount > v_due then raise exception 'That is more than the balance due'; end if;
  if p_method = 'cash' and p_cash_tendered < v_amount then raise exception 'Cash received is less than the amount'; end if;

  insert into public.order_payments (order_id, restaurant_id, client_id, method, amount, tip, cash_tendered,
    status, staff_id, device_id, note)
  values (p_order_id, v_order.restaurant_id, p_client_id, p_method, v_amount, v_tip,
    case when p_method = 'cash' then p_cash_tendered end, 'succeeded', v_staff.id, v_device.id,
    left(coalesce(p_note, ''), 200));
  insert into public.order_events (order_id, restaurant_id, event_type, staff_id, payload)
  values (p_order_id, v_order.restaurant_id, 'payment', v_staff.id,
    jsonb_build_object('method', p_method, 'amount', v_amount));
  v_order := public.refresh_order_payment_status(p_order_id);
  if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(p_order_id, 'receipt'); end if;
  return public.pos_order_json(p_order_id);
end;
$$;

drop trigger if exists floor_plans_setup on public.floor_plans;
create trigger floor_plans_setup after insert or update or delete on public.floor_plans
  for each row execute function public.trg_setup_updated();

grant execute on function public.pos_bootstrap(text) to anon, authenticated;
grant execute on function public.get_ordering_context(uuid, text) to anon, authenticated;
grant execute on function public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric, text, uuid) to anon, authenticated;
grant execute on function public.pos_record_payment(text, text, uuid, uuid, text, numeric, numeric, numeric, text) to anon, authenticated;
