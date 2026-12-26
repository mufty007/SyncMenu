-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

insert into pos_devices (restaurant_id, name, kind, token_hash) values
  ('a0000000-0000-0000-0000-000000000001', 'Grill', 'kitchen', pos_hash('kitchen-a')),
  ('a0000000-0000-0000-0000-000000000001', 'Front', 'terminal', pos_hash('front-a')),
  ('b0000000-0000-0000-0000-000000000001', 'Grill B', 'kitchen', pos_hash('kitchen-b'));
insert into orders (id, restaurant_id, order_number, source, status) values
  ('a0000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-000000000001', 901, 'pos', 'in_kitchen'),
  ('a0000000-0000-0000-0000-0000000000e2', 'a0000000-0000-0000-0000-000000000001', 902, 'qr', 'awaiting_acceptance');
insert into order_items (id, order_id, name, unit_price, qty, line_total, kitchen_status) values
  ('a0000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-0000000000e1', 'Burger', 10, 1, 10, 'firing'),
  ('a0000000-0000-0000-0000-0000000000c2', 'a0000000-0000-0000-0000-0000000000e1', 'Fries', 4, 1, 4, 'firing'),
  ('a0000000-0000-0000-0000-0000000000c3', 'a0000000-0000-0000-0000-0000000000e2', 'Fries', 4, 1, 4, 'queued');

-- order status / each item as status+started
create function t.k(oid uuid) returns text language sql security definer as $$
  select o.status || ' ' || (select string_agg(i.kitchen_status || case when i.started_at is null then '' else '+' end, ',' order by i.name)
    from order_items i where i.order_id = o.id) from orders o where o.id = oid $$;
create function t.heard(e text) returns boolean language plpgsql security definer as $$
declare n int; begin
  delete from realtime.sent where topic = 'orders:a0000000-0000-0000-0000-000000000001' and event = e;
  get diagnostics n = row_count; delete from realtime.sent; return n > 0; end $$;
create function t.clean() returns boolean language sql security definer as $$
  select not exists (select 1 from realtime.sent where payload ?| array['order_id', 'status', 'name']) $$;
grant execute on all functions in schema t to public;
\set e1 '''a0000000-0000-0000-0000-0000000000e1'''
\set e2 '''a0000000-0000-0000-0000-0000000000e2'''
select t.heard('orders_updated');

set role anon;
select kds_set_items('kitchen-a', :e1, null, 'cooking');
select t.ok(t.k(:e1) = 'in_kitchen firing+,firing+', 'starting a ticket marks every item started');
select t.ok(t.clean(), 'signals carry no order details');
select t.ok(t.heard('orders_updated'), 'starting tells the other screens');
select t.ok(kds_orders('kitchen-a')->0->'items'->0->>'started' = 'true', 'the kitchen screen sees it');
select kds_set_items('kitchen-a', :e1, '{a0000000-0000-0000-0000-0000000000c1}', 'ready');
select t.ok(t.k(:e1) = 'in_kitchen ready+,firing+', 'one ready item leaves the order in the kitchen');
select kds_set_items('kitchen-a', :e1, null, 'cooking');
select t.ok(t.k(:e1) = 'in_kitchen ready+,firing+', 'starting again keeps finished items');
select kds_set_items('kitchen-a', :e1, '{a0000000-0000-0000-0000-0000000000c2}', 'ready');
select t.ok(t.k(:e1) = 'ready ready+,ready+', 'the last item makes the order ready');
select kds_set_items('kitchen-a', :e1, '{a0000000-0000-0000-0000-0000000000c2}', 'cooking');
select t.ok(t.k(:e1) = 'in_kitchen ready+,firing+', 'taking one back takes the order back');
select kds_set_items('kitchen-a', :e1, null, 'ready');
select kds_set_items('kitchen-a', :e1, null, 'cooking');
select t.ok(t.k(:e1) = 'in_kitchen firing+,firing+', 'a ready order can be called back');

select kds_set_items('kitchen-a', :e2, null, 'ready');
select t.ok(t.k(:e2) = 'awaiting_acceptance queued', 'an order staff have not accepted stays untouched');
select t.throws('select kds_set_items(''kitchen-b'', ''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'')', 'order not found', 'another restaurant''s kitchen is refused');
select t.throws('select kds_set_items(''front-a'', ''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'')', 'not authorized', 'a terminal needs a PIN, so it cannot use this');
select t.throws('select kds_set_items(''nope'', ''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'')', 'unpaired', 'an unknown device is refused');
select t.throws('select kds_set_items(''kitchen-a'', ''a0000000-0000-0000-0000-0000000000e1'', null, ''served'')', 'invalid status', 'unknown steps are refused');
select t.throws('select set_kitchen_items(''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'')', 'permission denied', 'guests cannot use the dashboard function');
select t.throws('select apply_kitchen_items(''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'', null)', 'permission denied', 'nobody can skip the checks');

-- Sold out
select t.heard('setup_updated');
select kds_set_available('kitchen-a', 'a0000000-0000-0000-0000-000000000005', false);
select t.ok(t.heard('setup_updated'), 'sold out tells the other screens');
select t.ok((select (x->>'available')::boolean = false from jsonb_array_elements(kds_menu('kitchen-a')) x where x->>'id' = 'a0000000-0000-0000-0000-000000000005'), 'the item is sold out');
select t.throws('select kds_set_available(''kitchen-b'', ''a0000000-0000-0000-0000-000000000005'', true)', 'item not found', 'another restaurant cannot change it');
select t.throws('select kds_set_available(''front-a'', ''a0000000-0000-0000-0000-000000000005'', true)', 'not authorized', 'only kitchen screens can');
reset role;

-- Dashboard
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws('select set_kitchen_items(''a0000000-0000-0000-0000-0000000000e1'', null, ''ready'')', 'not authorized', 'another owner is refused');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_kitchen_items(:e1, null, 'ready');
select t.ok(t.k(:e1) = 'ready ready+,ready+', 'the owner can finish a ticket');
reset role;

select t.heard('setup_updated');
insert into pos_staff (restaurant_id, name, role, pin_hash) values ('a0000000-0000-0000-0000-000000000001', 'Ana', 'cashier', 'x');
select t.ok(t.heard('setup_updated'), 'new staff show up on terminals');
update pos_staff set locked_until = now();
select t.ok(not t.heard('setup_updated'), 'signing in is not announced');
insert into option_groups (id, restaurant_id, name) values ('a0000000-0000-0000-0000-0000000000b9', 'a0000000-0000-0000-0000-000000000001', 'Size');
select t.heard('setup_updated');
insert into option_choices (group_id, name) values ('a0000000-0000-0000-0000-0000000000b9', 'Large');
select t.ok(t.heard('setup_updated'), 'option changes show up on terminals');
delete from restaurants where id = 'a0000000-0000-0000-0000-000000000001';
select t.ok(not exists (select 1 from option_groups), 'a restaurant with all of this can still be deleted');
