-- LOCAL TESTS ONLY. Do not paste this into the Supabase SQL editor.
-- run.mjs sets this flag; anywhere else the script stops here.
do $$ begin
  if current_setting('syncmenu.local_test', true) is distinct from 'yes' then
    raise exception 'Local test file: run it with node supabase/tests/run.mjs, never on a real project';
  end if;
end $$;

\set shop '''a0000000-0000-0000-0000-000000000001'''
insert into print_bridge_devices (id, restaurant_id, device_token) values
  ('f0000000-0000-0000-0000-000000000001', :shop, 'f0000000-0000-0000-0000-0000000000aa'),
  ('f0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-0000000000bb'),
  ('f0000000-0000-0000-0000-000000000003', :shop, 'f0000000-0000-0000-0000-0000000000cc');
create function t.job(age interval default '0', st text default 'queued', n int default 0) returns uuid language sql security definer as $$
  insert into print_jobs (restaurant_id, printer_id, job_type, payload, created_at, status, attempts, claimed_at, claimed_by)
  select restaurant_id, id, 'kitchen', '{"items": []}', now() - age, st, n, now() - age, 'f0000000-0000-0000-0000-000000000001'
  from printers where role = 'kitchen' returning id $$;
create function t.claim(k text default 'aa', n int default 5) returns int language sql as $$
  select jsonb_array_length(claim_print_jobs(('f0000000-0000-0000-0000-0000000000' || k)::uuid, n)->'jobs') $$;
create function t.is(j uuid, s text) returns boolean language sql security definer as $$ select status = s from print_jobs where id = j $$;
create table t.v (k text primary key, v uuid); grant all on t.v to public;
grant execute on all functions in schema t to public;

-- Failing, waiting and giving up
insert into t.v values ('a', t.job()); select v as a from t.v where k = 'a' \gset
set role anon;
select t.ok(t.claim('bb') = 0, 'another restaurant''s bridge gets nothing');
select t.ok(t.claim() = 1 and t.claim() = 0, 'a ticket is claimed once');
select complete_print_job(p_device_token => 'f0000000-0000-0000-0000-0000000000aa', p_job_id => :'a', p_ok => false, p_error => 'TCP timeout');
select t.ok(t.is(:'a', 'queued'), 'a failed print goes back in the queue, using the old arguments');
select t.ok(t.claim() = 0, 'but not straight away');
reset role;
do $$ declare a uuid := (select v from t.v where k = 'a'); begin
  for i in 2..5 loop
    update print_jobs set retry_at = now() where id = a;
    perform t.ok(t.claim() = 1, 'try ' || i);
    perform complete_print_job('f0000000-0000-0000-0000-0000000000aa', a, false, 'TCP timeout');
  end loop;
end $$;
select t.ok(t.is(:'a', 'failed') and t.claim() = 0, 'it stops after five tries');

-- Printing it again
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t.throws(format('select reprint_job(%L)', :'a'), 'not authorized', 'other restaurants cannot reprint');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select reprint_job(:'a') as b \gset
select t.throws(format('select reprint_job(%L)', :'a'), 'already', 'a double tap prints one copy');
reset role;
select t.ok(t.claim() = 1, 'the copy prints');
select complete_print_job('f0000000-0000-0000-0000-0000000000aa', :'b', true);
select complete_print_job('f0000000-0000-0000-0000-0000000000aa', :'b', false, 'late');
select t.ok(t.is(:'b', 'done'), 'a late failure cannot undo a printed ticket');

-- A bridge that stops halfway
select t.job() as c \gset
select t.ok(t.claim() = 1, 'claimed');
update print_jobs set claimed_at = now() - interval '3 minutes' where id = :'c';
select t.ok(hold_print_job('f0000000-0000-0000-0000-0000000000aa', :'c'), 'its own device can hold it');
select t.ok(t.claim() = 0, 'a held ticket is not taken');
select t.ok(not hold_print_job('f0000000-0000-0000-0000-0000000000bb', :'c'), 'another restaurant cannot hold it');
update print_jobs set claimed_at = now() - interval '3 minutes' where id = :'c';
select t.ok(t.claim('cc') = 1, 'an abandoned ticket is claimed by another bridge');
select complete_print_job('f0000000-0000-0000-0000-0000000000aa', :'c', false, 'late');
select t.ok(t.is(:'c', 'claimed'), 'the first bridge cannot disturb it');
select complete_print_job('f0000000-0000-0000-0000-0000000000cc', :'c', false, null, true);
select t.ok(t.is(:'c', 'canceled') and t.claim() = 0, 'a skipped ticket stays skipped');

-- Old tickets
select t.job('3 hours') as d \gset
select t.job('3 hours', 'claimed', 1) as e \gset
select t.job('3 minutes', 'claimed', 5) as f \gset
select t.ok(t.claim() = 0, 'old tickets do not print by themselves');
select t.ok(t.is(:'d', 'failed') and t.is(:'e', 'failed') and t.is(:'f', 'failed'), 'they are listed as failed');
select t.job('5 minutes') as g \gset
select t.job('10 minutes') as h \gset
select t.ok(claim_print_jobs('f0000000-0000-0000-0000-0000000000aa', 5) #>> '{jobs,0,id}' = :'h', 'tickets print oldest first');
set role anon;
select t.throws(format('select reprint_job(%L)', :'d'), 'permission denied', 'guests cannot reprint');
