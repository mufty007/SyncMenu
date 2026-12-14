import { createClient } from "npm:@supabase/supabase-js@2";
import {
  adminClient,
  corsHeaders,
  CloverApiClient,
  getIntegrationForRestaurant,
  hasCloverEntitlement,
  json,
  loadCloverConfig,
  refreshAccessTokenIfNeeded,
} from "../_shared/clover.ts";

interface OrderRow {
  id: string;
  restaurant_id: string;
  order_number: number;
  total: number;
  tip: number;
  tax: number;
  subtotal: number;
  payment_status: string;
  source: string;
  guest_label: string | null;
  notes: string;
}

interface OrderItemRow {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
  kitchen_status: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const config = await loadCloverConfig();
    if (!config?.enabled) {
      return json({ error: "Clover is not enabled" }, 503);
    }

    const body = (await req.json().catch(() => ({}))) as {
      order_id?: string;
      guest?: boolean;
    };
    const orderId = body.order_id;
    if (!orderId) return json({ error: "order_id required" }, 400);

    const admin = adminClient();
    const { data: order, error: orderErr } = await admin
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();
    if (orderErr || !order) return json({ error: "Order not found" }, 404);
    const orderRow = order as OrderRow;

    if (orderRow.payment_status === "paid") {
      return json({ error: "Order already paid" }, 400);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const isGuest = Boolean(body.guest) || orderRow.source === "qr";

    if (!isGuest) {
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } }
      );
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return json({ error: "Not signed in" }, 401);

      const { data: member } = await admin
        .from("restaurant_members")
        .select("id")
        .eq("restaurant_id", orderRow.restaurant_id)
        .eq("user_id", user.id)
        .not("accepted_at", "is", null)
        .maybeSingle();
      if (!member) return json({ error: "Not authorized" }, 403);
    }

    if (!(await hasCloverEntitlement(orderRow.restaurant_id))) {
      return json({ error: "Clover add-on required" }, 403);
    }

    const integration = await getIntegrationForRestaurant(orderRow.restaurant_id);
    if (!integration || integration.status !== "active") {
      return json({ error: "Clover is not connected" }, 400);
    }

    const accessToken = await refreshAccessTokenIfNeeded(config, integration);
    const client = new CloverApiClient(config, integration.clover_merchant_id, accessToken);

    const { data: items } = await admin
      .from("order_items")
      .select("name, qty, unit_price, line_total, kitchen_status")
      .eq("order_id", orderId);
    const lines = ((items as OrderItemRow[]) ?? []).filter((i) => i.kitchen_status !== "voided");

    const amountCents = Math.round(Number(orderRow.total) * 100);
    if (amountCents <= 0) return json({ error: "Order total must be greater than zero" }, 400);

    // Create a Clover atomic order so the merchant sees the ticket in Clover.
    const cloverOrder = await client.request<{ id: string }>(
      "/atomic_order/orders",
      {
        method: "POST",
        body: {
          orderCart: {
            lineItems: lines.map((line) => ({
              name: line.name,
              price: Math.round(Number(line.unit_price) * 100),
              unitQty: line.qty * 1000,
              note: undefined,
            })),
            groupLineItems: false,
          },
          note: [
            `SyncMenu #${orderRow.order_number}`,
            orderRow.guest_label,
            orderRow.notes,
          ]
            .filter(Boolean)
            .join(" · "),
        },
      }
    );

    // Ecommerce-style charge against the merchant (manual card entry / hosted flow).
    // Hosted Checkout URL when the environment supports it; otherwise mark pending
    // and return clover order id for staff to collect on a Clover device.
    let checkoutUrl: string | null = null;
    let cloverPaymentId: string | null = null;

    try {
      const charge = await client.request<{ id: string; href?: string }>(
        "/payments",
        {
          method: "POST",
          body: {
            amount: amountCents,
            currency: "usd",
            source: "external",
            externalPaymentId: orderRow.id,
            note: `SyncMenu order #${orderRow.order_number}`,
            order: cloverOrder?.id ? { id: cloverOrder.id } : undefined,
          },
        }
      );
      cloverPaymentId = charge.id;
      checkoutUrl = charge.href ?? null;
    } catch {
      // Payments endpoint may require a card token; fall back to pending + clover order.
    }

    if (cloverPaymentId) {
      await admin.rpc("service_record_clover_payment", {
        p_order_id: orderId,
        p_amount: orderRow.total,
        p_clover_payment_id: cloverPaymentId,
        p_clover_order_id: cloverOrder?.id ?? null,
        p_payload: { source: "clover-create-payment" },
      });
    } else {
      await admin.from("orders").update({ payment_status: "pending" }).eq("id", orderId);
      await admin.from("order_payments").insert({
        order_id: orderId,
        restaurant_id: orderRow.restaurant_id,
        method: "clover",
        amount: orderRow.total,
        status: "pending",
        clover_payment_id: null,
        clover_order_id: cloverOrder?.id ?? null,
        clover_charge_payload: { checkout_attempted: true },
        note: "Awaiting Clover device / hosted checkout",
      });
    }

    const siteUrl =
      Deno.env.get("SITE_URL") ??
      Deno.env.get("PUBLIC_SITE_URL") ??
      "https://syncmenuapp.com";

    if (!checkoutUrl) {
      checkoutUrl = `${siteUrl}/order-status/${orderId}?paid=${cloverPaymentId ? "paid" : "pending"}`;
    }

    return json({
      status: "ok",
      clover_order_id: cloverOrder?.id ?? null,
      clover_payment_id: cloverPaymentId,
      checkout_url: checkoutUrl,
      href: checkoutUrl,
      payment_status: cloverPaymentId ? "paid" : "pending",
      message: cloverPaymentId
        ? "Payment recorded"
        : "Clover order created — collect payment on a Clover device or mark paid in POS",
    });
  } catch (err) {
    console.error(err);
    return json(
      { error: err instanceof Error ? err.message : "Clover payment failed" },
      500
    );
  }
});
