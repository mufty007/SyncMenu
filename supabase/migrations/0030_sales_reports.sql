-- SyncMenu migration 0030 — sales reports and the end-of-day cash count.
-- Run after 0029_guest_order_details.sql.
--
-- Sales, tax and tips belong to the day an order was placed. Payments and
-- refunds belong to the day they happened, so the two can differ.

-- ------------------------------------------------------------------
-- Which day is "today" at the restaurant
-- ------------------------------------------------------------------

alter table public.restaurants add column timezone text;

create or replace function public.check_restaurant_timezone()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.timezone is not null and not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  return new;
end;
$$;
create trigger restaurants_check_timezone_insert before insert on public.restaurants
  for each row when (new.timezone is not null) execute function public.check_restaurant_timezone();
create trigger restaurants_check_timezone_update before update of timezone on public.restaurants
  for each row when (new.timezone is distinct from old.timezone) execute function public.check_restaurant_timezone();

-- Operators can't edit the restaurant itself, but they do open Reports.
create or replace function public.set_restaurant_timezone(p_restaurant_id uuid, p_timezone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_timezone is null then raise exception 'Choose a time zone'; end if;
  update public.restaurants set timezone = p_timezone where id = p_restaurant_id;
end;
$$;

-- The moment a day starts at the restaurant. Private: callers check access.
create or replace function public.restaurant_day_start(p_restaurant_id uuid, p_day date)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare v_tz text;
begin
  select timezone into v_tz from public.restaurants where id = p_restaurant_id;
  if v_tz is null then raise exception 'Set the restaurant''s time zone first'; end if;
  return p_day::timestamp at time zone v_tz;
end;
$$;

create index orders_restaurant_created_idx on public.orders (restaurant_id, created_at);
create index order_payments_restaurant_created_idx on public.order_payments (restaurant_id, created_at);
create index order_refunds_restaurant_created_idx on public.order_refunds (restaurant_id, created_at);

-- ------------------------------------------------------------------
-- Sales report. Both dates are included.
-- ------------------------------------------------------------------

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

  -- Not sales: canceled orders, guest orders nobody accepted or paid for yet,
  -- and tickets that were neither sent nor paid.
  with sales as materialized (
    select o.id, o.source, o.subtotal, o.tax, o.tip, date_trunc(v_unit, o.created_at at time zone v_tz) as bucket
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
    'orders', (select count(*) from sales),
    'tax', (select coalesce(sum(tax), 0) from sales),
    -- The order's tip already contains the tips stored on its payments.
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
-- End-of-day cash count. Counting again adds a row, so the history stays.
-- ------------------------------------------------------------------

create table public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  business_day date not null,
  opening numeric(12, 2) not null check (opening >= 0),
  cash_paid numeric(12, 2) not null,
  cash_refunded numeric(12, 2) not null,
  expected numeric(12, 2) generated always as (opening + cash_paid - cash_refunded) stored,
  counted numeric(12, 2) not null check (counted >= 0),
  difference numeric(12, 2) generated always as (counted - (opening + cash_paid - cash_refunded)) stored,
  note text not null default '',
  counted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index cash_counts_day_idx on public.cash_counts (restaurant_id, business_day, created_at desc);

-- Read and written only through the functions below.
alter table public.cash_counts enable row level security;
revoke all on public.cash_counts from public, anon, authenticated;

create or replace function public.get_cash_day(p_restaurant_id uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_start timestamptz; v_end timestamptz;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_day is null then raise exception 'Choose a day'; end if;
  v_start := public.restaurant_day_start(p_restaurant_id, p_day);
  v_end := public.restaurant_day_start(p_restaurant_id, p_day + 1);
  return jsonb_build_object(
    'day', p_day,
    'cash_paid', (select coalesce(sum(amount), 0) from public.order_payments
      where restaurant_id = p_restaurant_id and method = 'cash' and status = 'succeeded'
        and created_at >= v_start and created_at < v_end),
    'cash_refunded', (select coalesce(sum(r.amount), 0)
      from public.order_refunds r join public.order_payments p on p.id = r.payment_id
      where r.restaurant_id = p_restaurant_id and p.method = 'cash' and r.status <> 'failed'
        and r.created_at >= v_start and r.created_at < v_end),
    -- Most places start with the same float every day.
    'last_opening', (select opening from public.cash_counts
      where restaurant_id = p_restaurant_id and business_day <= p_day
      order by business_day desc, created_at desc limit 1),
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'opening', c.opening, 'cash_paid', c.cash_paid,
        'cash_refunded', c.cash_refunded, 'expected', c.expected, 'counted', c.counted,
        'difference', c.difference, 'note', c.note, 'counted_by', u.email, 'created_at', c.created_at)
        order by c.created_at desc)
      from public.cash_counts c left join auth.users u on u.id = c.counted_by
      where c.restaurant_id = p_restaurant_id and c.business_day = p_day), '[]'::jsonb));
end;
$$;

create or replace function public.save_cash_count(
  p_restaurant_id uuid, p_day date, p_opening numeric, p_counted numeric, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb := public.get_cash_day(p_restaurant_id, p_day);
begin
  if p_opening is null or p_opening < 0 or p_counted is null or p_counted < 0 then
    raise exception 'Enter the opening cash and the cash you counted';
  end if;
  if public.restaurant_day_start(p_restaurant_id, p_day) > now() then
    raise exception 'That day hasn''t started yet';
  end if;
  insert into public.cash_counts (restaurant_id, business_day, opening, cash_paid, cash_refunded, counted, note, counted_by, created_at)
  values (p_restaurant_id, p_day, round(p_opening, 2), (v->>'cash_paid')::numeric, (v->>'cash_refunded')::numeric,
    round(p_counted, 2), left(trim(coalesce(p_note, '')), 200), auth.uid(), clock_timestamp());
  return public.get_cash_day(p_restaurant_id, p_day);
end;
$$;

revoke all on function public.check_restaurant_timezone(), public.restaurant_day_start(uuid, date),
  public.set_restaurant_timezone(uuid, text), public.get_sales_report(uuid, date, date),
  public.get_cash_day(uuid, date), public.save_cash_count(uuid, date, numeric, numeric, text)
  from public, anon, authenticated;
grant execute on function public.set_restaurant_timezone(uuid, text), public.get_sales_report(uuid, date, date),
  public.get_cash_day(uuid, date), public.save_cash_count(uuid, date, numeric, numeric, text) to authenticated;
