-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
\set other '''b0000000-0000-0000-0000-000000000001'''
create function t.r(f date, u date default null) returns jsonb language sql as
  $$ select get_sales_report('a0000000-0000-0000-0000-000000000001', f, coalesce(u, f)) $$;
-- One order with one line. New York is UTC-4 in June.
create function t.ord(n int, at timestamptz, sub numeric, tip numeric default 0, st text default 'completed',
  pay text default 'paid', src text default 'pos', item text default 'Burger', qty int default 1) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into orders (restaurant_id, order_number, source, status, payment_status, subtotal, tax, tip, total, created_at)
  values ('a0000000-0000-0000-0000-000000000001', n, src, st, pay, sub, round(sub * 0.1, 2), tip, sub + round(sub * 0.1, 2) + tip, at) returning id into v;
  insert into order_items (order_id, name, unit_price, qty, line_total) values (v, item, sub / qty, qty, sub);
  return v;
end $$;
create function t.pay(o uuid, m text, amt numeric, at timestamptz, tip numeric default 0) returns uuid language sql as $$
  insert into order_payments (order_id, restaurant_id, method, amount, tip, created_at)
  values (o, 'a0000000-0000-0000-0000-000000000001', m, amt, tip, at) returning id $$;
create function t.back(p uuid, amt numeric, at timestamptz, st text default 'succeeded') returns void language sql as $$
  insert into order_refunds (payment_id, order_id, restaurant_id, amount, status, created_at)
  select id, order_id, restaurant_id, amt, st, at from order_payments where id = p $$;
grant execute on all functions in schema t to public;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.throws('select t.r(''2026-06-10'')', 'time zone first', 'a report needs a time zone');
select t.throws(format('select set_restaurant_timezone(%L, ''Mars/Base'')', :shop), 'unknown time zone', 'a made-up zone is refused');
select t.throws(format('update restaurants set timezone = ''nope'' where id = %L', :shop), 'unknown time zone', 'in Settings too');
select t.throws(format('select set_restaurant_timezone(%L, ''UTC'')', :other), 'not authorized', 'or another restaurant''s zone');
select set_restaurant_timezone(:shop, 'America/New_York');
select t.ok(t.r('2026-06-10') @> '{"sales": 0, "orders": 0, "tips": 0, "items": [], "methods": []}', 'a quiet day is all zeros');
select t.ok(jsonb_array_length(t.r('2026-06-10')->'over_time') = 24, 'one day has 24 hours');

reset role;
do $$
declare o uuid; p uuid;
begin
  -- 23:30 on the 10th, and 00:30 on the 11th, both on the 11th in UTC.
  o := t.ord(1, '2026-06-11 03:30+00', 20, 3, item => 'Burger', qty => 2);
  perform t.pay(o, 'cash', 10, '2026-06-11 03:31+00');
  p := t.pay(o, 'external', 15, '2026-06-11 03:32+00', 3);
  o := t.ord(2, '2026-06-11 04:30+00', 8, src => 'qr', item => 'Fries', qty => 4);
  p := t.pay(o, 'cash', 8.80, '2026-06-11 04:31+00');
  perform t.back(p, 2.80, '2026-06-11 15:00+00');             -- part, same day
  perform t.back(p, 1.00, '2026-06-11 15:00+00', 'failed');   -- never happened
  perform t.back(p, 6.00, '2026-06-12 15:00+00');             -- the rest, next day
  -- Not sales
  perform t.ord(3, '2026-06-11 16:00+00', 100, st => 'canceled');
  perform t.ord(4, '2026-06-11 16:00+00', 100, st => 'awaiting_payment', pay => 'unpaid');
  perform t.ord(5, '2026-06-11 16:00+00', 100, st => 'awaiting_acceptance', pay => 'unpaid');
  perform t.ord(6, '2026-06-11 16:00+00', 100, st => 'open', pay => 'unpaid');
  -- A sale that isn't paid yet, with one removed line
  o := t.ord(7, '2026-06-11 17:00+00', 4, st => 'in_kitchen', pay => 'unpaid', item => 'Fries');
  insert into order_items (order_id, name, unit_price, line_total, kitchen_status) values (o, 'Burger', 10, 0, 'voided');
  -- Another restaurant's money
  insert into orders (id, restaurant_id, order_number, source, status, payment_status, subtotal, total, created_at)
  values ('b0000000-0000-0000-0000-0000000000aa', 'b0000000-0000-0000-0000-000000000001', 1, 'pos', 'completed', 'paid', 500, 500, '2026-06-11 16:00+00');
  insert into order_payments (order_id, restaurant_id, method, amount, created_at)
  values ('b0000000-0000-0000-0000-0000000000aa', 'b0000000-0000-0000-0000-000000000001', 'cash', 500, '2026-06-11 16:00+00');
end $$;

set role authenticated;
select t.ok(t.r('2026-06-10') @> '{"sales": 20, "orders": 1, "tax": 2, "tips": 3, "paid": 25, "refunds": 0}', 'a sale just before midnight counts that day');
select t.ok((select x->>'sales' from jsonb_array_elements(t.r('2026-06-10')->'over_time') x where x->>'start' = '2026-06-10T23:00')::numeric = 20, 'in its local hour');
select t.ok((t.r('2026-06-10')->>'tips')::numeric = 3, 'a tip stored on the order and its payment counts once');
select t.ok(t.r('2026-06-10')->'methods' @> '[{"method": "cash", "paid": 10, "payments": 1}, {"method": "external", "paid": 15}]', 'a split payment shows under both types');
select t.ok(t.r('2026-06-11') @> '{"sales": 12, "orders": 2, "paid": 8.80, "refunds": 2.80}', 'canceled, unaccepted, unpaid-checkout and unsent orders are not sales');
select t.ok(t.r('2026-06-11')->'items' = '[{"name": "Fries", "qty": 5, "sales": 12.00}]', 'removed items are not best sellers');
select t.ok(t.r('2026-06-11')->'sources' @> '[{"source": "qr", "orders": 1, "sales": 8}, {"source": "pos", "orders": 1, "sales": 4}]', 'QR and counter are split');
select t.ok(t.r('2026-06-12') @> '{"sales": 0, "refunds": 6, "methods": [{"method": "cash", "paid": 0, "refunded": 6}]}', 'a refund counts on the day it was made');
select t.ok(t.r('2026-06-10', '2026-06-12') @> '{"sales": 32, "orders": 3, "tax": 3.20, "tips": 3, "paid": 33.80, "refunds": 8.80, "unit": "day"}', 'a range adds up its days');
select t.ok((select sum((x->>'sales')::numeric) from jsonb_array_elements(t.r('2026-06-10', '2026-06-12')->'over_time') x) = 32, 'and so does the chart');
select t.ok(jsonb_array_length(t.r('2026-01-01', '2026-12-31')->'over_time') = 12, 'a year is shown by month');
select t.throws('select t.r(''2026-06-12'', ''2026-06-10'')', 'start date before', 'dates the wrong way round');
select t.throws('select t.r(''2020-01-01'', ''2026-06-10'')', 'a year or less', 'a range that is too long');

-- Cash count
select t.ok(get_cash_day(:shop, '2026-06-11') @> '{"cash_paid": 8.80, "cash_refunded": 2.80, "counts": [], "last_opening": null}', 'cash in and out for the day');
select t.ok(save_cash_count(:shop, '2026-06-11', 100, 105, ' short ')->'counts'->0 @> '{"expected": 106, "counted": 105, "difference": -1, "note": "short", "counted_by": "a@test.local"}', 'expected is opening plus cash in minus cash out');
select t.ok(jsonb_array_length(save_cash_count(:shop, '2026-06-11', 100, 106)->'counts') = 2, 'counting again keeps the first count');
select t.ok(get_cash_day(:shop, '2026-06-11')->'counts'->0 @> '{"difference": 0}', 'the newest count comes first');
select t.ok(get_cash_day(:shop, '2026-06-12')->'last_opening' = '100', 'the next day suggests the same opening cash');
select t.throws(format('select save_cash_count(%L, ''2026-06-11'', -1, 5)', :shop), 'enter the opening', 'negative cash refused');
select t.throws(format('select save_cash_count(%L, (now() + interval ''3 days'')::date, 1, 5)', :shop), 'started yet', 'a future day refused');
select t.throws('select * from cash_counts', 'permission denied', 'counts cannot be edited directly');

-- Isolation
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws('select t.r(''2026-06-11'')', 'not authorized', 'other restaurants cannot see the report');
select t.throws(format('select get_cash_day(%L, ''2026-06-11'')', :shop), 'not authorized', 'or the cash');
select t.throws(format('select save_cash_count(%L, ''2026-06-11'', 1, 1)', :shop), 'not authorized', 'or save a count');
select t.throws(format('select restaurant_day_start(%L, ''2026-06-11'')', :shop), 'permission denied', 'the helper is private');
reset role; set role anon;
select t.throws('select t.r(''2026-06-11'')', 'permission denied', 'guests cannot run reports');
