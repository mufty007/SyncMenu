-- SyncMenu migration 0031 — close internal functions to the public.
-- Can be run on its own, before 0030.
--
-- These were granted to service_role, but Supabase also lets guests and signed-in
-- users run every new function unless that is revoked by name. Anyone with the
-- website's public key could read the email key, the Clover secret and the cron
-- secrets. After running this, replace those secrets.

revoke all on function
  public.service_email_config(),
  public.service_clover_config(),
  public.service_queue_automation(uuid, text, jsonb),
  public.platform_settings_config(),
  public.platform_plan_limit(text, text),
  public.enqueue_clover_sync_job(uuid, text, jsonb),
  public.clover_delivery_menu_id(uuid),
  public.restaurant_billing_user_id(uuid),
  public.unsubscribe_marketing(uuid),
  public.menu_payload(public.menus)
from public, anon, authenticated;

grant execute on function
  public.service_email_config(),
  public.service_clover_config(),
  public.service_queue_automation(uuid, text, jsonb),
  public.platform_settings_config(),
  public.platform_plan_limit(text, text),
  public.enqueue_clover_sync_job(uuid, text, jsonb),
  public.clover_delivery_menu_id(uuid),
  public.restaurant_billing_user_id(uuid),
  public.unsubscribe_marketing(uuid),
  public.menu_payload(public.menus)
to service_role;
