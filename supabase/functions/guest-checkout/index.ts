import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, stripe } from "../_shared/stripe.ts";
import { applyCheckout, createCheckout, getCheckout, type CheckoutDetails } from "../_shared/payments/stripe.ts";

/**
 * Called from the guest's phone. The order id is unguessable, and nothing the
 * guest sends sets a price: the amount comes from the order.
 *
 *   pay      opens (or reopens) the payment page
 *   check    asks Stripe whether it was paid, in case the webhook is slow
 *   counter  closes the payment page and sends the order to staff instead
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new UserError(error.message);
  return data as T;
}
/** Safe to show to the guest. */
class UserError extends Error {}

function siteOrigin(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  if (/^https:\/\/[^/]+$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return Deno.env.get("SITE_ORIGIN") ?? "https://syncmenu.vercel.app";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { order_id, action } = await req.json().catch(() => ({}));
    if (typeof order_id !== "string" || !["pay", "check", "counter"].includes(action)) {
      return json({ error: "Bad request" }, 400);
    }

    // Settle or close whatever Stripe already knows about before going on.
    const { data: open } = await admin
      .from("payment_checkouts")
      .select("id, session_id, account_id")
      .eq("order_id", order_id)
      .eq("status", "open")
      .not("session_id", "is", null);
    for (const c of open ?? []) {
      try {
        const session = await getCheckout(c.session_id, c.account_id);
        // Only a guest who gave up should lose the order.
        await applyCheckout(admin, session, c.account_id, action === "check");
      } catch (err) {
        // Paying staff must work even while Stripe doesn't answer.
        if (action !== "counter") throw err;
        console.error("guest-checkout", (err as Error).message);
      }
    }

    if (action === "counter") {
      // Move the order first: closing the page also triggers an "expired"
      // webhook, which cancels orders that still wait for a card.
      const result = await rpc("service_pay_at_counter", { p_order_id: order_id });
      for (const c of open ?? []) {
        try {
          const session = await stripe.checkout.sessions.expire(c.session_id, undefined, {
            stripeAccount: c.account_id,
          });
          await applyCheckout(admin, session, c.account_id, false);
        } catch (err) {
          // Already paid or closed. If it was paid, the webhook records it.
          console.error("guest-checkout expire", (err as Error).message);
        }
      }
      return json(result);
    }

    if (action === "check") {
      const { data } = await admin.from("orders").select("status").eq("id", order_id).maybeSingle();
      return json({ status: data?.status ?? "not_found" });
    }

    const details = await rpc<CheckoutDetails>("service_start_checkout", { p_order_id: order_id });
    if (!details.checkout) return json({ status: details.order_status });
    if (details.checkout.url) return json({ status: details.order_status, url: details.checkout.url });

    const session = await createCheckout(details, siteOrigin(req));
    const { error } = await admin
      .from("payment_checkouts")
      .update({ session_id: session.id, url: session.url })
      .eq("id", details.checkout.id);
    if (error) throw new Error(error.message);
    return json({ status: details.order_status, url: session.url });
  } catch (err) {
    console.error("guest-checkout", err);
    if (err instanceof UserError) return json({ error: err.message }, 400);
    return json({ error: "The card payment page couldn't be opened. Try again, or pay at the counter." }, 502);
  }
});
