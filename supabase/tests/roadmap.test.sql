-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
\set other '''b0000000-0000-0000-0000-000000000001'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
create table t.v (k text primary key, v text); grant all on t.v to public;
create function t.put(k text, v text) returns void language sql as $$ insert into t.v values ($1, $2) on conflict (k) do update set v = $2 $$;
create function t.g(k text) returns text language sql as $$ select v from t.v where t.v.k = $1 $$;
create function t.guest(pay text, tip numeric default 0) returns jsonb language sql as $$
  select submit_guest_order(p_restaurant_id => 'a0000000-0000-0000-0000-000000000001',
    p_items => '[{"menu_item_id":"a0000000-0000-0000-0000-000000000005"}]',
    p_tip => tip, p_payment => pay)->'order' $$;
grant execute on all functions in schema t to public;

-- Free entitlement after the trial ends
update restaurants set trial_ends_at = now() - interval '1 day' where id = :shop;
select t.ok(restaurant_ordering_entitled(:shop), 'an expired trial still takes orders on Free');
select t.ok((restaurant_plan_limits(:shop)->>'screens')::int = 0, 'Free has no screens');
select t.ok(not restaurant_has_player_access(:shop), 'Free cannot run boards');

insert into subscriptions (restaurant_id, plan_id, status) values (:shop, 'starter', 'active');
select t.ok((restaurant_plan_limits(:shop)->>'screens')::int = 0, 'a new paid plan has no screens until TV is added');
update restaurants set tv_grandfathered = true where id = :shop;
select t.ok((restaurant_plan_limits(:shop)->>'screens')::int = 1, 'grandfathered Starter keeps its screen');
update restaurants set tv_grandfathered = false where id = :shop;
insert into subscription_addons (restaurant_id, addon_id, status, source) values (:shop, 'tv', 'active', 'admin_grant');
select t.ok((restaurant_plan_limits(:shop)->>'screens')::int = 1, 'the TV add-on restores the plan screen count');
select t.ok(restaurant_has_player_access(:shop), 'boards play with the TV add-on');

-- Fees
select t.ok(platform_application_fee(10, 0, 'USD') = 0.05, 'a USD card order costs 5 cents');
select t.ok(platform_application_fee(10, 2, 'USD') = 0.07, 'a tipped USD order adds 2 cents');
select t.ok(platform_application_fee(10, 2, 'GBP') = 0, 'other currencies take no SyncMenu fee');
select t.ok(platform_application_fee(0.05, 0, 'USD') = 0, 'a fee that would take the whole charge is skipped');

insert into payment_accounts (restaurant_id, provider, account_id, livemode, charges_enabled)
values (:shop, 'stripe', 'acct_A', false, true);
update restaurant_ordering_settings set enabled = true, accept_qr_orders = true where restaurant_id = :shop;
insert into restaurant_ordering_settings (restaurant_id, enabled, accept_qr_orders)
select :shop, true, true where not exists (select 1 from restaurant_ordering_settings where restaurant_id = :shop);

select t.put('o', t.guest('card', 1)->>'id');
select t.ok((service_start_checkout(t.g('o')::uuid)->>'application_fee')::numeric = 0.07, 'checkout stores the order and tip fee');

-- NFC join reuses the same card
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select save_loyalty_settings(:shop, true, 'punch');
reset role;
set role anon;
select t.put('card', loyalty_join_card(:shop)->>'token');
select t.ok(loyalty_join_card(:shop, t.g('card'))->>'token' = t.g('card'), 'tapping again opens the same card');
select t.ok(get_loyalty_wallet(t.g('card'))->>'serial' = t.g('card'), 'the wallet serial is the card token');
reset role;
select t.ok(length(wallet_card_for_token(t.g('card'))->>'auth') >= 16, 'the wallet pass has an authentication token');
select wallet_register_device('device-1', t.g('card'), wallet_card_for_token(t.g('card'))->>'auth', 'push-1');
select t.ok(wallet_updated_serials('device-1')->>'serialNumbers' like '%' || t.g('card') || '%', 'a registered phone can see the card serial');

-- Inventory
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_item_stock(:fries, true, 1);
reset role;
select t.ok((select stock_qty from menu_items where id = :fries) = 1, 'the owner can set a count');
select t.put('stock', t.guest('counter')->>'id');
select t.ok((select stock_qty from menu_items where id = :fries) = 0, 'selling the last one empties stock');
select t.ok(not (select available from menu_items where id = :fries), 'zero stock marks the item sold out');
select t.throws('select t.guest(''counter'')', 'sold out|available', 'another order cannot take the sold-out item');

-- Bookings
update restaurants set bookings_enabled = true, timezone = 'UTC' where id = :shop;
set role anon;
select t.ok(submit_booking_request(:shop, 'Maya', '5551234567', current_date + 2, 'City park', 40, 'Lunch')->>'status' = 'ok', 'a guest can request a booking');
select t.throws(format('select submit_booking_request(%L, ''Maya'', ''5551234567'', current_date - 1, ''Park'', 2, '''')', :shop), 'Choose a date', 'a past booking date is refused');
select t.throws(format('select submit_booking_request(%L, ''Maya'', ''5551234567'', current_date + 2, ''Park'')', :other), 'turned off', 'bookings stay off until the owner turns them on');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.ok(jsonb_array_length(list_booking_requests(:shop)) = 1, 'the owner sees the request');
select set_booking_status((list_booking_requests(:shop)->0->>'id')::uuid, 'accepted');
select t.ok(list_booking_requests(:shop)->0->>'status' = 'accepted', 'the owner can accept it');
reset role;

-- Hub template
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select save_public_page(:shop, 'cart', true);
reset role;
select t.ok(get_restaurant_hub(:shop)->'restaurant'->>'hub_template' = 'cart', 'the hub returns the chosen template');
select t.ok((get_restaurant_hub(:shop)->'restaurant'->>'loyalty_enabled')::boolean, 'the hub reports loyalty after it is turned on');
select t.ok(get_restaurant_hub(:shop)->'restaurant'->>'timezone' = 'UTC', 'the hub returns the restaurant time zone');
select t.ok(not exists (
  select 1 from platform_settings
  where id = 1 and config#>>'{email,automations,welcome,html}' like '%digital menu board%'
), 'welcome email copy no longer asks the owner to pair a TV');
select t.ok((get_restaurant_hub(:other)->'restaurant'->>'loyalty_enabled')::boolean is not true, 'the hub hides loyalty when it is off');
