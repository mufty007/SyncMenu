-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

-- Supabase lets guests run every new function unless it is revoked by name.
select t.ok(not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.pronamespace = 'public'::regnamespace and p.proname like 'service\_%' and has_function_privilege(r, p.oid, 'execute')),
  'only the server can run service functions');
select t.ok(not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.pronamespace = 'public'::regnamespace
    and p.proname in ('award_loyalty_for_order', 'loyalty_new_card', 'loyalty_find_card', 'loyalty_card_json', 'loyalty_offer', 'loyalty_enabled', 'loyalty_can_edit')
    and has_function_privilege(r, p.oid, 'execute')),
  'loyalty helpers stay private');

update platform_settings set config = config || '{"email": {"smtp2go_api_key": "SECRET"}, "clover": {"app_secret": "SECRET", "cron_secret": "SECRET", "enabled": true}}';
set role anon;
select t.throws('select service_email_config()', 'permission denied', 'guests cannot read the email key');
select t.throws('select service_clover_config()', 'permission denied', 'or the Clover secret');
select t.throws('select platform_settings_config()', 'permission denied', 'or the settings they come from');
select t.throws('select service_queue_automation(gen_random_uuid(), ''welcome'')', 'permission denied', 'or queue emails');
select t.throws('select unsubscribe_marketing(gen_random_uuid())', 'permission denied', 'or unsubscribe someone else');
select t.ok(get_platform_settings()::text not like '%SECRET%', 'public settings hold no secrets');
select t.ok(get_clover_feature_status()::text not like '%SECRET%', 'nor does the Clover status');
select t.ok(get_public_menu('a0000000-0000-0000-0000-000000000002') is not null, 'guests can still open a menu');

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.throws('select service_clover_config()', 'permission denied', 'restaurant owners cannot read secrets either');
select t.throws('select platform_settings_config()', 'permission denied', 'by any route');
select t.ok(restaurant_plan_limits('a0000000-0000-0000-0000-000000000001') ? 'screens', 'owners still see their plan limits');
insert into menus (restaurant_id, name) values ('a0000000-0000-0000-0000-000000000001', 'Second');
update menu_items set price = 11 where id = 'a0000000-0000-0000-0000-000000000004';
select t.ok((select price from menu_items where id = 'a0000000-0000-0000-0000-000000000004') = 11, 'and can add a menu and change a price');

reset role; set role service_role;
select t.ok(service_clover_config()->>'app_secret' = 'SECRET' and service_email_config()->>'smtp2go_api_key' = 'SECRET', 'the server still gets its settings');
select unsubscribe_marketing('00000000-0000-0000-0000-00000000000a');
select t.ok(service_queue_automation('a0000000-0000-0000-0000-000000000001', 'welcome') is not null, 'and can queue emails');
