-- As in 0024, plus what was ordered. The unguessable order id is still the key.
create or replace function public.get_guest_order_status(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_order public.orders; v_restaurant public.restaurants;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;
  return jsonb_build_object(
    'status', 'ok',
    'order', jsonb_build_object(
      'id', v_order.id, 'order_number', v_order.order_number, 'order_status', v_order.status,
      'payment_status', v_order.payment_status, 'subtotal', v_order.subtotal, 'tax', v_order.tax,
      'tip', v_order.tip, 'total', v_order.total, 'guest_label', v_order.guest_label,
      'table_label', (select label from public.floor_tables where id = v_order.table_id),
      'submitted_at', v_order.submitted_at, 'paid', public.order_amount_paid(v_order.id),
      'refunded', (select coalesce(sum(amount), 0) from public.order_refunds
        where order_id = v_order.id and status <> 'failed'),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'qty', qty,
          'line_total', line_total, 'instructions', instructions,
          'options', (select coalesce(jsonb_agg(e->>'name'), '[]'::jsonb) from jsonb_array_elements(options) e))
          order by round, created_at), '[]'::jsonb)
        from public.order_items where order_id = v_order.id and kitchen_status <> 'voided')),
    'pay', public.guest_payment_options(v_restaurant.id),
    'restaurant', jsonb_build_object('id', v_restaurant.id, 'name', v_restaurant.name,
      'brand_color', v_restaurant.brand_color, 'currency', v_restaurant.currency));
end;
$$;
