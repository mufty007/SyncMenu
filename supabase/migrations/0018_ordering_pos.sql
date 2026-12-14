-- SyncMenu migration 0018 — Ordering + POS (orders, floor, printers, entitlements).
-- Run after 0017_admin_studios.sql.

-- ------------------------------------------------------------------
-- Platform feature flag + allow ordering addon id
-- ------------------------------------------------------------------

update public.platform_settings
set config = jsonb_set(
  coalesce(config, '{}'::jsonb),
  '{ordering}',
  coalesce(config->'ordering', '{}'::jsonb) || jsonb_build_object(
    'enabled', true,
    'pricing', jsonb_build_object('monthly', 0, 'annualMonthly', 0)
  ),
  true
)
where id = 1;

alter table public.subscription_addons
  drop constraint if exists subscription_addons_addon_id_check;

alter table public.subscription_addons
  add constraint subscription_addons_addon_id_check
  check (addon_id in ('clover', 'ordering'));

-- ------------------------------------------------------------------
-- Ordering settings
-- ------------------------------------------------------------------

create table public.restaurant_ordering_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  enabled boolean not null default false,
  mode text not null default 'hub_only'
    check (mode in ('hub_only', 'tables')),
  tax_rate_bps int not null default 0 check (tax_rate_bps between 0 and 5000),
  tip_prompts jsonb not null default '[15,18,20]'::jsonb,
  auto_send_to_kitchen boolean not null default true,
  accept_qr_orders boolean not null default true,
  accept_pos_orders boolean not null default true,
  require_guest_name boolean not null default false,
  currency_override text,
  updated_at timestamptz not null default now()
);

alter table public.restaurant_ordering_settings enable row level security;

create policy ordering_settings_member_all on public.restaurant_ordering_settings
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

grant select, insert, update, delete on public.restaurant_ordering_settings to authenticated;

create or replace function public.ensure_ordering_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.restaurant_ordering_settings (restaurant_id)
  values (new.id)
  on conflict (restaurant_id) do nothing;
  return new;
end;
$$;

drop trigger if exists restaurants_ordering_settings on public.restaurants;
create trigger restaurants_ordering_settings
  after insert on public.restaurants
  for each row execute function public.ensure_ordering_settings();

insert into public.restaurant_ordering_settings (restaurant_id)
select id from public.restaurants
on conflict (restaurant_id) do nothing;

-- ------------------------------------------------------------------
-- Floor plans + tables
-- ------------------------------------------------------------------

create table public.floor_plans (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null default 'Main floor',
  canvas jsonb not null default '{"width":1200,"height":800}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index floor_plans_restaurant_idx on public.floor_plans (restaurant_id);

create table public.floor_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  floor_plan_id uuid not null references public.floor_plans(id) on delete cascade,
  label text not null,
  qr_token text not null unique default encode(gen_random_bytes(12), 'hex'),
  seat_count int not null default 4 check (seat_count between 1 and 50),
  status text not null default 'open'
    check (status in ('open', 'occupied', 'dirty')),
  shape text not null default 'rect'
    check (shape in ('rect', 'circle')),
  x numeric(10, 2) not null default 40,
  y numeric(10, 2) not null default 40,
  w numeric(10, 2) not null default 100,
  h numeric(10, 2) not null default 80,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index floor_tables_restaurant_idx on public.floor_tables (restaurant_id);
create index floor_tables_plan_idx on public.floor_tables (floor_plan_id);
create index floor_tables_token_idx on public.floor_tables (qr_token);

alter table public.floor_plans enable row level security;
alter table public.floor_tables enable row level security;

create policy floor_plans_member_all on public.floor_plans
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy floor_tables_member_all on public.floor_tables
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

grant select, insert, update, delete on public.floor_plans to authenticated;
grant select, insert, update, delete on public.floor_tables to authenticated;

-- ------------------------------------------------------------------
-- Orders
-- ------------------------------------------------------------------

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_number int not null,
  source text not null check (source in ('qr', 'pos')),
  table_id uuid references public.floor_tables(id) on delete set null,
  guest_label text,
  status text not null default 'open'
    check (status in ('open', 'submitted', 'in_kitchen', 'ready', 'completed', 'canceled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'pending', 'paid', 'refunded', 'failed')),
  subtotal numeric(12, 2) not null default 0,
  tax numeric(12, 2) not null default 0,
  tip numeric(12, 2) not null default 0,
  total numeric(12, 2) not null default 0,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index orders_restaurant_number_uidx
  on public.orders (restaurant_id, order_number);
create index orders_restaurant_status_idx
  on public.orders (restaurant_id, status, created_at desc);
create index orders_table_idx on public.orders (table_id)
  where table_id is not null;

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  name text not null,
  unit_price numeric(10, 2) not null,
  qty int not null default 1 check (qty > 0),
  instructions text not null default '',
  kitchen_status text not null default 'queued'
    check (kitchen_status in ('queued', 'firing', 'ready', 'served', 'voided')),
  line_total numeric(12, 2) not null default 0,
  created_at timestamptz not null default now()
);

create index order_items_order_idx on public.order_items (order_id);

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  method text not null check (method in ('cash', 'external', 'clover')),
  amount numeric(12, 2) not null check (amount >= 0),
  status text not null default 'succeeded'
    check (status in ('pending', 'succeeded', 'failed', 'refunded')),
  clover_payment_id text,
  clover_order_id text,
  clover_charge_payload jsonb,
  recorded_by uuid references auth.users(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index order_payments_order_idx on public.order_payments (order_id);
create index order_payments_restaurant_idx on public.order_payments (restaurant_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index order_events_order_idx on public.order_events (order_id);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_payments enable row level security;
alter table public.order_events enable row level security;

create policy orders_member_all on public.orders
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy order_items_member_all on public.order_items
  for all to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and public.user_is_accepted_member(o.restaurant_id)
    )
  )
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_id and public.user_is_accepted_member(o.restaurant_id)
    )
  );

create policy order_payments_member_all on public.order_payments
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy order_events_member_select on public.order_events
  for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));

grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert, update, delete on public.order_payments to authenticated;
grant select on public.order_events to authenticated;

-- ------------------------------------------------------------------
-- Printers + print jobs
-- ------------------------------------------------------------------

create table public.printers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  type text not null check (type in ('bridge', 'network_escpos')),
  role text not null check (role in ('receipt', 'kitchen')),
  connection jsonb not null default '{}'::jsonb,
  -- bridge: { "device_name": "Counter USB" }
  -- network_escpos: { "host": "192.168.1.50", "port": 9100 }
  enabled boolean not null default true,
  paper_width int not null default 48,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index printers_restaurant_idx on public.printers (restaurant_id);

create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  printer_id uuid references public.printers(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  job_type text not null check (job_type in ('kitchen', 'receipt', 'test')),
  payload jsonb not null,
  status text not null default 'queued'
    check (status in ('queued', 'claimed', 'printing', 'done', 'failed', 'canceled')),
  attempts int not null default 0,
  last_error text,
  claimed_by text,
  claimed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index print_jobs_queue_idx
  on public.print_jobs (restaurant_id, status, created_at)
  where status in ('queued', 'claimed');

create table public.print_bridge_devices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null default 'Print bridge',
  device_token uuid not null unique default gen_random_uuid(),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create index print_bridge_restaurant_idx on public.print_bridge_devices (restaurant_id);

alter table public.printers enable row level security;
alter table public.print_jobs enable row level security;
alter table public.print_bridge_devices enable row level security;

create policy printers_member_all on public.printers
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy print_jobs_member_all on public.print_jobs
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

create policy print_bridge_member_all on public.print_bridge_devices
  for all to authenticated
  using (public.user_is_accepted_member(restaurant_id))
  with check (public.user_is_accepted_member(restaurant_id));

grant select, insert, update, delete on public.printers to authenticated;
grant select, insert, update, delete on public.print_jobs to authenticated;
grant select, insert, update, delete on public.print_bridge_devices to authenticated;

-- ------------------------------------------------------------------
-- Order number sequence per restaurant
-- ------------------------------------------------------------------

create table public.restaurant_order_counters (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  next_number int not null default 1
);

insert into public.restaurant_order_counters (restaurant_id)
select id from public.restaurants
on conflict do nothing;

create or replace function public.next_order_number(p_restaurant_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num int;
begin
  insert into public.restaurant_order_counters (restaurant_id, next_number)
  values (p_restaurant_id, 2)
  on conflict (restaurant_id) do update
    set next_number = public.restaurant_order_counters.next_number + 1
  returning next_number - 1 into v_num;
  return v_num;
end;
$$;

revoke all on function public.next_order_number(uuid) from public, anon, authenticated;
grant execute on function public.next_order_number(uuid) to service_role;

-- ------------------------------------------------------------------
-- Entitlement: ordering
-- ------------------------------------------------------------------

create or replace function public.restaurant_addon_enabled(
  p_restaurant_id uuid,
  p_addon_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when p_addon_id = 'clover' then
        coalesce(
          (public.platform_settings_config()->'clover'->>'enabled')::boolean,
          false
        )
        and public.restaurant_has_paid_addon(p_restaurant_id, p_addon_id)
      when p_addon_id = 'ordering' then
        coalesce(
          (public.platform_settings_config()->'ordering'->>'enabled')::boolean,
          true
        )
        and (
          public.restaurant_has_paid_addon(p_restaurant_id, 'ordering')
          or exists (
            select 1 from public.subscriptions s
            where s.restaurant_id = p_restaurant_id
              and s.status in ('active', 'trialing')
          )
          or exists (
            select 1 from public.restaurants r
            where r.id = p_restaurant_id
              and r.trial_ends_at > now()
          )
        )
      else false
    end;
$$;

revoke all on function public.restaurant_addon_enabled(uuid, text)
  from public, anon, authenticated;
grant execute on function public.restaurant_addon_enabled(uuid, text) to service_role;

create or replace function public.restaurant_ordering_entitled(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.restaurant_addon_enabled(p_restaurant_id, 'ordering');
$$;

revoke all on function public.restaurant_ordering_entitled(uuid)
  from public, anon;
grant execute on function public.restaurant_ordering_entitled(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------------
-- Realtime broadcast helper for orders
-- ------------------------------------------------------------------

create or replace function public.broadcast_order_event(
  p_restaurant_id uuid,
  p_event text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform realtime.send(
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('at', now()),
    p_event,
    'orders:' || p_restaurant_id::text,
    false
  );
exception when others then
  null;
end;
$$;

create or replace function public.orders_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rid uuid;
  oid uuid;
begin
  rid := coalesce(new.restaurant_id, old.restaurant_id);
  oid := coalesce(new.id, old.id);
  perform public.broadcast_order_event(
    rid,
    'orders_updated',
    jsonb_build_object('order_id', oid, 'status', coalesce(new.status, old.status))
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists orders_broadcast on public.orders;
create trigger orders_broadcast
  after insert or update or delete on public.orders
  for each row execute function public.orders_after_change();

create or replace function public.order_items_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rid uuid;
  oid uuid;
begin
  oid := coalesce(new.order_id, old.order_id);
  select restaurant_id into rid from public.orders where id = oid;
  if rid is not null then
    perform public.broadcast_order_event(
      rid,
      'orders_updated',
      jsonb_build_object('order_id', oid)
    );
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists order_items_broadcast on public.order_items;
create trigger order_items_broadcast
  after insert or update or delete on public.order_items
  for each row execute function public.order_items_after_change();

create or replace function public.print_jobs_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'job_id', coalesce(new.id, old.id),
      'status', coalesce(new.status, old.status),
      'at', now()
    ),
    'print_jobs_updated',
    'prints:' || coalesce(new.restaurant_id, old.restaurant_id)::text,
    false
  );
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end;
$$;

drop trigger if exists print_jobs_broadcast on public.print_jobs;
create trigger print_jobs_broadcast
  after insert or update on public.print_jobs
  for each row execute function public.print_jobs_after_change();

-- ------------------------------------------------------------------
-- Totals helper
-- ------------------------------------------------------------------

create or replace function public.recalc_order_totals(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subtotal numeric(12, 2);
  v_tax_bps int;
  v_tax numeric(12, 2);
  v_tip numeric(12, 2);
  v_restaurant uuid;
begin
  select restaurant_id, tip into v_restaurant, v_tip
  from public.orders where id = p_order_id;
  if v_restaurant is null then return; end if;

  select coalesce(sum(line_total), 0) into v_subtotal
  from public.order_items
  where order_id = p_order_id and kitchen_status <> 'voided';

  select coalesce(tax_rate_bps, 0) into v_tax_bps
  from public.restaurant_ordering_settings
  where restaurant_id = v_restaurant;

  v_tax := round(v_subtotal * coalesce(v_tax_bps, 0) / 10000.0, 2);

  update public.orders
  set subtotal = v_subtotal,
      tax = v_tax,
      total = v_subtotal + v_tax + coalesce(v_tip, 0),
      updated_at = now()
  where id = p_order_id;
end;
$$;

-- ------------------------------------------------------------------
-- Staff RPCs
-- ------------------------------------------------------------------

create or replace function public.create_pos_order(
  p_restaurant_id uuid,
  p_table_id uuid default null,
  p_guest_label text default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_num int;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then
    raise exception 'not authorized';
  end if;
  if not public.restaurant_ordering_entitled(p_restaurant_id) then
    raise exception 'ordering not entitled';
  end if;

  v_num := public.next_order_number(p_restaurant_id);

  insert into public.orders (
    restaurant_id, order_number, source, table_id, guest_label, notes, created_by, status
  ) values (
    p_restaurant_id, v_num, 'pos', p_table_id, nullif(trim(coalesce(p_guest_label, '')), ''),
    coalesce(p_notes, ''), auth.uid(), 'open'
  )
  returning * into v_order;

  if p_table_id is not null then
    update public.floor_tables set status = 'occupied' where id = p_table_id;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (v_order.id, p_restaurant_id, 'created', auth.uid(), jsonb_build_object('source', 'pos'));

  return to_jsonb(v_order);
end;
$$;

create or replace function public.add_order_item(
  p_order_id uuid,
  p_menu_item_id uuid,
  p_qty int default 1,
  p_instructions text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_item public.menu_items;
  v_line public.order_items;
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

  select mi.* into v_item
  from public.menu_items mi
  join public.menu_sections ms on ms.id = mi.section_id
  join public.menus m on m.id = ms.menu_id
  where mi.id = p_menu_item_id
    and m.restaurant_id = v_order.restaurant_id
    and mi.available = true;
  if not found then raise exception 'item not available'; end if;

  insert into public.order_items (
    order_id, menu_item_id, name, unit_price, qty, instructions, line_total, kitchen_status
  ) values (
    p_order_id, v_item.id, v_item.name, v_item.price, v_qty,
    coalesce(p_instructions, ''), round(v_item.price * v_qty, 2),
    case when v_order.status in ('submitted', 'in_kitchen', 'ready') then 'queued' else 'queued' end
  )
  returning * into v_line;

  perform public.recalc_order_totals(p_order_id);
  return to_jsonb(v_line);
end;
$$;

create or replace function public.submit_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_settings public.restaurant_ordering_settings;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;
  if v_order.status not in ('open', 'submitted') then
    raise exception 'cannot submit from status %', v_order.status;
  end if;
  if not exists (
    select 1 from public.order_items where order_id = p_order_id and kitchen_status <> 'voided'
  ) then
    raise exception 'order has no items';
  end if;

  select * into v_settings
  from public.restaurant_ordering_settings
  where restaurant_id = v_order.restaurant_id;

  perform public.recalc_order_totals(p_order_id);

  update public.orders
  set status = case
        when coalesce(v_settings.auto_send_to_kitchen, true) then 'in_kitchen'
        else 'submitted'
      end,
      submitted_at = coalesce(submitted_at, now()),
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  update public.order_items
  set kitchen_status = 'firing'
  where order_id = p_order_id and kitchen_status = 'queued';

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id)
  values (p_order_id, v_order.restaurant_id, 'submitted', auth.uid());

  perform public.enqueue_order_prints(p_order_id, 'kitchen');

  return to_jsonb(v_order);
end;
$$;

create or replace function public.set_order_status(
  p_order_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
begin
  if p_status not in ('submitted', 'in_kitchen', 'ready', 'completed', 'canceled') then
    raise exception 'invalid status';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;

  update public.orders
  set status = p_status,
      completed_at = case when p_status = 'completed' then now() else completed_at end,
      canceled_at = case when p_status = 'canceled' then now() else canceled_at end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  if p_status = 'ready' then
    update public.order_items
    set kitchen_status = 'ready'
    where order_id = p_order_id and kitchen_status in ('queued', 'firing');
  end if;

  if p_status in ('completed', 'canceled') and v_order.table_id is not null then
    if not exists (
      select 1 from public.orders o
      where o.table_id = v_order.table_id
        and o.id <> v_order.id
        and o.status not in ('completed', 'canceled')
    ) then
      update public.floor_tables
      set status = case when p_status = 'completed' then 'dirty' else 'open' end
      where id = v_order.table_id;
    end if;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (
    p_order_id, v_order.restaurant_id, 'status', auth.uid(),
    jsonb_build_object('status', p_status)
  );

  return to_jsonb(v_order);
end;
$$;

create or replace function public.mark_order_paid(
  p_order_id uuid,
  p_method text,
  p_amount numeric default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_pay public.order_payments;
  v_amount numeric(12, 2);
begin
  if p_method not in ('cash', 'external', 'clover') then
    raise exception 'invalid method';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;

  v_amount := coalesce(p_amount, v_order.total);

  insert into public.order_payments (
    order_id, restaurant_id, method, amount, status, recorded_by, note
  ) values (
    p_order_id, v_order.restaurant_id, p_method, v_amount, 'succeeded',
    auth.uid(), coalesce(p_note, '')
  )
  returning * into v_pay;

  update public.orders
  set payment_status = 'paid', updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (
    p_order_id, v_order.restaurant_id, 'paid', auth.uid(),
    jsonb_build_object('method', p_method, 'amount', v_amount)
  );

  perform public.enqueue_order_prints(p_order_id, 'receipt');

  return jsonb_build_object('order', to_jsonb(v_order), 'payment', to_jsonb(v_pay));
end;
$$;

create or replace function public.void_order_item(
  p_order_item_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line public.order_items;
  v_order public.orders;
  v_role text;
begin
  select * into v_line from public.order_items where id = p_order_item_id;
  if not found then raise exception 'item not found'; end if;
  select * into v_order from public.orders where id = v_line.order_id;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;

  v_role := public.user_restaurant_role(v_order.restaurant_id);
  if v_role is distinct from 'owner' and v_role is distinct from 'operator' then
    raise exception 'only owner or operator can void';
  end if;

  update public.order_items
  set kitchen_status = 'voided', line_total = 0
  where id = p_order_item_id
  returning * into v_line;

  perform public.recalc_order_totals(v_order.id);

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (
    v_order.id, v_order.restaurant_id, 'void_item', auth.uid(),
    jsonb_build_object('item_id', p_order_item_id, 'reason', coalesce(p_reason, ''))
  );

  return to_jsonb(v_line);
end;
$$;

create or replace function public.set_order_item_kitchen_status(
  p_order_item_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line public.order_items;
  v_order public.orders;
begin
  if p_status not in ('queued', 'firing', 'ready', 'served', 'voided') then
    raise exception 'invalid kitchen status';
  end if;
  select * into v_line from public.order_items where id = p_order_item_id;
  if not found then raise exception 'item not found'; end if;
  select * into v_order from public.orders where id = v_line.order_id;
  if not public.user_is_accepted_member(v_order.restaurant_id) then
    raise exception 'not authorized';
  end if;

  update public.order_items set kitchen_status = p_status
  where id = p_order_item_id
  returning * into v_line;

  return to_jsonb(v_line);
end;
$$;

-- ------------------------------------------------------------------
-- Print enqueue
-- ------------------------------------------------------------------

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

create or replace function public.enqueue_test_print(p_printer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_printer public.printers;
  v_job_id uuid;
begin
  select * into v_printer from public.printers where id = p_printer_id;
  if not found then raise exception 'printer not found'; end if;
  if not public.user_is_accepted_member(v_printer.restaurant_id) then
    raise exception 'not authorized';
  end if;

  insert into public.print_jobs (
    restaurant_id, printer_id, job_type, payload, status
  ) values (
    v_printer.restaurant_id,
    v_printer.id,
    'test',
    jsonb_build_object(
      'job_type', 'test',
      'message', 'SyncMenu test print',
      'printer_name', v_printer.name,
      'created_at', now()
    ),
    'queued'
  )
  returning id into v_job_id;

  return v_job_id;
end;
$$;

-- ------------------------------------------------------------------
-- Guest QR order RPCs (anon)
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

  select coalesce(jsonb_agg(public.menu_payload(m.*) order by m.name), '[]'::jsonb)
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
  v_item public.menu_items;
  v_qty int;
  v_instructions text;
  v_menu_item_id uuid;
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
    v_instructions := coalesce(v_elem->>'instructions', '');

    select mi.* into v_item
    from public.menu_items mi
    join public.menu_sections ms on ms.id = mi.section_id
    join public.menus m on m.id = ms.menu_id
    where mi.id = v_menu_item_id
      and m.restaurant_id = p_restaurant_id
      and mi.available = true;
    if not found then
      raise exception 'item unavailable';
    end if;

    insert into public.order_items (
      order_id, menu_item_id, name, unit_price, qty, instructions, line_total, kitchen_status
    ) values (
      v_order.id, v_item.id, v_item.name, v_item.price, v_qty, v_instructions,
      round(v_item.price * v_qty, 2), 'firing'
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

create or replace function public.get_table_by_token(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_table public.floor_tables;
  v_restaurant public.restaurants;
begin
  select * into v_table from public.floor_tables where qr_token = trim(p_token);
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into v_restaurant from public.restaurants where id = v_table.restaurant_id;
  return jsonb_build_object(
    'status', 'ok',
    'table', jsonb_build_object(
      'id', v_table.id,
      'label', v_table.label,
      'qr_token', v_table.qr_token,
      'restaurant_id', v_table.restaurant_id
    ),
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name
    )
  );
end;
$$;

-- ------------------------------------------------------------------
-- Bridge / service RPCs
-- ------------------------------------------------------------------

create or replace function public.claim_print_jobs(
  p_device_token uuid,
  p_limit int default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.print_bridge_devices;
  v_jobs jsonb;
begin
  select * into v_device from public.print_bridge_devices where device_token = p_device_token;
  if not found then
    raise exception 'invalid bridge token';
  end if;

  update public.print_bridge_devices
  set last_seen_at = now()
  where id = v_device.id;

  with picked as (
    select pj.id
    from public.print_jobs pj
    join public.printers pr on pr.id = pj.printer_id
    where pj.restaurant_id = v_device.restaurant_id
      and pj.status = 'queued'
      and pr.enabled = true
      and pr.type in ('bridge', 'network_escpos')
    order by pj.created_at
    limit greatest(least(coalesce(p_limit, 10), 50), 1)
    for update of pj skip locked
  ),
  claimed as (
    update public.print_jobs pj
    set status = 'claimed',
        claimed_by = v_device.id::text,
        claimed_at = now(),
        attempts = attempts + 1
    from picked
    where pj.id = picked.id
    returning pj.*
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'printer_id', c.printer_id,
      'job_type', c.job_type,
      'payload', c.payload,
      'printer', (
        select jsonb_build_object(
          'id', pr.id,
          'name', pr.name,
          'type', pr.type,
          'role', pr.role,
          'connection', pr.connection,
          'paper_width', pr.paper_width
        )
        from public.printers pr where pr.id = c.printer_id
      )
    )
  ), '[]'::jsonb)
  into v_jobs
  from claimed c;

  return jsonb_build_object('status', 'ok', 'jobs', coalesce(v_jobs, '[]'::jsonb));
end;
$$;

create or replace function public.complete_print_job(
  p_device_token uuid,
  p_job_id uuid,
  p_ok boolean,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device public.print_bridge_devices;
  v_job public.print_jobs;
begin
  select * into v_device from public.print_bridge_devices where device_token = p_device_token;
  if not found then raise exception 'invalid bridge token'; end if;

  select * into v_job from public.print_jobs where id = p_job_id;
  if not found or v_job.restaurant_id is distinct from v_device.restaurant_id then
    raise exception 'job not found';
  end if;

  update public.print_jobs
  set status = case when p_ok then 'done' else 'failed' end,
      last_error = case when p_ok then null else coalesce(p_error, 'print failed') end,
      completed_at = case when p_ok then now() else completed_at end
  where id = p_job_id
  returning * into v_job;

  return to_jsonb(v_job);
end;
$$;

create or replace function public.service_record_clover_payment(
  p_order_id uuid,
  p_amount numeric,
  p_clover_payment_id text,
  p_clover_order_id text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_pay public.order_payments;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;

  insert into public.order_payments (
    order_id, restaurant_id, method, amount, status,
    clover_payment_id, clover_order_id, clover_charge_payload
  ) values (
    p_order_id, v_order.restaurant_id, 'clover', p_amount, 'succeeded',
    p_clover_payment_id, p_clover_order_id, coalesce(p_payload, '{}'::jsonb)
  )
  returning * into v_pay;

  update public.orders
  set payment_status = 'paid', updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (
    p_order_id, v_order.restaurant_id, 'paid',
    jsonb_build_object('method', 'clover', 'amount', p_amount, 'clover_payment_id', p_clover_payment_id)
  );

  perform public.enqueue_order_prints(p_order_id, 'receipt');

  return jsonb_build_object('order', to_jsonb(v_order), 'payment', to_jsonb(v_pay));
end;
$$;

revoke all on function public.service_record_clover_payment(uuid, numeric, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.service_record_clover_payment(uuid, numeric, text, text, jsonb)
  to service_role;

-- Grants for RPCs
revoke all on function public.create_pos_order(uuid, uuid, text, text) from public;
grant execute on function public.create_pos_order(uuid, uuid, text, text) to authenticated;

revoke all on function public.add_order_item(uuid, uuid, int, text) from public;
grant execute on function public.add_order_item(uuid, uuid, int, text) to authenticated;

revoke all on function public.submit_order(uuid) from public;
grant execute on function public.submit_order(uuid) to authenticated;

revoke all on function public.set_order_status(uuid, text) from public;
grant execute on function public.set_order_status(uuid, text) to authenticated;

revoke all on function public.mark_order_paid(uuid, text, numeric, text) from public;
grant execute on function public.mark_order_paid(uuid, text, numeric, text) to authenticated;

revoke all on function public.void_order_item(uuid, text) from public;
grant execute on function public.void_order_item(uuid, text) to authenticated;

revoke all on function public.set_order_item_kitchen_status(uuid, text) from public;
grant execute on function public.set_order_item_kitchen_status(uuid, text) to authenticated;

revoke all on function public.enqueue_test_print(uuid) from public;
grant execute on function public.enqueue_test_print(uuid) to authenticated;

revoke all on function public.get_ordering_context(uuid, text) from public;
grant execute on function public.get_ordering_context(uuid, text) to anon, authenticated;

revoke all on function public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric) from public;
grant execute on function public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric) to anon, authenticated;

revoke all on function public.get_table_by_token(text) from public;
grant execute on function public.get_table_by_token(text) to anon, authenticated;

revoke all on function public.claim_print_jobs(uuid, int) from public;
grant execute on function public.claim_print_jobs(uuid, int) to anon, authenticated, service_role;

revoke all on function public.complete_print_job(uuid, uuid, boolean, text) from public;
grant execute on function public.complete_print_job(uuid, uuid, boolean, text) to anon, authenticated, service_role;

-- Expose ordering flag in public platform settings
create or replace function public.get_platform_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'trial_days', coalesce((public.platform_settings_config()->>'trial_days')::int, 14),
    'max_admins', coalesce((public.platform_settings_config()->>'max_admins')::int, 3),
    'support_email', coalesce(public.platform_settings_config()->>'support_email', 'support@syncmenuapp.com'),
    'site_url', coalesce(public.platform_settings_config()->>'site_url', 'https://syncmenuapp.com'),
    'plan_limits', coalesce(public.platform_settings_config()->'plan_limits', '{}'::jsonb),
    'pricing', coalesce(public.platform_settings_config()->'pricing', '{}'::jsonb),
    'clover', jsonb_build_object(
      'enabled', coalesce(
        (public.platform_settings_config()->'clover'->>'enabled')::boolean,
        false
      ),
      'pricing', coalesce(
        public.platform_settings_config()->'clover'->'pricing',
        jsonb_build_object('monthly', 20, 'annualMonthly', 16)
      )
    ),
    'ordering', jsonb_build_object(
      'enabled', coalesce(
        (public.platform_settings_config()->'ordering'->>'enabled')::boolean,
        true
      )
    )
  );
$$;

-- Touch updated_at on floor plans
drop trigger if exists floor_plans_touch on public.floor_plans;
create trigger floor_plans_touch before update on public.floor_plans
  for each row execute function public.touch_updated_at();

drop trigger if exists printers_touch on public.printers;
create trigger printers_touch before update on public.printers
  for each row execute function public.touch_updated_at();

drop trigger if exists ordering_settings_touch on public.restaurant_ordering_settings;
create trigger ordering_settings_touch before update on public.restaurant_ordering_settings
  for each row execute function public.touch_updated_at();
