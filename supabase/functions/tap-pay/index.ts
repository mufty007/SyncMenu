import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, SAAS_APP, stripe } from "../_shared/stripe.ts";
import { applyTap, LIVEMODE, toMinor } from "../_shared/payments/stripe.ts";

/**
 * Tap to Pay. The phone sends the paired device token and staff session.
 * Amounts are checked against the order in the database, never trusted.
 *
 *   context     open tickets and the connected account
 *   token       Stripe Terminal connection token
 *   intent      start one payment on the restaurant account, with SyncMenu's fee
 *   settle      record that payment once Stripe says it succeeded
 *   cancel      give up on a payment that did not go through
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

interface OpenTap {
  order_id: string;
  account_id: string;
  payment_id: string;
  stale: boolean;
}

/**
 * Asks Stripe what happened to unfinished payments and records the ones that
 * succeeded. With `cancel`, the rest are canceled so a new one can start.
 */
async function resolve(taps: OpenTap[], cancel: boolean) {
  let order: unknown = null;
  for (const tap of taps) {
    const on = { stripeAccount: tap.account_id };
    let intent = await stripe.paymentIntents.retrieve(tap.payment_id, undefined, on);
    if (!["succeeded", "canceled"].includes(intent.status) && (cancel || tap.stale)) {
      try {
        intent = await stripe.paymentIntents.cancel(tap.payment_id, undefined, on);
      } catch {
        // It may have gone through in the meantime.
        intent = await stripe.paymentIntents.retrieve(tap.payment_id, undefined, on);
      }
    }
    if (intent.status === "succeeded") order = await applyTap(admin, intent, tap.account_id);
    else if (intent.status === "canceled") await rpc("service_close_tap", { p_payment_id: tap.payment_id });
    else if (cancel) throw new Error("The last payment is still going through. Wait a moment, then check the order.");
  }
  return order;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
    const device = text("device");
    const session = text("session");
    const action = text("action");
    if (!device || !session || !["context", "token", "intent", "settle", "cancel"].includes(action)) {
      return json({ error: "Bad request" }, 400);
    }
    const who = { p_device: device, p_session: session };
    const openTaps = (order: string | null) => rpc<OpenTap[]>("service_open_taps", { ...who, p_order_id: order });

    if (action === "context" || action === "token") {
      if (action === "context") {
        // One payment that cannot be checked must not stop the till from loading.
        await resolve(await openTaps(null), false).catch((err) => console.error("tap-pay resolve", err));
      }
      const ctx = await rpc<{ account_id: string | null }>("service_tap_context", who);
      if (action === "context") {
        let location_id: string | null = null;
        if (ctx.account_id) {
          const existing = await stripe.terminal.locations.list({ limit: 1 }, { stripeAccount: ctx.account_id });
          location_id = existing.data[0]?.id ?? null;
        }
        return json({ ...ctx, location_id, livemode: LIVEMODE });
      }
      if (!ctx.account_id) return json({ error: "Connect Stripe before taking a tap payment." }, 400);
      const token = await stripe.terminal.connectionTokens.create({}, { stripeAccount: ctx.account_id });
      return json({ secret: token.secret });
    }

    const orderId = text("order_id");
    if (!orderId) return json({ error: "Choose an order" }, 400);

    if (action === "intent") {
      const clientId = text("client_id");
      if (!clientId) return json({ error: "Update this app to take tap payments." }, 400);
      const paid = await resolve(await openTaps(orderId), true);
      if (paid) return json({ already_paid: true, order: paid });
      const tap = await rpc<{
        id: string;
        amount: number;
        application_fee: number;
        account_id: string;
        currency: string;
        order_number: number;
        restaurant_id: string;
      }>("service_start_tap_payment", {
        ...who,
        p_order_id: orderId,
        p_client_id: clientId,
        p_amount: typeof body.amount === "number" ? body.amount : null,
        p_tip: typeof body.tip === "number" ? body.tip : 0,
      });
      const intent = await stripe.paymentIntents.create(
        {
          amount: toMinor(Number(tap.amount), tap.currency),
          currency: tap.currency.toLowerCase(),
          payment_method_types: ["card_present"],
          capture_method: "automatic",
          description: `Order #${tap.order_number}`,
          metadata: { tap_id: tap.id, order_id: orderId, restaurant_id: tap.restaurant_id, saas: SAAS_APP },
          ...(Number(tap.application_fee) > 0
            ? { application_fee_amount: toMinor(Number(tap.application_fee), tap.currency) }
            : {}),
        },
        { stripeAccount: tap.account_id, idempotencyKey: `tap-${tap.id}` }
      );
      await rpc("service_attach_tap_intent", { p_id: tap.id, p_payment_id: intent.id });
      return json({ client_secret: intent.client_secret, payment_intent: intent.id, amount: Number(tap.amount) });
    }

    // settle and cancel both ask Stripe first, so a payment that went through is always recorded.
    const order = await resolve(await openTaps(orderId), action === "cancel");
    if (order) return json({ ok: true, paid: true, order });
    if (action === "cancel") return json({ ok: true, paid: false });
    // The webhook may have recorded it already.
    const paymentId = text("payment_intent");
    const { data, error } = await admin.from("tap_payments").select("status").eq("payment_id", paymentId).eq("order_id", orderId).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.status === "paid" ? json({ ok: true, paid: true }) : json({ error: "The tap payment is not complete yet." }, 409);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tap to pay failed";
    const status = /unpaired|locked|not authorized/i.test(message) ? 401 : 400;
    return json({ error: message }, status);
  }
});
