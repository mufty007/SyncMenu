import {
  adminClient,
  corsHeaders,
  json,
} from "../_shared/clover.ts";

/**
 * Optional Clover webhook endpoint.
 * Configure in Clover dashboard to POST payment events here.
 * Body shapes vary; we look for externalPaymentId / order references
 * that match SyncMenu order UUIDs.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = adminClient();

    const externalId =
      (payload.externalPaymentId as string | undefined) ??
      (payload.external_payment_id as string | undefined) ??
      ((payload.payment as Record<string, unknown> | undefined)?.externalPaymentId as
        | string
        | undefined);

    const cloverPaymentId =
      (payload.id as string | undefined) ??
      ((payload.payment as Record<string, unknown> | undefined)?.id as string | undefined);

    const amountRaw =
      (payload.amount as number | undefined) ??
      ((payload.payment as Record<string, unknown> | undefined)?.amount as number | undefined);

    let orderId = externalId;
    if (!orderId && cloverPaymentId) {
      const { data } = await admin
        .from("order_payments")
        .select("order_id")
        .eq("clover_payment_id", cloverPaymentId)
        .maybeSingle();
      orderId = data?.order_id as string | undefined;
    }

    if (!orderId) {
      return json({ status: "ignored", reason: "no order reference" });
    }

    const { data: order } = await admin
      .from("orders")
      .select("id, total, payment_status")
      .eq("id", orderId)
      .maybeSingle();
    if (!order) return json({ status: "ignored", reason: "order not found" });
    if (order.payment_status === "paid") return json({ status: "already_paid" });

    const amount =
      typeof amountRaw === "number" ? amountRaw / 100 : Number(order.total);

    await admin.rpc("service_record_clover_payment", {
      p_order_id: orderId,
      p_amount: amount,
      p_clover_payment_id: cloverPaymentId ?? `webhook-${Date.now()}`,
      p_clover_order_id: null,
      p_payload: payload,
    });

    return json({ status: "ok", order_id: orderId });
  } catch (err) {
    console.error(err);
    return json(
      { error: err instanceof Error ? err.message : "Webhook failed" },
      500
    );
  }
});
