-- SyncMenu migration 0042: opening hours, "closed today" and where the cart is
-- today, shown on the public page. Guests cannot order while it is closed.
-- Also link-in-bio templates, the owner's own links and a short page address.
-- Run after 0041_tap_and_stock_safety.sql.

-- {"1": [["11:00","15:00"],["17:00","23:00"]], ...}. Days are 0 (Sunday) to 6.
-- A closing time at or before the opening time is on the next day.
create or replace function public.valid_open_hours(p jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare d record; w jsonb;
begin
  if p is null then return true; end if;
  if jsonb_typeof(p) <> 'object' then return false; end if;
  for d in select * from jsonb_each(p) loop
    if d.key !~ '^[0-6]$' or jsonb_typeof(d.value) <> 'array' or jsonb_array_length(d.value) > 3 then return false; end if;
    for w in select * from jsonb_array_elements(d.value) loop
      if jsonb_typeof(w) <> 'array' or jsonb_array_length(w) <> 2
         or coalesce(w->>0, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or coalesce(w->>1, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

alter table public.restaurants
  -- Null means no hours are set, so the page never says closed by itself.
  add column if not exists open_hours jsonb,
  add column if not exists closed_until timestamptz,
  add column if not exists place text not null default '',
  -- Null keeps the place until it is changed.
  add column if not exists place_until date;
alter table public.restaurants drop constraint if exists restaurants_open_hours_check;
alter table public.restaurants add constraint restaurants_open_hours_check check (public.valid_open_hours(open_hours));
alter table public.restaurants drop constraint if exists restaurants_place_check;
alter table public.restaurants add constraint restaurants_place_check check (length(place) <= 160);

-- {"cover_url": "...", "shape": "pill|round|square", "links": [{"label": "...", "url": "..."}]}
create or replace function public.valid_hub_style(p jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare x jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  if p ? 'cover_url' and (jsonb_typeof(p->'cover_url') not in ('string', 'null') or length(p->>'cover_url') > 600) then return false; end if;
  if p ? 'shape' and coalesce(p->>'shape', '') not in ('pill', 'round', 'square') then return false; end if;
  if p ? 'links' then
    if jsonb_typeof(p->'links') <> 'array' or jsonb_array_length(p->'links') > 12 then return false; end if;
    for x in select * from jsonb_array_elements(p->'links') loop
      if jsonb_typeof(x) <> 'object' or length(trim(coalesce(x->>'label', ''))) not between 1 and 50
         or length(trim(coalesce(x->>'url', ''))) not between 1 and 600 then return false; end if;
    end loop;
  end if;
  return true;
end;
$$;

alter table public.restaurants
  add column if not exists hub_style jsonb not null default '{}'::jsonb,
  -- The short address: /@lupes-tacos. The QR code keeps using the id.
  add column if not exists page_handle text;
alter table public.restaurants drop constraint if exists restaurants_hub_style_check;
alter table public.restaurants add constraint restaurants_hub_style_check check (public.valid_hub_style(hub_style));
alter table public.restaurants drop constraint if exists restaurants_page_handle_check;
alter table public.restaurants add constraint restaurants_page_handle_check
  check (length(page_handle) between 3 and 30 and page_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
create unique index if not exists restaurants_page_handle_idx on public.restaurants (page_handle);
alter table public.restaurants drop constraint if exists restaurants_hub_template_check;
alter table public.restaurants add constraint restaurants_hub_template_check
  check (hub_template in ('classic', 'bold', 'cart', 'cover', 'photo', 'night', 'pop', 'bistro'));

drop function if exists public.save_public_page(uuid, text, boolean);
create or replace function public.save_public_page(
  p_restaurant_id uuid, p_hub_template text default null, p_bookings_enabled boolean default null,
  p_hub_style jsonb default null, p_handle text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_handle text := lower(trim(p_handle));
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if v_handle <> '' and (length(v_handle) not between 3 and 30 or v_handle !~ '^[a-z0-9]+(-[a-z0-9]+)*$') then
    raise exception 'Use 3 to 30 letters, numbers and dashes for your page address';
  end if;
  update public.restaurants set
    hub_template = coalesce(p_hub_template, hub_template),
    bookings_enabled = coalesce(p_bookings_enabled, bookings_enabled),
    hub_style = coalesce(p_hub_style, hub_style),
    -- Null leaves it alone. Empty gives it up.
    page_handle = case when p_handle is null then page_handle else nullif(v_handle, '') end
  where id = p_restaurant_id;
  return jsonb_build_object('ok', true);
exception when unique_violation then
  raise exception 'That page address is taken. Try another';
end;
$$;

create or replace function public.resolve_page_handle(p_handle text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.restaurants where page_handle = lower(trim(p_handle)) and status = 'active';
$$;

-- A late shift still belongs to the evening it started, so the day turns at 4 AM.
create or replace function public.restaurant_service_day(p_timezone text)
returns date language sql stable set search_path = public as $$
  select ((now() at time zone coalesce(nullif(p_timezone, ''), 'UTC')) - interval '4 hours')::date;
$$;

create or replace function public.restaurant_open_state(p public.restaurants)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_tz text := coalesce(nullif(p.timezone, ''), 'UTC');
  v_paused boolean := coalesce(p.closed_until > now(), false);
  v_from timestamptz := greatest(now(), p.closed_until);
  v_today date := (now() at time zone v_tz)::date;
  v_set boolean; v_start timestamptz; v_end timestamptz; w record;
begin
  v_set := exists (select 1 from jsonb_each(coalesce(p.open_hours, '{}'::jsonb)) d where jsonb_array_length(d.value) > 0);
  if not v_set then
    return jsonb_build_object('open', not v_paused, 'paused', v_paused, 'scheduled', false, 'opens_at', null, 'closes_at', null);
  end if;
  for w in
    select (day + x.f) at time zone v_tz as s,
           (day + x.t + case when x.t <= x.f then interval '1 day' else interval '0' end) at time zone v_tz as e
    from generate_series(-1, 8) n
    cross join lateral (select v_today + n as day) d
    cross join lateral (select (j->>0)::time as f, (j->>1)::time as t
      from jsonb_array_elements(coalesce(p.open_hours->(extract(dow from d.day)::int::text), '[]'::jsonb)) j) x
    order by 1
  loop
    if w.e <= v_from then continue; end if;
    if v_start is null then
      v_start := w.s; v_end := w.e;
    elsif w.s <= v_end then
      v_end := greatest(v_end, w.e);
    else
      exit;
    end if;
  end loop;
  if not v_paused and v_start <= now() then
    return jsonb_build_object('open', true, 'paused', false, 'scheduled', true, 'opens_at', null,
      -- Open around the clock has no closing time to show.
      'closes_at', case when v_end < now() + interval '6 days' then v_end end);
  end if;
  return jsonb_build_object('open', false, 'paused', v_paused, 'scheduled', true,
    'opens_at', greatest(v_start, v_from), 'closes_at', null);
end;
$$;

-- What guests see about today.
create or replace function public.restaurant_page_today(p public.restaurants)
returns jsonb language sql stable set search_path = public as $$
  select public.restaurant_open_state(p) || jsonb_build_object(
    'timezone', p.timezone,
    'hours', p.open_hours,
    'place', case when p.place_until is null or p.place_until >= public.restaurant_service_day(p.timezone)
      then nullif(p.place, '') end);
$$;

-- "Closed today" and today's place, from the owner's phone.
create or replace function public.set_page_today(
  p_restaurant_id uuid, p_closed boolean default null, p_place text default null, p_only_today boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.restaurants; v_day date;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  select * into v from public.restaurants where id = p_restaurant_id for update;
  v_day := public.restaurant_service_day(v.timezone);
  if length(trim(coalesce(p_place, ''))) > 160 then raise exception 'Keep the place under 160 characters'; end if;
  update public.restaurants set
    closed_until = case when p_closed is null then closed_until
      when p_closed then (v_day + 1 + time '04:00') at time zone coalesce(nullif(timezone, ''), 'UTC') end,
    place = coalesce(trim(p_place), place),
    place_until = case when p_place is null then place_until
      when p_only_today and trim(p_place) <> '' then v_day end
  where id = p_restaurant_id returning * into v;
  return public.restaurant_page_today(v) || jsonb_build_object('place_until', v.place_until, 'closed_until', v.closed_until);
end;
$$;

-- Open guest pages update at once.
create or replace function public.trg_restaurant_page_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.broadcast_order_event(new.id, 'setup_updated');
  return null;
end;
$$;
drop trigger if exists restaurants_page_changed on public.restaurants;
create trigger restaurants_page_changed
  after update of open_hours, closed_until, place, place_until, timezone, status on public.restaurants
  for each row when ((old.open_hours, old.closed_until, old.place, old.place_until, old.timezone, old.status)
    is distinct from (new.open_hours, new.closed_until, new.place, new.place_until, new.timezone, new.status))
  execute function public.trg_restaurant_page_changed();

-- The rule itself. Staff can still ring up orders after closing.
create or replace function public.trg_guest_order_open()
returns trigger language plpgsql security definer set search_path = public as $$
declare v public.restaurants;
begin
  select * into v from public.restaurants where id = new.restaurant_id;
  if v.status <> 'active' then raise exception 'ordering disabled'; end if;
  if not (public.restaurant_open_state(v)->>'open')::boolean then
    raise exception 'We are closed right now, so this order was not sent';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_guest_open on public.orders;
create trigger orders_guest_open before insert on public.orders
  for each row when (new.source = 'qr') execute function public.trg_guest_order_open();

-- ------------------------------------------------------------------
-- Public pages. A suspended restaurant's pages are no longer served.
-- ------------------------------------------------------------------

create or replace function public.get_restaurant_hub(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_menus jsonb;
begin
  select * into v_restaurant from public.restaurants where id = p_restaurant and status = 'active';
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
      'timezone', v_restaurant.timezone,
      'links', v_restaurant.links,
      'about', v_restaurant.about,
      'hub_template', v_restaurant.hub_template,
      'hub_style', v_restaurant.hub_style,
      'bookings_enabled', v_restaurant.bookings_enabled,
      'loyalty_enabled', public.loyalty_enabled(p_restaurant)
    ),
    'today', public.restaurant_page_today(v_restaurant),
    'menus', v_menus
  );
end $$;

create or replace function public.get_public_menu(p_menu uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_menu public.menus;
  v_restaurant public.restaurants;
begin
  select * into v_menu from public.menus where id = p_menu;
  if found then
    select * into v_restaurant from public.restaurants where id = v_menu.restaurant_id and status = 'active';
  end if;
  if v_restaurant.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'restaurant', jsonb_build_object(
      'name', v_restaurant.name,
      'logo_url', v_restaurant.logo_url,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency
    ),
    'menu', public.menu_payload(v_menu)
  );
end $$;

-- The function from 0035 keeps its body under a private name. This one adds today.
do $$ begin
  if to_regprocedure('public.ordering_context_base(uuid, text)') is null then
    alter function public.get_ordering_context(uuid, text) rename to ordering_context_base;
  end if;
end $$;
create or replace function public.get_ordering_context(p_restaurant_id uuid default null, p_table_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb := public.ordering_context_base(p_restaurant_id, p_table_token); v_restaurant public.restaurants;
begin
  if v->>'status' = 'not_found' then return v; end if;
  select * into v_restaurant from public.restaurants where id = (v->'restaurant'->>'id')::uuid;
  if v_restaurant.status <> 'active' then return jsonb_build_object('status', 'not_found'); end if;
  return v || jsonb_build_object('today', public.restaurant_page_today(v_restaurant));
end;
$$;

revoke all on function
  public.valid_open_hours(jsonb), public.valid_hub_style(jsonb), public.restaurant_service_day(text),
  public.restaurant_open_state(public.restaurants), public.restaurant_page_today(public.restaurants),
  public.set_page_today(uuid, boolean, text, boolean),
  public.save_public_page(uuid, text, boolean, jsonb, text), public.resolve_page_handle(text),
  public.trg_restaurant_page_changed(), public.trg_guest_order_open(),
  public.ordering_context_base(uuid, text), public.get_ordering_context(uuid, text)
from public, anon, authenticated;
-- The check constraints run as whoever saves the row.
grant execute on function public.valid_open_hours(jsonb), public.valid_hub_style(jsonb) to authenticated, service_role;
grant execute on function public.set_page_today(uuid, boolean, text, boolean),
  public.save_public_page(uuid, text, boolean, jsonb, text) to authenticated;
grant execute on function public.get_ordering_context(uuid, text), public.resolve_page_handle(text) to anon, authenticated;
