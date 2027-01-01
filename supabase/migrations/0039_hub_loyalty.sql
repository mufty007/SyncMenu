-- Public hub needs to know whether loyalty is on, even when QR ordering is off.
create or replace function public.get_restaurant_hub(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_menus jsonb;
begin
  select * into v_restaurant from public.restaurants where id = p_restaurant;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select coalesce(jsonb_agg(public.menu_payload(m.*) order by m.name), '[]'::jsonb)
    into v_menus
    from public.menus m
    where m.restaurant_id = p_restaurant and m.show_on_hub;
  return jsonb_build_object(
    'status', 'ok',
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'logo_url', v_restaurant.logo_url,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency,
      'links', v_restaurant.links,
      'about', v_restaurant.about,
      'hub_template', v_restaurant.hub_template,
      'bookings_enabled', v_restaurant.bookings_enabled,
      'loyalty_enabled', public.loyalty_enabled(p_restaurant)
    ),
    'menus', v_menus
  );
end $$;

revoke all on function public.get_restaurant_hub(uuid) from public;
grant execute on function public.get_restaurant_hub(uuid) to anon, authenticated;
