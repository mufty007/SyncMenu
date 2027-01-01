import { createClient } from "npm:@supabase/supabase-js@2";
import { loadEmailConfig, sendEmail } from "../_shared/email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function money(amount: unknown, currency: string) {
  const n = Number(amount ?? 0);
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

function escape(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const PAYMENT_LABEL: Record<string, string> = {
  cash: "Cash",
  external: "Card machine",
  clover: "Clover",
  card: "Paid online",
};

function receiptHtml(receipt: Record<string, unknown>) {
  const currency = String(receipt.currency ?? "USD");
  const items = Array.isArray(receipt.items) ? receipt.items as Record<string, unknown>[] : [];
  const payments = Array.isArray(receipt.payments) ? receipt.payments as Record<string, unknown>[] : [];
  const rows = items.map((item) => {
    const options = Array.isArray(item.options)
      ? (item.options as { name?: string }[]).map((o) => escape(o.name)).filter(Boolean).join(", ")
      : "";
    return `<tr>
      <td style="padding:6px 0">${escape(item.qty)}× ${escape(item.name)}${options ? `<div style="color:#52606D;font-size:13px">${options}</div>` : ""}</td>
      <td style="padding:6px 0;text-align:right">${money(item.line_total, currency)}</td>
    </tr>`;
  }).join("");
  const paid = payments
    .filter((p) => p.status === "succeeded")
    .map((p) => `<p style="margin:4px 0">${escape(PAYMENT_LABEL[String(p.method)] ?? p.method)} ${money(p.amount, currency)}</p>`)
    .join("");
  return `<div style="font-family:Poppins,Arial,sans-serif;max-width:420px;margin:0 auto;color:#1F2933">
    <h1 style="font-size:22px;margin:0 0 4px">${escape(receipt.restaurant_name)}</h1>
    <p style="margin:0 0 16px;color:#52606D">Receipt for order #${escape(receipt.order_number)}</p>
    ${receipt.table_label ? `<p>Table ${escape(receipt.table_label)}</p>` : ""}
    ${receipt.guest_label ? `<p>${escape(receipt.guest_label)}</p>` : ""}
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <hr style="border:none;border-top:1px dashed #ccc;margin:16px 0" />
    <p style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${money(receipt.subtotal, currency)}</span></p>
    ${Number(receipt.discount) > 0 ? `<p style="display:flex;justify-content:space-between"><span>Discount</span><span>-${money(receipt.discount, currency)}</span></p>` : ""}
    ${Number(receipt.tax) > 0 ? `<p style="display:flex;justify-content:space-between"><span>Tax</span><span>${money(receipt.tax, currency)}</span></p>` : ""}
    ${Number(receipt.tip) > 0 ? `<p style="display:flex;justify-content:space-between"><span>Tip</span><span>${money(receipt.tip, currency)}</span></p>` : ""}
    <p style="display:flex;justify-content:space-between;font-weight:700"><span>Total</span><span>${money(receipt.total, currency)}</span></p>
    ${paid ? `<div style="margin-top:16px"><strong>Paid</strong>${paid}</div>` : ""}
    <p style="color:#52606D;font-size:13px;margin-top:24px">Thank you.</p>
  </div>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const device = typeof body.device === "string" ? body.device : "";
    const session = typeof body.session === "string" ? body.session : "";
    const orderId = typeof body.order_id === "string" ? body.order_id : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!device || !session || !orderId) return json({ error: "Bad request" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
      return json({ error: "Enter a valid email address." }, 400);
    }

    const { data, error } = await admin.rpc("pos_get_receipt", {
      p_device: device,
      p_session: session,
      p_order_id: orderId,
    });
    if (error) return json({ error: error.message.replace(/^.*?:\s*/, "") }, 400);

    const config = await loadEmailConfig();
    if (!config) return json({ error: "Email isn't set up yet. Ask the platform admin to add SMTP." }, 503);

    const receipt = data as Record<string, unknown>;
    await sendEmail({
      to: email,
      subject: `Receipt for order #${receipt.order_number} · ${receipt.restaurant_name}`,
      html: receiptHtml(receipt),
    }, config);
    return json({ ok: true });
  } catch (err) {
    console.error("email-receipt", err);
    return json({ error: "The receipt couldn't be emailed. Try again." }, 502);
  }
});
