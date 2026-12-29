-- Plan storage limits, checked by the database and counting every file a
-- restaurant has uploaded: item photos, backgrounds and logos as well as media.

create function public.restaurant_storage_limit_mb(p_restaurant_id uuid)
returns int language sql stable security definer set search_path = public as $$
  with plan as (
    select coalesce((select plan_id from public.subscriptions
      where restaurant_id = p_restaurant_id and status in ('active', 'trialing') limit 1), 'trial') as id)
  select coalesce(
    (public.platform_settings_config()->'plan_limits'->plan.id->>'storageMb')::int,
    case plan.id when 'starter' then 50 when 'partner' then 50
      when 'pro' then 500 when 'partner_pro' then 500 else 100 end)
  from plan
$$;

create function public.restaurant_storage_bytes(p_restaurant_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects
  where bucket_id = 'menu-images' and name like p_restaurant_id::text || '/%'
$$;

create function public.get_storage_usage(p_restaurant_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.user_is_accepted_member(p_restaurant_id) then raise exception 'not authorized'; end if;
  return jsonb_build_object('used_bytes', public.restaurant_storage_bytes(p_restaurant_id),
    'limit_mb', public.restaurant_storage_limit_mb(p_restaurant_id));
end;
$$;

-- The size of a new file isn't known until it is stored, so an account can go
-- over by one file. The dashboard checks the size first.
create function public.storage_has_room(p_path text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  v_id := split_part(p_path, '/', 1)::uuid;
  return public.restaurant_storage_bytes(v_id) < public.restaurant_storage_limit_mb(v_id) * 1048576::bigint;
exception when invalid_text_representation then
  return false;
end;
$$;

-- Restrictive: these narrow the existing membership policies.
create policy "menu images stay within the plan" on storage.objects as restrictive
  for insert to authenticated
  with check (case when bucket_id = 'menu-images' then public.storage_has_room(name) else true end);
create policy "replaced menu images stay within the plan" on storage.objects as restrictive
  for update to authenticated using (true)
  with check (case when bucket_id = 'menu-images' then public.storage_has_room(name) else true end);

revoke all on function public.restaurant_storage_limit_mb(uuid), public.restaurant_storage_bytes(uuid),
  public.get_storage_usage(uuid), public.storage_has_room(text) from public, anon, authenticated;
grant execute on function public.get_storage_usage(uuid), public.storage_has_room(text) to authenticated;
