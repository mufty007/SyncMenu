-- SyncMenu migration 0044
-- Inventory: add, edit, import and bulk-change items, low stock levels, and a
-- record of every stock change. Also two more public page templates.
-- Run after 0043_booking_replies.sql.

-- ------------------------------------------------------------------
-- Page templates
-- ------------------------------------------------------------------

alter table public.restaurants drop constraint if exists restaurants_hub_template_check;
alter table public.restaurants add constraint restaurants_hub_template_check
  check (hub_template in ('classic', 'bold', 'cart', 'cover', 'photo', 'night', 'pop', 'bistro', 'tiles', 'ticket'));

-- ------------------------------------------------------------------
-- Columns and history
-- ------------------------------------------------------------------

alter table public.menu_items
  add column if not exists sku text not null default '' check (char_length(sku) <= 60),
  add column if not exists low_at int not null default 5 check (low_at between 0 and 100000);

create table if not exists public.stock_moves (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  change int not null,
  qty_after int not null,
  reason text not null check (reason in ('sale', 'return', 'received', 'waste', 'count', 'import')),
  created_at timestamptz not null default now()
);
create index if not exists stock_moves_recent on public.stock_moves (restaurant_id, created_at desc, id desc);
create index if not exists stock_moves_item on public.stock_moves (item_id);

alter table public.stock_moves enable row level security;
drop policy if exists stock_moves_read on public.stock_moves;
create policy stock_moves_read on public.stock_moves for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));
revoke all on public.stock_moves from public, anon, authenticated;
grant select on public.stock_moves to authenticated;

-- Writes one line whenever a count changes, whoever changed it.
create or replace function public.log_stock_move()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_restaurant uuid;
  v_change int := new.stock_qty - case when old.stock_tracked then old.stock_qty else 0 end;
  v_reason text := nullif(current_setting('syncmenu.stock_reason', true), '');
begin
  if v_change = 0 and old.stock_tracked then return null; end if;
  select m.restaurant_id into v_restaurant from public.menu_sections s
    join public.menus m on m.id = s.menu_id where s.id = new.section_id;
  if v_restaurant is null then return null; end if;
  -- Orders change stock from inside their own triggers.
  if v_reason is null then
    v_reason := case when pg_trigger_depth() < 2 then 'count' when v_change < 0 then 'sale' else 'return' end;
  end if;
  insert into public.stock_moves (restaurant_id, item_id, item_name, change, qty_after, reason)
  values (v_restaurant, new.id, new.name, v_change, new.stock_qty, v_reason);
  return null;
end;
$$;

drop trigger if exists menu_items_stock_log on public.menu_items;
create trigger menu_items_stock_log
  after update of stock_qty, stock_tracked on public.menu_items
  for each row when (new.stock_tracked) execute function public.log_stock_move();

-- ------------------------------------------------------------------
-- Reading
-- ------------------------------------------------------------------

create or replace function public.item_restaurant(p_item_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select m.restaurant_id from public.menu_items i
  join public.menu_sections s on s.id = i.section_id
  join public.menus m on m.id = s.menu_id
  where i.id = p_item_id
$$;

create or replace function public.list_inventory(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'description', i.description, 'price', i.price, 'image_url', i.image_url,
      'available', i.available, 'stock_tracked', i.stock_tracked, 'stock_qty', i.stock_qty,
      'sku', i.sku, 'low_at', i.low_at,
      'menu', m.name, 'menu_id', m.id, 'section', s.name, 'section_id', s.id
    ) order by m.name, s.sort_order, i.sort_order, i.name, i.id)
    from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    where m.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------
-- Changing one item
-- ------------------------------------------------------------------

-- Changes only the keys it is given. Callers check who is asking.
create or replace function public.apply_inventory_fields(p_item_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item public.menu_items;
  v_tracked boolean;
  v_qty int;
  v_available boolean;
begin
  select * into v_item from public.menu_items where id = p_item_id for update;
  if not found then raise exception 'That item no longer exists'; end if;
  if p ? 'name' and char_length(btrim(coalesce(p->>'name', ''))) not between 1 and 120 then
    raise exception 'Give the item a name of up to 120 letters';
  end if;
  if p ? 'price' and coalesce((p->>'price')::numeric, -1) not between 0 and 1000000 then
    raise exception 'Enter a price of 0 or more';
  end if;
  if char_length(coalesce(p->>'description', '')) > 1000 then raise exception 'The description is too long'; end if;
  if char_length(coalesce(p->>'sku', '')) > 60 then raise exception 'The item code is too long'; end if;
  if p ? 'low_at' and coalesce((p->>'low_at')::int, -1) not between 0 and 100000 then
    raise exception 'Enter a low stock level of 0 or more';
  end if;
  if coalesce(p->>'image_url', '') <> '' and (p->>'image_url' !~* '^https?://[^\s"<>]+$' or char_length(p->>'image_url') > 1000) then
    raise exception 'The photo must be a web link';
  end if;

  v_tracked := case when p ? 'stock_tracked' then coalesce((p->>'stock_tracked')::boolean, false) else v_item.stock_tracked end;
  v_qty := case when p ? 'stock_qty' then (p->>'stock_qty')::int else v_item.stock_qty end;
  if v_qty is null or v_qty not between 0 and 1000000 then raise exception 'Enter a stock count of 0 or more'; end if;

  -- The same rule as set_item_stock: running out takes it off sale, and only
  -- an item that had run out comes back by itself.
  v_available := case
    when not v_tracked then v_item.available
    when v_qty = 0 then false
    when v_item.stock_tracked and v_item.stock_qty = 0 then true
    else v_item.available end;
  if p ? 'available' then
    v_available := (p->>'available')::boolean and not (v_tracked and v_qty = 0);
  end if;

  update public.menu_items set
    name = case when p ? 'name' then btrim(p->>'name') else name end,
    price = case when p ? 'price' then round((p->>'price')::numeric, 2) else price end,
    description = case when p ? 'description' then btrim(coalesce(p->>'description', '')) else description end,
    image_url = case when p ? 'image_url' then nullif(p->>'image_url', '') else image_url end,
    sku = case when p ? 'sku' then btrim(coalesce(p->>'sku', '')) else sku end,
    low_at = case when p ? 'low_at' then (p->>'low_at')::int else low_at end,
    section_id = case when p ? 'section_id' then (p->>'section_id')::uuid else section_id end,
    stock_tracked = v_tracked, stock_qty = v_qty, available = v_available
  where id = p_item_id;
end;
$$;

-- Adds an item (no id) or edits one. The section has to be in the same restaurant.
create or replace function public.save_inventory_item(p_restaurant_id uuid, p_item_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_item_id; v_section uuid;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_item_id is not null and public.item_restaurant(p_item_id) is distinct from p_restaurant_id then
    raise exception 'not authorized';
  end if;
  if p ? 'section_id' or p_item_id is null then
    select s.id into v_section from public.menu_sections s join public.menus m on m.id = s.menu_id
      where s.id = (p->>'section_id')::uuid and m.restaurant_id = p_restaurant_id;
    if v_section is null then raise exception 'Choose a menu section'; end if;
  end if;
  if p_item_id is null then
    if not (p ? 'name' and p ? 'price') then raise exception 'An item needs a name and a price'; end if;
    insert into public.menu_items (section_id, name, price, sort_order)
    values (v_section, 'New item', 0, (select coalesce(max(sort_order), -1) + 1 from public.menu_items where section_id = v_section))
    returning id into v_id;
  end if;
  perform set_config('syncmenu.stock_reason', 'count', true);
  perform public.apply_inventory_fields(v_id, p);
  return v_id;
end;
$$;

-- Adds a delivery, or takes off what was thrown away, from whatever is left now.
create or replace function public.adjust_item_stock(p_item_id uuid, p_change int, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items; v_restaurant uuid := public.item_restaurant(p_item_id);
begin
  if v_restaurant is null or not public.user_is_accepted_member(v_restaurant) then raise exception 'not authorized'; end if;
  if p_reason not in ('received', 'waste') or p_change is null or abs(p_change) not between 1 and 100000
    or (p_reason = 'received') <> (p_change > 0) then
    raise exception 'Enter how many';
  end if;
  select * into v_item from public.menu_items where id = p_item_id for update;
  if p_change < 0 and (not v_item.stock_tracked or v_item.stock_qty + p_change < 0) then
    raise exception 'There are only % left', case when v_item.stock_tracked then v_item.stock_qty else 0 end;
  end if;
  perform set_config('syncmenu.stock_reason', p_reason, true);
  update public.menu_items
    set available = case
          when not stock_tracked then available
          when stock_qty + p_change = 0 then false
          else available or stock_qty = 0 end,
        stock_qty = case when stock_tracked then stock_qty + p_change else p_change end,
        stock_tracked = true
    where id = p_item_id returning * into v_item;
  return jsonb_build_object('id', v_item.id, 'stock_tracked', v_item.stock_tracked,
    'stock_qty', v_item.stock_qty, 'available', v_item.available);
end;
$$;

-- Kept for pages and apps that are already open.
create or replace function public.receive_item_stock(p_item_id uuid, p_qty int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_qty is null or p_qty < 1 or p_qty > 100000 then raise exception 'Enter how many came in'; end if;
  return public.adjust_item_stock(p_item_id, p_qty, 'received');
end;
$$;

-- ------------------------------------------------------------------
-- Changing many
-- ------------------------------------------------------------------

-- Returns how many items it changed. Counted items with none left stay sold out.
create or replace function public.bulk_inventory(p_restaurant_id uuid, p_ids uuid[], p_action text)
returns int language plpgsql security definer set search_path = public as $$
declare v_ids uuid[]; v_count int;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 2000 then raise exception 'Choose some items first'; end if;
  select array_agg(i.id) into v_ids from public.menu_items i
    join public.menu_sections s on s.id = i.section_id join public.menus m on m.id = s.menu_id
    where m.restaurant_id = p_restaurant_id and i.id = any(p_ids);
  if p_action = 'on_sale' then
    update public.menu_items set available = true where id = any(v_ids) and not available and not (stock_tracked and stock_qty = 0);
  elsif p_action = 'sold_out' then
    update public.menu_items set available = false where id = any(v_ids) and available;
  elsif p_action = 'stop_counting' then
    update public.menu_items set stock_tracked = false where id = any(v_ids) and stock_tracked;
  elsif p_action = 'delete' then
    delete from public.menu_items where id = any(v_ids);
  else
    raise exception 'Unknown action';
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Rows from a spreadsheet, every value as text. A blank cell leaves that value
-- alone. An item is found by its id, then its code, then its name.
-- With p_dry nothing is kept, and the answer says what would happen.
create or replace function public.import_inventory(p_restaurant_id uuid, p_menu_id uuid, p_rows jsonb, p_dry boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; c jsonb; f jsonb;
  v_name text; v_menu_name text; v_section_name text; v_sku text;
  v_item uuid; v_hits int; v_menu uuid; v_section uuid; v_by_name boolean; v_new boolean;
  v_results jsonb := '[]'::jsonb; v_added int := 0; v_updated int := 0; v_failed int := 0;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then
    raise exception 'A file can have 1 to 2000 items';
  end if;
  perform set_config('syncmenu.stock_reason', 'import', true);

  begin
    for r in select value, ordinality from jsonb_array_elements(p_rows) with ordinality loop
      begin
        c := r.value;
        v_name := btrim(coalesce(c->>'name', ''));
        v_menu_name := lower(btrim(coalesce(c->>'menu', '')));
        v_section_name := btrim(coalesce(c->>'section', ''));
        v_sku := btrim(coalesce(c->>'sku', ''));
        v_item := null; v_menu := null; v_section := null; v_by_name := false;

        if c->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          and public.item_restaurant((c->>'id')::uuid) = p_restaurant_id then
          v_item := (c->>'id')::uuid;
        end if;
        if v_item is null and v_sku <> '' then
          select count(*), (array_agg(i.id))[1] into v_hits, v_item from public.menu_items i
            join public.menu_sections s on s.id = i.section_id join public.menus m on m.id = s.menu_id
            where m.restaurant_id = p_restaurant_id and lower(i.sku) = lower(v_sku)
              and (v_menu_name = '' or lower(m.name) = v_menu_name);
          if v_hits > 1 then raise exception 'More than one item has the code %', v_sku; end if;
        end if;
        if v_item is null and v_name <> '' then
          select count(*), (array_agg(i.id))[1] into v_hits, v_item from public.menu_items i
            join public.menu_sections s on s.id = i.section_id join public.menus m on m.id = s.menu_id
            where m.restaurant_id = p_restaurant_id and lower(btrim(i.name)) = lower(v_name)
              and (v_sku = '' or i.sku = '')
              and (v_menu_name = '' or lower(m.name) = v_menu_name)
              and (v_section_name = '' or lower(s.name) = lower(v_section_name));
          if v_hits > 1 then raise exception 'More than one item has this name. Fill in its menu and section'; end if;
          v_by_name := v_item is not null;
        end if;
        v_new := v_item is null;
        if v_new and v_name = '' then raise exception 'The name is missing'; end if;
        if v_new and btrim(coalesce(c->>'price', '')) = '' then raise exception 'New items need a price'; end if;

        if btrim(coalesce(c->>'price', '')) !~ '^(\d{1,7}(\.\d+)?)?$' then raise exception 'The price "%" is not a number', left(c->>'price', 20); end if;
        if btrim(coalesce(c->>'stock', '')) !~ '^(\d{1,6})?$' then raise exception 'The stock "%" is not a whole number', left(c->>'stock', 20); end if;
        if btrim(coalesce(c->>'low_at', '')) !~ '^(\d{1,5})?$' then raise exception 'The low stock level "%" is not a whole number', left(c->>'low_at', 20); end if;
        if lower(btrim(coalesce(c->>'on_sale', ''))) not in ('', 'yes', 'no') then raise exception 'On sale has to be yes or no'; end if;

        -- Where it goes. Unknown sections are made; unknown menus are not.
        if v_new or (not v_by_name and (v_section_name <> '' or v_menu_name <> '')) then
          if v_menu_name <> '' then
            select id into v_menu from public.menus where restaurant_id = p_restaurant_id and lower(name) = v_menu_name order by created_at limit 1;
            if v_menu is null then raise exception 'There is no menu called %', c->>'menu'; end if;
          elsif v_new then
            select id into v_menu from public.menus where restaurant_id = p_restaurant_id and id = p_menu_id;
            if v_menu is null then raise exception 'Choose a menu for new items'; end if;
          else
            select s.menu_id into v_menu from public.menu_items i join public.menu_sections s on s.id = i.section_id where i.id = v_item;
          end if;
          select id into v_section from public.menu_sections
            where menu_id = v_menu and (v_section_name = '' or lower(name) = lower(v_section_name)) order by sort_order, id limit 1;
          if v_section is null then
            insert into public.menu_sections (menu_id, name, sort_order)
            values (v_menu, left(coalesce(nullif(v_section_name, ''), 'Items'), 120),
              (select coalesce(max(sort_order), -1) + 1 from public.menu_sections where menu_id = v_menu))
            returning id into v_section;
          end if;
        end if;

        f := '{}'::jsonb;
        if v_name <> '' then f := f || jsonb_build_object('name', v_name); end if;
        if btrim(coalesce(c->>'price', '')) <> '' then f := f || jsonb_build_object('price', btrim(c->>'price')); end if;
        if btrim(coalesce(c->>'description', '')) <> '' then f := f || jsonb_build_object('description', c->>'description'); end if;
        if btrim(coalesce(c->>'photo', '')) <> '' then f := f || jsonb_build_object('image_url', btrim(c->>'photo')); end if;
        if v_sku <> '' then f := f || jsonb_build_object('sku', v_sku); end if;
        if btrim(coalesce(c->>'low_at', '')) <> '' then f := f || jsonb_build_object('low_at', btrim(c->>'low_at')); end if;
        if btrim(coalesce(c->>'stock', '')) <> '' then
          f := f || jsonb_build_object('stock_tracked', true, 'stock_qty', btrim(c->>'stock'));
        end if;
        if lower(btrim(coalesce(c->>'on_sale', ''))) in ('yes', 'no') then
          f := f || jsonb_build_object('available', lower(btrim(c->>'on_sale')) = 'yes');
        end if;
        if v_section is not null and not v_new then f := f || jsonb_build_object('section_id', v_section); end if;

        if v_new then
          insert into public.menu_items (section_id, name, price, sort_order)
          values (v_section, 'New item', 0, (select coalesce(max(sort_order), -1) + 1 from public.menu_items where section_id = v_section))
          returning id into v_item;
        end if;
        perform public.apply_inventory_fields(v_item, f);

        if v_new then v_added := v_added + 1; else v_updated := v_updated + 1; end if;
        v_results := v_results || jsonb_build_object('row', r.ordinality, 'name', v_name, 'action', case when v_new then 'add' else 'update' end);
      exception when raise_exception or data_exception or integrity_constraint_violation then
        v_failed := v_failed + 1;
        v_results := v_results || jsonb_build_object('row', r.ordinality, 'name', v_name, 'action', 'skip', 'message', sqlerrm);
      end;
    end loop;
    -- Undoes everything above. What was counted stays in the variables.
    if p_dry then raise exception using errcode = 'SMDRY'; end if;
  exception when sqlstate 'SMDRY' then null;
  end;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'failed', v_failed, 'rows', v_results);
end;
$$;

-- ------------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------------

revoke all on function
  public.log_stock_move(), public.item_restaurant(uuid), public.apply_inventory_fields(uuid, jsonb),
  public.list_inventory(uuid), public.save_inventory_item(uuid, uuid, jsonb),
  public.adjust_item_stock(uuid, int, text), public.receive_item_stock(uuid, int),
  public.bulk_inventory(uuid, uuid[], text), public.import_inventory(uuid, uuid, jsonb, boolean)
from public, anon, authenticated;
grant execute on function
  public.list_inventory(uuid), public.save_inventory_item(uuid, uuid, jsonb),
  public.adjust_item_stock(uuid, int, text), public.receive_item_stock(uuid, int),
  public.bulk_inventory(uuid, uuid[], text), public.import_inventory(uuid, uuid, jsonb, boolean)
to authenticated;
