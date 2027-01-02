-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
create function t.book(phone text, day int default 9, mail text default null) returns uuid language sql as $$
  select (submit_booking_request('a0000000-0000-0000-0000-000000000001', 'Maya', phone, current_date + day, 'City park', 40, '', '17:30', mail)->>'id')::uuid $$;
grant execute on all functions in schema t to public;
update restaurants set bookings_enabled = true, links = '{"phone":"555 0100"}' where id = :shop;
create table t.b as select null::uuid id; grant all on t.b to public;

set role anon;
update t.b set id = t.book('(555) 123-4567', 9, 'Maya@Test.local');
select t.ok((select id from t.b) = t.book('555 123 4567', 9), 'sending twice is one request');
select t.throws('select t.book(''5551234567'', 9, ''nope'')', 'Check the email', 'a broken email is refused');
select t.book('5551234567', 10); select t.book('5551234567', 11);
select t.throws('select t.book(''5551234567'', 12)', 'Too many requests', 'one phone cannot flood the owner');
select t.throws('select service_claim_booking_email((select id from t.b), ''request'')', 'permission denied', 'guests cannot read what the emails say');
reset role;
insert into booking_requests (restaurant_id, guest_name, guest_phone, event_date, place)
select :shop, 'x', '555000' || g, current_date + 1, 'p' from generate_series(1000, 1036) g;
select t.throws('select t.book(''5559999999'')', 'Too many requests', 'nor can many phones');

select t.ok(service_claim_booking_email((select id from t.b), 'reply') is null, 'no reply goes out before the owner decides');
select t.ok((select x->>'to' = 'a@test.local' and x->>'time' = '5:30 PM' from service_claim_booking_email((select id from t.b), 'request') x), 'the owner is emailed');
select t.ok(service_claim_booking_email((select id from t.b), 'request') is null, 'only once');
select service_release_booking_email((select id from t.b), 'request');
select t.ok(service_claim_booking_email((select id from t.b), 'request') is not null, 'again if sending failed');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws('select set_booking_status((select id from t.b), ''accepted'')', 'not authorized', 'another restaurant cannot answer');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select set_booking_status((select id from t.b), 'accepted', 'See you there');
reset role;
select t.ok((select x->>'to' = 'maya@test.local' and x->>'reply' = 'See you there' and x->>'restaurant_phone' = '555 0100'
  from service_claim_booking_email((select id from t.b), 'reply') x), 'the guest gets the answer');
select t.ok(service_claim_booking_email((select id from t.b), 'reply') is null, 'and only one answer');
