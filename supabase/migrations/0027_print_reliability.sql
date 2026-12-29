-- Tickets that fail to print, or that a bridge claimed and never finished,
-- are tried again instead of being lost. Old tickets never print by surprise.

alter table public.print_jobs add column retry_at timestamptz;

-- Anything already stuck is history by now, so it must not start printing.
update public.print_jobs
set status = 'canceled', last_error = coalesce(last_error, 'Too old to print')
where status in ('queued', 'claimed', 'printing') and created_at < now() - interval '2 hours';

-- As in 0018, plus retries. A claim runs out after 2 minutes, so a bridge that
-- stopped halfway doesn't take the ticket with it.
create or replace function public.claim_print_jobs(p_device_token uuid, p_limit int default 10)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_device public.print_bridge_devices; v_jobs jsonb;
begin
  select * into v_device from public.print_bridge_devices where device_token = p_device_token;
  if not found then raise exception 'invalid bridge token'; end if;
  update public.print_bridge_devices set last_seen_at = now() where id = v_device.id;

  update public.print_jobs
  set status = 'failed', last_error = coalesce(last_error, case
    when created_at < now() - interval '2 hours' then 'Nothing was connected to print this in time'
    else 'Printing stopped before it finished' end)
  where restaurant_id = v_device.restaurant_id
    and ((status = 'queued' and created_at < now() - interval '2 hours')
      or (status = 'claimed' and claimed_at < now() - interval '2 minutes'
          and (attempts >= 5 or created_at < now() - interval '2 hours')));

  with picked as (
    select pj.id
    from public.print_jobs pj
    join public.printers pr on pr.id = pj.printer_id
    where pj.restaurant_id = v_device.restaurant_id
      and ((pj.status = 'queued' and coalesce(pj.retry_at, now()) <= now())
        or (pj.status = 'claimed' and pj.claimed_at < now() - interval '2 minutes'))
      and pr.enabled
    order by pj.created_at
    limit greatest(least(coalesce(p_limit, 10), 50), 1)
    for update of pj skip locked
  ),
  claimed as (
    update public.print_jobs pj
    set status = 'claimed', claimed_by = v_device.id::text, claimed_at = now(), attempts = attempts + 1
    from picked where pj.id = picked.id
    returning pj.*
  )
  select jsonb_agg(jsonb_build_object(
    'id', c.id, 'printer_id', c.printer_id, 'job_type', c.job_type, 'payload', c.payload,
    'attempts', c.attempts,
    'printer', jsonb_build_object('id', pr.id, 'name', pr.name, 'type', pr.type, 'role', pr.role,
      'connection', pr.connection, 'paper_width', pr.paper_width)
  ) order by c.created_at)
  into v_jobs
  from claimed c join public.printers pr on pr.id = c.printer_id;

  return jsonb_build_object('status', 'ok', 'jobs', coalesce(v_jobs, '[]'::jsonb));
end;
$$;

-- Bridges already installed call this with the first four arguments.
drop function public.complete_print_job(uuid, uuid, boolean, text);
create function public.complete_print_job(
  p_device_token uuid, p_job_id uuid, p_ok boolean, p_error text default null, p_skip boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_device public.print_bridge_devices; v_job public.print_jobs;
begin
  select * into v_device from public.print_bridge_devices where device_token = p_device_token;
  if not found then raise exception 'invalid bridge token'; end if;
  select * into v_job from public.print_jobs
  where id = p_job_id and restaurant_id = v_device.restaurant_id for update;
  if not found then raise exception 'job not found'; end if;

  if v_job.status in ('done', 'canceled') then return to_jsonb(v_job); end if;
  if p_ok then
    update public.print_jobs set status = 'done', last_error = null, completed_at = now()
    where id = p_job_id returning * into v_job;
  elsif p_skip then
    update public.print_jobs set status = 'canceled', last_error = coalesce(p_error, 'Skipped')
    where id = p_job_id returning * into v_job;
  -- A late failure must not undo another device's fresh claim.
  elsif v_job.status = 'claimed' and v_job.claimed_by = v_device.id::text then
    -- Waits 10s, 30s, 90s, then 4.5 minutes.
    update public.print_jobs
    set status = case when attempts >= 5 then 'failed' else 'queued' end,
        retry_at = now() + make_interval(secs => 10 * power(3, least(greatest(attempts, 1), 5) - 1)),
        last_error = coalesce(p_error, 'print failed')
    where id = p_job_id returning * into v_job;
  end if;
  return to_jsonb(v_job);
end;
$$;

-- The browser print station waits for a person, so it keeps its claim alive.
create function public.hold_print_job(p_device_token uuid, p_job_id uuid)
returns boolean language sql security definer set search_path = public as $$
  with held as (
    update public.print_jobs j set claimed_at = now()
    from public.print_bridge_devices d
    where d.device_token = p_device_token and j.id = p_job_id and j.restaurant_id = d.restaurant_id
      and j.status = 'claimed' and j.claimed_by = d.id::text
    returning 1)
  select exists (select 1 from held)
$$;

-- Prints a failed ticket again as a new job, once per failure.
create function public.reprint_job(p_job_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v public.print_jobs; v_id uuid;
begin
  select * into v from public.print_jobs where id = p_job_id for update;
  if not found or not public.user_is_accepted_member(v.restaurant_id) then raise exception 'not authorized'; end if;
  if v.status <> 'failed' then raise exception 'This ticket is already being printed'; end if;
  if not exists (select 1 from public.printers where id = v.printer_id and enabled) then
    raise exception 'That printer was removed or turned off';
  end if;
  update public.print_jobs set status = 'canceled' where id = v.id;
  insert into public.print_jobs (restaurant_id, printer_id, order_id, job_type, payload)
  values (v.restaurant_id, v.printer_id, v.order_id, v.job_type, v.payload) returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.claim_print_jobs(uuid, int) from public;
revoke all on function public.complete_print_job(uuid, uuid, boolean, text, boolean) from public;
revoke all on function public.hold_print_job(uuid, uuid) from public;
revoke all on function public.reprint_job(uuid) from public, anon;
grant execute on function public.claim_print_jobs(uuid, int) to anon, authenticated, service_role;
grant execute on function public.complete_print_job(uuid, uuid, boolean, text, boolean) to anon, authenticated, service_role;
grant execute on function public.hold_print_job(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.reprint_job(uuid) to authenticated;
