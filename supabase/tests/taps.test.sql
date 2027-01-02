-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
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
grant execute on all functions in schema t to public;

-- A paired till, signed in
set role anon; select t.put('p', pos_pair_start('terminal')::text);
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pos_pair_claim(t.g('p')::jsonb->>'code', :shop, 'Cart phone');
select t.put('ana', pos_save_staff(:shop, null, 'Ana', 'manager', true, '1234')::text);
set role anon; set request.jwt.claim.sub = '';
select t.put('d', pos_pair_check((t.g('p')::jsonb->>'id')::uuid, (t.g('p')::jsonb->>'secret')::uuid)->>'token');
select t.put('s', pos_login(t.g('d'), t.g('ana')::uuid, '1234')->>'token');
reset role;
create function t.sell(item text, qty int) returns text language sql as $$
  select pos_send_order(t.g('d'), t.g('s'), jsonb_build_object('client_id', gen_random_uuid(), 'items',
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'menu_item_id', item, 'qty', qty))))->>'id' $$;
create function t.tap(o text, c uuid default gen_random_uuid(), amount numeric default null, tip numeric default 0) returns jsonb language sql as $$
  select service_start_tap_payment(t.g('d'), t.g('s'), o::uuid, c, amount, tip) $$;
create function t.cash(o text, amount numeric) returns void language sql as $$
  select pos_record_payment(t.g('d'), t.g('s'), o::uuid, gen_random_uuid(), 'cash', amount, 0, amount) $$;

-- Burgers are 10, tax is 10%
select t.put('o', t.sell(:burger, 2));
select t.throws('select t.tap(t.g(''o''))', 'Connect Stripe', 'no Stripe account, no tap');
insert into payment_accounts (restaurant_id, provider, account_id, livemode, charges_enabled) values (:shop, 'stripe', 'acct_A', false, true);
select t.cash(t.g('o'), 15);
select t.ok((service_tap_context(t.g('d'), t.g('s'))->'orders'->0->>'due')::numeric = 7, 'the phone shows what is still due');
select t.throws('select t.tap(t.g(''o''), gen_random_uuid(), 22)', 'more than the balance', 'cannot charge more than is due');
select t.put('tap', t.tap(t.g('o'), 'd0000000-0000-0000-0000-000000000001')::text);
select t.ok((t.g('tap')::jsonb->>'amount')::numeric = 7, 'a part-paid order is charged only the rest');
select t.ok((t.g('tap')::jsonb->>'application_fee')::numeric = 0.05, 'with the 5 cent fee');
select t.ok(t.tap(t.g('o'), 'd0000000-0000-0000-0000-000000000001')->>'id' = t.g('tap')::jsonb->>'id', 'asking again returns the same payment');
select t.throws('select t.tap(t.g(''o''))', 'already open', 'a second phone cannot start another one');
select service_attach_tap_intent((t.g('tap')::jsonb->>'id')::uuid, 'pi_1');
select t.ok(service_open_taps(t.g('d'), t.g('s'), t.g('o')::uuid)->0->>'payment_id' = 'pi_1', 'an unfinished payment can be found again');
select t.throws('select service_settle_tap_payment(''acct_B'', ''pi_1'', 7)', 'unknown payment', 'another account cannot settle it');
select t.ok(service_settle_tap_payment('acct_A', 'pi_1', 7)->>'payment_status' = 'paid', 'recording it closes the bill');
select service_settle_tap_payment('acct_A', 'pi_1', 7);
select t.ok((select count(*) from order_payments where order_id = t.g('o')::uuid) = 2, 'phone and webhook together record it once');
select t.ok((select application_fee = 0.05 and staff_id = t.g('ana')::uuid from order_payments where provider_payment_id = 'pi_1'), 'with the fee and who took it');
select t.throws('select t.tap(t.g(''o''))', 'Nothing left', 'a paid order cannot be charged again');

-- Tips added on the phone, equal splits, and giving up
select t.put('o', t.sell(:burger, 2));
select t.put('tap', t.tap(t.g('o'), gen_random_uuid(), 14, 3)::text);
select t.ok((t.g('tap')::jsonb->>'application_fee')::numeric = 0.07, 'a tip adds 2 cents');
select service_attach_tap_intent((t.g('tap')::jsonb->>'id')::uuid, 'pi_2');
select t.ok((select tip from orders where id = t.g('o')::uuid) = 0, 'the tip waits until the payment succeeds');
select service_close_tap('pi_2');
select t.put('tap', t.tap(t.g('o'), gen_random_uuid(), 14, 3)::text);
select t.ok(t.g('tap')::jsonb->>'status' = 'open', 'after giving up, a new try can start');
select service_attach_tap_intent((t.g('tap')::jsonb->>'id')::uuid, 'pi_3');
select service_settle_tap_payment('acct_A', 'pi_3', 14);
select t.ok((select tip = 3 and total = 25 and payment_status = 'partial' from orders where id = t.g('o')::uuid), 'then it joins the order');
select t.put('tap', t.tap(t.g('o'))::text);
select t.ok((t.g('tap')::jsonb->>'amount')::numeric = 11 and (t.g('tap')::jsonb->>'application_fee')::numeric = 0.05, 'the other half owes no second tip fee');

-- Money that arrives after a cancel is still recorded
select service_attach_tap_intent((t.g('tap')::jsonb->>'id')::uuid, 'pi_4');
update orders set status = 'canceled' where id = t.g('o')::uuid;
select service_settle_tap_payment('acct_A', 'pi_4', 11);
select t.ok((select count(*) from order_payments where provider_payment_id = 'pi_4') = 1, 'a payment that beat the cancel is not lost');
set role anon;
select t.throws('select * from tap_payments', 'permission denied', 'guests cannot read tap payments');
reset role;

-- Stock
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select receive_item_stock(:fries, 10);
reset role;
select t.ok((select stock_tracked and stock_qty = 10 and available from menu_items where id = :fries), 'the first delivery starts the count');
select t.put('f', t.sell(:fries, 4));
set role authenticated; select receive_item_stock(:fries, 5);
select t.throws(format('select receive_item_stock(%L, 0)', :fries), 'how many', 'an empty delivery is refused');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws(format('select receive_item_stock(%L, 5)', :fries), 'not authorized', 'another restaurant cannot add stock');
reset role;
select t.ok((select stock_qty from menu_items where id = :fries) = 11, 'a delivery adds to what is left after sales');
update menu_items set available = false where id = :fries;
update order_items set kitchen_status = 'voided' where order_id = t.g('f')::uuid;
select t.ok((select stock_qty = 15 and not available from menu_items where id = :fries), 'a void returns stock but not an item switched off by hand');
update menu_items set available = true where id = :fries;
select t.put('f', t.sell(:fries, 15));
select t.ok((select stock_qty = 0 and not available from menu_items where id = :fries), 'the last one sells out');
update orders set status = 'canceled' where id = t.g('f')::uuid;
select t.ok((select stock_qty = 15 and available from menu_items where id = :fries), 'canceling brings a sold-out item back');
