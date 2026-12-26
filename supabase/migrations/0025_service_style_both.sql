-- SyncMenu migration 0025 — allow counter and table service together.
-- Run after 0024_card_payments.sql.

do $$
declare
  r record;
begin
  for r in
    select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'restaurant_ordering_settings'
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) like '%service_style%'
  loop
    execute format(
      'alter table public.restaurant_ordering_settings drop constraint %I',
      r.conname
    );
  end loop;
end $$;

alter table public.restaurant_ordering_settings
  add constraint restaurant_ordering_settings_service_style_check
  check (service_style in ('counter', 'table', 'both'));
