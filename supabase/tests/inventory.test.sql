-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
\set menu '''a0000000-0000-0000-0000-000000000002'''
\set mains '''a0000000-0000-0000-0000-000000000003'''
\set burger '''a0000000-0000-0000-0000-000000000004'''
\set fries '''a0000000-0000-0000-0000-000000000005'''
\set pizza '''b0000000-0000-0000-0000-000000000004'''
create function t.item(n text) returns public.menu_items language sql security definer as $$ select * from public.menu_items where name = n order by id limit 1 $$;
create function t.last_move() returns public.stock_moves language sql security definer as $$ select * from public.stock_moves order by id desc limit 1 $$;
grant execute on all functions in schema t to public;

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

-- Adding and editing
select save_inventory_item(:shop, null, jsonb_build_object('section_id', :mains::text, 'name', ' Horchata ', 'price', 3.5, 'sku', 'HOR', 'low_at', 4, 'stock_tracked', true, 'stock_qty', 12));
select t.ok((t.item('Horchata')).price = 3.50 and (t.item('Horchata')).stock_qty = 12 and (t.item('Horchata')).available, 'an item can be added with a count');
select t.ok((t.last_move()).change = 12 and (t.last_move()).reason = 'count', 'the first count is in the history');
select save_inventory_item(:shop, (t.item('Horchata')).id, '{"price": 4, "image_url": "https://x.test/h.jpg"}');
select t.ok((t.item('Horchata')).price = 4 and (t.item('Horchata')).stock_qty = 12 and (t.item('Horchata')).image_url = 'https://x.test/h.jpg', 'an edit leaves the count alone');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', null, ''{"name":"X","price":1}'')', 'menu section', 'a new item needs a section');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', null, ''{"name":"X","price":1,"section_id":"b0000000-0000-0000-0000-000000000003"}'')', 'menu section', 'not in another restaurant');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', ''b0000000-0000-0000-0000-000000000004'', ''{"price":1}'')', 'not authorized', 'another restaurant''s item is refused');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', ''a0000000-0000-0000-0000-000000000004'', ''{"image_url":"javascript:alert(1)"}'')', 'web link', 'a photo has to be a web link');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', ''a0000000-0000-0000-0000-000000000004'', ''{"price":-1}'')', 'price', 'no negative prices');
select t.throws('select save_inventory_item(''a0000000-0000-0000-0000-000000000001'', ''a0000000-0000-0000-0000-000000000004'', ''{"name":"  "}'')', 'name', 'no empty names');

-- Deliveries and waste
select adjust_item_stock(:burger, 5, 'received');
select t.ok((t.item('Burger')).stock_qty = 5 and (t.last_move()).reason = 'received', 'a delivery starts the count');
select adjust_item_stock(:burger, -5, 'waste');
select t.ok(not (t.item('Burger')).available and (t.last_move()).change = -5, 'throwing away the last ones sells it out');
select t.throws('select adjust_item_stock(''a0000000-0000-0000-0000-000000000004'', -1, ''waste'')', 'only 0 left', 'cannot throw away what is not there');
select t.throws('select adjust_item_stock(''a0000000-0000-0000-0000-000000000004'', -1, ''received'')', 'how many', 'a delivery cannot be negative');
select receive_item_stock(:burger, 3);
select t.ok((t.item('Burger')).available and (t.item('Burger')).stock_qty = 3, 'the older call still works and brings it back');
select t.throws('select adjust_item_stock(''b0000000-0000-0000-0000-000000000004'', 1, ''received'')', 'not authorized', 'no deliveries for another restaurant');

-- Sales
reset role;
insert into orders (id, restaurant_id, order_number, source, status) values ('e0000000-0000-0000-0000-000000000001', :shop, 900, 'pos', 'submitted');
insert into order_items (order_id, menu_item_id, name, unit_price, qty, line_total) values ('e0000000-0000-0000-0000-000000000001', :burger, 'Burger', 10, 2, 20);
select t.ok((t.last_move()).reason = 'sale' and (t.last_move()).change = -2 and (t.last_move()).qty_after = 1, 'a sale is in the history');
update orders set status = 'canceled' where id = 'e0000000-0000-0000-0000-000000000001';
select t.ok((t.last_move()).reason = 'return' and (t.last_move()).qty_after = 3, 'so is a canceled order');
set role authenticated;

-- Many at once
select t.ok(bulk_inventory(:shop, array[:burger, :fries, :pizza]::uuid[], 'sold_out') = 2, 'bulk only touches your own items');
select t.ok((t.item('Pizza')).available, 'the other restaurant''s item is still on sale');
select set_item_stock(:fries, true, 0);
select t.ok(bulk_inventory(:shop, array[:burger, :fries]::uuid[], 'on_sale') = 1, 'an item with none left stays sold out');
select t.throws('select bulk_inventory(''b0000000-0000-0000-0000-000000000001'', array[''b0000000-0000-0000-0000-000000000004'']::uuid[], ''delete'')', 'not authorized', 'no bulk changes elsewhere');

-- Importing
select t.ok((import_inventory(:shop, :menu, '[{"name":"Elote","price":"5"},{"name":"burger","price":"11.50","stock":"7"}]', true)->>'added')::int = 1, 'a preview counts new items');
select t.ok((t.item('Elote')).id is null and (t.item('Burger')).price = 10, 'a preview changes nothing');
create temp table res as select import_inventory(:shop, :menu, '[
  {"name":"Elote","price":"5","section":"Sides","stock":"0","description":"Cotija"},
  {"name":"burger","price":"11.50","stock":"7"},
  {"sku":"hor","price":"","stock":"30","on_sale":"no"},
  {"name":"Bad","price":"five"},
  {"name":"","price":"1"},
  {"name":"Lost","price":"1","menu":"Nowhere"},
  {"name":"elote","price":"6"}]', false) as r;
select t.ok((select r->>'added' = '1' and r->>'updated' = '3' and r->>'failed' = '3' from res), 'good rows go in and bad rows are skipped');
select t.ok((select r->'rows'->3->>'message' like '%not a number%' and r->'rows'->5->>'message' like '%Nowhere%' from res), 'a skipped row says why');
select t.ok((t.item('elote')).price = 6 and not (t.item('elote')).available, 'a repeated row updates the new item, and zero stock is sold out');
select t.ok((select count(*) from menu_sections where menu_id = :menu and name = 'Sides') = 1, 'a missing section is made once');
select t.ok((t.item('Horchata')).stock_qty = 30 and not (t.item('Horchata')).available and (t.item('Horchata')).price = 4, 'found by code, and a blank price is left alone');
select t.ok((t.item('burger')).stock_qty = 7 and (t.last_move()).reason = 'import', 'imported counts are in the history');
select import_inventory(:shop, null, jsonb_build_array(jsonb_build_object('id', :fries::text, 'name', 'Loaded fries', 'section', 'Sides')), false);
select t.ok((t.item('Loaded fries')).id = :fries and (select name from menu_sections where id = (t.item('Loaded fries')).section_id) = 'Sides', 'an exported row can rename and move an item');
select t.ok((import_inventory(:shop, null, jsonb_build_array(jsonb_build_object('id', :pizza::text, 'name', 'Stolen', 'price', '1')), false)->>'failed')::int = 1, 'another restaurant''s id does nothing');
select t.ok((t.item('Pizza')).price = 12, 'and their item is unchanged');
select t.throws('select import_inventory(''b0000000-0000-0000-0000-000000000001'', null, ''[{"name":"x"}]'', false)', 'not authorized', 'no importing elsewhere');

-- Who can see what
select t.ok((list_inventory(:shop)->0) ?& array['price', 'image_url', 'sku', 'low_at', 'section'], 'the list has what the page shows');
select t.ok((select count(*) from stock_moves) > 5, 'the owner reads the history');
select t.throws('insert into stock_moves (restaurant_id, item_name, change, qty_after, reason) values (''a0000000-0000-0000-0000-000000000001'', ''x'', 1, 1, ''count'')', 'permission denied', 'nobody writes to it directly');
select t.throws('select apply_inventory_fields(''b0000000-0000-0000-0000-000000000004'', ''{"price":0}'')', 'permission denied', 'the helper is private');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok((select count(*) from stock_moves) = 0, 'another owner sees none of it');
set role anon; set request.jwt.claim.sub = '';
select t.throws('select count(*) from stock_moves', 'permission denied', 'nor do guests');
select t.throws('select list_inventory(''a0000000-0000-0000-0000-000000000001'')', 'permission denied', 'guests cannot list inventory');
reset role;
-- Deleting keeps the history
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select bulk_inventory(:shop, array[:burger]::uuid[], 'delete');
select t.ok((select count(*) from stock_moves where item_name = 'Burger' and item_id is null) > 2, 'the history outlives the item');
reset role;
select t.ok((select menu_item_id is null and name = 'Burger' from order_items where order_id = 'e0000000-0000-0000-0000-000000000001'), 'and so do past orders');
update restaurants set hub_template = 'tiles' where id = :shop;
update restaurants set hub_template = 'ticket' where id = :shop;
