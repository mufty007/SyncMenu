import type Stripe from "npm:stripe@17";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { SAAS_APP, stripe } from "../stripe.ts";

/**
 * Guest card payments on each restaurant's own Stripe account.
 *
 * These are direct charges: every call passes the restaurant's account, the
 * money goes straight to it, and SyncMenu takes a small application fee.
 */

export const LIVEMODE = (Deno.env.get("STRIPE_SECRET_KEY") ?? "").includes("_live_");

// https://docs.stripe.com/currencies#zero-decimal
const ZERO_DECIMAL = new Set(
  "BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF".split(" ")
);
const THREE_DECIMAL = new Set("BHD JOD KWD OMR TND".split(" "));

function minorFactor(currency: string) {
  const c = currency.toUpperCase();
  // UGX is zero-decimal, but Stripe still takes it with two decimals.
  if (c === "UGX") return 100;
  return ZERO_DECIMAL.has(c) ? 1 : THREE_DECIMAL.has(c) ? 1000 : 100;
}
export const toMinor = (amount: number, currency: string) => {
  const f = minorFactor(currency);
  // Stripe wants three-decimal amounts to end in 0; ours have two decimals.
  return f === 1000 ? Math.round(amount * 100) * 10 : Math.round(amount * f);
};
export const fromMinor = (amount: number, currency: string) => amount / minorFactor(currency);

export interface CheckoutDetails {
  order_status: string;
  order_number: number;
  tax: number;
  tip: number;
  total: number;
  discount?: number;
  application_fee?: number;
  restaurant: { id: string; name: string; currency: string };
  items: { name: string; qty: number; unit_price: number; options: string | null }[];
  checkout: {
    id: string;
    order_id: string;
    account_id: string;
    session_id: string | null;
    url: string | null;
    expires_at: string;
  };
}

function lineItems(d: CheckoutDetails): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const currency = d.restaurant.currency.toLowerCase();
  const line = (name: string, amount: number, quantity = 1, description?: string | null) => ({
    quantity,
    price_data: {
      currency,
      unit_amount: toMinor(Number(amount), currency),
      product_data: {
        name: name.slice(0, 250),
        ...(description ? { description: description.slice(0, 500) } : {}),
      },
    },
  });
  const lines = d.items.map((i) => line(i.name, i.unit_price, i.qty, i.options));
  if (Number(d.tax) > 0) lines.push(line("Tax", d.tax));
  if (Number(d.tip) > 0) lines.push(line("Tip", d.tip));
  // Stripe Checkout cannot take a negative discount line. A mismatched sum
  // falls through to one line for the order total, which already includes it.
  if (Number(d.discount) > 0) return [line(`Order #${d.order_number}`, d.total)];
  const total = toMinor(Number(d.total), currency);
  const sum = lines.reduce((n, l) => n + l.price_data.unit_amount * l.quantity, 0);
  // Stripe takes up to 100 lines, and rounding differs in some currencies.
  return sum === total && lines.length <= 100 ? lines : [line(`Order #${d.order_number}`, d.total)];
}

export function createCheckout(d: CheckoutDetails, origin: string) {
  const metadata = {
    saas: SAAS_APP,
    checkout_id: d.checkout.id,
    order_id: d.checkout.order_id,
    restaurant_id: d.restaurant.id,
  };
  const back = `${origin}/order-status/${d.checkout.order_id}`;
  return stripe.checkout.sessions.create(
    {
      mode: "payment",
      submit_type: "pay",
      // Cards, Apple Pay and Google Pay: all confirmed right away.
      payment_method_types: ["card"],
      // Keep the charge in the menu's own currency.
      adaptive_pricing: { enabled: false },
      line_items: lineItems(d),
      expires_at: Math.floor(new Date(d.checkout.expires_at).getTime() / 1000),
      success_url: `${back}?paid=1`,
      cancel_url: back,
      metadata,
      payment_intent_data: {
        metadata,
        description: `Order #${d.order_number}`,
        ...(Number(d.application_fee) > 0
          ? { application_fee_amount: toMinor(Number(d.application_fee), d.restaurant.currency) }
          : {}),
      },
    },
    { stripeAccount: d.checkout.account_id, idempotencyKey: `checkout-${d.checkout.id}` }
  );
}

export const getCheckout = (sessionId: string, account: string) =>
  stripe.checkout.sessions.retrieve(sessionId, undefined, { stripeAccount: account });

/** Records what Stripe says about a session. Safe to repeat. */
export async function applyCheckout(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
  account: string,
  cancelOrder = true
) {
  const id = session.metadata?.checkout_id;
  if (!id || session.metadata?.saas !== SAAS_APP) return;
  if (session.payment_status === "paid") {
    const { error } = await admin.rpc("service_settle_checkout", {
      p_checkout_id: id,
      p_account: account,
      p_session_id: session.id,
      p_payment_id: idOf(session.payment_intent),
      p_amount: fromMinor(session.amount_total ?? 0, session.currency ?? "usd"),
    });
    if (error) throw new Error(error.message);
  } else if (session.status === "expired") {
    const { error } = await admin.rpc("service_close_checkout", {
      p_checkout_id: id,
      p_account: account,
      p_cancel_order: cancelOrder,
    });
    if (error) throw new Error(error.message);
  }
}

/** Records a Tap to Pay payment that succeeded. Safe to repeat. Returns the till's view of the order. */
export async function applyTap(admin: SupabaseClient, intent: Stripe.PaymentIntent, account: string) {
  // Guest checkout payments also arrive as payment_intent.succeeded. They have no tap_id.
  if (!intent.metadata?.tap_id || intent.metadata.saas !== SAAS_APP || intent.status !== "succeeded") return null;
  // Covers a crash between creating the payment and saving its id.
  const linked = await admin.rpc("service_attach_tap_intent", { p_id: intent.metadata.tap_id, p_payment_id: intent.id });
  if (linked.error) throw new Error(linked.error.message);
  const { data, error } = await admin.rpc("service_settle_tap_payment", {
    p_account: account,
    p_payment_id: intent.id,
    p_amount: fromMinor(intent.amount_received, intent.currency),
  });
  if (error) throw new Error(error.message);
  return data;
}

export const idOf = (x: string | { id: string } | null | undefined) =>
  typeof x === "string" ? x : x?.id ?? null;

function refundStatus(status: string | null) {
  if (status === "succeeded") return "succeeded";
  return status === "failed" || status === "canceled" ? "failed" : "pending";
}

/** Copies every refund of one payment, including those made in Stripe. */
export async function syncRefunds(admin: SupabaseClient, account: string, paymentIntent: string) {
  const refunds = await stripe.refunds.list(
    { payment_intent: paymentIntent, limit: 100 },
    { stripeAccount: account }
  );
  for (const r of refunds.data) {
    const { error } = await admin.rpc("service_sync_refund", {
      p_account: account,
      p_payment_id: paymentIntent,
      p_refund_id: r.metadata?.refund_id ?? null,
      p_provider_refund_id: r.id,
      p_amount: fromMinor(r.amount, r.currency),
      p_status: refundStatus(r.status),
    });
    if (error) throw new Error(error.message);
  }
  return refunds.data;
}

/** Stores whether an account can take payments. */
export async function saveAccount(admin: SupabaseClient, account: Stripe.Account) {
  const { error } = await admin
    .from("payment_accounts")
    .update({
      charges_enabled: account.charges_enabled,
      details_submitted: account.details_submitted,
      updated_at: new Date().toISOString(),
    })
    .eq("account_id", account.id);
  if (error) throw new Error(error.message);
}
