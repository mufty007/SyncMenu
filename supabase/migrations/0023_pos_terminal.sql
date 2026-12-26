-- SyncMenu migration 0023 — POS terminal.
-- Paired devices, staff PINs, and the functions a terminal or kitchen screen
-- uses. Devices are not signed-in users: every call carries a device token,
-- and order changes on a terminal also need a staff session token.

-- ------------------------------------------------------------------
-- Settings, statuses and new columns
-- ------------------------------------------------------------------

alter table public.restaurant_ordering_settings
  add column service_style text not null default 'counter' check (service_style in ('counter', 'table')),
  add column payment_methods text[] not null default '{cash,external}'
    check (payment_methods <@ array['cash', 'external', 'clover'] and cardinality(payment_methods) > 0);

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in (
  'open', 'awaiting_payment', 'awaiting_acceptance', 'submitted', 'in_kitchen',
  'ready', 'served', 'completed', 'canceled'));

create table public.pos_devices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  kind text not null check (kind in ('terminal', 'kitchen')),
  token_hash text unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index pos_devices_restaurant_idx on public.pos_devices (restaurant_id);

create table public.pos_staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  role text not null default 'cashier' check (role in ('cashier', 'manager')),
  pin_hash text not null,
  active boolean not null default true,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create index pos_staff_restaurant_idx on public.pos_staff (restaurant_id);

create table public.pos_sessions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.pos_devices(id) on delete cascade,
  staff_id uuid not null references public.pos_staff(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours'
);
create index pos_sessions_device_idx on public.pos_sessions (device_id);

create table public.pos_pairings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  secret uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('terminal', 'kitchen')),
  device_id uuid references public.pos_devices(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '15 minutes'
);

-- client_id comes from the device, so a retry never creates a second copy.
alter table public.orders
  add column client_id uuid,
  add column staff_id uuid references public.pos_staff(id) on delete set null,
  add column device_id uuid references public.pos_devices(id) on delete set null;
create unique index orders_client_uidx on public.orders (restaurant_id, client_id);
alter table public.order_items
  add column client_id uuid,
  add column round int not null default 1,
  -- now() is the same for a whole transaction, which lost the line order
  alter column created_at set default clock_timestamp();
create unique index order_items_client_uidx on public.order_items (order_id, client_id);
alter table public.order_payments
  add column client_id uuid,
  add column tip numeric(12, 2) not null default 0 check (tip >= 0),
  add column cash_tendered numeric(12, 2),
  add column staff_id uuid references public.pos_staff(id) on delete set null,
  add column device_id uuid references public.pos_devices(id) on delete set null;
create unique index order_payments_client_uidx on public.order_payments (restaurant_id, client_id);
alter table public.order_events
  add column staff_id uuid references public.pos_staff(id) on delete set null;

-- ------------------------------------------------------------------
-- Access: members can list devices and staff, but never see a hash.
-- ------------------------------------------------------------------

alter table public.pos_devices enable row level security;
alter table public.pos_staff enable row level security;
alter table public.pos_sessions enable row level security;
alter table public.pos_pairings enable row level security;
revoke all on public.pos_devices, public.pos_staff, public.pos_sessions, public.pos_pairings
  from public, anon, authenticated;
grant select (id, restaurant_id, name, kind, created_at, last_seen_at, revoked_at)
  on public.pos_devices to authenticated;
grant select (id, restaurant_id, name, role, active, locked_until, created_at)
  on public.pos_staff to authenticated;
create policy pos_devices_member on public.pos_devices for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));
create policy pos_staff_member on public.pos_staff for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));

-- ------------------------------------------------------------------
-- An order closes only when it is both served and paid.
-- ------------------------------------------------------------------

create or replace function public.orders_settle()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'served' and (new.payment_status = 'paid' or new.total = 0) then
    new.status := 'completed';
  end if;
  if new.status = 'completed' then new.completed_at := coalesce(new.completed_at, now()); end if;
  if new.status = 'canceled' then new.canceled_at := coalesce(new.canceled_at, now()); end if;
  return new;
end;
$$;
create trigger orders_settle before update on public.orders
  for each row execute function public.orders_settle();

create or replace function public.orders_release_table()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.orders o
    where o.table_id = new.table_id and o.status not in ('completed', 'canceled')
  ) then
    update public.floor_tables
    set status = case when new.status = 'completed' then 'dirty' else 'open' end
    where id = new.table_id;
  end if;
  return null;
end;
$$;
create trigger orders_release_table after update on public.orders
  for each row when (new.table_id is not null and new.status in ('completed', 'canceled')
    and old.status is distinct from new.status)
  execute function public.orders_release_table();

create or replace function public.apply_order_status(
  p_order_id uuid, p_status text, p_actor uuid, p_staff uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  update public.orders set status = p_status, updated_at = now()
  where id = p_order_id returning * into v_order;
  update public.order_items
  set kitchen_status = case when p_status = 'ready' then 'ready' else 'served' end
  where order_id = p_order_id
    and ((p_status = 'ready' and kitchen_status in ('queued', 'firing'))
      or (p_status in ('served', 'completed') and kitchen_status not in ('served', 'voided')));
  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, staff_id, payload)
  values (p_order_id, v_order.restaurant_id, 'status', p_actor, p_staff,
          jsonb_build_object('status', v_order.status));
  return v_order;
end;
$$;

-- Used by the dashboard. "Completed" on an unpaid order now means served.
create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if p_status is null or p_status not in ('submitted', 'in_kitchen', 'ready', 'served', 'completed', 'canceled') then
    raise exception 'invalid status';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not public.user_is_accepted_member(v_order.restaurant_id) then raise exception 'not authorized'; end if;
  if v_order.status in ('completed', 'canceled') then raise exception 'order is closed'; end if;
  if p_status = 'canceled' and public.order_amount_paid(p_order_id) > 0 then
    raise exception 'This order has payments. Refund them before canceling';
  end if;
  return to_jsonb(public.apply_order_status(p_order_id,
    case when p_status = 'completed' then 'served' else p_status end, auth.uid(), null));
end;
$$;

-- ------------------------------------------------------------------
-- Device and staff checks. Messages starting "pos:" tell the app what to do.
-- ------------------------------------------------------------------

create or replace function public.pos_hash(p_token text)
returns text language sql immutable set search_path = public, extensions as
$$ select encode(extensions.digest(p_token, 'sha256'), 'hex') $$;

create or replace function public.pos_device(p_token text)
returns public.pos_devices
language plpgsql security definer set search_path = public as $$
declare v public.pos_devices;
begin
  select * into v from public.pos_devices where token_hash = public.pos_hash(p_token) and revoked_at is null;
  if not found then raise exception 'pos:unpaired'; end if;
  if v.last_seen_at is null or v.last_seen_at < now() - interval '1 minute' then
    update public.pos_devices set last_seen_at = now() where id = v.id;
  end if;
  return v;
end;
$$;

create or replace function public.pos_session_staff(p_device public.pos_devices, p_session text)
returns public.pos_staff
language plpgsql stable security definer set search_path = public as $$
declare v public.pos_staff;
begin
  if p_device.kind <> 'terminal' then raise exception 'not authorized'; end if;
  select s.* into v from public.pos_sessions x join public.pos_staff s on s.id = x.staff_id
  where x.token_hash = public.pos_hash(p_session) and x.device_id = p_device.id
    and x.expires_at > now() and s.active and s.restaurant_id = p_device.restaurant_id;
  if not found then raise exception 'pos:locked'; end if;
  return v;
end;
$$;

-- ------------------------------------------------------------------
-- Pairing
-- ------------------------------------------------------------------

create or replace function public.pos_pair_start(p_kind text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v public.pos_pairings; v_code text; v_bytes bytea;
begin
  delete from public.pos_pairings where expires_at < now();
  loop
    v_bytes := extensions.gen_random_bytes(6);
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', get_byte(v_bytes, i) % 31 + 1, 1), '')
    into v_code from generate_series(0, 5) i;
    exit when not exists (select 1 from public.pos_pairings where code = v_code);
  end loop;
  insert into public.pos_pairings (code, kind) values (v_code, p_kind) returning * into v;
  return jsonb_build_object('id', v.id, 'code', v.code, 'secret', v.secret, 'expires_at', v.expires_at);
end;
$$;

create or replace function public.pos_pair_claim(p_code text, p_restaurant_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.pos_pairings; v_device uuid;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  select * into v from public.pos_pairings
  where code = upper(trim(p_code)) and device_id is null and expires_at > now() for update;
  if not found then raise exception 'This code has expired. Check the code on the device'; end if;
  insert into public.pos_devices (restaurant_id, name, kind) values (p_restaurant_id, trim(p_name), v.kind)
  returning id into v_device;
  update public.pos_pairings set device_id = v_device where id = v.id;
  return jsonb_build_object('device_id', v_device, 'kind', v.kind);
end;
$$;

-- The device collects its token once; only the hash is kept.
create or replace function public.pos_pair_check(p_id uuid, p_secret uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v public.pos_pairings; v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into v from public.pos_pairings where id = p_id and secret = p_secret for update;
  if not found or v.expires_at < now() then return jsonb_build_object('status', 'expired'); end if;
  if v.device_id is null then return jsonb_build_object('status', 'pending'); end if;
  update public.pos_devices set token_hash = public.pos_hash(v_token), last_seen_at = now() where id = v.device_id;
  delete from public.pos_pairings where id = v.id;
  return jsonb_build_object('status', 'paired', 'token', v_token);
end;
$$;

create or replace function public.pos_revoke_device(p_device_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pos_devices set revoked_at = now(), token_hash = null
  where id = p_device_id and public.user_is_accepted_member(restaurant_id);
  if not found then raise exception 'not authorized'; end if;
  delete from public.pos_sessions where device_id = p_device_id;
end;
$$;

-- ------------------------------------------------------------------
-- Staff
-- ------------------------------------------------------------------

create or replace function public.pos_save_staff(
  p_restaurant_id uuid, p_staff_id uuid, p_name text, p_role text, p_active boolean, p_pin text default null)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if (p_staff_id is null and p_pin is null) or p_pin !~ '^[0-9]{4}$' then
    raise exception 'The PIN must be 4 digits';
  end if;
  if p_staff_id is null then
    insert into public.pos_staff (restaurant_id, name, role, active, pin_hash)
    values (p_restaurant_id, trim(p_name), p_role, p_active, extensions.crypt(p_pin, extensions.gen_salt('bf')))
    returning id into v_id;
  else
    update public.pos_staff
    set name = trim(p_name), role = p_role, active = p_active,
        pin_hash = case when p_pin is null then pin_hash else extensions.crypt(p_pin, extensions.gen_salt('bf')) end,
        failed_attempts = 0, locked_until = null
    where id = p_staff_id and restaurant_id = p_restaurant_id returning id into v_id;
    if v_id is null then raise exception 'staff member not found'; end if;
    -- A new PIN, role or a disabled account takes effect at once.
    delete from public.pos_sessions where staff_id = v_id;
  end if;
  return v_id;
end;
$$;

-- Returns a status instead of raising: an error would undo the failed count.
create or replace function public.pos_login(p_device text, p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v public.pos_staff;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into v from public.pos_staff
  where id = p_staff_id and restaurant_id = v_device.restaurant_id and active for update;
  if not found or v_device.kind <> 'terminal' then raise exception 'not authorized'; end if;
  if v.locked_until > now() then
    return jsonb_build_object('status', 'locked', 'until', v.locked_until);
  end if;
  if p_pin is null or extensions.crypt(p_pin, v.pin_hash) <> v.pin_hash then
    update public.pos_staff
    set failed_attempts = case when failed_attempts >= 4 then 0 else failed_attempts + 1 end,
        locked_until = case when failed_attempts >= 4 then now() + interval '5 minutes' end
    where id = v.id returning * into v;
    return case when v.locked_until is not null
      then jsonb_build_object('status', 'locked', 'until', v.locked_until)
      else jsonb_build_object('status', 'wrong_pin') end;
  end if;
  update public.pos_staff set failed_attempts = 0, locked_until = null where id = v.id;
  delete from public.pos_sessions where device_id = v_device.id;
  insert into public.pos_sessions (device_id, staff_id, token_hash)
  values (v_device.id, v.id, public.pos_hash(v_token));
  return jsonb_build_object('status', 'ok', 'token', v_token,
    'staff', jsonb_build_object('id', v.id, 'name', v.name, 'role', v.role));
end;
$$;

create or replace function public.pos_logout(p_device text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  delete from public.pos_sessions where device_id = v_device.id;
end;
$$;

-- ------------------------------------------------------------------
-- Reading
-- ------------------------------------------------------------------

create or replace function public.pos_bootstrap(p_device text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_r public.restaurants;
  v_s public.restaurant_ordering_settings;
  v_out jsonb;
begin
  select * into v_r from public.restaurants where id = v_device.restaurant_id;
  select * into v_s from public.restaurant_ordering_settings where restaurant_id = v_device.restaurant_id;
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
      from public.floor_tables t where t.restaurant_id = v_r.id), '[]'::jsonb),
    'canvas', (select canvas from public.floor_plans where restaurant_id = v_r.id order by created_at limit 1),
    'menus', coalesce((select jsonb_agg(public.order_menu_payload(m.*) order by m.name)
      from public.menus m where m.restaurant_id = v_r.id), '[]'::jsonb));
end;
$$;

create or replace function public.pos_order_json(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'order_number', o.order_number, 'source', o.source, 'status', o.status,
    'payment_status', o.payment_status, 'table_id', o.table_id,
    'table_label', (select label from public.floor_tables where id = o.table_id),
    'guest_label', o.guest_label, 'guest_count', o.guest_count, 'notes', o.notes,
    'subtotal', o.subtotal, 'tax', o.tax, 'tip', o.tip, 'total', o.total,
    'paid', public.order_amount_paid(o.id),
    'due', greatest(o.total - public.order_amount_paid(o.id), 0),
    'created_at', o.created_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'client_id', i.client_id, 'name', i.name, 'qty', i.qty, 'unit_price', i.unit_price,
        'line_total', i.line_total, 'instructions', i.instructions, 'options', i.options,
        'round', i.round, 'kitchen_status', i.kitchen_status) order by i.round, i.created_at)
      from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided'), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'method', p.method, 'amount', p.amount, 'status', p.status, 'created_at', p.created_at)
        order by p.created_at) from public.order_payments p where p.order_id = o.id), '[]'::jsonb))
  from public.orders o where o.id = p_order_id
$$;

create or replace function public.pos_orders(p_device text, p_session text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  perform public.pos_session_staff(v_device, p_session);
  return coalesce((select jsonb_agg(public.pos_order_json(o.id) order by o.created_at desc) from (
    select id, created_at from public.orders
    where restaurant_id = v_device.restaurant_id
      and (status not in ('completed', 'canceled') or created_at > now() - interval '12 hours')
    order by (status in ('completed', 'canceled')), created_at desc limit 150) o), '[]'::jsonb);
end;
$$;

-- A locked terminal still has to announce guest orders. Only a count.
create or replace function public.pos_waiting(p_device text)
returns int
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  return (select count(*) from public.orders
    where restaurant_id = v_device.restaurant_id and status = 'awaiting_acceptance');
end;
$$;

-- What the kitchen still has to make or hand over. No prices.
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
        'round', i.round, 'ready', i.kitchen_status = 'ready') order by i.round, i.created_at)) as j
    from public.orders o join public.order_items i on i.order_id = o.id
    where o.restaurant_id = v_device.restaurant_id and o.status in ('submitted', 'in_kitchen', 'ready')
      and i.kitchen_status in ('queued', 'firing', 'ready')
    group by o.id) x), '[]'::jsonb);
end;
$$;

create or replace function public.kds_set_status(p_device text, p_order_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device); v_order public.orders;
begin
  if p_status is null or p_status not in ('in_kitchen', 'ready', 'served') then raise exception 'invalid status'; end if;
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status not in ('submitted', 'in_kitchen', 'ready') then return; end if;
  perform public.apply_order_status(p_order_id, p_status, null, null);
end;
$$;

-- ------------------------------------------------------------------
-- Selling
-- ------------------------------------------------------------------

-- Saves the order and sends only its new lines, as one round.
create or replace function public.pos_send_order(p_device text, p_session text, p_order jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_rid uuid := v_device.restaurant_id;
  v_client uuid := (p_order->>'client_id')::uuid;
  v_table uuid := (p_order->>'table_id')::uuid;
  v_order public.orders;
  v_round int; v_new int := 0; v_e jsonb; v_price record; v_qty int; v_line uuid;
begin
  if not public.restaurant_ordering_entitled(v_rid) then raise exception 'ordering not entitled'; end if;
  if jsonb_typeof(p_order->'items') is distinct from 'array'
     or jsonb_array_length(p_order->'items') not between 1 and 200 then raise exception 'items required'; end if;

  if p_order->>'order_id' is not null then
    select * into v_order from public.orders
    where id = (p_order->>'order_id')::uuid and restaurant_id = v_rid for update;
    if not found then raise exception 'order not found'; end if;
  else
    if v_client is null then raise exception 'client_id required'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_client::text, 0));
    select * into v_order from public.orders where client_id = v_client and restaurant_id = v_rid for update;
    if not found then
      if v_table is not null and not exists (
        select 1 from public.floor_tables where id = v_table and restaurant_id = v_rid) then
        raise exception 'invalid table';
      end if;
      insert into public.orders (restaurant_id, order_number, source, client_id, table_id, guest_label,
        guest_count, notes, status, staff_id, device_id)
      values (v_rid, public.next_order_number(v_rid), 'pos', v_client, v_table,
        nullif(left(trim(coalesce(p_order->>'guest_label', '')), 60), ''),
        greatest(least(coalesce((p_order->>'guest_count')::int, 1), 50), 1),
        left(coalesce(p_order->>'notes', ''), 500), 'open', v_staff.id, v_device.id)
      returning * into v_order;
    end if;
  end if;

  select coalesce(max(round), 0) + 1 into v_round from public.order_items where order_id = v_order.id;
  for v_e in select * from jsonb_array_elements(p_order->'items') loop
    v_line := (v_e->>'client_id')::uuid;
    if v_line is null then raise exception 'client_id required'; end if;
    continue when exists (select 1 from public.order_items where order_id = v_order.id and client_id = v_line);
    if v_order.status in ('completed', 'canceled') then
      raise exception 'This order is closed. Start a new one';
    elsif v_order.status in ('awaiting_acceptance', 'awaiting_payment') then
      raise exception 'Accept this order before adding to it';
    end if;
    v_qty := coalesce((v_e->>'qty')::int, 1);
    if v_qty not between 1 and 99 then raise exception 'Quantity must be 1 to 99'; end if;
    select * into v_price from public.price_order_item(v_rid, (v_e->>'menu_item_id')::uuid,
      array(select x::uuid from jsonb_array_elements_text(coalesce(v_e->'option_ids', '[]'::jsonb)) x));
    insert into public.order_items (order_id, client_id, round, menu_item_id, name, unit_price, qty,
      instructions, options, line_total, kitchen_status)
    values (v_order.id, v_line, v_round, (v_e->>'menu_item_id')::uuid, v_price.o_name, v_price.o_unit_price,
      v_qty, left(coalesce(v_e->>'instructions', ''), 300), v_price.o_options,
      round(v_price.o_unit_price * v_qty, 2), 'firing');
    v_new := v_new + 1;
  end loop;

  if v_new > 0 then
    update public.orders
    set status = 'in_kitchen', submitted_at = coalesce(submitted_at, now()), updated_at = now()
    where id = v_order.id;
    perform public.recalc_order_totals(v_order.id);
    if v_order.table_id is not null then
      update public.floor_tables set status = 'occupied' where id = v_order.table_id;
    end if;
    insert into public.order_events (order_id, restaurant_id, event_type, staff_id, payload)
    values (v_order.id, v_rid, 'sent', v_staff.id, jsonb_build_object('round', v_round, 'lines', v_new));
    perform public.enqueue_order_prints(v_order.id, 'kitchen', v_round);
  end if;
  return public.pos_order_json(v_order.id);
end;
$$;

create or replace function public.pos_record_payment(
  p_device text, p_session text, p_order_id uuid, p_client_id uuid, p_method text,
  p_amount numeric, p_tip numeric default 0, p_cash_tendered numeric default null, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders; v_due numeric(12, 2);
  v_amount numeric(12, 2) := round(p_amount, 2);
  v_tip numeric(12, 2) := round(coalesce(p_tip, 0), 2);
begin
  if p_client_id is null then raise exception 'client_id required'; end if;
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if exists (select 1 from public.order_payments
             where restaurant_id = v_order.restaurant_id and client_id = p_client_id) then
    return public.pos_order_json(p_order_id);
  end if;
  if v_order.status in ('canceled', 'awaiting_acceptance') then raise exception 'This order cannot be paid yet'; end if;
  if p_method is null or not p_method = any (coalesce((select payment_methods from public.restaurant_ordering_settings
    where restaurant_id = v_order.restaurant_id), '{cash,external}')) then
    raise exception 'This payment method is turned off';
  end if;
  if v_tip < 0 then raise exception 'invalid tip'; end if;
  if v_tip > 0 then
    update public.orders set tip = tip + v_tip where id = p_order_id;
    perform public.recalc_order_totals(p_order_id);
  end if;
  select total - public.order_amount_paid(id) into v_due from public.orders where id = p_order_id;
  if v_due <= 0 then raise exception 'Nothing left to pay'; end if;
  if v_amount is null or v_amount <= 0 or v_amount < v_tip then raise exception 'Enter an amount'; end if;
  if v_amount > v_due then raise exception 'That is more than the balance due'; end if;
  if p_method = 'cash' and p_cash_tendered < v_amount then raise exception 'Cash received is less than the amount'; end if;

  insert into public.order_payments (order_id, restaurant_id, client_id, method, amount, tip, cash_tendered,
    status, staff_id, device_id, note)
  values (p_order_id, v_order.restaurant_id, p_client_id, p_method, v_amount, v_tip,
    case when p_method = 'cash' then p_cash_tendered end, 'succeeded', v_staff.id, v_device.id,
    left(coalesce(p_note, ''), 200));
  insert into public.order_events (order_id, restaurant_id, event_type, staff_id, payload)
  values (p_order_id, v_order.restaurant_id, 'payment', v_staff.id,
    jsonb_build_object('method', p_method, 'amount', v_amount));
  v_order := public.refresh_order_payment_status(p_order_id);
  if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(p_order_id, 'receipt'); end if;
  return public.pos_order_json(p_order_id);
end;
$$;

create or replace function public.pos_accept_order(p_device text, p_session text, p_order_id uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders;
begin
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  -- Another terminal may have answered first.
  if v_order.status <> 'awaiting_acceptance' then return public.pos_order_json(p_order_id); end if;
  update public.orders set status = case when p_accept then 'in_kitchen' else 'canceled' end,
    submitted_at = case when p_accept then now() end,
    void_reason = case when p_accept then void_reason else 'Declined by staff' end, updated_at = now()
  where id = p_order_id;
  if p_accept then
    update public.order_items set kitchen_status = 'firing', created_at = clock_timestamp()
    where order_id = p_order_id and kitchen_status = 'queued';
    perform public.enqueue_order_prints(p_order_id, 'kitchen');
  end if;
  insert into public.order_events (order_id, restaurant_id, event_type, staff_id)
  values (p_order_id, v_order.restaurant_id, case when p_accept then 'accepted' else 'declined' end, v_staff.id);
  return public.pos_order_json(p_order_id);
end;
$$;

create or replace function public.pos_serve_order(p_device text, p_session text, p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
begin
  perform 1 from public.orders where id = p_order_id and restaurant_id = v_device.restaurant_id
    and status in ('submitted', 'in_kitchen', 'ready') for update;
  if found then perform public.apply_order_status(p_order_id, 'served', null, v_staff.id); end if;
  if not exists (select 1 from public.orders where id = p_order_id and restaurant_id = v_device.restaurant_id) then
    raise exception 'order not found';
  end if;
  return public.pos_order_json(p_order_id);
end;
$$;

-- A finished table shows as "needs clearing" until someone confirms it.
create or replace function public.pos_clear_table(p_device text, p_session text, p_table_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  perform public.pos_session_staff(v_device, p_session);
  update public.floor_tables set status = 'open'
  where id = p_table_id and restaurant_id = v_device.restaurant_id and status = 'dirty';
end;
$$;

-- Managers only. Pass a line to void it, or null to cancel the whole order.
create or replace function public.pos_void(
  p_device text, p_session text, p_order_id uuid, p_line_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders;
begin
  if v_staff.role <> 'manager' then raise exception 'A manager needs to do this'; end if;
  select * into v_order from public.orders
  where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status in ('completed', 'canceled') then raise exception 'This order is closed'; end if;

  update public.order_items set kitchen_status = 'voided', line_total = 0
  where order_id = p_order_id and (p_line_id is null or id = p_line_id) and kitchen_status <> 'voided';
  if not found and p_line_id is not null then raise exception 'item not found'; end if;
  perform public.recalc_order_totals(p_order_id);
  if not exists (select 1 from public.order_items where order_id = p_order_id and kitchen_status <> 'voided') then
    update public.orders set status = 'canceled', void_reason = left(coalesce(p_reason, ''), 200) where id = p_order_id;
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if public.order_amount_paid(p_order_id) > v_order.total
     or (v_order.status = 'canceled' and public.order_amount_paid(p_order_id) > 0) then
    raise exception 'This is already paid for. Refund the payment first';
  end if;
  insert into public.order_events (order_id, restaurant_id, event_type, staff_id, payload)
  values (p_order_id, v_order.restaurant_id, 'void', v_staff.id,
    jsonb_build_object('item_id', p_line_id, 'reason', coalesce(p_reason, '')));
  return public.pos_order_json(p_order_id);
end;
$$;

-- As in 0022, but can print a single round.
drop function public.enqueue_order_prints(uuid, text);
create or replace function public.enqueue_order_prints(
  p_order_id uuid,
  p_job_type text,
  p_round int default null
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
    ) order by oi.round, oi.created_at
  ), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = p_order_id and oi.kitchen_status <> 'voided'
    and (p_round is null or oi.round = p_round);

  v_payload := jsonb_build_object(
    'job_type', p_job_type,
    'round', p_round,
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

-- As in 0022, but orders wait for staff when there is a terminal.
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
  v_wait boolean;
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

  -- Guests pay at the counter, so staff confirm the order first. Without a
  -- terminal nobody could accept it, and it goes straight to the kitchen.
  v_wait := exists (select 1 from public.pos_devices where restaurant_id = p_restaurant_id
    and kind = 'terminal' and token_hash is not null and revoked_at is null);
  if v_wait and ((p_table_id is not null and (select count(*) from public.orders
       where table_id = p_table_id and status = 'awaiting_acceptance') >= 5)
     or (select count(*) from public.orders
       where restaurant_id = p_restaurant_id and status = 'awaiting_acceptance') >= 50) then
    raise exception 'There are already orders waiting. Please ask staff for help';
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
    case when v_wait then 'awaiting_acceptance'
      when coalesce(v_settings.auto_send_to_kitchen, true) then 'in_kitchen' else 'submitted' end,
    case when v_wait then null else now() end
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
      v_price.o_options, round(v_price.o_unit_price * v_qty, 2),
      case when v_wait then 'queued' else 'firing' end
    );
  end loop;

  perform public.recalc_order_totals(v_order.id);

  if p_table_id is not null then
    update public.floor_tables set status = 'occupied' where id = p_table_id;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, p_restaurant_id, 'created', jsonb_build_object('source', 'qr'));

  if not v_wait then perform public.enqueue_order_prints(v_order.id, 'kitchen'); end if;

  select * into v_order from public.orders where id = v_order.id;

  return jsonb_build_object(
    'status', 'ok',
    'order', to_jsonb(v_order)
  );
end;
$$;

-- ------------------------------------------------------------------
-- Grants. Everything is closed first, then opened to who needs it.
-- ------------------------------------------------------------------

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace
      and (proname like 'pos\_%' or proname like 'kds\_%'
        or proname in ('orders_settle', 'orders_release_table', 'apply_order_status', 'enqueue_order_prints'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^(public\.)?(pos_(pair_start|pair_check|login|logout|bootstrap|orders|waiting|clear_table|send_order|record_payment|accept_order|serve_order|void)|kds_(orders|set_status))\(' then
      execute format('grant execute on function %s to anon, authenticated', f);
    elsif f::text ~ '^(public\.)?pos_(pair_claim|revoke_device|save_staff)\(' then
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
grant execute on function public.enqueue_order_prints(uuid, text, int) to service_role;
