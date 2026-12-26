import { createClient } from "npm:@supabase/supabase-js@2";
import { SAAS_APP, corsHeaders, json, stripe } from "../_shared/stripe.ts";
import { callerRole, loadCallerRestaurant, parseJsonBody } from "../_shared/restaurant.ts";
import { LIVEMODE, saveAccount } from "../_shared/payments/stripe.ts";

/**
 * Connects a restaurant's own Stripe account.
 *
 *   start       creates the account if needed and returns Stripe's setup page
 *   refresh     reads the account's current state from Stripe
 *   disconnect  stops new card payments; refunds of old ones still work
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return json({ error: "Not signed in" }, 401);

    const body = parseJsonBody(await req.json().catch(() => ({})));
    const { restaurant, error: restErr } = await loadCallerRestaurant(
      supabase,
      typeof body.restaurant_id === "string" ? body.restaurant_id : null
    );
    if (!restaurant) return json({ error: restErr ?? "No restaurant for this account" }, 400);
    const role = await callerRole(supabase, restaurant.id);
    if (role !== "owner" && role !== "operator") {
      return json({ error: "Only the restaurant owner can connect Stripe." }, 403);
    }

    const { data: row, error: rowErr } = await admin
      .from("payment_accounts")
      .select("account_id, livemode, disconnected_at")
      .eq("restaurant_id", restaurant.id)
      .eq("provider", "stripe")
      .maybeSingle();
    if (rowErr) throw new Error(rowErr.message);
    // A test account is no use once we run on live keys, and the reverse.
    let accountId = row && row.livemode === LIVEMODE ? (row.account_id as string) : null;

    if (body.action === "disconnect") {
      const { error } = await admin
        .from("payment_accounts")
        .update({ disconnected_at: new Date().toISOString() })
        .eq("restaurant_id", restaurant.id)
        .eq("provider", "stripe");
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    if (body.action === "refresh") {
      if (accountId) await saveAccount(admin, await stripe.accounts.retrieve(accountId));
      return json({ ok: true });
    }

    if (body.action !== "start") return json({ error: "Bad request" }, 400);
    const origin = typeof body.origin === "string" ? body.origin : "";
    if (!/^https?:\/\/[^/]+$/.test(origin)) return json({ error: "Bad request" }, 400);

    if (!accountId) {
      // "standard": full Stripe dashboard, and the restaurant pays Stripe's
      // fees and handles its own disputes and payouts.
      const account = await stripe.accounts.create(
        {
          type: "standard",
          business_profile: { name: restaurant.name },
          metadata: { restaurant_id: restaurant.id, saas: SAAS_APP },
        },
        { idempotencyKey: `connect-${restaurant.id}` }
      );
      accountId = account.id;
      const { error } = await admin.from("payment_accounts").upsert(
        {
          restaurant_id: restaurant.id,
          provider: "stripe",
          account_id: accountId,
          livemode: LIVEMODE,
          charges_enabled: account.charges_enabled,
          details_submitted: account.details_submitted,
          disconnected_at: null,
        },
        { onConflict: "restaurant_id,provider" }
      );
      if (error) throw new Error(error.message);
    } else {
      const account = await stripe.accounts.retrieve(accountId);
      await saveAccount(admin, account);
      const { error } = await admin
        .from("payment_accounts")
        .update({ disconnected_at: null })
        .eq("account_id", accountId);
      if (error) throw new Error(error.message);
      if (account.charges_enabled && account.details_submitted) return json({ ok: true });
    }

    const link = await stripe.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      return_url: `${origin}/app/pos?stripe=return`,
      refresh_url: `${origin}/app/pos?stripe=again`,
    });
    return json({ url: link.url });
  } catch (err) {
    console.error("stripe-connect", err);
    return json({ error: "Stripe couldn't be reached. Try again in a moment." }, 502);
  }
});
