-- SyncMenu migration 0020 — guest_count on orders + zone on tables for POS floor UX.

alter table public.orders
  add column if not exists guest_count int not null default 2;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_guest_count_check'
  ) then
    alter table public.orders
      add constraint orders_guest_count_check
      check (guest_count between 1 and 50);
  end if;
end $$;

alter table public.floor_tables
  add column if not exists zone text not null default '';

-- Replace create_pos_order with guest_count support (drop old overloads first)
drop function if exists public.create_pos_order(uuid, uuid, text, text);
drop function if exists public.create_pos_order(uuid, uuid, text, text, int);

create or replace function public.create_pos_order(
  p_restaurant_id uuid,
  p_table_id uuid default null,
  p_guest_label text default null,
  p_notes text default '',
  p_guest_count int default 2
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_num int;
begin
  if not public.user_is_accepted_member(p_restaurant_id) then
    raise exception 'not authorized';
  end if;
  if not public.restaurant_ordering_entitled(p_restaurant_id) then
    raise exception 'ordering not entitled';
  end if;

  v_num := public.next_order_number(p_restaurant_id);

  insert into public.orders (
    restaurant_id, order_number, source, table_id, guest_label, notes,
    created_by, status, guest_count
  ) values (
    p_restaurant_id, v_num, 'pos', p_table_id,
    nullif(trim(coalesce(p_guest_label, '')), ''),
    coalesce(p_notes, ''), auth.uid(), 'open',
    greatest(least(coalesce(p_guest_count, 2), 50), 1)
  )
  returning * into v_order;

  if p_table_id is not null then
    update public.floor_tables set status = 'occupied' where id = p_table_id;
  end if;

  insert into public.order_events (order_id, restaurant_id, event_type, actor_id, payload)
  values (
    v_order.id, p_restaurant_id, 'created', auth.uid(),
    jsonb_build_object('source', 'pos', 'guest_count', v_order.guest_count)
  );

  return to_jsonb(v_order);
end;
$$;

revoke all on function public.create_pos_order(uuid, uuid, text, text, int) from public;
grant execute on function public.create_pos_order(uuid, uuid, text, text, int) to authenticated;
