-- SyncMenu migration 0035 — loyalty cards, punch programs, points, and
-- the order discount those rewards apply.
-- Run after 0034_receipts.sql.

-- ------------------------------------------------------------------
-- Schema
-- ------------------------------------------------------------------

create table public.loyalty_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  enabled boolean not null default false,
  default_earn text not null default 'punch' check (default_earn in ('punch', 'points')),
  updated_at timestamptz not null default now()
);

create table public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind text not null check (kind in ('punch', 'points')),
  enabled boolean not null default false,
  name text not null default '',
  stamps_required int check (stamps_required is null or stamps_required between 2 and 20),
  qualify text check (qualify is null or qualify in ('visit', 'items')),
  earn_mode text check (earn_mode is null or earn_mode in ('per_dollar', 'per_order')),
  points_per_unit numeric(10, 2) check (points_per_unit is null or points_per_unit > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, kind)
);

create table public.loyalty_program_items (
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  primary key (program_id, menu_item_id)
);

create table public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  name text not null,
  points_cost int check (points_cost is null or points_cost > 0),
  free_menu_item_id uuid references public.menu_items(id) on delete set null,
  discount_kind text check (discount_kind is null or discount_kind in ('percent', 'amount')),
  discount_value numeric(12, 2) check (discount_value is null or discount_value > 0),
  created_at timestamptz not null default now(),
  check (free_menu_item_id is not null or discount_kind is not null),
  check (
    (discount_kind is null and discount_value is null)
    or (discount_kind = 'percent' and discount_value between 1 and 100)
    or (discount_kind = 'amount' and discount_value > 0)
  )
);

create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  token text not null unique,
  short_code text not null,
  recovery_phone text,
  punch_count int not null default 0 check (punch_count >= 0),
  points_balance int not null default 0 check (points_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, short_code)
);
create unique index loyalty_cards_phone_uidx
  on public.loyalty_cards (restaurant_id, recovery_phone)
  where recovery_phone is not null;

create table public.loyalty_events (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  kind text not null check (kind in ('enroll', 'earn_punch', 'earn_points', 'redeem', 'adjust', 'recover')),
  program_kind text check (program_kind is null or program_kind in ('punch', 'points')),
  punches_delta int not null default 0,
  points_delta int not null default 0,
  reward_id uuid references public.loyalty_rewards(id) on delete set null,
  staff_id uuid references public.pos_staff(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create unique index loyalty_events_earn_uidx
  on public.loyalty_events (order_id, kind)
  where order_id is not null and kind in ('earn_punch', 'earn_points');
create unique index loyalty_events_redeem_order_uidx
  on public.loyalty_events (order_id)
  where order_id is not null and kind = 'redeem';
create index loyalty_events_card_idx on public.loyalty_events (card_id, created_at desc);

create table public.loyalty_recover_attempts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  phone text not null,
  created_at timestamptz not null default now()
);
create index loyalty_recover_attempts_idx
  on public.loyalty_recover_attempts (restaurant_id, phone, created_at desc);

alter table public.orders
  add column loyalty_card_id uuid references public.loyalty_cards(id) on delete set null,
  add column loyalty_earn text check (loyalty_earn is null or loyalty_earn in ('punch', 'points')),
  add column discount numeric(12, 2) not null default 0 check (discount >= 0),
  add column discount_reward_id uuid references public.loyalty_rewards(id) on delete set null;

alter table public.order_items
  add column loyalty_reward_id uuid references public.loyalty_rewards(id) on delete set null;

alter table public.loyalty_settings enable row level security;
alter table public.loyalty_programs enable row level security;
alter table public.loyalty_program_items enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_events enable row level security;
alter table public.loyalty_recover_attempts enable row level security;

create policy loyalty_settings_member on public.loyalty_settings
  for select to authenticated using (public.user_is_accepted_member(restaurant_id));
create policy loyalty_programs_member on public.loyalty_programs
  for select to authenticated using (public.user_is_accepted_member(restaurant_id));
create policy loyalty_program_items_member on public.loyalty_program_items
  for select to authenticated using (
    exists (select 1 from public.loyalty_programs p
      where p.id = program_id and public.user_is_accepted_member(p.restaurant_id)));
create policy loyalty_rewards_member on public.loyalty_rewards
  for select to authenticated using (public.user_is_accepted_member(restaurant_id));
create policy loyalty_cards_member on public.loyalty_cards
  for select to authenticated using (public.user_is_accepted_member(restaurant_id));
create policy loyalty_events_member on public.loyalty_events
  for select to authenticated using (public.user_is_accepted_member(restaurant_id));

revoke all on public.loyalty_settings, public.loyalty_programs, public.loyalty_program_items,
  public.loyalty_rewards, public.loyalty_cards, public.loyalty_events, public.loyalty_recover_attempts
  from public, anon, authenticated;
grant select on public.loyalty_settings, public.loyalty_programs, public.loyalty_program_items,
  public.loyalty_rewards, public.loyalty_cards, public.loyalty_events to authenticated;

-- ------------------------------------------------------------------
-- Helpers
-- ------------------------------------------------------------------

create or replace function public.loyalty_phone(p_phone text)
returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
$$;

create or replace function public.loyalty_short_code()
returns text language plpgsql as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out text := '';
  i int;
begin
  for i in 1..6 loop
    v_out := v_out || substr(v_alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1);
  end loop;
  return v_out;
end;
$$;

create or replace function public.loyalty_enabled(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.loyalty_settings where restaurant_id = p_restaurant_id), false)
    and public.restaurant_ordering_entitled(p_restaurant_id);
$$;

create or replace function public.loyalty_offer(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s public.loyalty_settings; v_punch public.loyalty_programs; v_points public.loyalty_programs;
begin
  if not public.loyalty_enabled(p_restaurant_id) then
    return jsonb_build_object('enabled', false);
  end if;
  select * into v_s from public.loyalty_settings where restaurant_id = p_restaurant_id;
  select * into v_punch from public.loyalty_programs where restaurant_id = p_restaurant_id and kind = 'punch';
  select * into v_points from public.loyalty_programs where restaurant_id = p_restaurant_id and kind = 'points';
  return jsonb_build_object(
    'enabled', true,
    'default_earn', case
      when coalesce(v_punch.enabled, false) and not coalesce(v_points.enabled, false) then 'punch'
      when coalesce(v_points.enabled, false) and not coalesce(v_punch.enabled, false) then 'points'
      else coalesce(v_s.default_earn, 'punch') end,
    'punch', case when v_punch.id is null then null else jsonb_build_object(
      'enabled', v_punch.enabled, 'name', v_punch.name, 'stamps_required', v_punch.stamps_required,
      'qualify', v_punch.qualify) end,
    'points', case when v_points.id is null then null else jsonb_build_object(
      'enabled', v_points.enabled, 'name', v_points.name, 'earn_mode', v_points.earn_mode,
      'points_per_unit', v_points.points_per_unit) end
  );
end;
$$;

create or replace function public.loyalty_card_json(p_card public.loyalty_cards)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_r public.restaurants;
begin
  select * into v_r from public.restaurants where id = p_card.restaurant_id;
  return public.loyalty_offer(p_card.restaurant_id) || jsonb_build_object(
    'id', p_card.id,
    'token', p_card.token,
    'short_code', p_card.short_code,
    'punch_count', p_card.punch_count,
    'points_balance', p_card.points_balance,
    'has_recovery_phone', p_card.recovery_phone is not null,
    'recovery_hint', case when p_card.recovery_phone is null then null
      else '••••' || right(p_card.recovery_phone, 4) end,
    'restaurant', jsonb_build_object('id', v_r.id, 'name', v_r.name, 'logo_url', v_r.logo_url,
      'brand_color', v_r.brand_color, 'currency', v_r.currency),
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'program_kind', p.kind, 'points_cost', r.points_cost,
        'free_menu_item_id', r.free_menu_item_id, 'discount_kind', r.discount_kind,
        'discount_value', r.discount_value,
        'available', case
          when p.kind = 'punch' then p_card.punch_count >= coalesce(p.stamps_required, 0)
          else p_card.points_balance >= coalesce(r.points_cost, 0) end)
        order by p.kind, r.created_at)
      from public.loyalty_rewards r
      join public.loyalty_programs p on p.id = r.program_id
      where r.restaurant_id = p_card.restaurant_id and p.enabled), '[]'::jsonb)
  );
end;
$$;

create or replace function public.loyalty_find_card(p_restaurant_id uuid, p_token_or_code text)
returns public.loyalty_cards language plpgsql stable security definer set search_path = public as $$
declare v public.loyalty_cards; v_key text := trim(coalesce(p_token_or_code, ''));
begin
  if v_key = '' then raise exception 'Scan or type the loyalty card'; end if;
  if v_key ~* '/loyalty/' then
    v_key := substring(v_key from '/loyalty/([A-Za-z0-9]+)');
  end if;
  select * into v from public.loyalty_cards
  where restaurant_id = p_restaurant_id
    and (token = v_key or short_code = upper(v_key));
  if not found then raise exception 'That loyalty card was not found'; end if;
  return v;
end;
$$;

create or replace function public.loyalty_new_card(p_restaurant_id uuid)
returns public.loyalty_cards language plpgsql security definer set search_path = public as $$
declare v public.loyalty_cards; v_code text; i int;
begin
  if not public.loyalty_enabled(p_restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  for i in 1..12 loop
    v_code := public.loyalty_short_code();
    begin
      insert into public.loyalty_cards (restaurant_id, token, short_code)
      values (p_restaurant_id, encode(extensions.gen_random_bytes(16), 'hex'), v_code)
      returning * into v;
      insert into public.loyalty_events (restaurant_id, card_id, kind)
      values (p_restaurant_id, v.id, 'enroll');
      return v;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'Could not create a loyalty card';
end;
$$;

create or replace function public.award_loyalty_for_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_card public.loyalty_cards;
  v_settings public.loyalty_settings;
  v_program public.loyalty_programs;
  v_earn text;
  v_punches int := 0;
  v_points int := 0;
  v_match boolean;
  v_base numeric(12, 2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.loyalty_card_id is null then return; end if;
  if v_order.status in ('canceled', 'awaiting_payment', 'awaiting_acceptance') then return; end if;
  if not (v_order.payment_status = 'paid' or v_order.total = 0) then return; end if;
  if not public.loyalty_enabled(v_order.restaurant_id) then return; end if;
  if exists (select 1 from public.loyalty_events
             where order_id = p_order_id and kind in ('earn_punch', 'earn_points')) then
    return;
  end if;

  select * into v_card from public.loyalty_cards where id = v_order.loyalty_card_id for update;
  if not found then return; end if;
  select * into v_settings from public.loyalty_settings where restaurant_id = v_order.restaurant_id;
  v_earn := coalesce(v_order.loyalty_earn, v_settings.default_earn, 'punch');
  select * into v_program from public.loyalty_programs
    where restaurant_id = v_order.restaurant_id and kind = v_earn and enabled;
  if not found then
    select * into v_program from public.loyalty_programs
      where restaurant_id = v_order.restaurant_id and enabled
      order by case when kind = 'punch' then 0 else 1 end limit 1;
  end if;
  if not found then return; end if;

  if v_program.kind = 'punch' then
    v_match := v_program.qualify is distinct from 'items'
      or exists (
        select 1 from public.order_items i
        join public.loyalty_program_items f on f.menu_item_id = i.menu_item_id
        where i.order_id = p_order_id and i.kitchen_status <> 'voided' and f.program_id = v_program.id);
    if v_match and v_card.punch_count < coalesce(v_program.stamps_required, 0) then
      v_punches := 1;
    end if;
    update public.loyalty_cards
      set punch_count = punch_count + v_punches, updated_at = now()
      where id = v_card.id;
    insert into public.loyalty_events (restaurant_id, card_id, order_id, kind, program_kind, punches_delta)
    values (v_order.restaurant_id, v_card.id, p_order_id, 'earn_punch', 'punch', v_punches);
  else
    v_match := not exists (select 1 from public.loyalty_program_items where program_id = v_program.id)
      or exists (
        select 1 from public.order_items i
        join public.loyalty_program_items f on f.menu_item_id = i.menu_item_id
        where i.order_id = p_order_id and i.kitchen_status <> 'voided' and f.program_id = v_program.id);
    if v_match then
      if v_program.earn_mode = 'per_order' then
        v_points := greatest(floor(coalesce(v_program.points_per_unit, 0))::int, 0);
      else
        v_base := greatest(v_order.subtotal - v_order.discount, 0);
        v_points := greatest(floor(v_base * coalesce(v_program.points_per_unit, 0))::int, 0);
      end if;
    end if;
    update public.loyalty_cards
      set points_balance = points_balance + v_points, updated_at = now()
      where id = v_card.id;
    insert into public.loyalty_events (restaurant_id, card_id, order_id, kind, program_kind, points_delta)
    values (v_order.restaurant_id, v_card.id, p_order_id, 'earn_points', 'points', v_points);
  end if;
end;
$$;

-- ------------------------------------------------------------------
-- Totals: tax is on the amount after the loyalty discount.
-- ------------------------------------------------------------------

create or replace function public.recalc_order_totals(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_subtotal numeric(12, 2);
  v_discount numeric(12, 2);
  v_tax_bps int;
  v_tax numeric(12, 2);
  v_tip numeric(12, 2);
  v_restaurant uuid;
  v_taxable numeric(12, 2);
begin
  select restaurant_id, tip, discount into v_restaurant, v_tip, v_discount
  from public.orders where id = p_order_id;
  if v_restaurant is null then return; end if;

  select coalesce(sum(line_total), 0) into v_subtotal
  from public.order_items
  where order_id = p_order_id and kitchen_status <> 'voided';

  v_discount := least(greatest(coalesce(v_discount, 0), 0), v_subtotal);

  select coalesce(tax_rate_bps, 0) into v_tax_bps
  from public.restaurant_ordering_settings where restaurant_id = v_restaurant;

  v_taxable := v_subtotal - v_discount;
  v_tax := round(v_taxable * coalesce(v_tax_bps, 0) / 10000.0, 2);

  update public.orders
  set subtotal = v_subtotal, discount = v_discount, tax = v_tax,
      total = v_taxable + v_tax + coalesce(v_tip, 0), updated_at = now()
  where id = p_order_id;

  perform public.refresh_order_payment_status(p_order_id);
end;
$$;

create or replace function public.refresh_order_payment_status(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders;
  v_paid numeric(12, 2) := public.order_amount_paid(p_order_id);
begin
  update public.orders o
  set payment_status = case
        when v_paid > 0 and (v_paid >= o.total or o.status = 'completed') then 'paid'
        when v_paid > 0 then 'partial'
        when exists (select 1 from public.order_refunds r
          where r.order_id = o.id and r.status <> 'failed') then 'refunded'
        else 'unpaid'
      end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;
  perform public.award_loyalty_for_order(p_order_id);
  return v_order;
end;
$$;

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

create or replace function public.orders_award_loyalty()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' then
    perform public.award_loyalty_for_order(new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists orders_award_loyalty on public.orders;
create trigger orders_award_loyalty after update of status on public.orders
  for each row execute function public.orders_award_loyalty();

-- ------------------------------------------------------------------
-- Existing payloads gain discount and loyalty fields.
-- ------------------------------------------------------------------

create or replace function public.pos_order_json(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'order_number', o.order_number, 'source', o.source, 'status', o.status,
    'payment_status', o.payment_status, 'table_id', o.table_id,
    'table_label', (select label from public.floor_tables where id = o.table_id),
    'guest_label', o.guest_label, 'guest_count', o.guest_count, 'notes', o.notes,
    'subtotal', o.subtotal, 'discount', o.discount, 'tax', o.tax, 'tip', o.tip, 'total', o.total,
    'paid', p.net,
    'due', case when o.status in ('completed', 'canceled') then 0 else greatest(o.total - p.net, 0) end,
    'refund_due', greatest(p.net - case when o.status = 'canceled' then 0 else o.total end, 0),
    'created_at', o.created_at,
    'loyalty_card_id', o.loyalty_card_id, 'loyalty_earn', o.loyalty_earn,
    'loyalty', case when o.loyalty_card_id is null then null else (
      select jsonb_build_object('short_code', c.short_code, 'punch_count', c.punch_count,
        'points_balance', c.points_balance, 'token', c.token)
      from public.loyalty_cards c where c.id = o.loyalty_card_id) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'client_id', i.client_id, 'menu_item_id', i.menu_item_id, 'name', i.name,
        'qty', i.qty, 'unit_price', i.unit_price,
        'line_total', i.line_total, 'instructions', i.instructions, 'options', i.options,
        'round', i.round, 'kitchen_status', i.kitchen_status, 'started', i.started_at is not null)
        order by i.round, i.created_at)
      from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided'), '[]'::jsonb),
    'payments', public.order_payments_json(o.id))
  from public.orders o, lateral (select public.order_amount_paid(o.id) as net) p
  where o.id = p_order_id
$$;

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
    'discount', v_order.discount,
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
    'loyalty', public.loyalty_offer(v_r.id),
    'menus', coalesce((select jsonb_agg(public.order_menu_payload(m.*) order by m.name)
      from public.menus m where m.restaurant_id = v_r.id), '[]'::jsonb));
end;
$$;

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
  v_plan uuid;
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

  select id into v_plan from public.floor_plans
    where restaurant_id = v_rid order by created_at limit 1;

  return jsonb_build_object(
    'status', 'ok',
    'ordering_enabled', true,
    'mode', coalesce(v_settings.mode, 'hub_only'),
    'tax_rate_bps', coalesce(v_settings.tax_rate_bps, 0),
    'tip_prompts', coalesce(v_settings.tip_prompts, '[15,18,20]'::jsonb),
    'require_guest_name', coalesce(v_settings.require_guest_name, false),
    'accept_qr_orders', coalesce(v_settings.accept_qr_orders, true),
    'pay', public.guest_payment_options(v_rid),
    'loyalty', public.loyalty_offer(v_rid),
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
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'label', t.label, 'seat_count', t.seat_count
      ) order by t.sort_order, t.label)
      from public.floor_tables t
      where t.restaurant_id = v_rid
        and (v_plan is null or t.floor_plan_id = v_plan)
    ), '[]'::jsonb),
    'menus', v_menus
  );
end;
$$;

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
      'payment_status', v_order.payment_status, 'subtotal', v_order.subtotal, 'discount', v_order.discount,
      'tax', v_order.tax, 'tip', v_order.tip, 'total', v_order.total, 'guest_label', v_order.guest_label,
      'table_label', (select label from public.floor_tables where id = v_order.table_id),
      'submitted_at', v_order.submitted_at, 'paid', public.order_amount_paid(v_order.id),
      'loyalty_attached', v_order.loyalty_card_id is not null,
      'refunded', (select coalesce(sum(amount), 0) from public.order_refunds
        where order_id = v_order.id and status <> 'failed'),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'qty', qty,
          'line_total', line_total, 'instructions', instructions,
          'options', (select coalesce(jsonb_agg(e->>'name'), '[]'::jsonb) from jsonb_array_elements(options) e))
          order by round, created_at), '[]'::jsonb)
        from public.order_items where order_id = v_order.id and kitchen_status <> 'voided')),
    'pay', public.guest_payment_options(v_restaurant.id),
    'loyalty', public.loyalty_offer(v_restaurant.id),
    'restaurant', jsonb_build_object('id', v_restaurant.id, 'name', v_restaurant.name,
      'brand_color', v_restaurant.brand_color, 'currency', v_restaurant.currency));
end;
$$;

create or replace function public.service_start_checkout(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v public.payment_checkouts; v_account text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'awaiting_payment' then
    return jsonb_build_object('order_status', v_order.status);
  end if;
  if v_order.total <= 0 then raise exception 'There is nothing to pay by card'; end if;
  select * into v from public.payment_checkouts where order_id = p_order_id and status = 'open'
    and (session_id is not null or created_at > now() - interval '30 seconds')
  order by created_at desc limit 1;
  if v.id is null then
    select account_id into v_account from public.payment_accounts
    where restaurant_id = v_order.restaurant_id and charges_enabled and disconnected_at is null;
    if v_account is null then raise exception 'Card payment is not available right now'; end if;
    insert into public.payment_checkouts (order_id, restaurant_id, provider, account_id, amount, expires_at)
    values (p_order_id, v_order.restaurant_id, 'stripe', v_account, v_order.total, now() + interval '32 minutes')
    returning * into v;
  end if;
  return jsonb_build_object('order_status', v_order.status, 'checkout', to_jsonb(v),
    'order_number', v_order.order_number, 'tax', v_order.tax, 'tip', v_order.tip, 'total', v_order.total,
    'discount', v_order.discount,
    'restaurant', (select jsonb_build_object('id', id, 'name', name, 'currency', currency)
      from public.restaurants where id = v_order.restaurant_id),
    'items', (select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit_price', unit_price,
        'options', (select string_agg(e->>'name', ', ') from jsonb_array_elements(options) e)) order by created_at)
      from public.order_items where order_id = p_order_id and kitchen_status <> 'voided'));
end;
$$;

create or replace function public.get_sales_report(p_restaurant_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text; v_start timestamptz; v_end timestamptz; v_unit text; v jsonb;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a start date before the end date'; end if;
  if p_to - p_from > 366 then raise exception 'Choose a year or less'; end if;
  v_start := public.restaurant_day_start(p_restaurant_id, p_from);
  v_end := public.restaurant_day_start(p_restaurant_id, p_to + 1);
  select timezone into v_tz from public.restaurants where id = p_restaurant_id;
  v_unit := case when p_from = p_to then 'hour' when p_to - p_from <= 92 then 'day' else 'month' end;

  with sales as materialized (
    select o.id, o.source, o.subtotal, o.discount, o.tax, o.tip,
      date_trunc(v_unit, o.created_at at time zone v_tz) as bucket
    from public.orders o
    where o.restaurant_id = p_restaurant_id and o.created_at >= v_start and o.created_at < v_end
      and o.status not in ('canceled', 'awaiting_payment', 'awaiting_acceptance')
      and (o.status <> 'open' or o.payment_status in ('partial', 'paid'))
      and exists (select 1 from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided')
  ),
  money as materialized (
    select p.method, p.amount as paid, 0::numeric as refunded, 1 as payments
    from public.order_payments p
    where p.restaurant_id = p_restaurant_id and p.status = 'succeeded'
      and p.created_at >= v_start and p.created_at < v_end
    union all
    select p.method, 0, r.amount, 0
    from public.order_refunds r join public.order_payments p on p.id = r.payment_id
    where r.restaurant_id = p_restaurant_id and r.status <> 'failed'
      and r.created_at >= v_start and r.created_at < v_end
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'unit', v_unit, 'timezone', v_tz,
    'sales', (select coalesce(sum(subtotal), 0) from sales),
    'discounts', (select coalesce(sum(discount), 0) from sales),
    'orders', (select count(*) from sales),
    'tax', (select coalesce(sum(tax), 0) from sales),
    'tips', (select coalesce(sum(tip), 0) from sales),
    'paid', (select coalesce(sum(paid), 0) from money),
    'refunds', (select coalesce(sum(refunded), 0) from money),
    'over_time', (
      select jsonb_agg(jsonb_build_object('start', to_char(b.bucket, 'YYYY-MM-DD"T"HH24:MI'),
        'sales', coalesce(s.sales, 0), 'orders', coalesce(s.orders, 0)) order by b.bucket)
      from generate_series(date_trunc(v_unit, p_from::timestamp), p_to::timestamp + interval '23 hours',
        ('1 ' || v_unit)::interval) as b(bucket)
      left join (select bucket, sum(subtotal) as sales, count(*) as orders from sales group by bucket) s using (bucket)),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'orders', orders, 'sales', total) order by total desc)
      from (select source, count(*) as orders, sum(subtotal) as total from sales group by source) x), '[]'::jsonb),
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object('method', method, 'payments', payments, 'paid', paid, 'refunded', refunded) order by paid desc, method)
      from (select method, sum(payments) as payments, sum(paid) as paid, sum(refunded) as refunded from money group by method) x), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'sales', total) order by qty desc, total desc, name)
      from (select i.name, sum(i.qty) as qty, sum(i.line_total) as total
            from public.order_items i join sales s on s.id = i.order_id
            where i.kitchen_status <> 'voided'
            group by i.name order by 2 desc, 3 desc, 1 limit 100) x), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- ------------------------------------------------------------------
-- Guest orders can carry a loyalty card.
-- ------------------------------------------------------------------

drop function if exists public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric, text, uuid);

create or replace function public.submit_guest_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_table_id uuid default null,
  p_table_token text default null,
  p_guest_label text default null,
  p_notes text default '',
  p_tip numeric default 0,
  p_payment text default 'counter',
  p_client_id uuid default null,
  p_loyalty_token text default null,
  p_loyalty_earn text default null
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
  v_card boolean := p_payment is not distinct from 'card';
  v_pay jsonb;
  v_loyalty public.loyalty_cards;
  v_earn text;
begin
  if p_client_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
    select * into v_order from public.orders
    where restaurant_id = p_restaurant_id and client_id = p_client_id and source = 'qr';
    if found then return jsonb_build_object('status', 'ok', 'order', to_jsonb(v_order)); end if;
  end if;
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

  v_pay := public.guest_payment_options(p_restaurant_id);
  if v_card and not (v_pay->>'card')::boolean then
    raise exception 'Card payment is not available right now. Please pay at the counter';
  elsif not v_card and not (v_pay->>'counter')::boolean then
    raise exception 'Please pay by card to place this order';
  end if;

  if nullif(trim(coalesce(p_loyalty_token, '')), '') is not null then
    if not public.loyalty_enabled(p_restaurant_id) then raise exception 'Loyalty is turned off'; end if;
    v_loyalty := public.loyalty_find_card(p_restaurant_id, p_loyalty_token);
    v_earn := public.loyalty_offer(p_restaurant_id)->>'default_earn';
    if p_loyalty_earn in ('punch', 'points') then v_earn := p_loyalty_earn; end if;
  end if;

  v_wait := v_card or public.guest_order_waits(p_restaurant_id);
  if v_card and (select count(*) from public.orders
       where restaurant_id = p_restaurant_id and status = 'awaiting_payment') >= 200 then
    raise exception 'Too many orders are being paid right now. Please ask staff for help';
  end if;
  if v_wait and not v_card and ((p_table_id is not null and (select count(*) from public.orders
       where table_id = p_table_id and status = 'awaiting_acceptance') >= 5)
     or (select count(*) from public.orders
       where restaurant_id = p_restaurant_id and status = 'awaiting_acceptance') >= 50) then
    raise exception 'There are already orders waiting. Please ask staff for help';
  end if;

  v_num := public.next_order_number(p_restaurant_id);

  insert into public.orders (
    restaurant_id, order_number, source, client_id, table_id, guest_label, notes, tip, status, submitted_at,
    loyalty_card_id, loyalty_earn
  ) values (
    p_restaurant_id,
    v_num,
    'qr',
    p_client_id,
    p_table_id,
    nullif(trim(coalesce(p_guest_label, '')), ''),
    coalesce(p_notes, ''),
    greatest(coalesce(p_tip, 0), 0),
    case when v_card then 'awaiting_payment' when v_wait then 'awaiting_acceptance'
      when coalesce(v_settings.auto_send_to_kitchen, true) then 'in_kitchen' else 'submitted' end,
    case when v_wait then null else now() end,
    v_loyalty.id,
    case when v_loyalty.id is null then null else v_earn end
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

  if p_table_id is not null and not v_card then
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
-- Guest card
-- ------------------------------------------------------------------

create or replace function public.get_loyalty_offer(p_restaurant_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.loyalty_offer(p_restaurant_id);
$$;

create or replace function public.loyalty_issue_card(p_restaurant_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return public.loyalty_card_json(public.loyalty_new_card(p_restaurant_id));
end;
$$;

create or replace function public.get_loyalty_card(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.loyalty_cards;
begin
  select * into v from public.loyalty_cards where token = trim(coalesce(p_token, ''));
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  return jsonb_build_object('status', 'ok') || public.loyalty_card_json(v);
end;
$$;

create or replace function public.loyalty_set_recovery_phone(p_token text, p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.loyalty_cards; v_phone text := public.loyalty_phone(p_phone);
begin
  select * into v from public.loyalty_cards where token = trim(coalesce(p_token, ''));
  if not found then raise exception 'That loyalty card was not found'; end if;
  if v_phone is null or length(v_phone) < 7 or length(v_phone) > 15 then
    raise exception 'Enter a phone number';
  end if;
  if exists (select 1 from public.loyalty_cards
             where restaurant_id = v.restaurant_id and recovery_phone = v_phone and id <> v.id) then
    raise exception 'That phone number is already on another card';
  end if;
  update public.loyalty_cards set recovery_phone = v_phone, updated_at = now() where id = v.id
  returning * into v;
  return jsonb_build_object('status', 'ok') || public.loyalty_card_json(v);
end;
$$;

create or replace function public.loyalty_recover_card(p_restaurant_id uuid, p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.loyalty_cards; v_phone text := public.loyalty_phone(p_phone);
begin
  if not public.loyalty_enabled(p_restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  if v_phone is null or length(v_phone) < 7 then raise exception 'Enter a phone number'; end if;
  insert into public.loyalty_recover_attempts (restaurant_id, phone) values (p_restaurant_id, v_phone);
  if (select count(*) from public.loyalty_recover_attempts
      where restaurant_id = p_restaurant_id and phone = v_phone
        and created_at > now() - interval '1 hour') > 8 then
    raise exception 'Too many tries. Wait a bit and try again';
  end if;
  select * into v from public.loyalty_cards
    where restaurant_id = p_restaurant_id and recovery_phone = v_phone;
  if not found then raise exception 'No card uses that phone number'; end if;
  insert into public.loyalty_events (restaurant_id, card_id, kind) values (p_restaurant_id, v.id, 'recover');
  return jsonb_build_object('status', 'ok') || public.loyalty_card_json(v);
end;
$$;

create or replace function public.loyalty_claim_order(p_token text, p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_card public.loyalty_cards; v_order public.orders;
begin
  select * into v_card from public.loyalty_cards where token = trim(coalesce(p_token, ''));
  if not found then raise exception 'That loyalty card was not found'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.restaurant_id <> v_card.restaurant_id then
    raise exception 'order not found';
  end if;
  if v_order.loyalty_card_id is not null and v_order.loyalty_card_id <> v_card.id then
    raise exception 'This order already has a loyalty card';
  end if;
  if v_order.status = 'canceled' then raise exception 'This order was canceled'; end if;
  update public.orders
    set loyalty_card_id = v_card.id,
        loyalty_earn = coalesce(loyalty_earn, public.loyalty_offer(v_card.restaurant_id)->>'default_earn'),
        updated_at = now()
    where id = v_order.id;
  perform public.award_loyalty_for_order(v_order.id);
  return jsonb_build_object('status', 'ok') || public.loyalty_card_json(v_card);
end;
$$;

-- ------------------------------------------------------------------
-- Terminal
-- ------------------------------------------------------------------

create or replace function public.pos_lookup_loyalty(p_device text, p_session text, p_token_or_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_device public.pos_devices := public.pos_device(p_device);
begin
  perform public.pos_session_staff(v_device, p_session);
  if not public.loyalty_enabled(v_device.restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  return public.loyalty_card_json(public.loyalty_find_card(v_device.restaurant_id, p_token_or_code));
end;
$$;

create or replace function public.pos_attach_loyalty(
  p_device text, p_session text, p_order_id uuid, p_token_or_code text, p_earn text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_order public.orders;
  v_card public.loyalty_cards;
  v_earn text;
begin
  perform public.pos_session_staff(v_device, p_session);
  if not public.loyalty_enabled(v_device.restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  select * into v_order from public.orders
    where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status in ('canceled', 'completed') then raise exception 'This order is closed'; end if;
  if v_order.payment_status = 'paid' then raise exception 'This order is already paid'; end if;
  v_card := public.loyalty_find_card(v_device.restaurant_id, p_token_or_code);
  v_earn := public.loyalty_offer(v_device.restaurant_id)->>'default_earn';
  if p_earn in ('punch', 'points') then v_earn := p_earn; end if;
  update public.orders set loyalty_card_id = v_card.id, loyalty_earn = v_earn, updated_at = now()
    where id = v_order.id;
  perform public.award_loyalty_for_order(v_order.id);
  return public.pos_order_json(v_order.id);
end;
$$;

create or replace function public.pos_issue_loyalty(
  p_device text, p_session text, p_order_id uuid, p_earn text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_card public.loyalty_cards;
begin
  perform public.pos_session_staff(v_device, p_session);
  v_card := public.loyalty_new_card(v_device.restaurant_id);
  return public.pos_attach_loyalty(p_device, p_session, p_order_id, v_card.token, p_earn)
    || jsonb_build_object('issued', public.loyalty_card_json(v_card));
end;
$$;

create or replace function public.pos_redeem_reward(
  p_device text, p_session text, p_order_id uuid, p_reward_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_order public.orders;
  v_card public.loyalty_cards;
  v_reward public.loyalty_rewards;
  v_program public.loyalty_programs;
  v_item record;
  v_discount numeric(12, 2) := 0;
  v_round int;
begin
  if not public.loyalty_enabled(v_device.restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  select * into v_order from public.orders
    where id = p_order_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.loyalty_card_id is null then raise exception 'Scan the loyalty card first'; end if;
  if v_order.status in ('canceled', 'completed') or v_order.payment_status = 'paid' then
    raise exception 'Redeem the reward before this order is paid';
  end if;
  if exists (select 1 from public.loyalty_events where order_id = p_order_id and kind = 'redeem') then
    raise exception 'This order already used a reward';
  end if;
  select * into v_card from public.loyalty_cards where id = v_order.loyalty_card_id for update;
  select * into v_reward from public.loyalty_rewards
    where id = p_reward_id and restaurant_id = v_device.restaurant_id;
  if not found then raise exception 'That reward is not available'; end if;
  select * into v_program from public.loyalty_programs where id = v_reward.program_id and enabled;
  if not found then raise exception 'That reward is not available'; end if;

  if v_program.kind = 'punch' then
    if v_card.punch_count < coalesce(v_program.stamps_required, 0) then
      raise exception 'This card is not full yet';
    end if;
  elsif v_card.points_balance < coalesce(v_reward.points_cost, 0) then
    raise exception 'Not enough points';
  end if;

  if v_reward.free_menu_item_id is not null then
    select i.id, i.name into v_item
    from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    where i.id = v_reward.free_menu_item_id and m.restaurant_id = v_device.restaurant_id and i.available;
    if not found then raise exception 'That free item is not on the menu right now'; end if;
    select coalesce(max(round), 1) into v_round from public.order_items where order_id = v_order.id;
    insert into public.order_items (
      order_id, menu_item_id, name, unit_price, qty, line_total, kitchen_status, round, loyalty_reward_id)
    values (
      v_order.id, v_item.id, v_item.name, 0, 1, 0,
      case when v_order.status in ('open', 'awaiting_acceptance', 'awaiting_payment') then 'queued' else 'firing' end,
      v_round, v_reward.id);
  end if;

  if v_reward.discount_kind = 'percent' then
    v_discount := round(v_order.subtotal * v_reward.discount_value / 100.0, 2);
  elsif v_reward.discount_kind = 'amount' then
    v_discount := v_reward.discount_value;
  end if;
  v_discount := least(greatest(v_discount, 0), v_order.subtotal + case when v_reward.free_menu_item_id is null then 0 else 0 end);

  if v_discount > 0 then
    update public.orders set discount = v_discount, discount_reward_id = v_reward.id where id = v_order.id;
  end if;

  if v_program.kind = 'punch' then
    update public.loyalty_cards set punch_count = 0, updated_at = now() where id = v_card.id;
  else
    update public.loyalty_cards
      set points_balance = points_balance - v_reward.points_cost, updated_at = now()
      where id = v_card.id;
  end if;

  insert into public.loyalty_events (
    restaurant_id, card_id, order_id, kind, program_kind, punches_delta, points_delta, reward_id, staff_id)
  values (
    v_device.restaurant_id, v_card.id, v_order.id, 'redeem', v_program.kind,
    case when v_program.kind = 'punch' then -v_card.punch_count else 0 end,
    case when v_program.kind = 'points' then -v_reward.points_cost else 0 end,
    v_reward.id, v_staff.id);

  perform public.recalc_order_totals(v_order.id);
  return public.pos_order_json(v_order.id);
end;
$$;

create or replace function public.pos_adjust_loyalty(
  p_device text, p_session text, p_card_id uuid, p_punches int, p_points int, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices := public.pos_device(p_device);
  v_staff public.pos_staff := public.pos_session_staff(v_device, p_session);
  v_card public.loyalty_cards;
begin
  if v_staff.role <> 'manager' then raise exception 'A manager needs to do this'; end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'That loyalty card was not found'; end if;
  update public.loyalty_cards
    set punch_count = greatest(punch_count + coalesce(p_punches, 0), 0),
        points_balance = greatest(points_balance + coalesce(p_points, 0), 0),
        updated_at = now()
    where id = v_card.id
    returning * into v_card;
  insert into public.loyalty_events (restaurant_id, card_id, kind, punches_delta, points_delta, staff_id, note)
  values (v_device.restaurant_id, v_card.id, 'adjust', coalesce(p_punches, 0), coalesce(p_points, 0),
    v_staff.id, left(coalesce(p_note, ''), 200));
  return public.loyalty_card_json(v_card);
end;
$$;

-- ------------------------------------------------------------------
-- Owner
-- ------------------------------------------------------------------

create or replace function public.loyalty_can_edit(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.user_restaurant_role(p_restaurant_id) in ('owner', 'operator');
$$;

create or replace function public.save_loyalty_settings(
  p_restaurant_id uuid, p_enabled boolean, p_default_earn text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.loyalty_can_edit(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_default_earn is not null and p_default_earn not in ('punch', 'points') then
    raise exception 'Choose punches or points';
  end if;
  insert into public.loyalty_settings (restaurant_id, enabled, default_earn, updated_at)
  values (p_restaurant_id, coalesce(p_enabled, false), coalesce(p_default_earn, 'punch'), now())
  on conflict (restaurant_id) do update
    set enabled = excluded.enabled,
        default_earn = coalesce(p_default_earn, public.loyalty_settings.default_earn),
        updated_at = now();
  insert into public.loyalty_programs (restaurant_id, kind, name, stamps_required, qualify)
  values (p_restaurant_id, 'punch', 'Punch card', 9, 'visit')
  on conflict (restaurant_id, kind) do nothing;
  insert into public.loyalty_programs (restaurant_id, kind, name, earn_mode, points_per_unit)
  values (p_restaurant_id, 'points', 'Points', 'per_dollar', 1)
  on conflict (restaurant_id, kind) do nothing;
  return public.get_loyalty_setup(p_restaurant_id);
end;
$$;

create or replace function public.save_loyalty_program(
  p_restaurant_id uuid, p_kind text, p_enabled boolean, p_name text,
  p_stamps int default null, p_qualify text default null,
  p_earn_mode text default null, p_points_per_unit numeric default null,
  p_item_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.loyalty_programs;
begin
  if not public.loyalty_can_edit(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_kind not in ('punch', 'points') then raise exception 'Unknown program'; end if;
  insert into public.loyalty_programs (restaurant_id, kind, name)
  values (p_restaurant_id, p_kind, coalesce(nullif(trim(p_name), ''), case when p_kind = 'punch' then 'Punch card' else 'Points' end))
  on conflict (restaurant_id, kind) do update set updated_at = now();
  update public.loyalty_programs set
    enabled = coalesce(p_enabled, enabled),
    name = coalesce(nullif(trim(p_name), ''), name),
    stamps_required = case when p_kind = 'punch' then coalesce(p_stamps, stamps_required, 9) else stamps_required end,
    qualify = case when p_kind = 'punch' then coalesce(p_qualify, qualify, 'visit') else qualify end,
    earn_mode = case when p_kind = 'points' then coalesce(p_earn_mode, earn_mode, 'per_dollar') else earn_mode end,
    points_per_unit = case when p_kind = 'points' then coalesce(p_points_per_unit, points_per_unit, 1) else points_per_unit end,
    updated_at = now()
  where restaurant_id = p_restaurant_id and kind = p_kind
  returning * into v;
  if p_kind = 'punch' and (v.stamps_required is null or v.stamps_required not between 2 and 20) then
    raise exception 'A punch card needs 2 to 20 stamps';
  end if;
  if p_item_ids is not null then
    delete from public.loyalty_program_items where program_id = v.id;
    insert into public.loyalty_program_items (program_id, menu_item_id)
    select v.id, i.id from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    where m.restaurant_id = p_restaurant_id and i.id = any (p_item_ids);
  end if;
  return public.get_loyalty_setup(p_restaurant_id);
end;
$$;

create or replace function public.save_loyalty_reward(
  p_restaurant_id uuid, p_program_kind text, p_id uuid, p_name text,
  p_points_cost int default null, p_free_menu_item_id uuid default null,
  p_discount_kind text default null, p_discount_value numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_program public.loyalty_programs; v_id uuid;
begin
  if not public.loyalty_can_edit(p_restaurant_id) then raise exception 'not authorized'; end if;
  select * into v_program from public.loyalty_programs
    where restaurant_id = p_restaurant_id and kind = p_program_kind;
  if not found then raise exception 'Save the program first'; end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then raise exception 'Name the reward'; end if;
  if p_free_menu_item_id is null and p_discount_kind is null then
    raise exception 'Give a free item, money off, or both';
  end if;
  if p_program_kind = 'points' and coalesce(p_points_cost, 0) <= 0 then
    raise exception 'Set how many points this reward costs';
  end if;
  if p_id is null then
    if p_program_kind = 'punch' and exists (select 1 from public.loyalty_rewards where program_id = v_program.id) then
      raise exception 'A punch card has one reward';
    end if;
    insert into public.loyalty_rewards (
      restaurant_id, program_id, name, points_cost, free_menu_item_id, discount_kind, discount_value)
    values (p_restaurant_id, v_program.id, trim(p_name),
      case when p_program_kind = 'points' then p_points_cost end,
      p_free_menu_item_id, p_discount_kind, p_discount_value)
    returning id into v_id;
  else
    update public.loyalty_rewards set
      name = trim(p_name),
      points_cost = case when p_program_kind = 'points' then p_points_cost end,
      free_menu_item_id = p_free_menu_item_id,
      discount_kind = p_discount_kind,
      discount_value = p_discount_value
    where id = p_id and restaurant_id = p_restaurant_id
    returning id into v_id;
    if v_id is null then raise exception 'That reward was not found'; end if;
  end if;
  return public.get_loyalty_setup(p_restaurant_id);
end;
$$;

create or replace function public.delete_loyalty_reward(p_restaurant_id uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.loyalty_can_edit(p_restaurant_id) then raise exception 'not authorized'; end if;
  delete from public.loyalty_rewards where id = p_id and restaurant_id = p_restaurant_id;
  return public.get_loyalty_setup(p_restaurant_id);
end;
$$;

create or replace function public.get_loyalty_setup(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return jsonb_build_object(
    'settings', coalesce((select to_jsonb(s) from public.loyalty_settings s where restaurant_id = p_restaurant_id),
      jsonb_build_object('restaurant_id', p_restaurant_id, 'enabled', false, 'default_earn', 'punch')),
    'programs', coalesce((
      select jsonb_agg(to_jsonb(p) || jsonb_build_object(
        'item_ids', coalesce((select jsonb_agg(menu_item_id) from public.loyalty_program_items i where i.program_id = p.id), '[]'::jsonb),
        'rewards', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.loyalty_rewards r where r.program_id = p.id), '[]'::jsonb)
      ) order by p.kind)
      from public.loyalty_programs p where p.restaurant_id = p_restaurant_id), '[]'::jsonb)
  );
end;
$$;

create or replace function public.list_loyalty_cards(p_restaurant_id uuid, p_query text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := trim(coalesce(p_query, '')); v_phone text := public.loyalty_phone(p_query);
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'short_code', c.short_code, 'punch_count', c.punch_count,
      'points_balance', c.points_balance, 'recovery_phone', c.recovery_phone,
      'created_at', c.created_at) order by c.updated_at desc)
    from public.loyalty_cards c
    where c.restaurant_id = p_restaurant_id
      and (v_q = '' or c.short_code = upper(v_q) or c.token = v_q
        or (v_phone is not null and c.recovery_phone = v_phone))
    limit 50), '[]'::jsonb);
end;
$$;

create or replace function public.get_loyalty_card_history(p_restaurant_id uuid, p_card_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if not exists (select 1 from public.loyalty_cards where id = p_card_id and restaurant_id = p_restaurant_id) then
    raise exception 'That loyalty card was not found';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'kind', e.kind, 'program_kind', e.program_kind, 'punches_delta', e.punches_delta,
      'points_delta', e.points_delta, 'note', e.note, 'created_at', e.created_at,
      'order_id', e.order_id) order by e.created_at desc)
    from public.loyalty_events e where e.card_id = p_card_id), '[]'::jsonb);
end;
$$;

create or replace function public.adjust_loyalty_card(
  p_restaurant_id uuid, p_card_id uuid, p_punches int, p_points int, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_card public.loyalty_cards;
begin
  if not public.loyalty_can_edit(p_restaurant_id) then raise exception 'not authorized'; end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and restaurant_id = p_restaurant_id for update;
  if not found then raise exception 'That loyalty card was not found'; end if;
  update public.loyalty_cards
    set punch_count = greatest(punch_count + coalesce(p_punches, 0), 0),
        points_balance = greatest(points_balance + coalesce(p_points, 0), 0),
        updated_at = now()
    where id = v_card.id;
  insert into public.loyalty_events (restaurant_id, card_id, kind, punches_delta, points_delta, note)
  values (p_restaurant_id, p_card_id, 'adjust', coalesce(p_punches, 0), coalesce(p_points, 0),
    left(coalesce(p_note, ''), 200));
  return public.list_loyalty_cards(p_restaurant_id, v_card.short_code);
end;
$$;

-- ------------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------------

revoke all on function
  public.loyalty_phone(text), public.loyalty_short_code(), public.loyalty_enabled(uuid),
  public.loyalty_offer(uuid), public.loyalty_card_json(public.loyalty_cards),
  public.loyalty_find_card(uuid, text), public.loyalty_new_card(uuid),
  public.award_loyalty_for_order(uuid), public.orders_award_loyalty(),
  public.loyalty_can_edit(uuid)
from public, anon, authenticated;

revoke all on function
  public.get_loyalty_offer(uuid), public.loyalty_issue_card(uuid), public.get_loyalty_card(text),
  public.loyalty_set_recovery_phone(text, text), public.loyalty_recover_card(uuid, text),
  public.loyalty_claim_order(text, uuid),
  public.pos_lookup_loyalty(text, text, text),
  public.pos_attach_loyalty(text, text, uuid, text, text),
  public.pos_issue_loyalty(text, text, uuid, text),
  public.pos_redeem_reward(text, text, uuid, uuid),
  public.pos_adjust_loyalty(text, text, uuid, int, int, text),
  public.save_loyalty_settings(uuid, boolean, text),
  public.save_loyalty_program(uuid, text, boolean, text, int, text, text, numeric, uuid[]),
  public.save_loyalty_reward(uuid, text, uuid, text, int, uuid, text, numeric),
  public.delete_loyalty_reward(uuid, uuid),
  public.get_loyalty_setup(uuid), public.list_loyalty_cards(uuid, text),
  public.get_loyalty_card_history(uuid, uuid),
  public.adjust_loyalty_card(uuid, uuid, int, int, text),
  public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric, text, uuid, text, text)
from public, anon, authenticated;

grant execute on function
  public.get_loyalty_offer(uuid), public.loyalty_issue_card(uuid), public.get_loyalty_card(text),
  public.loyalty_set_recovery_phone(text, text), public.loyalty_recover_card(uuid, text),
  public.loyalty_claim_order(text, uuid),
  public.pos_lookup_loyalty(text, text, text),
  public.pos_attach_loyalty(text, text, uuid, text, text),
  public.pos_issue_loyalty(text, text, uuid, text),
  public.pos_redeem_reward(text, text, uuid, uuid),
  public.pos_adjust_loyalty(text, text, uuid, int, int, text),
  public.submit_guest_order(uuid, jsonb, uuid, text, text, text, numeric, text, uuid, text, text),
  public.get_ordering_context(uuid, text), public.get_guest_order_status(uuid),
  public.pos_bootstrap(text)
to anon, authenticated;

grant execute on function
  public.save_loyalty_settings(uuid, boolean, text),
  public.save_loyalty_program(uuid, text, boolean, text, int, text, text, numeric, uuid[]),
  public.save_loyalty_reward(uuid, text, uuid, text, int, uuid, text, numeric),
  public.delete_loyalty_reward(uuid, uuid),
  public.get_loyalty_setup(uuid), public.list_loyalty_cards(uuid, text),
  public.get_loyalty_card_history(uuid, uuid),
  public.adjust_loyalty_card(uuid, uuid, int, int, text)
to authenticated;

grant execute on function public.recalc_order_totals(uuid), public.refresh_order_payment_status(uuid),
  public.award_loyalty_for_order(uuid), public.enqueue_order_prints(uuid, text, int),
  public.service_start_checkout(uuid), public.get_sales_report(uuid, date, date)
to service_role;

grant execute on function public.get_sales_report(uuid, date, date) to authenticated;
