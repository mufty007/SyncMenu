-- SyncMenu migration 0037 — tap-to-pay device context for the native app.
-- Run after 0036_product_roadmap.sql.

create or replace function public.service_tap_context(p_device text, p_session text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices;
  v_staff public.pos_staff;
  v_account text;
  v_currency text;
begin
  v_device := public.pos_device(p_device);
  if v_device.kind <> 'terminal' then raise exception 'not authorized'; end if;
  v_staff := public.pos_session_staff(v_device, p_session);
  if not public.restaurant_ordering_entitled(v_device.restaurant_id) then
    raise exception 'Ordering is turned off';
  end if;
  select account_id into v_account from public.payment_accounts
  where restaurant_id = v_device.restaurant_id and charges_enabled and disconnected_at is null;
  select currency into v_currency from public.restaurants where id = v_device.restaurant_id;
  return jsonb_build_object(
    'restaurant_id', v_device.restaurant_id,
    'device_id', v_device.id,
    'staff', jsonb_build_object('id', v_staff.id, 'name', v_staff.name, 'role', v_staff.role),
    'account_id', v_account,
    'currency', v_currency,
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'total', o.total, 'tip', o.tip,
        'payment_status', o.payment_status, 'guest_label', o.guest_label
      ) order by o.created_at)
      from public.orders o
      where o.restaurant_id = v_device.restaurant_id
        and o.status not in ('canceled', 'completed')
        and o.payment_status in ('unpaid', 'partial')
        and o.total > 0
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.service_tap_context(text, text) from public, anon, authenticated;
grant execute on function public.service_tap_context(text, text) to service_role;
