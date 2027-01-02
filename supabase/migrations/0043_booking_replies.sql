-- SyncMenu migration 0043: booking requests carry a start time and an email, the
-- owner is emailed about them, and the guest gets the owner's answer.
-- Run after 0042_public_page.sql, together with deploying the booking-email function.

alter table public.booking_requests
  add column if not exists event_time time,
  add column if not exists guest_email text,
  add column if not exists reply text not null default '',
  -- Each email goes out once.
  add column if not exists owner_emailed_at timestamptz,
  add column if not exists guest_emailed_status text;

drop function if exists public.submit_booking_request(uuid, text, text, date, text, int, text);
create or replace function public.submit_booking_request(
  p_restaurant_id uuid, p_guest_name text, p_guest_phone text, p_event_date date, p_place text,
  p_guest_count int default 1, p_notes text default '', p_event_time time default null, p_guest_email text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.booking_requests; v_tz text;
  v_digits text := regexp_replace(coalesce(p_guest_phone, ''), '\D', '', 'g');
  v_email text := nullif(lower(trim(coalesce(p_guest_email, ''))), '');
begin
  select coalesce(nullif(timezone, ''), 'UTC') into v_tz from public.restaurants
  where id = p_restaurant_id and bookings_enabled and status = 'active';
  if not found then raise exception 'Bookings are turned off'; end if;
  if nullif(trim(coalesce(p_guest_name, '')), '') is null then raise exception 'Enter a name'; end if;
  if length(v_digits) not between 7 and 15 then raise exception 'Enter a phone number'; end if;
  if p_event_date is null or p_event_date < (now() at time zone v_tz)::date or p_event_date > current_date + 730 then
    raise exception 'Choose a date';
  end if;
  if nullif(trim(coalesce(p_place, '')), '') is null then raise exception 'Enter a place'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'Check the email address';
  end if;

  -- One at a time per restaurant, so the limits below cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p_restaurant_id, 0));
  -- Pressing send twice is one request.
  select * into v from public.booking_requests
  where restaurant_id = p_restaurant_id and status = 'pending' and event_date = p_event_date
    and regexp_replace(guest_phone, '\D', '', 'g') = v_digits and place = left(trim(p_place), 200);
  if found then return jsonb_build_object('status', 'ok', 'id', v.id); end if;
  if (select count(*) from public.booking_requests where restaurant_id = p_restaurant_id
        and created_at > now() - interval '1 day' and regexp_replace(guest_phone, '\D', '', 'g') = v_digits) >= 3
     or (select count(*) from public.booking_requests where restaurant_id = p_restaurant_id
        and created_at > now() - interval '1 day') >= 40 then
    raise exception 'Too many requests today. Please call instead';
  end if;

  insert into public.booking_requests (restaurant_id, guest_name, guest_phone, guest_email, event_date, event_time, place, guest_count, notes)
  values (p_restaurant_id, left(trim(p_guest_name), 80), left(trim(p_guest_phone), 30), v_email, p_event_date, p_event_time,
    left(trim(p_place), 200), greatest(1, least(coalesce(p_guest_count, 1), 500)), left(coalesce(p_notes, ''), 500))
  returning * into v;
  return jsonb_build_object('status', 'ok', 'id', v.id);
end;
$$;

drop function if exists public.set_booking_status(uuid, text);
create or replace function public.set_booking_status(p_id uuid, p_status text, p_reply text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.booking_requests;
begin
  if p_status not in ('accepted', 'declined', 'pending') then raise exception 'Unknown status'; end if;
  update public.booking_requests b
    set status = p_status, reply = coalesce(left(trim(p_reply), 500), reply), updated_at = now()
    where b.id = p_id and public.user_is_accepted_member(b.restaurant_id)
    returning * into v;
  if not found then raise exception 'not authorized'; end if;
  return to_jsonb(v);
end;
$$;

-- Hands out each email once, with everything it says. Null means there is nothing to send.
create or replace function public.service_claim_booking_email(p_id uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.booking_requests; r public.restaurants; v_to text;
begin
  select * into v from public.booking_requests where id = p_id for update;
  if not found then return null; end if;
  select * into r from public.restaurants where id = v.restaurant_id;
  if p_kind = 'request' then
    if v.owner_emailed_at is not null or v.status <> 'pending' or v.created_at < now() - interval '1 day' then return null; end if;
    select email into v_to from auth.users where id = coalesce(r.owner_id,
      (select owner_user_id from public.studios where id = r.managed_by_studio_id));
    if v_to is null then return null; end if;
    update public.booking_requests set owner_emailed_at = now() where id = p_id;
  elsif p_kind = 'reply' then
    v_to := v.guest_email;
    if v_to is null or v.status = 'pending' or v.guest_emailed_status is not null then return null; end if;
    update public.booking_requests set guest_emailed_status = v.status where id = p_id;
  else
    return null;
  end if;
  return jsonb_build_object('to', v_to, 'status', v.status, 'reply', v.reply, 'restaurant', r.name,
    'restaurant_phone', r.links->>'phone', 'restaurant_id', r.id,
    'guest_name', v.guest_name, 'guest_phone', v.guest_phone, 'guest_email', v.guest_email,
    'date', to_char(v.event_date, 'FMDay, FMMonth FMDD, YYYY'), 'time', to_char(v.event_time, 'FMHH12:MI AM'),
    'place', v.place, 'guest_count', v.guest_count, 'notes', v.notes);
end;
$$;

-- The email did not go out, so it may be tried again.
create or replace function public.service_release_booking_email(p_id uuid, p_kind text)
returns void language sql security definer set search_path = public as $$
  update public.booking_requests set
    owner_emailed_at = case when p_kind = 'request' then null else owner_emailed_at end,
    guest_emailed_status = case when p_kind = 'reply' then null else guest_emailed_status end
  where id = p_id;
$$;

revoke all on function
  public.submit_booking_request(uuid, text, text, date, text, int, text, time, text),
  public.set_booking_status(uuid, text, text),
  public.service_claim_booking_email(uuid, text), public.service_release_booking_email(uuid, text)
from public, anon, authenticated;
grant execute on function public.submit_booking_request(uuid, text, text, date, text, int, text, time, text) to anon, authenticated;
grant execute on function public.set_booking_status(uuid, text, text) to authenticated;
grant execute on function public.service_claim_booking_email(uuid, text), public.service_release_booking_email(uuid, text) to service_role;
