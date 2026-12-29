-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;


\set shop '''a0000000-0000-0000-0000-000000000001'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
create table t.v (k text primary key, v text); grant all on t.v to public;
create function t.put(k text, v text) returns void language sql as $$ insert into t.v values ($1, $2) on conflict (k) do update set v = $2 $$;
create function t.g(k text) returns text language sql as $$ select v from t.v where t.v.k = $1 $$;
-- One order of fries: 4.00 plus 10% tax = 4.40.
create function t.guest(pay text, client uuid default null, tip numeric default 0, tbl uuid default null) returns jsonb language sql as $$
  select submit_guest_order(p_restaurant_id => 'a0000000-0000-0000-0000-000000000001', p_items => '[{"menu_item_id":"a0000000-0000-0000-0000-000000000005"}]',
    p_table_id => tbl, p_tip => tip, p_payment => pay, p_client_id => client)->'order' $$;
create function t.checkout(oid text) returns text language sql as $$ select service_start_checkout(oid::uuid)#>>'{checkout,id}' $$;
create function t.st(oid text) returns text language sql security definer as $$ select status || '/' || payment_status from orders where id = oid::uuid $$;
grant execute on all functions in schema t to public;
insert into floor_plans (id, restaurant_id, name) values ('a0000000-0000-0000-0000-0000000000f1', :shop, 'Main');
insert into floor_tables (id, floor_plan_id, restaurant_id, label) values ('a0000000-0000-0000-0000-0000000000f2', 'a0000000-0000-0000-0000-0000000000f1', :shop, '7');

-- What guests may choose
set role anon;
select t.throws('select t.guest(''card'')', 'not available', 'no card payment without a connected account');
select t.ok(get_ordering_context(:shop)->'pay' = '{"card": false, "counter": true}', 'guests are only offered the counter');
select t.throws('select * from payment_accounts', 'permission denied', 'guests cannot read accounts');
select t.throws('select service_start_checkout(gen_random_uuid())', 'permission denied', 'guests cannot call checkout functions');
select t.throws('select service_settle_checkout(gen_random_uuid(), ''a'', ''b'', ''c'', 1)', 'permission denied', 'guests cannot mark a payment');
select t.throws('select service_sync_refund(''a'', ''b'', null, ''c'', 1, ''succeeded'')', 'permission denied', 'guests cannot touch refunds');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.throws(format('insert into payment_accounts values (%L, ''stripe'', ''acct_x'', false, true)', :shop), 'permission denied', 'owners cannot set an account directly');
reset role;
insert into payment_accounts (restaurant_id, provider, account_id, livemode, charges_enabled) values (:shop, 'stripe', 'acct_A', false, true);
set role authenticated; select t.ok((select count(*) from payment_accounts) = 1, 'owner sees the connected account');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok((select count(*) from payment_accounts) = 0, 'other restaurants do not');
reset role; set request.jwt.claim.sub = '';
update restaurant_ordering_settings set guest_payment_methods = '{card}';
set role anon;
select t.ok(get_ordering_context(:shop)->'pay' = '{"card": true, "counter": false}', 'card only');
select t.throws('select t.guest(''counter'')', 'pay by card', 'counter is refused when it is off');
reset role; update restaurant_ordering_settings set guest_payment_methods = '{card,cash}'; set role anon;

-- Paying by card
select t.put('o', t.guest('card', 'c0000000-0000-0000-0000-000000000001', 1, 'a0000000-0000-0000-0000-0000000000f2')->>'id');
select t.ok(t.guest('card', 'c0000000-0000-0000-0000-000000000001', 1)->>'id' = t.g('o'), 'the same order sent twice is one order');
reset role;
select t.ok(t.st(t.g('o')) = 'awaiting_payment/unpaid' and (select count(*) from print_jobs) = 0, 'unpaid order is held back');
select t.ok((select status from floor_tables) = 'open', 'and does not take the table');
set role service_role;
select t.put('c', t.checkout(t.g('o')));
select t.ok(t.checkout(t.g('o')) = t.g('c'), 'asking twice returns the same checkout');
select t.ok(service_start_checkout(t.g('o')::uuid) @> '{"total": 5.40, "checkout": {"amount": 5.40, "account_id": "acct_A"}}', 'the server sets the amount');
select t.throws('select service_settle_checkout(t.g(''c'')::uuid, ''acct_B'', ''cs_1'', ''pi_1'', 5.40)', 'unknown checkout', 'another account cannot settle it');
select service_settle_checkout(t.g('c')::uuid, 'acct_A', 'cs_1', 'pi_1', 5.40);
select service_settle_checkout(t.g('c')::uuid, 'acct_A', 'cs_1', 'pi_1', 5.40);
reset role;
select t.ok(t.st(t.g('o')) = 'in_kitchen/paid', 'a confirmed payment sends it to the kitchen');
select t.ok((select count(*) from order_payments) = 1, 'a repeated webhook counts once');
select t.ok((select array_agg(job_type order by job_type) from print_jobs) = '{kitchen,receipt}', 'one kitchen ticket and one receipt');
select t.ok((select kitchen_status from order_items) = 'firing' and (select status from floor_tables) = 'occupied', 'items fire and the table is taken');
select t.ok(service_start_checkout(t.g('o')::uuid) = '{"order_status": "in_kitchen"}', 'a paid order cannot be paid again');

-- Running out of time, then paying late
select t.put('o2', t.guest('card')->>'id'); select t.put('c2', t.checkout(t.g('o2')));
select expire_unpaid_orders(); select t.ok(t.st(t.g('o2')) = 'awaiting_payment/unpaid', 'a fresh checkout is left alone');
update orders set created_at = now() - interval '50 minutes' where id = t.g('o2')::uuid;
select expire_unpaid_orders(); select t.ok(t.st(t.g('o2')) = 'awaiting_payment/unpaid', 'so is one that can still be paid');
select service_close_checkout(t.g('c2')::uuid, 'acct_A', true);
select t.ok(t.st(t.g('o2')) = 'canceled/unpaid', 'an expired checkout cancels the order');
select t.ok((select status from floor_tables) = 'occupied', 'without touching anyone''s table');
select service_settle_checkout(t.g('c2')::uuid, 'acct_A', 'cs_2', 'pi_2', 4.40);
select t.ok(t.st(t.g('o2')) = 'in_kitchen/paid', 'a late payment reopens it');
select t.put('o3', t.guest('card')->>'id'); update orders set created_at = now() - interval '50 minutes' where id = t.g('o3')::uuid;
select expire_unpaid_orders(); select t.ok(t.st(t.g('o3')) = 'canceled/unpaid', 'an order nobody tried to pay is canceled');

-- Changing to the counter
select t.put('o4', t.guest('card')->>'id');
select t.ok(service_pay_at_counter(t.g('o4')::uuid)->>'status' = 'in_kitchen', 'without a terminal it goes straight in');
insert into pos_devices (id, restaurant_id, name, kind, token_hash) values ('d0000000-0000-0000-0000-000000000001', :shop, 'Front', 'terminal', pos_hash('dev'));
insert into pos_staff (id, restaurant_id, name, role, pin_hash) values
  ('e0000000-0000-0000-0000-000000000001', :shop, 'Ana', 'cashier', 'x'), ('e0000000-0000-0000-0000-000000000002', :shop, 'Max', 'manager', 'x');
insert into pos_sessions (device_id, staff_id, token_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', pos_hash('ana')),
  ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', pos_hash('max'));
select t.put('o5', t.guest('card')->>'id');
select t.ok(jsonb_array_length(pos_orders('dev', 'ana')) = 3, 'the terminal does not list unpaid or abandoned checkouts');
select t.ok(service_pay_at_counter(t.g('o5')::uuid)->>'status' = 'awaiting_acceptance', 'with a terminal staff accept it first');

-- Refunds
select t.put('p', (select id::text from order_payments where provider_payment_id = 'pi_1'));
set role anon;
select t.throws('select pos_refund(''dev'', ''ana'', t.g(''p'')::uuid, gen_random_uuid(), 1)', 'manager', 'cashiers cannot refund');
select t.throws('select pos_refund(''dev'', ''max'', t.g(''p'')::uuid, gen_random_uuid(), 6)', 'more than', 'cannot refund more than was paid');
select t.throws('select pos_refund(''dev'', ''max'', t.g(''p'')::uuid, gen_random_uuid(), 0)', 'Enter an amount', 'cannot refund nothing');
select t.put('r', pos_refund('dev', 'max', t.g('p')::uuid, 'c0000000-0000-0000-0000-0000000000a1', 2)->>'refund_id');
select t.ok(pos_refund('dev', 'max', t.g('p')::uuid, 'c0000000-0000-0000-0000-0000000000a1', 2) @> jsonb_build_object('refund_id', t.g('r'), 'status', 'pending'), 'a repeated card refund is one pending refund');
select t.throws('select pos_refund(''dev'', ''max'', t.g(''p'')::uuid, gen_random_uuid(), 4)', 'more than', 'a pending refund is already counted');
reset role;
select t.ok(service_refund(t.g('r')::uuid) @> '{"payment_id": "pi_1", "account_id": "acct_A", "amount": 2.00}', 'the server knows what to refund');
select service_sync_refund('acct_A', 'pi_1', t.g('r')::uuid, 're_1', 2, 'failed');
select t.ok(t.st(t.g('o')) = 'in_kitchen/paid', 'a failed refund gives the money back to the ledger');
select service_sync_refund('acct_A', 'pi_1', t.g('r')::uuid, 're_1', 2, 'succeeded');
select t.ok(t.st(t.g('o')) = 'in_kitchen/partial' and pos_order_json(t.g('o')::uuid) @> '{"due": 2.00}', 'an open order owes what was refunded');
select service_sync_refund('acct_B', 'pi_1', null, 're_9', 1, 'succeeded');
select t.ok((select count(*) from order_refunds) = 1, 'another account cannot add refunds');
select service_sync_refund('acct_A', 'pi_1', null, 're_2', 3.40, 'succeeded');
select service_sync_refund('acct_A', 'pi_1', null, 're_2', 3.40, 'succeeded');
select t.ok(t.st(t.g('o')) = 'in_kitchen/refunded' and (select count(*) from order_refunds) = 2, 'a refund made in Stripe is copied once');
select t.ok(pos_void('dev', 'max', t.g('o')::uuid, null, 'x')->>'status' = 'canceled', 'a refunded order can be canceled');
-- Finished orders
select apply_order_status(t.g('o2')::uuid, 'served', null, null);
select t.put('p2', (select id::text from order_payments where provider_payment_id = 'pi_2'));
select t.put('r2', pos_refund('dev', 'max', t.g('p2')::uuid, gen_random_uuid(), 1)->>'refund_id');
select t.ok(t.st(t.g('o2')) = 'completed/paid' and pos_order_json(t.g('o2')::uuid) @> '{"due": 0}', 'a part refund does not reopen a finished order');
-- Cash
select pos_accept_order('dev', 'ana', t.g('o5')::uuid, true);
select pos_record_payment('dev', 'ana', t.g('o5')::uuid, gen_random_uuid(), 'cash', 4.40);
select t.ok(pos_refund('dev', 'max', (select id from order_payments where order_id = t.g('o5')::uuid), gen_random_uuid(), 4.40) @> '{"status": "succeeded", "order": {"payment_status": "refunded"}}', 'a cash refund is recorded at once');
-- Staff canceled while the guest was paying
select t.put('o6', t.guest('card')->>'id'); select t.put('c6', t.checkout(t.g('o6')));
select pos_void('dev', 'max', t.g('o6')::uuid, null, 'closed');
select service_settle_checkout(t.g('c6')::uuid, 'acct_A', 'cs_6', 'pi_6', 4.40);
select t.ok(pos_order_json(t.g('o6')::uuid) @> '{"status": "canceled", "refund_due": 4.40}', 'paying a canceled order asks for a refund');
-- Dashboard
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws('select refund_order_payment(t.g(''p2'')::uuid, gen_random_uuid(), 1)', 'not authorized', 'other restaurants cannot refund');
select t.throws('select get_order_payments(t.g(''o2'')::uuid)', 'not authorized', 'or read payments');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.ok(refund_order_payment(t.g('p2')::uuid, gen_random_uuid(), 1)->>'status' = 'pending', 'an owner can refund from the dashboard');
select t.throws('select begin_refund(null, null, null, 1, '''', null, null)', 'permission denied', 'refund helper is private');
reset role;
update payment_accounts set disconnected_at = now();
select t.throws('select t.guest(''card'')', 'not available', 'disconnecting stops card orders');
select t.ok(get_guest_order_status(t.g('o2')::uuid) @> '{"order": {"refunded": 2.00}}', 'guests see their refund');
select t.ok(get_guest_order_status(t.g('o5')::uuid)->'order' @> '{"subtotal": 4.00, "tax": 0.40, "tip": 0, "items": [{"name": "Fries", "qty": 1, "line_total": 4.00, "options": []}]}', 'guests see what they ordered');
