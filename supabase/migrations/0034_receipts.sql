-- SyncMenu migration 0034 — show, print, and email a receipt from the terminal.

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
    'receipt_printers', (select count(*) from public.printers
      where restaurant_id = v_r.id and enabled and role = 'receipt'),
    'menus', coalesce((select jsonb_agg(public.order_menu_payload(m.*) order by m.name)
      from public.menus m where m.restaurant_id = v_r.id), '[]'::jsonb));
end;
$$;

create or replace function public.pos_get_receipt(p_device text, p_session text, p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_order public.orders;
  v_r public.restaurants;
begin
  perform public.pos_session_staff(v_device, p_session);
  select * into v_order from public.orders
    where id = p_order_id and restaurant_id = v_device.restaurant_id;
  if not found then raise exception 'order not found'; end if;
  if not exists (select 1 from public.order_payments
                 where order_id = p_order_id and status = 'succeeded') then
    raise exception 'This order has no payment to receipt';
  end if;
  select * into v_r from public.restaurants where id = v_order.restaurant_id;
  return public.pos_order_json(p_order_id) || jsonb_build_object(
    'restaurant_name', v_r.name,
    'currency', v_r.currency
  );
end;
$$;

create or replace function public.pos_print_receipt(p_device text, p_session text, p_order_id uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_order public.orders;
begin
  perform public.pos_session_staff(v_device, p_session);
  select * into v_order from public.orders
    where id = p_order_id and restaurant_id = v_device.restaurant_id;
  if not found then raise exception 'order not found'; end if;
  if not exists (select 1 from public.order_payments
                 where order_id = p_order_id and status = 'succeeded') then
    raise exception 'This order has no payment to receipt';
  end if;
  return public.enqueue_order_prints(p_order_id, 'receipt');
end;
$$;

revoke all on function public.pos_get_receipt(text, text, uuid), public.pos_print_receipt(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.pos_get_receipt(text, text, uuid), public.pos_print_receipt(text, text, uuid)
  to anon, authenticated, service_role;
grant execute on function public.pos_bootstrap(text) to anon, authenticated;
