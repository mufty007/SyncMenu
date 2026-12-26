-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
\set burger '''a0000000-0000-0000-0000-000000000004'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
create table t.v (k text primary key, v text); grant all on t.v to public;
create function t.put(k text, v text) returns void language sql as $$ insert into t.v values ($1, $2) on conflict (k) do update set v = $2 $$;
create function t.g(k text) returns text language sql as $$ select v from t.v where t.v.k = $1 $$;
create function t.line(c text, item text, qty int default 1) returns jsonb language sql as $$ select jsonb_build_object('client_id', c, 'menu_item_id', item, 'qty', qty) $$;
insert into floor_plans (id, restaurant_id, name) values ('a0000000-0000-0000-0000-0000000000f1', :shop, 'Main');
insert into floor_tables (id, floor_plan_id, restaurant_id, label) values ('a0000000-0000-0000-0000-0000000000f2', 'a0000000-0000-0000-0000-0000000000f1', :shop, '7');

-- Pairing
set role anon;
select t.put('p', pos_pair_start('terminal')::text);
select t.ok(pos_pair_check((t.g('p')::jsonb->>'id')::uuid, (t.g('p')::jsonb->>'secret')::uuid)->>'status' = 'pending', 'device waits for approval');
select t.throws(format('select pos_pair_claim(%L, %L, ''x'')', t.g('p')::jsonb->>'code', :shop), 'permission denied', 'guests cannot approve a device');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws(format('select pos_pair_claim(%L, %L, ''x'')', t.g('p')::jsonb->>'code', :shop), 'not authorized', 'cannot pair to another restaurant');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pos_pair_claim(t.g('p')::jsonb->>'code', :shop, 'Front');
select t.put('ana', pos_save_staff(:shop, null, 'Ana', 'cashier', true, '1234')::text);
select t.put('max', pos_save_staff(:shop, null, 'Max', 'manager', true, '9876')::text);
select t.throws(format('select pos_save_staff(%L, null, ''Bad'', ''cashier'', true, ''12a4'')', :shop), '4 digits', 'PIN must be 4 digits');
select t.throws('select pin_hash from pos_staff', 'permission denied', 'members cannot read PIN hashes');
select t.throws('select token_hash from pos_devices', 'permission denied', 'members cannot read device hashes');
select t.ok((select count(*) from (select id, name from pos_staff) s) = 2, 'members can list staff');
set role anon; set request.jwt.claim.sub = '';
select t.put('d', pos_pair_check((t.g('p')::jsonb->>'id')::uuid, (t.g('p')::jsonb->>'secret')::uuid)->>'token');
select t.ok(length(t.g('d')) = 64, 'approved device gets a token');
select t.ok(pos_pair_check((t.g('p')::jsonb->>'id')::uuid, (t.g('p')::jsonb->>'secret')::uuid)->>'status' = 'expired', 'token is handed out once');
select t.throws('select * from pos_devices', 'permission denied', 'anon cannot read devices');
select t.throws('select pos_order_json(gen_random_uuid())', 'permission denied', 'helpers are private');
select t.throws('select pos_bootstrap(''nope'')', 'pos:unpaired', 'unknown device refused');
select t.ok(jsonb_array_length(pos_bootstrap(t.g('d'))->'staff') = 2 and pos_bootstrap(t.g('d'))::text !~ 'hash|qr_token', 'bootstrap lists staff without secrets');
reset role; update restaurant_ordering_settings set service_style = 'both' where restaurant_id = :shop; set role anon;
select t.ok(pos_bootstrap(t.g('d'))->>'service_style' = 'both', 'terminal can run counter and table service together');
reset role;
select t.throws($$update restaurant_ordering_settings set service_style = 'pickup'$$, 'service_style', 'unknown service style is refused');
update restaurant_ordering_settings set service_style = 'counter' where restaurant_id = :shop;
set role anon;

-- PINs
select t.throws('select pos_orders(t.g(''d''), ''nope'')', 'pos:locked', 'orders need a session');
select t.ok(pos_login(t.g('d'), t.g('ana')::uuid, '0000')->>'status' = 'wrong_pin', 'wrong PIN refused') from generate_series(1, 4);
select t.ok(pos_login(t.g('d'), t.g('ana')::uuid, '0000')->>'status' = 'locked', 'fifth wrong PIN locks');
select t.ok(pos_login(t.g('d'), t.g('ana')::uuid, '1234')->>'status' = 'locked', 'right PIN refused while locked');
reset role; update pos_staff set locked_until = now() - interval '1 second'; set role anon;
select t.put('s', pos_login(t.g('d'), t.g('ana')::uuid, '1234')->>'token');
select t.ok(t.g('s') is not null, 'right PIN works after the lock');

-- Rounds and retries
select t.put('o1', jsonb_build_object('client_id', 'c0000000-0000-0000-0000-000000000001', 'table_id', 'a0000000-0000-0000-0000-0000000000f2',
  'items', jsonb_build_array(t.line('c0000000-0000-0000-0001-000000000001', :burger, 2), t.line('c0000000-0000-0000-0001-000000000002', :fries)))::text);
select t.put('id', pos_send_order(t.g('d'), t.g('s'), t.g('o1')::jsonb)->>'id');
select t.ok(pos_send_order(t.g('d'), t.g('s'), t.g('o1')::jsonb)->>'id' = t.g('id'), 'retry returns the same order');
reset role;
select t.ok((select count(*) from orders) = 1 and (select count(*) from order_items) = 2 and (select count(*) from print_jobs) = 1, 'retry adds no lines or prints');
select t.ok((select total from orders) = 26.40, 'server total');
set role anon;
select pos_send_order(t.g('d'), t.g('s'), jsonb_build_object('order_id', t.g('id'), 'items', jsonb_build_array(
  t.line('c0000000-0000-0000-0001-000000000001', :burger, 2), t.line('c0000000-0000-0000-0001-000000000003', :fries, 3))));
reset role;
select t.ok((select jsonb_array_length(payload->'items') = 1 and payload #>> '{items,0,qty}' = '3' from print_jobs order by created_at desc limit 1), 'second round prints only new lines');
select t.ok((select round from order_items where client_id = 'c0000000-0000-0000-0001-000000000003') = 2, 'round is recorded');
set role anon;

-- Kitchen
select t.put('kp', pos_pair_start('kitchen')::text);
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pos_pair_claim(t.g('kp')::jsonb->>'code', :shop, 'Line');
set role anon; set request.jwt.claim.sub = '';
select t.put('k', pos_pair_check((t.g('kp')::jsonb->>'id')::uuid, (t.g('kp')::jsonb->>'secret')::uuid)->>'token');
select t.ok(jsonb_array_length(kds_orders(t.g('k'))) = 1 and kds_orders(t.g('k'))::text !~ 'price|total', 'kitchen sees the ticket without prices');
select t.throws('select pos_login(t.g(''k''), t.g(''ana'')::uuid, ''1234'')', 'not authorized', 'kitchen screen cannot sign staff in');
select t.throws(format('select pos_send_order(t.g(''k''), t.g(''s''), %L)', t.g('o1')), 'not authorized', 'kitchen screen cannot sell');
select kds_set_status(t.g('k'), t.g('id')::uuid, 'served');
reset role;
select t.ok((select status from orders) = 'served', 'served but unpaid order stays open');
select t.ok((select status from floor_tables) = 'occupied', 'its table stays occupied');
set role anon;

-- Paying
select t.throws('select pos_record_payment(t.g(''d''), t.g(''s''), t.g(''id'')::uuid, gen_random_uuid(), ''clover'', 5)', 'turned off', 'disabled method refused');
select t.throws('select pos_record_payment(t.g(''d''), t.g(''s''), t.g(''id'')::uuid, gen_random_uuid(), ''cash'', 999)', 'more than the balance', 'overpayment refused');
select t.throws('select pos_record_payment(t.g(''d''), t.g(''s''), t.g(''id'')::uuid, gen_random_uuid(), ''cash'', 10, 0, 5)', 'less than', 'short cash refused');
select t.ok(pos_record_payment(t.g('d'), t.g('s'), t.g('id')::uuid, 'c0000000-0000-0000-0002-000000000001', 'cash', 20, 0, 50)->>'payment_status' = 'partial', 'split payment is partial');
select t.ok(pos_record_payment(t.g('d'), t.g('s'), t.g('id')::uuid, 'c0000000-0000-0000-0002-000000000001', 'cash', 20, 0, 50)->>'paid' = '20.00', 'payment retry counts once');
select t.throws('select pos_void(t.g(''d''), t.g(''s''), t.g(''id'')::uuid, null, ''x'')', 'manager', 'cashier cannot void');
-- 24 + 12 of fries, plus 10% tax = 39.60; 19.60 left, plus a 4.00 tip
select t.ok(pos_record_payment(t.g('d'), t.g('s'), t.g('id')::uuid, gen_random_uuid(), 'external', 23.60, 4) @> '{"status":"completed","payment_status":"paid","due":0,"tip":4.00}', 'last payment with tip completes a served order');
reset role;
select t.ok((select status from floor_tables) = 'dirty', 'table is released when the order closes');
select t.ok((select count(*) from print_jobs where job_type = 'receipt') = 1, 'one receipt');
set role anon;
select t.throws('select pos_send_order(t.g(''d''), t.g(''s''), jsonb_build_object(''order_id'', t.g(''id''), ''items'', jsonb_build_array(t.line(gen_random_uuid()::text, ''a0000000-0000-0000-0000-000000000005''))))', 'closed', 'closed order refuses new items');

-- Guest orders wait for staff
select t.put('q', submit_guest_order(:shop, jsonb_build_array(jsonb_build_object('menu_item_id', :fries)))#>>'{order,id}');
select t.ok(jsonb_array_length(kds_orders(t.g('k'))) = 0, 'guest order is held back from the kitchen');
reset role; select t.ok((select count(*) from print_jobs where order_id = t.g('q')::uuid) = 0, 'and is not printed'); set role anon;
select t.ok(pos_waiting(t.g('d')) = 1, 'a locked terminal can still count waiting orders');
select pos_accept_order(t.g('d'), t.g('s'), t.g('q')::uuid, true);
select t.ok(pos_waiting(t.g('d')) = 0, 'accepted orders stop counting');
select pos_accept_order(t.g('d'), t.g('s'), t.g('q')::uuid, true);
select t.ok(jsonb_array_length(kds_orders(t.g('k'))) = 1, 'accepting sends it to the kitchen');
reset role; select t.ok((select count(*) from print_jobs where order_id = t.g('q')::uuid) = 1, 'accepting twice prints once'); set role anon;
select t.put('q2', submit_guest_order(:shop, jsonb_build_array(jsonb_build_object('menu_item_id', :fries)))#>>'{order,id}');
select t.ok(pos_accept_order(t.g('d'), t.g('s'), t.g('q2')::uuid, false)->>'status' = 'canceled', 'staff can decline');

-- Counter: pay first, kitchen finishes
select pos_record_payment(t.g('d'), t.g('s'), t.g('q')::uuid, gen_random_uuid(), 'cash', 4.40);
select kds_set_status(t.g('k'), t.g('q')::uuid, 'ready');
select kds_set_status(t.g('k'), t.g('q')::uuid, 'served');
reset role; select t.ok((select status from orders where id = t.g('q')::uuid) = 'completed', 'paid order completes when served'); set role anon;

-- Manager
select t.put('m', pos_login(t.g('d'), t.g('max')::uuid, '9876')->>'token');
select t.throws('select pos_orders(t.g(''d''), t.g(''s''))', 'pos:locked', 'signing in ends the previous session');
select t.put('v', pos_send_order(t.g('d'), t.g('m'), jsonb_build_object('client_id', gen_random_uuid(), 'items', jsonb_build_array(t.line(gen_random_uuid()::text, :burger), t.line(gen_random_uuid()::text, :fries))))::text);
select t.ok(pos_void(t.g('d'), t.g('m'), (t.g('v')::jsonb->>'id')::uuid, (t.g('v')::jsonb#>>'{items,1,id}')::uuid, 'mistake')->>'total' = '11.00', 'manager can void a line');
select pos_record_payment(t.g('d'), t.g('m'), (t.g('v')::jsonb->>'id')::uuid, gen_random_uuid(), 'cash', 5);
select t.throws('select pos_void(t.g(''d''), t.g(''m''), (t.g(''v'')::jsonb->>''id'')::uuid, null, ''x'')', 'already paid', 'cannot cancel over a payment');

-- Tables
reset role; update floor_tables set status = 'dirty'; set role anon;
select t.throws('select pos_clear_table(t.g(''d''), ''nope'', ''a0000000-0000-0000-0000-0000000000f2'')', 'pos:locked', 'clearing a table needs a session');
select pos_clear_table(t.g('d'), t.g('m'), 'a0000000-0000-0000-0000-0000000000f2');
reset role; select t.ok((select status from floor_tables) = 'open', 'staff can clear a table'); set role anon;
-- No settings row: the default methods apply.
reset role; create table t.keep as select * from restaurant_ordering_settings; delete from restaurant_ordering_settings; set role anon;
select t.throws(format('select pos_record_payment(t.g(''d''), t.g(''m''), %L, gen_random_uuid(), ''clover'', 1)', t.g('v')::jsonb->>'id'), 'turned off', 'Clover is off by default');
select pos_record_payment(t.g('d'), t.g('m'), (t.g('v')::jsonb->>'id')::uuid, gen_random_uuid(), 'cash', 1);
reset role; insert into restaurant_ordering_settings select * from t.keep; set role anon;

-- Dashboard and revoking
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.ok(set_order_status((t.g('v')::jsonb->>'id')::uuid, 'completed')->>'status' = 'served', 'dashboard Done does not close an unpaid order');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok((select count(*) from (select id from pos_devices) d) = 0, 'other restaurants cannot see devices');
select t.throws(format('select pos_revoke_device(%L)', pos_bootstrap(t.g('d'))#>>'{device,id}'), 'not authorized', 'other restaurants cannot revoke');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pos_revoke_device((pos_bootstrap(t.g('d'))#>>'{device,id}')::uuid);
set role anon;
select t.throws('select pos_orders(t.g(''d''), t.g(''m''))', 'pos:unpaired', 'revoked device is cut off');
select t.ok(submit_guest_order(:shop, jsonb_build_array(jsonb_build_object('menu_item_id', :fries)))#>>'{order,status}' = 'in_kitchen', 'without a terminal guest orders go straight in');
reset role;
