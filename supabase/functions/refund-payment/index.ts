import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, stripe } from "../_shared/stripe.ts";
import { syncRefunds, toMinor } from "../_shared/payments/stripe.ts";

/**
 * Sends a refund that a manager or owner already approved to Stripe.
 *
 * The approval happens in the database (pos_refund, refund_order_payment),
 * which stores the amount. This only takes the id of that row, so calling it
 * again can never refund more or twice.
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

interface Refund {
  id: string;
  status: string;
  amount: number;
  account_id: string;
  payment_id: string;
  currency: string;
}

async function load(id: string): Promise<Refund | null> {
  const { data, error } = await admin.rpc("service_refund", { p_refund_id: id });
  if (error) throw new Error(error.message);
  return data as Refund | null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { refund_id } = await req.json().catch(() => ({}));
    const refund = typeof refund_id === "string" ? await load(refund_id) : null;
    if (!refund) return json({ error: "Refund not found" }, 404);
    if (refund.status !== "pending") return json({ status: refund.status });

    // An earlier try may have reached Stripe without us hearing back.
    const existing = await syncRefunds(admin, refund.account_id, refund.payment_id);
    if (!existing.some((r) => r.metadata?.refund_id === refund.id)) {
      try {
        await stripe.refunds.create(
          {
            payment_intent: refund.payment_id,
            amount: toMinor(Number(refund.amount), refund.currency),
            metadata: { refund_id: refund.id },
            refund_application_fee: true,
          },
          { stripeAccount: refund.account_id, idempotencyKey: `refund-${refund.id}` }
        );
      } catch (err) {
        const type = (err as { type?: string }).type;
        if (type !== "StripeInvalidRequestError" && type !== "StripePermissionError") throw err;
        // Stripe refused it, so the money is still with the restaurant.
        const { error } = await admin.rpc("service_sync_refund", {
          p_account: refund.account_id,
          p_payment_id: refund.payment_id,
          p_refund_id: refund.id,
          p_provider_refund_id: null,
          p_amount: refund.amount,
          p_status: "failed",
        });
        if (error) throw new Error(error.message);
        return json({ status: "failed", error: `Stripe refused the refund: ${(err as Error).message}` });
      }
      await syncRefunds(admin, refund.account_id, refund.payment_id);
    }
    return json({ status: (await load(refund.id))?.status });
  } catch (err) {
    console.error("refund-payment", err);
    return json({ error: "Stripe didn't answer. The refund is saved. Try it again." }, 502);
  }
});
