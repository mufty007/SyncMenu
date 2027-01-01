-- SyncMenu migration 0038 — Wallet pass auth, device updates, and tap-to-pay location context.
-- Run after 0037_tap_to_pay.sql.

alter table public.loyalty_cards
  add column if not exists wallet_auth text;

update public.loyalty_cards
set wallet_auth = encode(extensions.gen_random_bytes(16), 'hex')
where wallet_auth is null;

alter table public.loyalty_cards
  alter column wallet_auth set default encode(extensions.gen_random_bytes(16), 'hex');

create or replace function public.loyalty_touch_wallet()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.wallet_updated_at := now();
  if new.wallet_serial is null then new.wallet_serial := new.token; end if;
  if new.wallet_auth is null then new.wallet_auth := encode(extensions.gen_random_bytes(16), 'hex'); end if;
  return new;
end;
$$;

create or replace function public.loyalty_push_wallet()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.wallet_serial is null then return new; end if;
  perform net.http_post(
    url := 'https://hhncgqdqnznnlcoswmrm.supabase.co/functions/v1/loyalty-wallet',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', coalesce(
        (select config->'email'->>'cron_secret' from public.platform_settings where id = 1),
        ''
      )
    ),
    body := jsonb_build_object('platform', 'notify', 'serial', new.wallet_serial)
  );
  return new;
exception when undefined_function or undefined_table then
  return new;
end;
$$;

drop trigger if exists loyalty_cards_wallet_push on public.loyalty_cards;
create trigger loyalty_cards_wallet_push
  after update of punch_count, points_balance, short_code on public.loyalty_cards
  for each row execute function public.loyalty_push_wallet();

create or replace function public.wallet_pass_record(p_serial text, p_auth text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.loyalty_cards; v_rest public.restaurants;
begin
  select * into v from public.loyalty_cards
  where wallet_serial = trim(coalesce(p_serial, ''))
    and wallet_auth = trim(coalesce(p_auth, ''));
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into v_rest from public.restaurants where id = v.restaurant_id;
  return jsonb_build_object(
    'status', 'ok',
    'token', v.token,
    'short_code', v.short_code,
    'serial', v.wallet_serial,
    'auth', v.wallet_auth,
    'punch_count', v.punch_count,
    'points_balance', v.points_balance,
    'updated_at', v.wallet_updated_at,
    'restaurant', jsonb_build_object(
      'id', v_rest.id, 'name', v_rest.name, 'brand_color', v_rest.brand_color, 'logo_url', v_rest.logo_url
    )
  );
end;
$$;

create or replace function public.wallet_card_for_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.loyalty_cards;
begin
  select * into v from public.loyalty_cards where token = trim(coalesce(p_token, ''));
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  return public.wallet_pass_record(coalesce(v.wallet_serial, v.token), v.wallet_auth);
end;
$$;

create or replace function public.wallet_register_device(
  p_device text, p_serial text, p_auth text, p_push text
)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.loyalty_cards
  where wallet_serial = trim(p_serial) and wallet_auth = trim(p_auth);
  if v_id is null then raise exception 'not authorized'; end if;
  insert into public.loyalty_wallet_devices (device_library_id, push_token, card_id, updated_at)
  values (trim(p_device), trim(p_push), v_id, now())
  on conflict (device_library_id, card_id) do update
    set push_token = excluded.push_token, updated_at = now();
end;
$$;

create or replace function public.wallet_unregister_device(p_device text, p_serial text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.loyalty_wallet_devices d
  using public.loyalty_cards c
  where d.card_id = c.id
    and d.device_library_id = trim(p_device)
    and c.wallet_serial = trim(p_serial)
    and c.wallet_auth = trim(p_auth);
end;
$$;

create or replace function public.wallet_updated_serials(p_device text, p_since timestamptz default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'serialNumbers', coalesce(jsonb_agg(c.wallet_serial), '[]'::jsonb),
    'lastUpdated', coalesce(max(c.wallet_updated_at), now())
  )
  from public.loyalty_wallet_devices d
  join public.loyalty_cards c on c.id = d.card_id
  where d.device_library_id = trim(p_device)
    and (p_since is null or c.wallet_updated_at > p_since);
$$;

create or replace function public.wallet_push_tokens(p_serial text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(d.push_token), '[]'::jsonb)
  from public.loyalty_wallet_devices d
  join public.loyalty_cards c on c.id = d.card_id
  where c.wallet_serial = trim(p_serial);
$$;

create or replace function public.service_tap_context(p_device text, p_session text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_device public.pos_devices;
  v_staff public.pos_staff;
  v_account text;
  v_currency text;
  v_name text;
begin
  v_device := public.pos_device(p_device);
  if v_device.kind <> 'terminal' then raise exception 'not authorized'; end if;
  v_staff := public.pos_session_staff(v_device, p_session);
  if not public.restaurant_ordering_entitled(v_device.restaurant_id) then
    raise exception 'Ordering is turned off';
  end if;
  select account_id into v_account from public.payment_accounts
  where restaurant_id = v_device.restaurant_id and charges_enabled and disconnected_at is null;
  select currency, name into v_currency, v_name from public.restaurants where id = v_device.restaurant_id;
  return jsonb_build_object(
    'restaurant_id', v_device.restaurant_id,
    'restaurant_name', v_name,
    'device_id', v_device.id,
    'staff', jsonb_build_object('id', v_staff.id, 'name', v_staff.name, 'role', v_staff.role),
    'account_id', v_account,
    'currency', v_currency,
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'total', o.total, 'tip', o.tip,
        'payment_status', o.payment_status, 'guest_label', o.guest_label
      ) order by o.created_at)
      from public.orders o
      where o.restaurant_id = v_device.restaurant_id
        and o.status not in ('canceled', 'completed')
        and o.payment_status in ('unpaid', 'partial')
        and o.total > 0
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function
  public.wallet_pass_record(text, text),
  public.wallet_card_for_token(text),
  public.wallet_register_device(text, text, text, text),
  public.wallet_unregister_device(text, text, text),
  public.wallet_updated_serials(text, timestamptz),
  public.wallet_push_tokens(text),
  public.loyalty_push_wallet(),
  public.service_tap_context(text, text)
from public, anon, authenticated;

grant execute on function
  public.wallet_pass_record(text, text),
  public.wallet_card_for_token(text),
  public.wallet_register_device(text, text, text, text),
  public.wallet_unregister_device(text, text, text),
  public.wallet_updated_serials(text, timestamptz),
  public.wallet_push_tokens(text),
  public.service_tap_context(text, text)
to service_role;
