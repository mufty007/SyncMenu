-- SyncMenu migration 0026 — kitchen progress and instant updates.
-- Run after 0025_service_style_both.sql.
-- The kitchen can start a ticket, tick off single items and mark food sold
-- out. Terminals, the dashboard and guests' phones hear about every change.

-- Empty until the kitchen starts on the item.
alter table public.order_items add column started_at timestamptz;

-- ------------------------------------------------------------------
-- Progress. An order is ready once every item in it is.
-- ------------------------------------------------------------------

-- p_item_ids null means the whole ticket.
create or replace function public.apply_kitchen_items(
  p_order_id uuid, p_item_ids uuid[], p_status text, p_actor uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v_ready boolean;
begin
  if p_status is null or p_status not in ('new', 'cooking', 'ready') then raise exception 'invalid status'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status not in ('submitted', 'in_kitchen', 'ready') then return; end if;

  update public.order_items
  set kitchen_status = case when p_status = 'ready' then 'ready' else 'firing' end,
      started_at = case when p_status = 'new' then null else coalesce(started_at, now()) end
  where order_id = p_order_id and (p_item_ids is null or id = any (p_item_ids))
    and kitchen_status in ('queued', 'firing', 'ready')
    -- Starting a ticket keeps the items already done. Calling back a ready one doesn't.
    and not (p_status = 'cooking' and p_item_ids is null
      and kitchen_status = 'ready' and v_order.status <> 'ready');

  select bool_and(kitchen_status = 'ready') into v_ready from public.order_items
  where order_id = p_order_id and kitchen_status in ('queued', 'firing', 'ready');
  if v_ready and v_order.status <> 'ready' then
    perform public.apply_order_status(p_order_id, 'ready', p_actor, null);
  elsif not v_ready and v_order.status <> 'in_kitchen' then
    perform public.apply_order_status(p_order_id, 'in_kitchen', p_actor, null);
  end if;
end;
$$;
revoke all on function public.apply_kitchen_items(uuid, uuid[], text, uuid) from public, anon, authenticated;

-- From a paired kitchen screen.
create or replace function public.kds_set_items(p_device text, p_order_id uuid, p_item_ids uuid[], p_status text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  if v_device.kind <> 'kitchen' then raise exception 'not authorized'; end if;
  if not exists (select 1 from public.orders where id = p_order_id and restaurant_id = v_device.restaurant_id) then
    raise exception 'order not found';
  end if;
  perform public.apply_kitchen_items(p_order_id, p_item_ids, p_status, null);
end;
$$;

-- From the Kitchen page in the dashboard.
create or replace function public.set_kitchen_items(p_order_id uuid, p_item_ids uuid[], p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.orders o
    where o.id = p_order_id and public.user_is_accepted_member(o.restaurant_id)) then
    raise exception 'not authorized';
  end if;
  perform public.apply_kitchen_items(p_order_id, p_item_ids, p_status, auth.uid());
end;
$$;

-- As in 0023, plus what has been started.
create or replace function public.kds_orders(p_device text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  return coalesce((select jsonb_agg(x.j order by x.since) from (
    select min(i.created_at) as since, jsonb_build_object(
      'id', o.id, 'order_number', o.order_number, 'source', o.source, 'status', o.status,
      'table_label', (select label from public.floor_tables where id = o.table_id),
      'guest_label', o.guest_label, 'notes', o.notes, 'since', min(i.created_at),
      'items', jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'qty', i.qty,
        'instructions', i.instructions, 'options', (select coalesce(jsonb_agg(e->>'name'), '[]') from jsonb_array_elements(i.options) e),
        'round', i.round, 'ready', i.kitchen_status = 'ready', 'started', i.started_at is not null)
        order by i.round, i.created_at)) as j
    from public.orders o join public.order_items i on i.order_id = o.id
    where o.restaurant_id = v_device.restaurant_id and o.status in ('submitted', 'in_kitchen', 'ready')
      and i.kitchen_status in ('queued', 'firing', 'ready')
    group by o.id) x), '[]'::jsonb);
end;
$$;

-- As in 0024, plus the menu item and what has been started.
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
        'id', i.id, 'client_id', i.client_id, 'menu_item_id', i.menu_item_id, 'name', i.name,
        'qty', i.qty, 'unit_price', i.unit_price,
        'line_total', i.line_total, 'instructions', i.instructions, 'options', i.options,
        'round', i.round, 'kitchen_status', i.kitchen_status, 'started', i.started_at is not null)
        order by i.round, i.created_at)
      from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided'), '[]'::jsonb),
    'payments', public.order_payments_json(o.id))
  from public.orders o, lateral (select public.order_amount_paid(o.id) as net) p
  where o.id = p_order_id
$$;

-- ------------------------------------------------------------------
-- Sold out, from the kitchen. The menu, TVs, terminals and phones follow.
-- ------------------------------------------------------------------

create or replace function public.kds_menu(p_device text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'available', i.available, 'section', s.name, 'menu', m.name)
      order by m.name, s.sort_order, i.sort_order, i.name)
    from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    where m.restaurant_id = v_device.restaurant_id), '[]'::jsonb);
end;
$$;

create or replace function public.kds_set_available(p_device text, p_item_id uuid, p_available boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  if v_device.kind <> 'kitchen' then raise exception 'not authorized'; end if;
  update public.menu_items i set available = coalesce(p_available, true)
  from public.menu_sections s join public.menus m on m.id = s.menu_id
  where i.id = p_item_id and s.id = i.section_id and m.restaurant_id = v_device.restaurant_id;
  if not found then raise exception 'item not found'; end if;
end;
$$;

revoke all on function public.kds_set_items(text, uuid, uuid[], text),
  public.set_kitchen_items(uuid, uuid[], text),
  public.kds_menu(text), public.kds_set_available(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.kds_set_items(text, uuid, uuid[], text),
  public.kds_menu(text), public.kds_set_available(text, uuid, boolean) to anon, authenticated;
grant execute on function public.set_kitchen_items(uuid, uuid[], text) to authenticated;

-- ------------------------------------------------------------------
-- "setup_updated": the menu, tables, staff or settings changed.
-- Like orders_updated, it carries no details: the channel is public.
-- ------------------------------------------------------------------

-- As in 0001, plus terminals, kitchens and guests who are ordering.
create or replace function public.broadcast_to_restaurant_screens(rid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  perform public.broadcast_order_event(rid, 'setup_updated');
  for sid in select id from public.screens where restaurant_id = rid loop
    begin
      perform realtime.send(jsonb_build_object('at', now()), 'content_updated', 'screen:' || sid::text, false);
    exception when others then
      null; -- realtime unavailable must never block writes
    end;
  end loop;
end $$;
revoke all on function public.broadcast_to_restaurant_screens(uuid) from public, anon, authenticated;

create or replace function public.trg_setup_updated()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  rid uuid := coalesce((v_row->>'restaurant_id')::uuid,
    (select restaurant_id from public.option_groups where id = (v_row->>'group_id')::uuid));
begin
  if rid is not null then perform public.broadcast_order_event(rid, 'setup_updated'); end if;
  return null;
end $$;
revoke all on function public.trg_setup_updated() from public, anon, authenticated;

create trigger option_groups_setup after insert or update or delete on public.option_groups
  for each row execute function public.trg_setup_updated();
create trigger option_choices_setup after insert or update or delete on public.option_choices
  for each row execute function public.trg_setup_updated();
create trigger item_option_groups_setup after insert or update or delete on public.menu_item_option_groups
  for each row execute function public.trg_setup_updated();
create trigger floor_tables_setup after insert or update or delete on public.floor_tables
  for each row execute function public.trg_setup_updated();
create trigger ordering_settings_setup after insert or update on public.restaurant_ordering_settings
  for each row execute function public.trg_setup_updated();
-- Signing in touches pos_staff too, and isn't news to anyone.
create trigger pos_staff_setup after insert or delete or update of name, role, active on public.pos_staff
  for each row execute function public.trg_setup_updated();
