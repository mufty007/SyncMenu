-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
create function t.guest() returns jsonb language sql as $$
  select submit_guest_order(p_restaurant_id => 'a0000000-0000-0000-0000-000000000001',
    p_items => '[{"menu_item_id":"a0000000-0000-0000-0000-000000000005"}]')->'order' $$;
-- One window from now + a to now + b minutes, filed under the local day it starts.
create function t.hours(a int, b int) returns jsonb language sql as $$
  select jsonb_build_object(extract(dow from s)::int::text, jsonb_build_array(jsonb_build_array(to_char(s, 'HH24:MI'), to_char(e, 'HH24:MI'))))
  from (select now() at time zone 'America/New_York' + make_interval(mins => a) s, now() at time zone 'America/New_York' + make_interval(mins => b) e) x $$;
create function t.st() returns jsonb language sql as $$ select restaurant_page_today(r) from restaurants r where id = 'a0000000-0000-0000-0000-000000000001' $$;
grant execute on all functions in schema t to public;
update restaurants set timezone = 'America/New_York';

select t.ok((t.st()->>'open')::boolean and not (t.st()->>'scheduled')::boolean, 'no hours set means open');
update restaurants set open_hours = t.hours(-60, 60) where id = :shop;
select t.ok((t.st()->>'open')::boolean and (t.st()->>'closes_at')::timestamptz between now() + interval '58 min' and now() + interval '61 min', 'open inside the hours, with the closing time');
set role anon; select t.ok(t.guest()->>'id' is not null, 'guests can order while open'); reset role;
update restaurants set open_hours = t.hours(60, 120) where id = :shop;
select t.ok(not (t.st()->>'open')::boolean and (t.st()->>'opens_at')::timestamptz between now() + interval '58 min' and now() + interval '61 min', 'closed before opening, with the opening time');
set role anon;
select t.throws('select t.guest()', 'closed right now', 'the database refuses guest orders while closed');
select t.ok(get_ordering_context(:shop)->'today'->>'open' = 'false', 'the table page learns it is closed');
select t.throws('select ordering_context_base(null, null)', 'permission denied', 'the private copy cannot be called');
reset role;
-- Yesterday's shift that runs past midnight: 24 hours minus a little, ending in an hour
update restaurants set open_hours = t.hours(-1380, 60) where id = :shop;
select t.ok((t.st()->>'open')::boolean, 'a shift that started yesterday is still open');
update restaurants set open_hours = t.hours(-180, -60) where id = :shop;
select t.ok((t.st()->>'opens_at')::timestamptz > now() + interval '6 days 20 hours', 'after closing, it opens next week on a one-day schedule');
update restaurants set open_hours = (select jsonb_object_agg(d, '[["00:00","00:00"]]'::jsonb) from generate_series(0, 6) d) where id = :shop;
select t.ok((t.st()->>'open')::boolean and t.st()->>'closes_at' is null, 'open all day, every day, has no closing time');
select t.throws('update restaurants set open_hours = ''{"1":[["25:00","9"]]}''', 'open_hours_check', 'broken hours are refused');
select t.throws('update restaurants set open_hours = ''{"7":[]}''', 'open_hours_check', 'there are seven days');

-- Closed today, and where the cart is
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws(format('select set_page_today(%L, true)', :shop), 'not authorized', 'another restaurant cannot close this one');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_page_today(:shop, true);
reset role;
select t.ok((t.st()->>'paused')::boolean and (select closed_until > now() and closed_until <= now() + interval '24 hours 1 minute' from restaurants where id = :shop), 'closing today ends by 4 AM');
set role anon; select t.throws('select t.guest()', 'closed right now', 'and stops guest orders'); reset role;
set role authenticated;
select set_page_today(:shop, false, '  5th & Main ', true);
reset role;
select t.ok((t.st()->>'open')::boolean and t.st()->>'place' = '5th & Main', 'opening again and setting a place');
update restaurants set place_until = place_until - 1 where id = :shop;
select t.ok(t.st()->>'place' is null, 'yesterday''s place is not shown today');
set role authenticated; select set_page_today(:shop, null, '12 High St', false); reset role;
select t.ok(get_restaurant_hub(:shop)->'today'->>'place' = '12 High St' and (select place_until is null from restaurants where id = :shop), 'a fixed address stays');

-- Templates, own links and the short address
set role authenticated;
select save_public_page(:shop, 'photo', true, '{"shape":"round","links":[{"label":"Catering","url":"https://x.test"}]}', ' Lupes-Tacos ');
select t.throws(format('select save_public_page(%L, ''sparkle'')', :shop), 'hub_template_check', 'unknown templates are refused');
select t.throws(format('select save_public_page(%L, p_hub_style => ''{"links":[{"label":"","url":"x"}]}'')', :shop), 'hub_style_check', 'a link needs a name');
select t.throws(format('select save_public_page(%L, p_handle => ''a b'')', :shop), 'Use 3 to 30', 'an address has no spaces');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws('select save_public_page(''b0000000-0000-0000-0000-000000000001'', p_handle => ''lupes-tacos'')', 'taken', 'two restaurants cannot share an address');
select t.throws(format('select save_public_page(%L, ''bold'')', :shop), 'not authorized', 'another restaurant cannot change the page');
reset role; set role anon;
select t.ok(resolve_page_handle('LUPES-tacos') = :shop, 'the short address finds the page');
select t.ok(get_restaurant_hub(:shop)->'restaurant'->'hub_style'->'links'->0->>'label' = 'Catering', 'guests get the owner''s links');
reset role;

-- Suspended
update restaurants set status = 'suspended' where id = :shop;
set role anon;
select t.ok(get_restaurant_hub(:shop)->>'status' = 'not_found' and get_ordering_context(:shop)->>'status' = 'not_found'
  and get_public_menu('a0000000-0000-0000-0000-000000000002')->>'status' = 'not_found', 'a suspended restaurant has no public pages');
select t.throws('select t.guest()', 'ordering disabled', 'and takes no guest orders');
reset role;
