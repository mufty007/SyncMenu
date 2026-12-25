-- SyncMenu migration 0022 — item options (sizes, add-ons).
-- Groups belong to a restaurant and are reused across menu items. The server
-- checks and prices every choice; clients only send choice ids.

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  min_choices int not null default 0 check (min_choices between 0 and 50),
  -- null means no upper limit
  max_choices int check (max_choices between 1 and 50),
  created_at timestamptz not null default now(),
  check (max_choices is null or max_choices >= min_choices)
);
create index option_groups_restaurant_idx on public.option_groups (restaurant_id);

create table public.option_choices (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.option_groups(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  price_delta numeric(10, 2) not null default 0 check (price_delta between 0 and 10000),
  available boolean not null default true,
  sort_order int not null default 0
);
create index option_choices_group_idx on public.option_choices (group_id);

create table public.menu_item_option_groups (
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  group_id uuid not null references public.option_groups(id) on delete cascade,
  sort_order int not null default 0,
  primary key (menu_item_id, group_id)
);
create index menu_item_option_groups_group_idx on public.menu_item_option_groups (group_id);

-- Snapshot of what was chosen: [{group_id, choice_id, group, name, price}].
-- unit_price already includes these prices.
alter table public.order_items
  add column options jsonb not null default '[]'::jsonb;

-- ------------------------------------------------------------------
-- Access
-- ------------------------------------------------------------------

alter table public.option_groups enable row level security;
alter table public.option_choices enable row level security;
alter table public.menu_item_option_groups enable row level security;

revoke all on public.option_groups, public.option_choices, public.menu_item_option_groups
  from public, anon, authenticated;
grant select, insert, update, delete on
  public.option_groups, public.option_choices, public.menu_item_option_groups
  to authenticated;

create policy option_groups_member on public.option_groups
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy option_choices_member on public.option_choices
  for all to authenticated
  using (exists (
    select 1 from public.option_groups g
    where g.id = group_id and public.user_is_accepted_member(g.restaurant_id)
  ))
  with check (exists (
    select 1 from public.option_groups g
    where g.id = group_id and public.user_is_accepted_member(g.restaurant_id)
  ));

create policy menu_item_option_groups_member on public.menu_item_option_groups
  for all to authenticated
  using (exists (
    select 1 from public.option_groups g
    where g.id = group_id and public.user_is_accepted_member(g.restaurant_id)
  ))
  with check (exists (
    select 1 from public.option_groups g
    where g.id = group_id and public.user_is_accepted_member(g.restaurant_id)
  ));

-- Studio members can belong to several restaurants, so membership alone does
-- not stop a group from one being attached to an item from another.
create or replace function public.check_item_option_group_restaurant()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    join public.option_groups g on g.restaurant_id = m.restaurant_id
    where i.id = new.menu_item_id and g.id = new.group_id
  ) then
    raise exception 'option group belongs to another restaurant';
  end if;
  return new;
end;
$$;
revoke all on function public.check_item_option_group_restaurant() from public, anon, authenticated;
create trigger menu_item_option_groups_same_restaurant
  before insert or update on public.menu_item_option_groups
  for each row execute function public.check_item_option_group_restaurant();

-- ------------------------------------------------------------------
-- Editing. Both run as the caller, so the policies above apply.
-- ------------------------------------------------------------------

create or replace function public.save_option_group(
  p_restaurant_id uuid,
  p_group_id uuid,
  p_name text,
  p_min_choices int,
  p_max_choices int,
  p_choices jsonb
)
returns uuid
language plpgsql security invoker set search_path = public
as $$
declare
  v_id uuid;
  v_count int;
begin
  if jsonb_typeof(p_choices) is distinct from 'array' then raise exception 'choices required'; end if;
  v_count := jsonb_array_length(p_choices);
  if v_count not between 1 and 50 then raise exception 'Add between 1 and 50 choices'; end if;
  if p_min_choices > v_count then raise exception 'There are fewer choices than the number required'; end if;

  if p_group_id is null then
    insert into public.option_groups (restaurant_id, name, min_choices, max_choices)
    values (p_restaurant_id, trim(p_name), p_min_choices, p_max_choices)
    returning id into v_id;
  else
    update public.option_groups
    set name = trim(p_name), min_choices = p_min_choices, max_choices = p_max_choices
    where id = p_group_id and restaurant_id = p_restaurant_id
    returning id into v_id;
    if v_id is null then raise exception 'option group not found'; end if;
  end if;

  delete from public.option_choices
  where group_id = v_id
    and id not in (select (c->>'id')::uuid from jsonb_array_elements(p_choices) c where c->>'id' is not null);

  -- Choices keep their ids, so carts already open on a phone stay valid.
  insert into public.option_choices (id, group_id, name, price_delta, available, sort_order)
  select coalesce((c->>'id')::uuid, gen_random_uuid()), v_id, trim(c->>'name'),
         coalesce((c->>'price_delta')::numeric, 0), coalesce((c->>'available')::boolean, true), n
  from jsonb_array_elements(p_choices) with ordinality as t(c, n)
  on conflict (id) do update
  set name = excluded.name, price_delta = excluded.price_delta,
      available = excluded.available, sort_order = excluded.sort_order
  where option_choices.group_id = excluded.group_id;
  -- A repeated id, or one from another group, is skipped above.
  if (select count(*) from public.option_choices where group_id = v_id) <> v_count then
    raise exception 'A choice belongs to a different group';
  end if;

  return v_id;
end;
$$;
revoke all on function public.save_option_group(uuid, uuid, text, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.save_option_group(uuid, uuid, text, int, int, jsonb) to authenticated;

create or replace function public.set_item_option_groups(p_menu_item_id uuid, p_group_ids uuid[])
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  delete from public.menu_item_option_groups
  where menu_item_id = p_menu_item_id and not (group_id = any (coalesce(p_group_ids, '{}')));

  insert into public.menu_item_option_groups (menu_item_id, group_id, sort_order)
  select p_menu_item_id, g, n
  from unnest(coalesce(p_group_ids, '{}')) with ordinality as t(g, n)
  on conflict (menu_item_id, group_id) do update set sort_order = excluded.sort_order;
end;
$$;
revoke all on function public.set_item_option_groups(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.set_item_option_groups(uuid, uuid[]) to authenticated;

-- ------------------------------------------------------------------
-- Pricing: the one place that decides what an ordered item costs.
-- ------------------------------------------------------------------

create or replace function public.price_order_item(
  p_restaurant_id uuid,
  p_menu_item_id uuid,
  p_choice_ids uuid[],
  out o_name text,
  out o_unit_price numeric,
  out o_options jsonb
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_ids uuid[] := coalesce(p_choice_ids, '{}');
  v_found int;
  v_extra numeric;
  v_group record;
begin
  select i.name, i.price into o_name, o_unit_price
  from public.menu_items i
  join public.menu_sections s on s.id = i.section_id
  join public.menus m on m.id = s.menu_id
  where i.id = p_menu_item_id and m.restaurant_id = p_restaurant_id and i.available;
  if not found then raise exception 'An item in this order is no longer available'; end if;

  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'The same option was chosen twice for %', o_name;
  end if;

  select count(*), coalesce(sum(c.price_delta), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'group_id', g.id, 'choice_id', c.id, 'group', g.name,
           'name', c.name, 'price', c.price_delta
         ) order by l.sort_order, g.name, c.sort_order, c.name), '[]'::jsonb)
  into v_found, v_extra, o_options
  from public.menu_item_option_groups l
  join public.option_groups g on g.id = l.group_id and g.restaurant_id = p_restaurant_id
  join public.option_choices c on c.group_id = g.id
  where l.menu_item_id = p_menu_item_id and c.available and c.id = any (v_ids);
  if v_found <> cardinality(v_ids) then
    raise exception 'An option for % is no longer available. Remove it and add it again', o_name;
  end if;

  for v_group in
    select g.name, g.min_choices, g.max_choices,
           (select count(*) from public.option_choices c
            where c.group_id = g.id and c.id = any (v_ids)) as chosen
    from public.menu_item_option_groups l
    join public.option_groups g on g.id = l.group_id and g.restaurant_id = p_restaurant_id
    where l.menu_item_id = p_menu_item_id
  loop
    if v_group.chosen < v_group.min_choices then
      raise exception 'Choose at least % for % (%)', v_group.min_choices, o_name, v_group.name;
    end if;
    if v_group.chosen > v_group.max_choices then
      raise exception 'Choose at most % for % (%)', v_group.max_choices, o_name, v_group.name;
    end if;
  end loop;

  o_unit_price := o_unit_price + v_extra;
end;
$$;
revoke all on function public.price_order_item(uuid, uuid, uuid[]) from public, anon, authenticated;

-- The new parameter would make calls to the old signature ambiguous.
drop function if exists public.add_order_item(uuid, uuid, int, text);
create or replace function public.add_order_item(
  p_order_id uuid,
  p_menu_item_id uuid,
  p_qty int default 1,
  p_instructions text default '',
  p_option_ids uuid[] default '{}'
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders;
  v_line public.order_items;
  v_price record;
  v_qty int := greatest(coalesce(p_qty, 1), 1);
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;
  if v_order.status in ('completed', 'canceled') then
    raise exception 'order is closed';
  end if;

  select * into v_price
  from public.price_order_item(v_order.restaurant_id, p_menu_item_id, p_option_ids);

  insert into public.order_items (
    order_id, menu_item_id, name, unit_price, qty, instructions, options, line_total, kitchen_status
  ) values (
    p_order_id, p_menu_item_id, v_price.o_name, v_price.o_unit_price, v_qty,
    coalesce(p_instructions, ''), v_price.o_options,
    round(v_price.o_unit_price * v_qty, 2), 'queued'
  )
  returning * into v_line;

  perform public.recalc_order_totals(p_order_id);
  return to_jsonb(v_line);
end;
$$;
revoke all on function public.add_order_item(uuid, uuid, int, text, uuid[]) from public, anon, authenticated;
grant execute on function public.add_order_item(uuid, uuid, int, text, uuid[]) to authenticated;

-- ------------------------------------------------------------------
-- Ordering menu. Separate from menu_payload so TV screens are unchanged.
-- An item shows as unavailable when a required group has too few choices left.
-- ------------------------------------------------------------------

create or replace function public.order_menu_payload(m public.menus)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', m.id,
    'name', m.name,
    'template_config', m.template_config,
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'menu_id', s.menu_id, 'name', s.name, 'sort_order', s.sort_order,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'section_id', i.section_id, 'name', i.name,
            'description', i.description, 'price', i.price,
            'image_url', i.image_url,
            'available', i.available and not exists (
              select 1 from public.menu_item_option_groups l
              join public.option_groups g on g.id = l.group_id and g.restaurant_id = m.restaurant_id
              where l.menu_item_id = i.id and g.min_choices > (
                select count(*) from public.option_choices c where c.group_id = g.id and c.available
              )
            ),
            'featured', i.featured, 'tags', i.tags, 'calories', i.calories,
            'sort_order', i.sort_order,
            'option_groups', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', g.id, 'name', g.name,
                'min_choices', g.min_choices, 'max_choices', g.max_choices,
                'choices', (
                  select jsonb_agg(jsonb_build_object(
                    'id', c.id, 'name', c.name, 'price_delta', c.price_delta, 'available', true
                  ) order by c.sort_order, c.name)
                  from public.option_choices c where c.group_id = g.id and c.available
                )
              ) order by l.sort_order, g.name)
              from public.menu_item_option_groups l
              join public.option_groups g on g.id = l.group_id and g.restaurant_id = m.restaurant_id
              where l.menu_item_id = i.id and exists (
                select 1 from public.option_choices c where c.group_id = g.id and c.available
              )
            ), '[]'::jsonb)
          ) order by i.sort_order, i.name)
          from public.menu_items i where i.section_id = s.id
        ), '[]'::jsonb)
      ) order by s.sort_order, s.name)
      from public.menu_sections s where s.menu_id = m.id
    ), '[]'::jsonb)
  )
$$;
revoke all on function public.order_menu_payload(public.menus) from public, anon, authenticated;

-- As in 0018, but returns order_menu_payload.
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

-- As in 0018, plus options and limits on order size.
create or replace function public.submit_guest_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_table_id uuid default null,
  p_table_token text default null,
  p_guest_label text default null,
  p_notes text default '',
  p_tip numeric default 0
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
begin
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

  v_num := public.next_order_number(p_restaurant_id);

  insert into public.orders (
    restaurant_id, order_number, source, table_id, guest_label, notes, tip, status, submitted_at
  ) values (
    p_restaurant_id,
    v_num,
    'qr',
    p_table_id,
    nullif(trim(coalesce(p_guest_label, '')), ''),
    coalesce(p_notes, ''),
    greatest(coalesce(p_tip, 0), 0),
    case when coalesce(v_settings.auto_send_to_kitchen, true) then 'in_kitchen' else 'submitted' end,
    now()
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
      v_price.o_options, round(v_price.o_unit_price * v_qty, 2), 'firing'
    );
  end loop;

  perform public.recalc_order_totals(v_order.id);

  if p_table_id is not null then
    update public.floor_tables set status = 'occupied' where id = p_table_id;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, p_restaurant_id, 'created', jsonb_build_object('source', 'qr'));

  perform public.enqueue_order_prints(v_order.id, 'kitchen');

  select * into v_order from public.orders where id = v_order.id;

  return jsonb_build_object(
    'status', 'ok',
    'order', to_jsonb(v_order)
  );
end;
$$;

-- As in 0018, plus options on each printed line.
create or replace function public.enqueue_order_prints(
  p_order_id uuid,
  p_job_type text
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_items jsonb;
  v_table_label text;
  v_restaurant public.restaurants;
  v_printer record;
  v_count int := 0;
  v_payload jsonb;
begin
  if p_job_type not in ('kitchen', 'receipt') then
    raise exception 'invalid job type';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then return 0; end if;
  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;

  select label into v_table_label from public.floor_tables where id = v_order.table_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'name', oi.name,
      'qty', oi.qty,
      'instructions', oi.instructions,
      'options', oi.options,
      'unit_price', oi.unit_price,
      'line_total', oi.line_total
    ) order by oi.created_at
  ), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = p_order_id and oi.kitchen_status <> 'voided';

  v_payload := jsonb_build_object(
    'job_type', p_job_type,
    'restaurant_name', v_restaurant.name,
    'order_number', v_order.order_number,
    'order_id', v_order.id,
    'table_label', v_table_label,
    'guest_label', v_order.guest_label,
    'notes', v_order.notes,
    'items', v_items,
    'subtotal', v_order.subtotal,
    'tax', v_order.tax,
    'tip', v_order.tip,
    'total', v_order.total,
    'currency', v_restaurant.currency,
    'source', v_order.source,
    'created_at', v_order.created_at
  );

  for v_printer in
    select * from public.printers
    where restaurant_id = v_order.restaurant_id
      and enabled = true
      and role = p_job_type
  loop
    insert into public.print_jobs (
      restaurant_id, printer_id, order_id, job_type, payload, status
    ) values (
      v_order.restaurant_id, v_printer.id, p_order_id, p_job_type, v_payload, 'queued'
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;
