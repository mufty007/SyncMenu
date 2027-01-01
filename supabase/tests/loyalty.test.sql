-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
\set other '''b0000000-0000-0000-0000-000000000001'''
\set burger '''a0000000-0000-0000-0000-000000000004'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
create table t.v (k text primary key, v text); grant all on t.v to public;
create function t.put(k text, v text) returns void language sql as $$ insert into t.v values ($1, $2) on conflict (k) do update set v = $2 $$;
create function t.g(k text) returns text language sql as $$ select v from t.v where t.v.k = $1 $$;
create function t.guest(pay text, client uuid default null, token text default null, earn text default null) returns jsonb language sql as $$
  select submit_guest_order(p_restaurant_id => 'a0000000-0000-0000-0000-000000000001',
    p_items => '[{"menu_item_id":"a0000000-0000-0000-0000-000000000005"}]',
    p_payment => pay, p_client_id => client, p_loyalty_token => token, p_loyalty_earn => earn)->'order' $$;
grant execute on all functions in schema t to public;

insert into pos_devices (id, restaurant_id, name, kind, token_hash) values
  ('d0000000-0000-0000-0000-000000000001', :shop, 'Front', 'terminal', pos_hash('dev'));
insert into pos_staff (id, restaurant_id, name, role, pin_hash) values
  ('e0000000-0000-0000-0000-000000000001', :shop, 'Ana', 'cashier', 'x'),
  ('e0000000-0000-0000-0000-000000000002', :shop, 'Max', 'manager', 'x');
insert into pos_sessions (device_id, staff_id, token_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', pos_hash('ana')),
  ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', pos_hash('max'));

set role anon;
select t.throws(format('select loyalty_issue_card(%L)', :shop), 'turned off', 'no card while loyalty is off');
select t.throws('select award_loyalty_for_order(gen_random_uuid())', 'permission denied', 'guests cannot award punches');
select t.throws(format('select loyalty_new_card(%L)', :shop), 'permission denied', 'or create a card directly');
reset role;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws(format('select save_loyalty_settings(%L, true, ''punch'')', :shop), 'not authorized', 'another restaurant cannot turn loyalty on');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select save_loyalty_settings(:shop, true, 'punch');
select save_loyalty_program(:shop, 'punch', true, 'Sandwich card', 2, 'items', null, null, array[:burger]::uuid[]);
select save_loyalty_reward(:shop, 'punch', null, 'Free fries', null, :fries, null, null);
select save_loyalty_program(:shop, 'points', true, 'Points', null, null, 'per_dollar', 1, null);
select save_loyalty_reward(:shop, 'points', null, 'Ten percent off', 5, null, 'percent', 10);
select t.ok((get_loyalty_setup(:shop)->'settings'->>'enabled')::boolean, 'the owner can turn loyalty on');
select t.put('rw', (select id::text from loyalty_rewards where name = 'Free fries'));
select t.put('rw2', (select id::text from loyalty_rewards where name = 'Ten percent off'));
reset role;

set role anon;
select t.put('card', loyalty_issue_card(:shop)::text);
select t.ok(length(t.g('card')::jsonb->>'token') = 32 and length(t.g('card')::jsonb->>'short_code') = 6, 'a guest gets a card');
select t.ok(get_loyalty_card(t.g('card')::jsonb->>'token')->>'status' = 'ok', 'and can open it again');
select loyalty_set_recovery_phone(t.g('card')::jsonb->>'token', '+1 555 0100');
select t.ok(loyalty_recover_card(:shop, '15550100')->>'token' = t.g('card')::jsonb->>'token', 'the phone number brings the card back');
select t.throws(format('select loyalty_issue_card(%L)', :other), 'turned off', 'another shop cannot issue a card');

-- A fries-only visit does not punch a burger card.
select t.put('o1', t.guest('counter', 'c0000000-0000-0000-0000-000000000001', t.g('card')::jsonb->>'token', 'punch')->>'id');
reset role;
select pos_accept_order('dev', 'ana', t.g('o1')::uuid, true);
select pos_record_payment('dev', 'ana', t.g('o1')::uuid, gen_random_uuid(), 'cash', 4.40);
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 0, 'a visit without a qualifying item earns no punch');

-- Two burger visits fill a 2-stamp card. Need POS orders with burgers.
set role anon;
select t.put('o2', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000002',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000002', 'menu_item_id', :burger, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o2')::uuid, t.g('card')::jsonb->>'short_code', 'punch');
select t.put('pay2', 'c0000000-0000-0000-0000-0000000000a2');
select pos_record_payment('dev', 'ana', t.g('o2')::uuid, t.g('pay2')::uuid, 'cash', 11.00);
reset role;
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 1, 'a qualifying paid visit adds a punch');
set role anon;
select pos_record_payment('dev', 'ana', t.g('o2')::uuid, t.g('pay2')::uuid, 'cash', 11.00);
reset role;
select t.ok((select count(*) from loyalty_events where order_id = t.g('o2')::uuid and kind = 'earn_punch') = 1, 'a payment retry does not punch twice');
set role anon;

select t.put('o3', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000003',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000003', 'menu_item_id', :burger, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o3')::uuid, t.g('card')::jsonb->>'token', 'punch');
select pos_record_payment('dev', 'ana', t.g('o3')::uuid, 'c0000000-0000-0000-0000-0000000000a3', 'cash', 5.50);
reset role;
select t.ok((select payment_status from orders where id = t.g('o3')::uuid) = 'partial', 'a part payment is not paid yet');
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 1, 'and does not earn');
set role anon;
select pos_record_payment('dev', 'ana', t.g('o3')::uuid, gen_random_uuid(), 'cash', 5.50);
reset role;
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 2, 'paying the rest fills the card');
set role anon;

select t.put('o4', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000004',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000004', 'menu_item_id', :burger, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o4')::uuid, t.g('card')::jsonb->>'token', 'punch');
select pos_redeem_reward('dev', 'ana', t.g('o4')::uuid, t.g('rw')::uuid);
reset role;
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 0, 'redeeming resets the punches');
select t.ok(exists (select 1 from order_items where order_id = t.g('o4')::uuid and name = 'Fries' and unit_price = 0), 'the free item is a $0 line');
set role anon;
select t.throws(format('select pos_redeem_reward(''dev'', ''ana'', %L, %L)', t.g('o4'), t.g('rw')), 'already used', 'the same order cannot redeem twice');

-- Points and a percent discount change tax.
select t.put('card2', loyalty_issue_card(:shop)::text);
select t.put('o5', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000005',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000005', 'menu_item_id', :burger, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o5')::uuid, t.g('card2')::jsonb->>'token', 'points');
select pos_record_payment('dev', 'ana', t.g('o5')::uuid, gen_random_uuid(), 'cash', 11.00);
reset role;
select t.ok((select points_balance from loyalty_cards where token = t.g('card2')::jsonb->>'token') = 10, 'points follow the discounted dollar spend');

update loyalty_cards set points_balance = 10 where token = t.g('card2')::jsonb->>'token';
set role anon;
select t.put('o6', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000006',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000006', 'menu_item_id', :burger, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o6')::uuid, t.g('card2')::jsonb->>'token', 'points');
select pos_redeem_reward('dev', 'ana', t.g('o6')::uuid, t.g('rw2')::uuid);
reset role;
select t.ok((select discount from orders where id = t.g('o6')::uuid) = 1.00, 'ten percent of 10.00 is 1.00 off');
select t.ok((select tax from orders where id = t.g('o6')::uuid) = 0.90, 'tax is on the amount after the discount');
select t.ok((select total from orders where id = t.g('o6')::uuid) = 9.90, 'the total uses the discounted tax');
select t.ok((select points_balance from loyalty_cards where token = t.g('card2')::jsonb->>'token') = 5, 'the reward spends its points');

-- Guest order with a card earns once, including a client retry.
set role anon;
select t.put('o7', t.guest('counter', 'c0000000-0000-0000-0000-000000000007', t.g('card2')::jsonb->>'token', 'points')->>'id');
select t.ok(t.guest('counter', 'c0000000-0000-0000-0000-000000000007', t.g('card2')::jsonb->>'token', 'points')->>'id' = t.g('o7'), 'the same guest order stays one order');
reset role;
select pos_accept_order('dev', 'ana', t.g('o7')::uuid, true);
select pos_record_payment('dev', 'ana', t.g('o7')::uuid, gen_random_uuid(), 'cash', 4.40);
select t.ok((select count(*) from loyalty_events where order_id = t.g('o7')::uuid and kind = 'earn_points') = 1, 'the guest visit earns once');

-- Refunds leave the balance. A manager can take it back. A cashier cannot.
reset role;
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 0, 'punches stayed after earlier visits');
update loyalty_cards set punch_count = 2 where token = t.g('card')::jsonb->>'token';
select pos_refund('dev', 'max', (select id from order_payments where order_id = t.g('o2')::uuid), gen_random_uuid(), 11.00);
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 2, 'a refund does not take punches back');
select t.put('card_id', (select id::text from loyalty_cards where token = t.g('card')::jsonb->>'token'));
set role anon;
select t.throws(format('select pos_adjust_loyalty(''dev'', ''ana'', %L, -1, 0, ''refund'')',
  t.g('card_id')), 'manager', 'cashiers cannot adjust a card');
select pos_adjust_loyalty('dev', 'max', t.g('card_id')::uuid, -1, 0, 'refund');
reset role;
select t.ok((select punch_count from loyalty_cards where token = t.g('card')::jsonb->>'token') = 1, 'a manager can remove a punch');

-- Amount discount cannot exceed the subtotal.
reset role;
insert into loyalty_rewards (restaurant_id, program_id, name, points_cost, discount_kind, discount_value)
select :shop, id, 'Too much off', 1, 'amount', 50 from loyalty_programs where restaurant_id = :shop and kind = 'points';
select t.put('rw3', (select id::text from loyalty_rewards where name = 'Too much off'));
update loyalty_cards set points_balance = 20 where token = t.g('card2')::jsonb->>'token';
set role anon;
select t.put('o8', pos_send_order('dev', 'ana', jsonb_build_object(
  'client_id', 'c0000000-0000-0000-0000-000000000008',
  'items', jsonb_build_array(jsonb_build_object('client_id', 'c0000000-0000-0000-0001-000000000008', 'menu_item_id', :fries, 'qty', 1))))->>'id');
select pos_attach_loyalty('dev', 'ana', t.g('o8')::uuid, t.g('card2')::jsonb->>'token', 'points');
select pos_redeem_reward('dev', 'ana', t.g('o8')::uuid, t.g('rw3')::uuid);
reset role;
select t.ok((select discount from orders where id = t.g('o8')::uuid) = 4.00, 'a discount stops at the subtotal');
select t.ok((select total from orders where id = t.g('o8')::uuid) = 0.00, 'and can bring the bill to zero');

-- Guest retry of a card from another restaurant is refused. Shop B has no loyalty.
set role anon;
select t.throws(format('select t.guest(''counter'', null, %L, ''punch'')', 'no-such-card'), 'not found', 'an unknown card is refused');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select save_loyalty_settings(:shop, false, 'punch');
reset role;
set role anon;
select t.throws(format('select pos_attach_loyalty(''dev'', ''ana'', %L, %L, ''punch'')', t.g('o4'), t.g('card')::jsonb->>'token'), 'turned off', 'attach fails while loyalty is off');
select t.throws(format('select pos_redeem_reward(''dev'', ''ana'', %L, %L)', t.g('o4'), t.g('rw')), 'turned off', 'and redeem does too');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select save_loyalty_settings(:other, true, 'punch');
reset role;
update restaurants set trial_ends_at = now() - interval '1 day' where id = :other;
set role anon;
select t.throws(format('select loyalty_issue_card(%L)', :other), 'turned off', 'a restaurant without ordering cannot issue a card');
