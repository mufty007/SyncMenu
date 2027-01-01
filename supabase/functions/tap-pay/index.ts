import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, stripe } from "../_shared/stripe.ts";
import { fromMinor, toMinor } from "../_shared/payments/stripe.ts";

/**
 * Native tap-to-pay. The phone sends the paired device token and staff session.
 * Amounts come from the order, never from the app.
 *
 *   context     open tickets and the connected account
 *   token       Stripe Terminal connection token
 *   intent      PaymentIntent on the restaurant account, with SyncMenu's fee
 *   settle      record a succeeded PaymentIntent on the order
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const device = typeof body.device === "string" ? body.device : "";
    const session = typeof body.session === "string" ? body.session : "";
    const action = body.action as string;
    if (!device || !session || !["context", "token", "intent", "settle"].includes(action)) {
      return json({ error: "Bad request" }, 400);
    }

    const ctx = await rpc<{
      restaurant_id: string;
      restaurant_name: string;
      account_id: string | null;
      currency: string;
    }>("service_tap_context", { p_device: device, p_session: session });

    if (action === "context") {
      let location_id: string | null = null;
      if (ctx.account_id) {
        const existing = await stripe.terminal.locations.list({ limit: 1 }, { stripeAccount: ctx.account_id });
        location_id = existing.data[0]?.id ?? null;
      }
      return json({ ...ctx, location_id });
    }
    if (!ctx.account_id) return json({ error: "Connect Stripe before taking a tap payment." }, 400);

    if (action === "token") {
      const token = await stripe.terminal.connectionTokens.create(
        {},
        { stripeAccount: ctx.account_id }
      );
      return json({ secret: token.secret });
    }

    const orderId = typeof body.order_id === "string" ? body.order_id : "";
    if (!orderId) return json({ error: "Choose an order" }, 400);
    const start = await rpc<{
      amount: number;
      application_fee: number;
      account_id: string;
      currency: string;
      order_number: number;
      restaurant_id: string;
    }>("service_start_tap_payment", { p_order_id: orderId });
    if (start.restaurant_id !== ctx.restaurant_id) return json({ error: "That order is not on this till." }, 403);

    if (action === "intent") {
      const intent = await stripe.paymentIntents.create(
        {
          amount: toMinor(Number(start.amount), start.currency),
          currency: start.currency.toLowerCase(),
          payment_method_types: ["card_present"],
          capture_method: "automatic",
          description: `Order #${start.order_number}`,
          metadata: { order_id: orderId, restaurant_id: start.restaurant_id, saas: "syncmenu" },
          ...(Number(start.application_fee) > 0
            ? { application_fee_amount: toMinor(Number(start.application_fee), start.currency) }
            : {}),
        },
        { stripeAccount: start.account_id, idempotencyKey: `tap-${orderId}` }
      );
      return json({ client_secret: intent.client_secret, payment_intent: intent.id });
    }

    const paymentId = typeof body.payment_intent === "string" ? body.payment_intent : "";
    if (!paymentId) return json({ error: "Missing payment" }, 400);
    const intent = await stripe.paymentIntents.retrieve(paymentId, undefined, {
      stripeAccount: start.account_id,
    });
    if (intent.status !== "succeeded") return json({ error: "The tap payment is not complete yet." }, 409);
    if (intent.metadata?.order_id !== orderId) return json({ error: "That payment belongs to another order." }, 409);
    await rpc("service_settle_tap_payment", {
      p_order_id: orderId,
      p_account: start.account_id,
      p_payment_id: intent.id,
      p_amount: fromMinor(intent.amount_received || intent.amount, start.currency),
      p_fee: Number(start.application_fee) || 0,
    });
    return json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tap to pay failed";
    const status = /unpaired|locked|not authorized/i.test(message) ? 401 : 400;
    return json({ error: message.replace(/^pos:/, "") }, status);
  }
});
