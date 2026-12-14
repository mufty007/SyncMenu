-- SyncMenu migration 0019 — admin grant/revoke for ordering add-on + feature flag helpers.
-- Run after 0018_ordering_pos.sql.

create or replace function public.admin_get_restaurant_addon(
  p_restaurant_id uuid,
  p_addon_id text default 'clover'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.subscription_addons;
  v_feature boolean;
begin
  if not public.is_platform_admin() then raise exception 'Not authorized'; end if;

  if p_addon_id = 'ordering' then
    v_feature := coalesce(
      (public.platform_settings_config()->'ordering'->>'enabled')::boolean,
      true
    );
  else
    v_feature := coalesce(
      (public.platform_settings_config()->'clover'->>'enabled')::boolean,
      false
    );
  end if;

  select * into v_row
  from public.subscription_addons
  where restaurant_id = p_restaurant_id and addon_id = p_addon_id;

  if not found then
    return jsonb_build_object(
      'addon_id', p_addon_id,
      'entitled', false,
      'feature_enabled', v_feature,
      'available', false,
      'source', null,
      'status', null,
      -- Ordering is also available via trial/active subscription without an addon row
      'implicit_entitled', case
        when p_addon_id = 'ordering' then public.restaurant_ordering_entitled(p_restaurant_id)
        else false
      end
    );
  end if;

  return jsonb_build_object(
    'addon_id', p_addon_id,
    'entitled', v_row.status in ('active', 'trialing'),
    'feature_enabled', v_feature,
    'available', v_feature and v_row.status in ('active', 'trialing'),
    'source', v_row.source,
    'status', v_row.status,
    'updated_at', v_row.updated_at,
    'implicit_entitled', case
      when p_addon_id = 'ordering' then public.restaurant_ordering_entitled(p_restaurant_id)
      else false
    end
  );
end;
$$;

create or replace function public.admin_set_restaurant_addon(
  p_restaurant_id uuid,
  p_addon_id text,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.subscription_addons;
begin
  if not public.is_platform_admin() then raise exception 'Not authorized'; end if;
  if p_addon_id not in ('clover', 'ordering') then
    raise exception 'Unsupported add-on';
  end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant_id) then
    raise exception 'Restaurant not found';
  end if;

  select * into v_existing
  from public.subscription_addons
  where restaurant_id = p_restaurant_id and addon_id = p_addon_id;

  if p_enabled then
    if found and v_existing.source = 'stripe' and v_existing.status in ('active', 'trialing') then
      null;
    elsif found then
      update public.subscription_addons
      set status = 'active',
          source = 'admin_grant',
          updated_at = now()
      where restaurant_id = p_restaurant_id and addon_id = p_addon_id;
    else
      insert into public.subscription_addons (
        restaurant_id, addon_id, source, status,
        stripe_subscription_id, stripe_subscription_item_id, price_id, updated_at
      ) values (
        p_restaurant_id, p_addon_id, 'admin_grant', 'active',
        null, null, null, now()
      );
    end if;
  else
    if found and v_existing.source = 'admin_grant' then
      update public.subscription_addons
      set status = 'canceled', updated_at = now()
      where restaurant_id = p_restaurant_id and addon_id = p_addon_id;
    elsif found and v_existing.source = 'stripe' then
      raise exception 'Cancel the Stripe add-on from Billing / Stripe instead of revoking here';
    end if;
  end if;

  return public.admin_get_restaurant_addon(p_restaurant_id, p_addon_id);
end;
$$;

-- List recent orders for dashboard history (member-scoped)
create or replace function public.list_restaurant_orders(
  p_restaurant_id uuid,
  p_limit int default 50,
  p_status text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then
    raise exception 'not authorized';
  end if;

  select coalesce(jsonb_agg(row_data order by sort_at desc), '[]'::jsonb)
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'source', o.source,
        'status', o.status,
        'payment_status', o.payment_status,
        'guest_label', o.guest_label,
        'table_label', ft.label,
        'subtotal', o.subtotal,
        'tax', o.tax,
        'tip', o.tip,
        'total', o.total,
        'notes', o.notes,
        'item_count', (
          select count(*) from public.order_items oi
          where oi.order_id = o.id and oi.kitchen_status <> 'voided'
        ),
        'created_at', o.created_at,
        'submitted_at', o.submitted_at,
        'completed_at', o.completed_at
      ) as row_data,
      o.created_at as sort_at
    from public.orders o
    left join public.floor_tables ft on ft.id = o.table_id
    where o.restaurant_id = p_restaurant_id
      and (p_status is null or o.status = p_status)
    order by o.created_at desc
    limit greatest(least(coalesce(p_limit, 50), 200), 1)
  ) q;

  return v_rows;
end;
$$;

revoke all on function public.list_restaurant_orders(uuid, int, text) from public;
grant execute on function public.list_restaurant_orders(uuid, int, text) to authenticated;

-- Guest-safe order status lookup (UUID is unguessable)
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
      'submitted_at', v_order.submitted_at
    ),
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency
    )
  );
end;
$$;

revoke all on function public.get_guest_order_status(uuid) from public;
grant execute on function public.get_guest_order_status(uuid) to anon, authenticated;
