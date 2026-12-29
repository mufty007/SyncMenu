-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
grant select, insert, update, delete on storage.objects to authenticated;
create policy test_read on storage.objects for select to authenticated using (true);
create function t.up(path text, mb numeric default 1) returns text language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values ('menu-images', path, jsonb_build_object('size', (mb * 1048576)::bigint)) returning name $$;
grant execute on all functions in schema t to public;
update restaurants set trial_ends_at = now() + interval '5 days';

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t.up('a0000000-0000-0000-0000-000000000001/burger.jpg', 99);
select t.ok(get_storage_usage(:shop) = jsonb_build_object('used_bytes', 99 * 1048576, 'limit_mb', 100), 'menu photos count towards the trial limit');
select t.up('a0000000-0000-0000-0000-000000000001/media/x.mp4', 2);
select t.throws('select t.up(''a0000000-0000-0000-0000-000000000001/media/y.jpg'')', 'row-level security', 'a full account cannot upload');
select t.throws('update storage.objects set metadata = ''{"size": 1}''', 'row-level security', 'or replace a file');
select t.throws('select t.up(''b0000000-0000-0000-0000-000000000001/x.jpg'')', 'row-level security', 'or use another restaurant''s space');
select t.throws('select t.up(''nonsense/x.jpg'')', 'uuid|row-level security', 'or a path that belongs to nobody');
select t.throws('select get_storage_usage(''b0000000-0000-0000-0000-000000000001'')', 'not authorized', 'or see another restaurant''s usage');
select t.throws('select restaurant_storage_bytes(''b0000000-0000-0000-0000-000000000001'')', 'permission denied', 'the helper is private');
delete from storage.objects where name like '%/media/x.mp4';
select t.ok(t.up('a0000000-0000-0000-0000-000000000001/media/z.jpg') is not null, 'deleting a file makes room');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.ok(t.up('b0000000-0000-0000-0000-000000000001/x.jpg') is not null, 'other restaurants are not affected');

reset role;
insert into subscriptions (restaurant_id, plan_id, status) values (:shop, 'starter', 'active')
  on conflict (restaurant_id) do update set plan_id = 'starter', status = 'active';
select t.ok(restaurant_storage_limit_mb(:shop) = 50, 'Starter has 50 MB');
update subscriptions set plan_id = 'pro' where restaurant_id = :shop;
select t.ok(restaurant_storage_limit_mb(:shop) = 500, 'Pro has 500 MB');
update subscriptions set status = 'canceled' where restaurant_id = :shop;
select t.ok(restaurant_storage_limit_mb(:shop) = 100, 'a canceled plan no longer counts');
