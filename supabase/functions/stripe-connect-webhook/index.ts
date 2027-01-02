import { createClient } from "npm:@supabase/supabase-js@2";
import type Stripe from "npm:stripe@17";
import { json, stripe } from "../_shared/stripe.ts";
import { applyCheckout, applyTap, idOf, saveAccount, syncRefunds } from "../_shared/payments/stripe.ts";

/**
 * Events from restaurants' own Stripe accounts ("Connected accounts" scope).
 * Separate from stripe-webhook, which handles SyncMenu subscriptions, and
 * signed with its own secret.
 */
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await req.text(),
      req.headers.get("stripe-signature") ?? "",
      Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET")!
    );
  } catch (err) {
    console.error("Signature verification failed:", (err as Error).message);
    return json({ error: "Invalid signature" }, 400);
  }

  try {
    // The platform account is shared with other products, so most accounts
    // that show up here may not be ours. A replaced or disconnected account
    // still counts if it took one of our payments.
    const account = event.account;
    if (!account) return json({ ignored: true });
    const [known, used, tapped] = await Promise.all([
      admin.from("payment_accounts").select("account_id").eq("account_id", account).maybeSingle(),
      admin.from("payment_checkouts").select("id").eq("account_id", account).limit(1),
      admin.from("tap_payments").select("id").eq("account_id", account).limit(1),
    ]);
    const failed = known.error ?? used.error ?? tapped.error;
    if (failed) throw new Error(failed.message);
    if (!known.data && !used.data?.length && !tapped.data?.length) return json({ ignored: true });

    switch (event.type as string) {
      case "checkout.session.completed":
      case "checkout.session.expired":
        await applyCheckout(admin, event.data.object as Stripe.Checkout.Session, account);
        break;
      // A tap that went through after the phone lost its connection.
      case "payment_intent.succeeded":
        await applyTap(admin, event.data.object as Stripe.PaymentIntent, account);
        break;
      case "charge.refunded":
      case "refund.created":
      case "refund.updated":
      case "refund.failed":
      case "charge.refund.updated": {
        const object = event.data.object as Stripe.Charge | Stripe.Refund;
        const paymentIntent = idOf(object.payment_intent);
        if (paymentIntent) await syncRefunds(admin, account, paymentIntent);
        break;
      }
      case "account.updated":
        await saveAccount(admin, event.data.object as Stripe.Account);
        break;
      case "account.application.deauthorized": {
        const { error } = await admin
          .from("payment_accounts")
          .update({ charges_enabled: false, disconnected_at: new Date().toISOString() })
          .eq("account_id", account);
        if (error) throw new Error(error.message);
        break;
      }
    }
  } catch (err) {
    // Stripe sends it again later.
    console.error("stripe-connect-webhook", err);
    return json({ error: "Handler failed" }, 500);
  }
  return json({ received: true });
});
