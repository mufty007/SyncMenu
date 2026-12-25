-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table o as select (create_pos_order('a0000000-0000-0000-0000-000000000001')->>'id')::uuid as id;
select add_order_item((select id from o), 'a0000000-0000-0000-0000-000000000004', 2);
select submit_order((select id from o));
select t.ok((select total from orders) = 22.00, 'total is 2 x 10 plus 10% tax');

select t.throws(format('select mark_order_paid(%L, ''cash'', 0)', id), 'greater than zero', 'zero payment refused') from o;
select t.throws(format('select mark_order_paid(%L, ''cash'', -5)', id), 'greater than zero', 'negative payment refused') from o;
select t.throws(format('select mark_order_paid(%L, ''cash'', 50)', id), 'more than the balance', 'overpayment refused') from o;
select mark_order_paid((select id from o), 'cash', 5);
select t.ok((select payment_status from orders) = 'partial', 'part payment is not paid');
select t.ok((select count(*) from print_jobs where job_type = 'receipt') = 0, 'no receipt before full payment');
select mark_order_paid((select id from o), 'external');
select t.ok((select payment_status from orders) = 'paid', 'default amount pays the balance');
select t.ok((select sum(amount) from order_payments) = 22.00, 'ledger adds up to the total');
select t.throws(format('select mark_order_paid(%L, ''cash'')', id), 'nothing left', 'cannot pay twice') from o;
select add_order_item((select id from o), 'a0000000-0000-0000-0000-000000000005', 1);
select t.ok((select payment_status from orders) = 'partial', 'adding food reopens the balance');

select t.throws('update orders set payment_status = ''paid''', 'permission denied', 'members cannot edit orders directly');
select t.throws('update order_items set unit_price = 0', 'permission denied', 'members cannot edit lines directly');
select t.throws('insert into order_payments (order_id, restaurant_id, method, amount) select id, restaurant_id, ''cash'', 1 from orders', 'permission denied', 'members cannot insert payments directly');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok((select count(*) from orders) = 0, 'other restaurants cannot see the order');
select t.throws(format('select mark_order_paid(%L, ''cash'')', id), 'not authorized', 'other restaurants cannot pay it') from o;

reset role; set role anon;
select t.throws('select enqueue_order_prints(gen_random_uuid(), ''kitchen'')', 'permission denied', 'anon cannot queue prints');
select t.throws('select recalc_order_totals(gen_random_uuid())', 'permission denied', 'anon cannot run order helpers');
select t.throws('select refresh_order_payment_status(gen_random_uuid())', 'permission denied', 'anon cannot run ledger helpers');
reset role;
select t.ok((select count(*) from realtime.sent where topic like 'orders:%') > 0, 'broadcasts are sent');
select t.ok(not exists (select 1 from realtime.sent where payload ?| array['order_id', 'job_id', 'status']), 'broadcasts carry no order details');
