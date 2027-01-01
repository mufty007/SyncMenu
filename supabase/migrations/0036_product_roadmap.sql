-- SyncMenu migration 0036 — Free plan, application fees, TV add-on,
-- NFC loyalty join, Wallet serials, hub templates, inventory, and bookings.
-- Run after 0035_loyalty.sql.

-- ------------------------------------------------------------------
-- Platform settings
-- ------------------------------------------------------------------

update public.platform_settings
set config = coalesce(config, '{}'::jsonb)
  || jsonb_build_object(
    'fees', jsonb_build_object('order_cents', 5, 'tip_cents', 2),
    'tv', jsonb_build_object(
      'enabled', true,
      'pricing', jsonb_build_object('monthly', 12, 'annualMonthly', 10)
    )
  )
  || jsonb_build_object(
    'plan_limits', coalesce(config->'plan_limits', '{}'::jsonb) || jsonb_build_object(
      'free', jsonb_build_object('screens', 0, 'menus', 5, 'storageMb', 50)
    )
  )
  || jsonb_build_object(
    'pricing', coalesce(config->'pricing', '{}'::jsonb) || jsonb_build_object(
      'free', jsonb_build_object('monthly', 0, 'annualMonthly', 0)
    )
  ),
  updated_at = now()
where id = 1;

alter table public.subscription_addons
  drop constraint if exists subscription_addons_addon_id_check;
alter table public.subscription_addons
  add constraint subscription_addons_addon_id_check
  check (addon_id in ('clover', 'ordering', 'tv'));

alter table public.restaurants
  add column if not exists tv_grandfathered boolean not null default false,
  add column if not exists hub_template text not null default 'classic'
    check (hub_template in ('classic', 'bold', 'cart')),
  add column if not exists bookings_enabled boolean not null default false;

update public.restaurants r
set tv_grandfathered = true
where exists (
  select 1 from public.subscriptions s
  where s.restaurant_id = r.id and s.status in ('active', 'trialing')
    and coalesce(s.plan_id, '') not in ('', 'free')
) or exists (
  select 1 from public.screens sc where sc.restaurant_id = r.id
);

alter table public.menu_items
  add column if not exists stock_tracked boolean not null default false,
  add column if not exists stock_qty int not null default 0
    check (stock_qty >= 0);

alter table public.order_items
  add column if not exists stock_applied int not null default 0;

alter table public.payment_checkouts
  add column if not exists application_fee numeric(12, 2) not null default 0;

alter table public.order_payments
  add column if not exists application_fee numeric(12, 2) not null default 0;

alter table public.loyalty_cards
  add column if not exists wallet_serial text,
  add column if not exists wallet_updated_at timestamptz not null default now();

update public.loyalty_cards
set wallet_serial = token
where wallet_serial is null;

create unique index if not exists loyalty_cards_wallet_serial_uidx
  on public.loyalty_cards (wallet_serial);

create table if not exists public.loyalty_wallet_devices (
  device_library_id text not null,
  push_token text not null,
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (device_library_id, card_id)
);

create table if not exists public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  guest_name text not null,
  guest_phone text not null,
  event_date date not null,
  place text not null,
  guest_count int not null default 1 check (guest_count between 1 and 500),
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists booking_requests_restaurant_idx
  on public.booking_requests (restaurant_id, created_at desc);

alter table public.booking_requests enable row level security;
alter table public.loyalty_wallet_devices enable row level security;

drop policy if exists booking_requests_member_read on public.booking_requests;
create policy booking_requests_member_read on public.booking_requests
  for select to authenticated
  using (public.user_is_accepted_member(restaurant_id));

grant select on public.booking_requests to authenticated;

-- ------------------------------------------------------------------
-- Plan limits and entitlements
-- ------------------------------------------------------------------

create or replace function public.platform_plan_limit(p_plan text, p_field text)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(
    (public.platform_settings_config()->'plan_limits'->p_plan->>p_field)::int,
    case
      when p_plan = 'free' and p_field = 'screens' then 0
      when p_plan = 'free' and p_field = 'menus' then 5
      when p_plan = 'starter' and p_field = 'screens' then 1
      when p_plan = 'starter' and p_field = 'menus' then 5
      when p_plan = 'growth' and p_field = 'screens' then 5
      when p_plan = 'growth' and p_field = 'menus' then 10
      when p_plan = 'pro' and p_field = 'screens' then 10
      when p_plan = 'pro' and p_field = 'menus' then 999
      when p_plan = 'partner' and p_field = 'screens' then 2
      when p_plan = 'partner' and p_field = 'menus' then 5
      when p_plan = 'partner_growth' and p_field = 'screens' then 6
      when p_plan = 'partner_growth' and p_field = 'menus' then 10
      when p_plan = 'partner_pro' and p_field = 'screens' then 12
      when p_plan = 'partner_pro' and p_field = 'menus' then 999
      when p_plan = 'trial' and p_field = 'screens' then 5
      when p_plan = 'trial' and p_field = 'menus' then 10
      else 5
    end
  );
$$;

create or replace function public.restaurant_on_free_plan(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    where s.restaurant_id = p_restaurant_id
      and s.plan_id = 'free'
      and s.status in ('active', 'trialing')
  ) or (
    not exists (
      select 1 from public.subscriptions s
      where s.restaurant_id = p_restaurant_id
        and s.status in ('active', 'trialing')
        and coalesce(s.plan_id, '') not in ('', 'free')
    )
    and exists (
      select 1 from public.restaurants r
      where r.id = p_restaurant_id and r.trial_ends_at <= now()
    )
  );
$$;

create or replace function public.restaurant_tv_entitled(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.restaurants r
    where r.id = p_restaurant_id
      and (
        r.tv_grandfathered
        or r.screen_limit_override is not null
        or r.trial_ends_at > now()
      )
  ) or public.restaurant_has_paid_addon(p_restaurant_id, 'tv');
$$;

create or replace function public.restaurant_plan_limits(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_plan text;
  v_subscribed boolean;
  v_on_trial boolean;
  v_screen_override int;
  v_menu_override int;
  v_screens int;
  v_menus int;
begin
  select r.screen_limit_override, r.menu_limit_override
  into v_screen_override, v_menu_override
  from public.restaurants r
  where r.id = p_restaurant_id;

  select s.plan_id, true
  into v_plan, v_subscribed
  from public.subscriptions s
  where s.restaurant_id = p_restaurant_id
    and s.status in ('active', 'trialing')
  limit 1;

  if v_subscribed and v_plan is not null then
    v_screens := public.platform_plan_limit(v_plan, 'screens');
    v_menus := public.platform_plan_limit(v_plan, 'menus');
  else
    select exists (
      select 1 from public.restaurants r
      where r.id = p_restaurant_id and r.trial_ends_at > now()
    ) into v_on_trial;
    if v_on_trial then
      v_screens := public.platform_plan_limit('trial', 'screens');
      v_menus := public.platform_plan_limit('trial', 'menus');
    else
      v_screens := public.platform_plan_limit('free', 'screens');
      v_menus := public.platform_plan_limit('free', 'menus');
    end if;
  end if;

  if v_screen_override is not null then v_screens := v_screen_override; end if;
  if v_menu_override is not null then v_menus := v_menu_override; end if;
  if not public.restaurant_tv_entitled(p_restaurant_id) then
    v_screens := 0;
  elsif v_screens = 0 and public.restaurant_has_paid_addon(p_restaurant_id, 'tv') then
    v_screens := public.platform_plan_limit(coalesce(v_plan, 'starter'), 'screens');
    if v_screens = 0 then v_screens := 1; end if;
  end if;

  return jsonb_build_object('screens', v_screens, 'menus', v_menus);
end;
$$;

create or replace function public.restaurant_has_player_access(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.restaurants r
    where r.id = p_restaurant_id
      and r.status = 'active'
      and public.restaurant_tv_entitled(p_restaurant_id)
      and (public.restaurant_plan_limits(p_restaurant_id)->>'screens')::int > 0
  );
$$;

create or replace function public.restaurant_addon_enabled(
  p_restaurant_id uuid,
  p_addon_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when p_addon_id = 'clover' then
        coalesce((public.platform_settings_config()->'clover'->>'enabled')::boolean, false)
        and public.restaurant_has_paid_addon(p_restaurant_id, p_addon_id)
      when p_addon_id = 'tv' then
        coalesce((public.platform_settings_config()->'tv'->>'enabled')::boolean, true)
        and public.restaurant_tv_entitled(p_restaurant_id)
      when p_addon_id = 'ordering' then
        coalesce((public.platform_settings_config()->'ordering'->>'enabled')::boolean, true)
        and (
          public.restaurant_has_paid_addon(p_restaurant_id, 'ordering')
          or exists (
            select 1 from public.subscriptions s
            where s.restaurant_id = p_restaurant_id
              and s.status in ('active', 'trialing')
          )
          or exists (
            select 1 from public.restaurants r
            where r.id = p_restaurant_id and r.trial_ends_at > now()
          )
          or public.restaurant_on_free_plan(p_restaurant_id)
        )
      else false
    end;
$$;

create or replace function public.restaurant_storage_limit_mb(p_restaurant_id uuid)
returns int language sql stable security definer set search_path = public as $$
  with plan as (
    select coalesce(
      (select plan_id from public.subscriptions
        where restaurant_id = p_restaurant_id and status in ('active', 'trialing') limit 1),
      case when exists (
        select 1 from public.restaurants r
        where r.id = p_restaurant_id and r.trial_ends_at > now()
      ) then 'trial' else 'free' end
    ) as id)
  select coalesce(
    (public.platform_settings_config()->'plan_limits'->plan.id->>'storageMb')::int,
    case plan.id when 'starter' then 50 when 'partner' then 50 when 'free' then 50
      when 'pro' then 500 when 'partner_pro' then 500 else 100 end)
  from plan
$$;

create or replace function public.claim_pairing_session(
  p_code text,
  p_name text,
  p_orientation text default 'landscape',
  p_restaurant_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_restaurant uuid;
  v_session public.pairing_sessions;
  v_screen public.screens;
  v_limits jsonb;
  v_screen_limit int;
  v_screen_count int;
begin
  v_restaurant := public.current_user_restaurant_id(p_restaurant_id);
  if v_restaurant is null then
    raise exception 'No restaurant found for this account. Open the restaurant in your dashboard first.';
  end if;

  if exists (select 1 from public.restaurants where id = v_restaurant and status = 'suspended') then
    raise exception 'Account suspended — contact SyncMenu support.';
  end if;

  if not public.restaurant_has_player_access(v_restaurant) then
    raise exception 'Menu boards need the TV add-on, or an active trial.';
  end if;

  v_limits := public.restaurant_plan_limits(v_restaurant);
  v_screen_limit := (v_limits->>'screens')::int;
  select count(*) into v_screen_count from public.screens where restaurant_id = v_restaurant;

  if v_screen_count >= v_screen_limit then
    raise exception 'Screen limit reached: this account can run up to % screens.', v_screen_limit;
  end if;

  select * into v_session from public.pairing_sessions
    where code = upper(trim(p_code)) and status = 'pending' and expires_at > now()
    for update;
  if not found then
    raise exception 'Pairing code is invalid or has expired. Reload the TV player and try again.';
  end if;

  insert into public.screens (restaurant_id, name, orientation)
    values (v_restaurant, coalesce(nullif(trim(p_name), ''), 'New screen'),
            case when p_orientation = 'portrait' then 'portrait' else 'landscape' end)
    returning * into v_screen;
  update public.pairing_sessions
    set status = 'claimed', screen_id = v_screen.id where id = v_session.id;
  return jsonb_build_object('screen_id', v_screen.id, 'name', v_screen.name);
end;
$$;

create or replace function public.admin_set_tenant_plan(
  p_restaurant_id uuid,
  p_plan_id text,
  p_status text default 'active'
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Not authorized'; end if;
  if p_plan_id not in ('free', 'starter', 'growth', 'pro', 'partner', 'partner_growth', 'partner_pro') then
    raise exception 'Invalid plan_id';
  end if;
  if p_status not in ('active', 'trialing', 'canceled') then
    raise exception 'Invalid status';
  end if;

  insert into public.subscriptions (restaurant_id, plan_id, status, updated_at)
  values (p_restaurant_id, p_plan_id, p_status, now())
  on conflict (restaurant_id) do update set
    plan_id = excluded.plan_id,
    status = excluded.status,
    updated_at = now();

  perform public.log_admin_action(
    'set_tenant_plan',
    'restaurant',
    p_restaurant_id,
    jsonb_build_object('plan_id', p_plan_id, 'status', p_status)
  );
end;
$$;

create or replace function public.admin_set_restaurant_addon(
  p_restaurant_id uuid,
  p_addon_id text,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.subscription_addons;
begin
  if not public.is_platform_admin() then raise exception 'Not authorized'; end if;
  if p_addon_id not in ('clover', 'ordering', 'tv') then
    raise exception 'Unsupported add-on';
  end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant_id) then
    raise exception 'Restaurant not found';
  end if;

  select * into v_existing
  from public.subscription_addons
  where restaurant_id = p_restaurant_id and addon_id = p_addon_id;

  if p_enabled then
    if found and v_existing.source = 'stripe' and v_existing.status in ('active', 'trialing') then
      null;
    elsif found then
      update public.subscription_addons
      set status = 'active', source = 'admin_grant', updated_at = now()
      where restaurant_id = p_restaurant_id and addon_id = p_addon_id;
    else
      insert into public.subscription_addons (
        restaurant_id, addon_id, source, status, updated_at
      ) values (
        p_restaurant_id, p_addon_id, 'admin_grant', 'active', now()
      );
    end if;
  else
    delete from public.subscription_addons
    where restaurant_id = p_restaurant_id and addon_id = p_addon_id
      and source = 'admin_grant';
  end if;

  perform public.log_admin_action(
    case when p_enabled then 'grant_addon' else 'revoke_addon' end,
    'restaurant',
    p_restaurant_id,
    jsonb_build_object('addon_id', p_addon_id)
  );
  return jsonb_build_object('ok', true, 'enabled', p_enabled);
end;
$$;

create or replace function public.start_free_plan()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_restaurant uuid;
  v_sub public.subscriptions;
begin
  v_restaurant := public.current_user_restaurant_id(null);
  if v_restaurant is null then raise exception 'No restaurant found for this account.'; end if;
  if not exists (
    select 1 from public.restaurants r
    where r.id = v_restaurant and r.owner_id = (select auth.uid())
  ) and not public.user_is_accepted_member(v_restaurant) then
    raise exception 'not authorized';
  end if;

  select * into v_sub from public.subscriptions where restaurant_id = v_restaurant;
  if v_sub.stripe_subscription_id is not null and v_sub.status in ('active', 'trialing') then
    raise exception 'Cancel the paid subscription before switching to Free.';
  end if;

  insert into public.subscriptions (restaurant_id, plan_id, status, updated_at)
  values (v_restaurant, 'free', 'active', now())
  on conflict (restaurant_id) do update set
    plan_id = 'free',
    status = 'active',
    stripe_subscription_id = null,
    price_id = null,
    updated_at = now();

  return jsonb_build_object('ok', true, 'plan_id', 'free');
end;
$$;

create or replace function public.get_platform_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'trial_days', coalesce((public.platform_settings_config()->>'trial_days')::int, 14),
    'max_admins', coalesce((public.platform_settings_config()->>'max_admins')::int, 3),
    'support_email', coalesce(public.platform_settings_config()->>'support_email', 'support@syncmenuapp.com'),
    'site_url', coalesce(public.platform_settings_config()->>'site_url', 'https://syncmenuapp.com'),
    'plan_limits', coalesce(public.platform_settings_config()->'plan_limits', '{}'::jsonb),
    'pricing', coalesce(public.platform_settings_config()->'pricing', '{}'::jsonb),
    'clover', jsonb_build_object(
      'enabled', coalesce((public.platform_settings_config()->'clover'->>'enabled')::boolean, false),
      'pricing', coalesce(
        public.platform_settings_config()->'clover'->'pricing',
        jsonb_build_object('monthly', 20, 'annualMonthly', 16)
      )
    ),
    'tv', jsonb_build_object(
      'enabled', coalesce((public.platform_settings_config()->'tv'->>'enabled')::boolean, true),
      'pricing', coalesce(
        public.platform_settings_config()->'tv'->'pricing',
        jsonb_build_object('monthly', 12, 'annualMonthly', 10)
      )
    ),
    'fees', jsonb_build_object(
      'order_cents', coalesce((public.platform_settings_config()->'fees'->>'order_cents')::int, 5),
      'tip_cents', coalesce((public.platform_settings_config()->'fees'->>'tip_cents')::int, 2)
    ),
    'ordering', jsonb_build_object(
      'enabled', coalesce((public.platform_settings_config()->'ordering'->>'enabled')::boolean, true)
    )
  );
$$;

-- ------------------------------------------------------------------
-- Application fees
-- ------------------------------------------------------------------

create or replace function public.platform_application_fee(
  p_total numeric,
  p_tip numeric,
  p_currency text
)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  v_order_cents int;
  v_tip_cents int;
  v_fee numeric;
begin
  if upper(coalesce(p_currency, '')) <> 'USD' then return 0; end if;
  v_order_cents := coalesce((public.platform_settings_config()->'fees'->>'order_cents')::int, 5);
  v_tip_cents := coalesce((public.platform_settings_config()->'fees'->>'tip_cents')::int, 2);
  v_fee := round((v_order_cents + case when coalesce(p_tip, 0) > 0 then v_tip_cents else 0 end)::numeric / 100, 2);
  if v_fee <= 0 or v_fee >= coalesce(p_total, 0) then return 0; end if;
  return v_fee;
end;
$$;

create or replace function public.service_start_checkout(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v public.payment_checkouts; v_account text; v_currency text; v_fee numeric;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'awaiting_payment' then
    return jsonb_build_object('order_status', v_order.status);
  end if;
  if v_order.total <= 0 then raise exception 'There is nothing to pay by card'; end if;
  select currency into v_currency from public.restaurants where id = v_order.restaurant_id;
  v_fee := public.platform_application_fee(v_order.total, v_order.tip, v_currency);
  select * into v from public.payment_checkouts where order_id = p_order_id and status = 'open'
    and (session_id is not null or created_at > now() - interval '30 seconds')
  order by created_at desc limit 1;
  if v.id is null then
    select account_id into v_account from public.payment_accounts
    where restaurant_id = v_order.restaurant_id and charges_enabled and disconnected_at is null;
    if v_account is null then raise exception 'Card payment is not available right now'; end if;
    insert into public.payment_checkouts (order_id, restaurant_id, provider, account_id, amount, application_fee, expires_at)
    values (p_order_id, v_order.restaurant_id, 'stripe', v_account, v_order.total, v_fee, now() + interval '32 minutes')
    returning * into v;
  end if;
  return jsonb_build_object('order_status', v_order.status, 'checkout', to_jsonb(v),
    'order_number', v_order.order_number, 'tax', v_order.tax, 'tip', v_order.tip, 'total', v_order.total,
    'discount', v_order.discount, 'application_fee', v.application_fee,
    'restaurant', (select jsonb_build_object('id', id, 'name', name, 'currency', currency)
      from public.restaurants where id = v_order.restaurant_id),
    'items', (select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit_price', unit_price,
        'options', (select string_agg(e->>'name', ', ') from jsonb_array_elements(options) e)) order by created_at)
      from public.order_items where order_id = p_order_id and kitchen_status <> 'voided'));
end;
$$;

create or replace function public.service_settle_checkout(
  p_checkout_id uuid, p_account text, p_session_id text, p_payment_id text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.payment_checkouts; v_order public.orders;
begin
  select * into v from public.payment_checkouts where id = p_checkout_id and account_id = p_account;
  if not found or (v.session_id is not null and v.session_id <> p_session_id) then
    raise exception 'unknown checkout';
  end if;
  if p_payment_id is null or p_amount is null or p_amount <= 0 then raise exception 'invalid payment'; end if;
  select * into v_order from public.orders where id = v.order_id for update;
  if exists (select 1 from public.order_payments
             where provider = v.provider and provider_payment_id = p_payment_id) then
    return jsonb_build_object('status', v_order.status);
  end if;
  update public.payment_checkouts set status = 'paid', session_id = p_session_id where id = v.id;
  insert into public.order_payments (order_id, restaurant_id, method, amount, tip, status,
    provider, provider_account, provider_payment_id, application_fee)
  values (v_order.id, v_order.restaurant_id, 'card', p_amount, least(v_order.tip, p_amount), 'succeeded',
    v.provider, v.account_id, p_payment_id, coalesce(v.application_fee, 0));
  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, v_order.restaurant_id, 'payment', jsonb_build_object(
    'method', 'card', 'amount', p_amount, 'late', v_order.status = 'canceled'));
  if v_order.status in ('awaiting_payment', 'awaiting_acceptance')
     or (v_order.status = 'canceled' and v_order.void_reason = 'Not paid in time') then
    perform public.send_guest_order_to_kitchen(v_order.id);
  end if;
  v_order := public.refresh_order_payment_status(v_order.id);
  if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(v_order.id, 'receipt'); end if;
  return jsonb_build_object('status', v_order.status);
end;
$$;

create or replace function public.service_start_tap_payment(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders; v_account text; v_currency text; v_fee numeric;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.payment_status = 'paid' then raise exception 'This order is already paid'; end if;
  if v_order.total <= 0 then raise exception 'There is nothing to pay by card'; end if;
  select account_id into v_account from public.payment_accounts
  where restaurant_id = v_order.restaurant_id and charges_enabled and disconnected_at is null;
  if v_account is null then raise exception 'Card payment is not available right now'; end if;
  select currency into v_currency from public.restaurants where id = v_order.restaurant_id;
  v_fee := public.platform_application_fee(v_order.total, v_order.tip, v_currency);
  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'amount', v_order.total,
    'tip', v_order.tip,
    'application_fee', v_fee,
    'account_id', v_account,
    'currency', v_currency,
    'restaurant_id', v_order.restaurant_id
  );
end;
$$;

create or replace function public.service_settle_tap_payment(
  p_order_id uuid, p_account text, p_payment_id text, p_amount numeric, p_fee numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if p_payment_id is null or p_amount is null or p_amount <= 0 then raise exception 'invalid payment'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if exists (select 1 from public.order_payments
             where provider = 'stripe' and provider_payment_id = p_payment_id) then
    return jsonb_build_object('status', v_order.status);
  end if;
  insert into public.order_payments (order_id, restaurant_id, method, amount, tip, status,
    provider, provider_account, provider_payment_id, application_fee)
  values (v_order.id, v_order.restaurant_id, 'card', p_amount, least(v_order.tip, p_amount), 'succeeded',
    'stripe', p_account, p_payment_id, coalesce(p_fee, 0));
  insert into public.order_events (order_id, restaurant_id, event_type, payload)
  values (v_order.id, v_order.restaurant_id, 'payment', jsonb_build_object('method', 'card', 'amount', p_amount, 'tap', true));
  v_order := public.refresh_order_payment_status(v_order.id);
  if v_order.payment_status = 'paid' then perform public.enqueue_order_prints(v_order.id, 'receipt'); end if;
  return jsonb_build_object('status', v_order.status);
end;
$$;

create or replace function public.get_sales_report(p_restaurant_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text; v_start timestamptz; v_end timestamptz; v_unit text; v jsonb;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a start date before the end date'; end if;
  if p_to - p_from > 366 then raise exception 'Choose a year or less'; end if;
  v_start := public.restaurant_day_start(p_restaurant_id, p_from);
  v_end := public.restaurant_day_start(p_restaurant_id, p_to + 1);
  select timezone into v_tz from public.restaurants where id = p_restaurant_id;
  v_unit := case when p_from = p_to then 'hour' when p_to - p_from <= 92 then 'day' else 'month' end;

  with sales as materialized (
    select o.id, o.source, o.subtotal, o.discount, o.tax, o.tip,
      date_trunc(v_unit, o.created_at at time zone v_tz) as bucket
    from public.orders o
    where o.restaurant_id = p_restaurant_id and o.created_at >= v_start and o.created_at < v_end
      and o.status not in ('canceled', 'awaiting_payment', 'awaiting_acceptance')
      and (o.status <> 'open' or o.payment_status in ('partial', 'paid'))
      and exists (select 1 from public.order_items i where i.order_id = o.id and i.kitchen_status <> 'voided')
  ),
  money as materialized (
    select p.method, p.amount as paid, 0::numeric as refunded, 1 as payments
    from public.order_payments p
    where p.restaurant_id = p_restaurant_id and p.status = 'succeeded'
      and p.created_at >= v_start and p.created_at < v_end
    union all
    select p.method, 0, r.amount, 0
    from public.order_refunds r join public.order_payments p on p.id = r.payment_id
    where r.restaurant_id = p_restaurant_id and r.status <> 'failed'
      and r.created_at >= v_start and r.created_at < v_end
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'unit', v_unit, 'timezone', v_tz,
    'sales', (select coalesce(sum(subtotal), 0) from sales),
    'discounts', (select coalesce(sum(discount), 0) from sales),
    'orders', (select count(*) from sales),
    'tax', (select coalesce(sum(tax), 0) from sales),
    'tips', (select coalesce(sum(tip), 0) from sales),
    'paid', (select coalesce(sum(paid), 0) from money),
    'refunds', (select coalesce(sum(refunded), 0) from money),
    'platform_fees', (
      select coalesce(sum(p.application_fee), 0)
      from public.order_payments p
      where p.restaurant_id = p_restaurant_id and p.status = 'succeeded'
        and p.created_at >= v_start and p.created_at < v_end
    ),
    'over_time', (
      select jsonb_agg(jsonb_build_object('start', to_char(b.bucket, 'YYYY-MM-DD"T"HH24:MI'),
        'sales', coalesce(s.sales, 0), 'orders', coalesce(s.orders, 0)) order by b.bucket)
      from generate_series(date_trunc(v_unit, p_from::timestamp), p_to::timestamp + interval '23 hours',
        ('1 ' || v_unit)::interval) as b(bucket)
      left join (select bucket, sum(subtotal) as sales, count(*) as orders from sales group by bucket) s using (bucket)),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'orders', orders, 'sales', total) order by total desc)
      from (select source, count(*) as orders, sum(subtotal) as total from sales group by source) x), '[]'::jsonb),
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object('method', method, 'payments', payments, 'paid', paid, 'refunded', refunded) order by paid desc, method)
      from (select method, sum(payments) as payments, sum(paid) as paid, sum(refunded) as refunded from money group by method) x), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'sales', total) order by qty desc, total desc, name)
      from (select i.name, sum(i.qty) as qty, sum(i.line_total) as total
            from public.order_items i join sales s on s.id = i.order_id
            where i.kitchen_status <> 'voided'
            group by i.name order by 2 desc, 3 desc, 1 limit 100) x), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- ------------------------------------------------------------------
-- Loyalty join and Wallet
-- ------------------------------------------------------------------

create or replace function public.loyalty_join_card(p_restaurant_id uuid, p_token text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.loyalty_cards;
begin
  if not public.loyalty_enabled(p_restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  if nullif(trim(coalesce(p_token, '')), '') is not null then
    select * into v from public.loyalty_cards
    where restaurant_id = p_restaurant_id and token = trim(p_token);
    if found then return public.loyalty_card_json(v); end if;
  end if;
  v := public.loyalty_new_card(p_restaurant_id);
  update public.loyalty_cards set wallet_serial = v.token, wallet_updated_at = now() where id = v.id
  returning * into v;
  return public.loyalty_card_json(v);
end;
$$;

create or replace function public.loyalty_new_card(p_restaurant_id uuid)
returns public.loyalty_cards language plpgsql security definer set search_path = public as $$
declare v public.loyalty_cards; v_code text; i int;
begin
  if not public.loyalty_enabled(p_restaurant_id) then raise exception 'Loyalty is turned off'; end if;
  for i in 1..12 loop
    v_code := public.loyalty_short_code();
    begin
      insert into public.loyalty_cards (restaurant_id, token, short_code, wallet_serial)
      values (p_restaurant_id, encode(extensions.gen_random_bytes(16), 'hex'), v_code, null)
      returning * into v;
      update public.loyalty_cards set wallet_serial = v.token where id = v.id returning * into v;
      insert into public.loyalty_events (restaurant_id, card_id, kind)
      values (p_restaurant_id, v.id, 'enroll');
      return v;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'Could not create a loyalty card';
end;
$$;

create or replace function public.loyalty_touch_wallet()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.wallet_updated_at := now();
  if new.wallet_serial is null then new.wallet_serial := new.token; end if;
  return new;
end;
$$;

drop trigger if exists loyalty_cards_wallet_touch on public.loyalty_cards;
create trigger loyalty_cards_wallet_touch
  before update of punch_count, points_balance, short_code on public.loyalty_cards
  for each row execute function public.loyalty_touch_wallet();

create or replace function public.get_loyalty_wallet(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.loyalty_cards; v_rest public.restaurants;
begin
  select * into v from public.loyalty_cards where token = trim(coalesce(p_token, ''));
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into v_rest from public.restaurants where id = v.restaurant_id;
  return jsonb_build_object(
    'status', 'ok',
    'token', v.token,
    'short_code', v.short_code,
    'serial', coalesce(v.wallet_serial, v.token),
    'punch_count', v.punch_count,
    'points_balance', v.points_balance,
    'updated_at', v.wallet_updated_at,
    'restaurant', jsonb_build_object(
      'id', v_rest.id, 'name', v_rest.name, 'brand_color', v_rest.brand_color, 'logo_url', v_rest.logo_url
    )
  );
end;
$$;

-- ------------------------------------------------------------------
-- Hub
-- ------------------------------------------------------------------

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
      'links', v_restaurant.links,
      'about', v_restaurant.about,
      'hub_template', v_restaurant.hub_template,
      'bookings_enabled', v_restaurant.bookings_enabled
    ),
    'menus', v_menus
  );
end $$;

-- ------------------------------------------------------------------
-- Inventory
-- ------------------------------------------------------------------

create or replace function public.apply_item_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items;
begin
  if tg_op = 'INSERT' then
    if new.menu_item_id is null then return new; end if;
    select * into v_item from public.menu_items where id = new.menu_item_id for update;
    if not found or not v_item.stock_tracked then return new; end if;
    if v_item.stock_qty < new.qty then raise exception 'sold out'; end if;
    update public.menu_items
      set stock_qty = stock_qty - new.qty,
          available = (stock_qty - new.qty) > 0
      where id = v_item.id;
    new.stock_applied := new.qty;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.stock_applied > 0 and new.kitchen_status = 'voided' and old.kitchen_status <> 'voided' then
      update public.menu_items
        set stock_qty = stock_qty + old.stock_applied,
            available = true
        where id = old.menu_item_id and stock_tracked;
      new.stock_applied := 0;
    end if;
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_stock_ins on public.order_items;
create trigger order_items_stock_ins
  before insert on public.order_items
  for each row execute function public.apply_item_stock();

drop trigger if exists order_items_stock_upd on public.order_items;
create trigger order_items_stock_upd
  before update of kitchen_status on public.order_items
  for each row execute function public.apply_item_stock();

create or replace function public.restore_canceled_stock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'canceled' and old.status is distinct from 'canceled' then
    update public.menu_items i
      set stock_qty = i.stock_qty + x.qty, available = true
    from (
      select menu_item_id, sum(stock_applied) as qty
      from public.order_items
      where order_id = new.id and stock_applied > 0
      group by menu_item_id
    ) x
    where i.id = x.menu_item_id and i.stock_tracked;
    update public.order_items set stock_applied = 0 where order_id = new.id and stock_applied > 0;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_stock_cancel on public.orders;
create trigger orders_stock_cancel
  after update of status on public.orders
  for each row execute function public.restore_canceled_stock();

create or replace function public.set_item_stock(
  p_item_id uuid, p_tracked boolean, p_qty int
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item public.menu_items; v_restaurant uuid;
begin
  select m.restaurant_id into v_restaurant
  from public.menu_items i
  join public.menu_sections s on s.id = i.section_id
  join public.menus m on m.id = s.menu_id
  where i.id = p_item_id;
  if v_restaurant is null or not public.user_is_accepted_member(v_restaurant) then
    raise exception 'not authorized';
  end if;
  if p_qty is null or p_qty < 0 then raise exception 'Enter a stock count of 0 or more'; end if;
  update public.menu_items
    set stock_tracked = coalesce(p_tracked, false),
        stock_qty = p_qty,
        available = case when coalesce(p_tracked, false) then p_qty > 0 else available end
    where id = p_item_id
    returning * into v_item;
  return jsonb_build_object('id', v_item.id, 'stock_tracked', v_item.stock_tracked,
    'stock_qty', v_item.stock_qty, 'available', v_item.available);
end;
$$;

create or replace function public.list_inventory(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'available', i.available,
      'stock_tracked', i.stock_tracked, 'stock_qty', i.stock_qty, 'menu', m.name
    ) order by m.name, i.name)
    from public.menu_items i
    join public.menu_sections s on s.id = i.section_id
    join public.menus m on m.id = s.menu_id
    where m.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------
-- Bookings
-- ------------------------------------------------------------------

create or replace function public.submit_booking_request(
  p_restaurant_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_event_date date,
  p_place text,
  p_guest_count int default 1,
  p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.booking_requests;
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
  if p_event_date is null or p_event_date < current_date then raise exception 'Choose a date'; end if;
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

create or replace function public.list_booking_requests(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(b) order by b.created_at desc)
    from public.booking_requests b
    where b.restaurant_id = p_restaurant_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.set_booking_status(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.booking_requests;
begin
  if p_status not in ('accepted', 'declined', 'pending') then raise exception 'Unknown status'; end if;
  update public.booking_requests b
    set status = p_status, updated_at = now()
    where b.id = p_id and public.user_is_accepted_member(b.restaurant_id)
    returning * into v;
  if not found then raise exception 'not authorized'; end if;
  return to_jsonb(v);
end;
$$;

create or replace function public.save_public_page(
  p_restaurant_id uuid,
  p_hub_template text default null,
  p_bookings_enabled boolean default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  if p_hub_template is not null and p_hub_template not in ('classic', 'bold', 'cart') then
    raise exception 'Unknown template';
  end if;
  update public.restaurants
    set hub_template = coalesce(p_hub_template, hub_template),
        bookings_enabled = coalesce(p_bookings_enabled, bookings_enabled)
    where id = p_restaurant_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ------------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------------

revoke all on function
  public.restaurant_on_free_plan(uuid),
  public.restaurant_tv_entitled(uuid),
  public.platform_application_fee(numeric, numeric, text),
  public.service_start_tap_payment(uuid),
  public.service_settle_tap_payment(uuid, text, text, numeric, numeric),
  public.loyalty_touch_wallet()
from public, anon, authenticated;

grant execute on function
  public.restaurant_on_free_plan(uuid),
  public.restaurant_tv_entitled(uuid),
  public.platform_application_fee(numeric, numeric, text),
  public.service_start_tap_payment(uuid),
  public.service_settle_tap_payment(uuid, text, text, numeric, numeric)
to service_role;

grant execute on function public.service_start_checkout(uuid), public.service_settle_checkout(uuid, text, text, text, numeric)
to service_role;

revoke all on function
  public.loyalty_join_card(uuid, text),
  public.get_loyalty_wallet(text),
  public.submit_booking_request(uuid, text, text, date, text, int, text),
  public.start_free_plan(),
  public.set_item_stock(uuid, boolean, int),
  public.list_inventory(uuid),
  public.list_booking_requests(uuid),
  public.set_booking_status(uuid, text),
  public.save_public_page(uuid, text, boolean)
from public, anon, authenticated;

grant execute on function
  public.loyalty_join_card(uuid, text),
  public.get_loyalty_wallet(text),
  public.submit_booking_request(uuid, text, text, date, text, int, text),
  public.get_restaurant_hub(uuid)
to anon, authenticated;

grant execute on function
  public.start_free_plan(),
  public.set_item_stock(uuid, boolean, int),
  public.list_inventory(uuid),
  public.list_booking_requests(uuid),
  public.set_booking_status(uuid, text),
  public.save_public_page(uuid, text, boolean),
  public.get_sales_report(uuid, date, date),
  public.restaurant_plan_limits(uuid),
  public.claim_pairing_session(text, text, text, uuid)
to authenticated;

grant execute on function public.get_platform_settings() to anon, authenticated;
