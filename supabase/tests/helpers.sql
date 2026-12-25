-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

create schema t;
create function t.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'not ok - %', label; end if;
  raise notice 'ok - %', label;
end $$;
-- Passes only when the statement fails with a matching message.
create function t.throws(stmt text, pattern text, label text) returns void language plpgsql as $$
begin
  begin execute stmt;
  exception when others then
    if sqlerrm !~* pattern then raise exception 'not ok - % (got: %)', label, sqlerrm; end if;
    raise notice 'ok - %', label; return;
  end;
  raise exception 'not ok - % (did not fail)', label;
end $$;
grant usage on schema t to public;
grant execute on all functions in schema t to public;

-- Two tenants, each with a menu, so tests can check isolation.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local');
insert into restaurants (id, owner_id, name, currency) values
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Shop A', 'USD'),
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Shop B', 'USD');
insert into menus (id, restaurant_id, name, show_on_hub) values
  ('a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Menu A', true),
  ('b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'Menu B', true);
insert into menu_sections (id, menu_id, name) values
  ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000002', 'Mains'),
  ('b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', 'Mains');
insert into menu_items (id, section_id, name, price) values
  ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000003', 'Burger', 10.00),
  ('a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000003', 'Fries', 4.00),
  ('b0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000003', 'Pizza', 12.00);
update restaurant_ordering_settings set enabled = true, tax_rate_bps = 1000;
insert into printers (restaurant_id, name, type, role) values
  ('a0000000-0000-0000-0000-000000000001', 'Kitchen', 'bridge', 'kitchen'),
  ('a0000000-0000-0000-0000-000000000001', 'Receipt', 'bridge', 'receipt');
