-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop_a '''a0000000-0000-0000-0000-000000000001'''
\set burger '''a0000000-0000-0000-0000-000000000004'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
\set pizza '''b0000000-0000-0000-0000-000000000004'''
\set small '''a0000000-0000-0000-0001-000000000001'''
\set large '''a0000000-0000-0000-0001-000000000002'''
\set cheese '''a0000000-0000-0000-0002-000000000001'''
\set bacon '''a0000000-0000-0000-0002-000000000002'''
\set egg '''a0000000-0000-0000-0002-000000000003'''

-- Editing
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table g as select
  save_option_group(:shop_a, null, 'Size', 1, 1, '[
    {"id":"a0000000-0000-0000-0001-000000000001","name":"Small"},
    {"id":"a0000000-0000-0000-0001-000000000002","name":"Large","price_delta":3}]') as size,
  save_option_group(:shop_a, null, 'Extras', 0, 2, '[
    {"id":"a0000000-0000-0000-0002-000000000001","name":"Cheese","price_delta":1.5},
    {"id":"a0000000-0000-0000-0002-000000000002","name":"Bacon","price_delta":2},
    {"id":"a0000000-0000-0000-0002-000000000003","name":"Egg","price_delta":1}]') as extras;
grant select on g to public;
select set_item_option_groups(:burger, array[(select size from g), (select extras from g)]);
select t.ok((select count(*) from menu_item_option_groups) = 2, 'groups attach to an item');
select t.throws(format('select save_option_group(%L, null, ''Empty'', 0, 1, ''[]'')', :shop_a), 'between 1 and 50', 'empty group refused');
select t.throws(format('select save_option_group(%L, null, ''X'', 2, 2, ''[{"name":"One"}]'')', :shop_a), 'fewer choices', 'impossible rule refused');
select t.throws(format('select save_option_group(%L, null, ''X'', 0, 1, ''[{"name":"Off","price_delta":-5}]'')', :shop_a), 'violates check', 'negative option price refused');

-- Another restaurant
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok((select count(*) from option_groups) + (select count(*) from option_choices) + (select count(*) from menu_item_option_groups) = 0, 'other restaurants cannot see options');
select t.throws(format('select save_option_group(%L, null, ''Hack'', 0, 1, ''[{"name":"x"}]'')', :shop_a), 'row-level security', 'cannot create groups for another restaurant');
select t.throws(format('select save_option_group(%L, %L, ''Hack'', 0, 1, ''[{"name":"x"}]'')', :shop_a, size), 'not found', 'cannot edit another restaurant''s group') from g;
select t.throws(format('select set_item_option_groups(%L, array[%L::uuid])', :pizza, size), 'another restaurant|row-level', 'cannot attach another restaurant''s group') from g;
create temp table gb as select save_option_group('b0000000-0000-0000-0000-000000000001', null, 'Crust', 0, 1, '[{"name":"Thin"}]') as id;
select t.throws(format('select save_option_group(''b0000000-0000-0000-0000-000000000001'', %L, ''Crust'', 0, 1, ''[{"id":"a0000000-0000-0000-0001-000000000001","name":"Stolen"}]'')', id), 'different group|row-level security', 'cannot take over another restaurant''s choice') from gb;
reset role;
-- Someone who belongs to both restaurants still cannot mix them.
select t.throws(format('insert into menu_item_option_groups values (%L, %L, 0)', :pizza, size), 'another restaurant', 'groups cannot cross restaurants') from g;
select t.ok((select name from option_choices where id = :small) = 'Small', 'choice was not changed by the attempt');

-- Guest ordering
set role anon; set request.jwt.claim.sub = '';
select t.throws('select * from option_groups', 'permission denied', 'guests cannot read option tables directly');
select t.throws(format('select price_order_item(%L, %L, ''{}'')', :shop_a, :burger), 'permission denied', 'pricing helper is private');
create temp table ctx as select i from jsonb_array_elements(
  get_ordering_context(:shop_a) #> '{menus,0,sections,0,items}') i;
select t.ok((select jsonb_array_length(i->'option_groups') from ctx where i->>'name' = 'Burger') = 2, 'guest menu lists options');
select t.ok((select i #>> '{option_groups,0,name}' from ctx where i->>'name' = 'Burger') = 'Size', 'options keep their order');
select t.ok((select i->'option_groups' from ctx where i->>'name' = 'Fries') = '[]', 'plain items have none');

create function pg_temp.buy(item uuid, choices uuid[], qty int default 1) returns jsonb language sql as $$
  select submit_guest_order('a0000000-0000-0000-0000-000000000001', jsonb_build_array(jsonb_build_object(
    'menu_item_id', item, 'qty', qty, 'option_ids', to_jsonb(choices), 'unit_price', 0.01, 'price', 0.01))) $$;
select t.throws(format('select pg_temp.buy(%L, ''{}'')', :burger), 'at least 1 for Burger \(Size\)', 'required choice enforced');
select t.throws(format('select pg_temp.buy(%L, array[%L, %L]::uuid[])', :burger, :small, :large), 'at most 1', 'only one size allowed');
select t.throws(format('select pg_temp.buy(%L, array[%L, %L, %L, %L]::uuid[])', :burger, :small, :cheese, :bacon, :egg), 'at most 2', 'maximum enforced');
select t.throws(format('select pg_temp.buy(%L, array[%L, %L, %L]::uuid[])', :burger, :small, :cheese, :cheese), 'chosen twice', 'duplicate option refused');
select t.throws(format('select pg_temp.buy(%L, array[%L]::uuid[])', :fries, :cheese), 'no longer available', 'option from another item refused');
select t.throws(format('select pg_temp.buy(%L, ''{}'')', :pizza), 'no longer available', 'item from another restaurant refused');
select t.throws(format('select pg_temp.buy(%L, ''{}'', 100)', :fries), '99 or fewer', 'huge quantity refused');
create temp table guest_order as select (pg_temp.buy(:burger, array[:cheese, :large]::uuid[], 2) #>> '{order,id}')::uuid as id;
select t.ok(submit_guest_order(:shop_a, jsonb_build_array(jsonb_build_object('menu_item_id', :fries, 'qty', 1)))->>'status' = 'ok', 'orders without option_ids still work');

reset role;
select t.ok((select subtotal = 29.00 and total = 31.90 from orders o join guest_order using (id)), 'server prices 2 x (10 + 3 + 1.50) plus tax and ignores client prices');
select t.ok((select unit_price = 14.50 and options->0->>'name' = 'Large' and options->1->>'name' = 'Cheese' from order_items oi join guest_order g on g.id = oi.order_id), 'line stores choices in menu order');
select t.ok((select payload #>> '{items,0,options,0,name}' from print_jobs p join guest_order g on g.id = p.order_id where job_type = 'kitchen') = 'Large', 'kitchen ticket includes options');

-- Staff ordering
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table o as select (create_pos_order(:shop_a)->>'id')::uuid as id;
select t.throws(format('select add_order_item(%L, %L, 1, '''')', id, :burger), 'at least 1', 'staff must choose required options too') from o;
select t.ok((add_order_item((select id from o), :burger, 1, '', array[:large]::uuid[])->>'unit_price')::numeric = 13, 'staff line priced with options');
select t.ok((add_order_item((select id from o), :fries, 1, '')->>'unit_price')::numeric = 4, 'old four-argument call still works');

-- Sold out, renamed and repriced
select save_option_group(:shop_a, (select size from g), 'Size', 1, 1, '[
  {"id":"a0000000-0000-0000-0001-000000000001","name":"Regular","price_delta":0,"available":false},
  {"id":"a0000000-0000-0000-0001-000000000002","name":"Large","price_delta":5,"available":false}]');
select t.ok((select options->0->>'price' from order_items where order_id = (select id from o) and options <> '[]')::numeric = 3, 'past orders keep the old price');
set role anon;
select t.throws(format('select pg_temp.buy(%L, array[%L]::uuid[])', :burger, :large), 'no longer available', 'sold-out option refused');
select t.ok(not (select (i->>'available')::boolean from jsonb_array_elements(get_ordering_context(:shop_a) #> '{menus,0,sections,0,items}') i where i->>'name' = 'Burger'), 'item is sold out when no size is left');

-- Deleting a group leaves history alone and frees the item
set role authenticated;
delete from option_groups where id = (select size from g);
select t.ok((select count(*) from order_items where options->0->>'name' = 'Large') = 2, 'history survives deleting a group');
select t.ok((add_order_item((select id from o), :burger, 1)->>'unit_price')::numeric = 10, 'item sells without the deleted group');
select set_item_option_groups(:burger, '{}');
select t.ok((select count(*) from menu_item_option_groups) = 0, 'groups can be removed from an item');
reset role;
select t.ok((select menu_payload(m.*)::text not like '%option_groups%' from menus m where name = 'Menu A'), 'TV screen payload is unchanged');
