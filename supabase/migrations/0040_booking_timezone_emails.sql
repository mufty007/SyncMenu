-- Booking dates follow the restaurant's local day. Hub returns timezone.
-- Email automations that still use the old TV-first copy get Free/public-page wording.
-- Run after 0039_hub_loyalty.sql.

create or replace function public.submit_booking_request(
  p_restaurant_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_event_date date,
  p_place text,
  p_guest_count int default 1,
  p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.booking_requests;
  v_tz text;
  v_today date;
begin
  if not exists (
    select 1 from public.restaurants r
    where r.id = p_restaurant_id and r.bookings_enabled and r.status = 'active'
  ) then
    raise exception 'Bookings are turned off';
  end if;
  if nullif(trim(coalesce(p_guest_name, '')), '') is null then raise exception 'Enter a name'; end if;
  if length(regexp_replace(coalesce(p_guest_phone, ''), '\D', '', 'g')) < 7 then
    raise exception 'Enter a phone number';
  end if;
  select coalesce(nullif(timezone, ''), 'UTC') into v_tz from public.restaurants where id = p_restaurant_id;
  v_today := (now() at time zone v_tz)::date;
  if p_event_date is null or p_event_date < v_today then raise exception 'Choose a date'; end if;
  if nullif(trim(coalesce(p_place, '')), '') is null then raise exception 'Enter a place'; end if;
  insert into public.booking_requests (
    restaurant_id, guest_name, guest_phone, event_date, place, guest_count, notes
  ) values (
    p_restaurant_id, trim(p_guest_name), trim(p_guest_phone), p_event_date, trim(p_place),
    greatest(1, least(coalesce(p_guest_count, 1), 500)), left(coalesce(p_notes, ''), 500)
  ) returning * into v;
  return jsonb_build_object('status', 'ok', 'id', v.id);
end;
$$;

create or replace function public.get_restaurant_hub(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_menus jsonb;
begin
  select * into v_restaurant from public.restaurants where id = p_restaurant;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select coalesce(jsonb_agg(public.menu_payload(m.*) order by m.name), '[]'::jsonb)
    into v_menus
    from public.menus m
    where m.restaurant_id = p_restaurant and m.show_on_hub;
  return jsonb_build_object(
    'status', 'ok',
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'logo_url', v_restaurant.logo_url,
      'brand_color', v_restaurant.brand_color,
      'currency', v_restaurant.currency,
      'timezone', v_restaurant.timezone,
      'links', v_restaurant.links,
      'about', v_restaurant.about,
      'hub_template', v_restaurant.hub_template,
      'bookings_enabled', v_restaurant.bookings_enabled,
      'loyalty_enabled', public.loyalty_enabled(p_restaurant)
    ),
    'menus', v_menus
  );
end $$;

revoke all on function
  public.submit_booking_request(uuid, text, text, date, text, int, text),
  public.get_restaurant_hub(uuid)
from public, anon, authenticated;
grant execute on function
  public.submit_booking_request(uuid, text, text, date, text, int, text),
  public.get_restaurant_hub(uuid)
to anon, authenticated;

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,welcome,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#FF6B2C;font-size:24px">Welcome to SyncMenu</h1><p>Hi — your public menu is ready to set up. Here's how to go live in minutes:</p><ol><li>Finish your restaurant profile</li><li>Swap the starter items for your real menu</li><li>Put the public page QR or an NFC tag on the cart</li></ol><p><a href="{{origin}}/app/menus" style="background:#FF6B2C;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block">Open your dashboard</a></p><p style="color:#52606D;font-size:13px;margin-top:32px">Questions? Reply to this email — we're here to help.</p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,welcome,html}', '') like '%digital menu board%';

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,trial_ending,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#FF6B2C;font-size:22px">Your trial is ending soon</h1><p><strong>{{restaurant_name}}</strong> has <strong>{{trial_days_left}} day(s)</strong> left on your free trial.</p><p>After the trial, guests can still open the menu and order on Free. Subscribe to keep higher limits. TV boards need a restaurant plan plus the TV add-on.</p><p><a href="{{billing_url}}" style="background:#FF6B2C;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block">Choose a plan</a></p><p style="color:#52606D;font-size:13px;margin-top:24px">Need help? Just reply to this email.</p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,trial_ending,html}', '') like '%every feature stays on every plan%';

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,trial_expired,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#FF6B2C;font-size:22px">Your trial has ended</h1><p><strong>{{restaurant_name}}</strong> is now on Free. Guests can still open the menu and order.</p><p>TV boards pause unless the restaurant is on a plan with the TV add-on. Subscribe anytime from billing.</p><p><a href="{{billing_url}}" style="background:#FF6B2C;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block">Choose a plan</a></p><p><a href="{{origin}}/app/public" style="color:#E4501A">Open the public page</a></p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,trial_expired,html}', '') like '%are paused until you subscribe%';

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,subscription_confirmed,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#FF6B2C;font-size:22px">You're all set!</h1><p>Thanks — <strong>{{restaurant_name}}</strong> is now on the <strong>{{plan_name}}</strong> plan.</p><p>Your menus, public page, and ordering stay live. Manage billing anytime from your dashboard.</p><p><a href="{{billing_url}}" style="background:#FF6B2C;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block">Manage billing</a></p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,subscription_confirmed,html}', '') like '%Your screens stay live%';

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,payment_failed,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#E5484D;font-size:22px">We couldn't process your payment</h1><p>Your subscription for <strong>{{restaurant_name}}</strong> needs attention.</p><p>Update your card to keep this plan active.</p><p><a href="{{billing_url}}" style="background:#FF6B2C;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block">Update payment method</a></p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,payment_failed,html}', '') like '%keep your menu boards live%';

update public.platform_settings
set config = jsonb_set(
  config,
  '{email,automations,account_suspended,html}',
  to_jsonb($html$<div style="font-family:Poppins,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2933"><h1 style="color:#E5484D;font-size:22px">Account suspended</h1><p>Your SyncMenu account for <strong>{{restaurant_name}}</strong> has been suspended.</p><p>The public menu and ordering stay off until the account is restored. Contact support if you have questions.</p><p style="color:#52606D;font-size:13px;margin-top:24px">Reply to this email for help.</p></div>$html$::text),
  true
)
where id = 1
  and coalesce(config#>>'{email,automations,account_suspended,html}', '') like '%Your screens will not display%';
